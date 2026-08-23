import express from 'express';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import Tesseract from 'tesseract.js';
import * as pdfParseModule from 'pdf-parse';
import { generateOfflineReport, answerOfflineChat } from './server/offlineExtractor';

const PORT = Number(process.env.PORT) || 3000;
const PRIMARY_GEMINI_MODEL = 'gemini-3.6-flash';
const FALLBACK_GEMINI_MODEL = 'gemini-3.6-flash';

// Multer in-memory storage for handling PDF and Image uploads (limit 15MB)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15MB
  },
  fileFilter: (_req, file, cb) => {
    const allowedMimes = [
      'application/pdf',
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
    ];
    if (allowedMimes.includes(file.mimetype.toLowerCase()) || file.originalname.match(/\.(pdf|jpg|jpeg|png|webp)$/i)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file format. Please upload a PDF, JPG, JPEG, or PNG image.'));
    }
  },
});

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Language prompts configuration
const LANG_CONFIG: Record<string, { name: string; instruction: string }> = {
  en: {
    name: 'English',
    instruction: 'Write the entire explanation in clear, empathetic, easy-to-understand English for a general patient.',
  },
  hi: {
    name: 'Hindi (हिन्दी)',
    instruction: 'Write the entire explanation in Hindi (देवनागरी लिपि में). Preserve medical numbers, units (e.g., mg/dL, g/dL, %), medicine names (in English / Devanagari), and test names accurately so the patient can correlate with their report.',
  },
  mr: {
    name: 'Marathi (मराठी)',
    instruction: 'Write the entire explanation in Marathi (मराठी भाषेत). Preserve medical numbers, units (e.g., mg/dL, g/dL, %), medicine names, and test names accurately so the patient can understand clearly.',
  },
};

async function extractTextFromPDF(buffer: Buffer): Promise<string> {
  try {
    const pdfParseFn: any = (pdfParseModule as any).default || pdfParseModule;
    if (typeof pdfParseFn === 'function') {
      const data = await pdfParseFn(buffer);
      return data?.text ? data.text.trim() : '';
    }
    throw new Error('PDF parser function not available');
  } catch (err: any) {
    console.error('PDF parsing error:', err);
    throw new Error('Unable to extract text from PDF. The PDF may be scanned as an image or password protected.');
  }
}

async function extractTextFromImage(buffer: Buffer): Promise<string> {
  try {
    const result = await Tesseract.recognize(buffer, 'eng');
    const text = result?.data?.text ? result.data.text.trim() : '';
    return text;
  } catch (err: any) {
    console.error('Image OCR error:', err);
    throw new Error('Image OCR failed. Please ensure the image is clear and well-lit.');
  }
}

// Helper to handle and sanitize Gemini errors
function handleGeminiError(error: any): Error {
  const errMsg = (error?.message || error?.toString() || '').toLowerCase();
  const status = error?.status || error?.statusCode;

  if (
    status === 503 ||
    errMsg.includes('503') ||
    errMsg.includes('unavailable') ||
    errMsg.includes('high demand') ||
    errMsg.includes('spikes in demand')
  ) {
    return new Error('The AI model is temporarily experiencing high demand. Please try again in a few moments.');
  }

  if (
    status === 429 ||
    errMsg.includes('429') ||
    errMsg.includes('resource_exhausted') ||
    errMsg.includes('quota') ||
    errMsg.includes('rate limit') ||
    errMsg.includes('free_tier')
  ) {
    return new Error('AI service quota is temporarily unavailable. Please try again later.');
  }

  if (errMsg.includes('api_key') || errMsg.includes('api key') || status === 401 || status === 403) {
    return new Error('Gemini API key is invalid or not authorized. Please check your configuration.');
  }

  if (errMsg.includes('timeout') || errMsg.includes('deadline') || errMsg.includes('econnreset') || errMsg.includes('etimedout')) {
    return new Error('Request timed out while contacting AI service. Please try again.');
  }

  return new Error(error?.message || 'An unexpected error occurred while communicating with the AI service.');
}

// Function to verify that key numerical facts and units are retained in the explanation
function checkMissingSourceFacts(sourceText: string, generatedText: string): string[] {
  const missing: string[] = [];
  
  // Clean source text by removing dates like YYYY-MM-DD or DD/MM/YYYY so date parts aren't flagged as missing tests
  const sanitizedSource = sourceText
    .replace(/\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b/g, ' ')
    .replace(/\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/g, ' ')
    .replace(/\b(?:Patient\s*ID|MRN|License|Reg\s*No)[: -]\s*\S+/gi, ' ');

  // Extract real medical measurement patterns (e.g. 118/76 mmHg, 12.1 g/dL, 72 bpm, 36.7 °C, 14 breaths/min, 11,800 cells/µL)
  const numMatches = sanitizedSource.match(/\b\d+(?:[.,/]\d+)?(?:\s*(?:mg\/dL|g\/dL|cells\/[µu]L|lakh\/[µu]L|%|mg|mm\s*Hg|mmHg|bpm|breaths\/min|°C|°F))?\b/gi) || [];
  const uniqueFacts = Array.from(new Set(numMatches.map(m => m.trim()))).slice(0, 10);

  for (const fact of uniqueFacts) {
    if (fact.length < 2) continue;
    const cleanFact = fact.replace(/\s+/g, ' ');
    if (!generatedText.includes(cleanFact) && !generatedText.includes(fact.split(' ')[0])) {
      missing.push(fact);
    }
  }

  return missing;
}

async function generateMedicalExplanation(documentText: string, language: string = 'en'): Promise<string> {
  const ai = getGeminiClient();
  if (!ai) {
    console.log('GEMINI_API_KEY is not configured. Activating deterministic offline extractor fallback.');
    return generateOfflineReport(documentText, language);
  }

  const langConfig = LANG_CONFIG[language] || LANG_CONFIG.en;

  const systemInstruction = `You are MedEase AI, an expert, compassionate patient-education assistant.
Your mission is to read medical reports, clinical encounter notes, physical examination notes, prescriptions, and lab tests and explain them in simple, plain language for patients with no medical background.

STRICT CLINICAL GROUNDING & EXTRACTION RULES:
1. Patient Demographics vs. Medical Tests:
   - Patient demographics and document metadata (Patient Name, Date of Birth / DOB, Gender/Sex, Patient ID, Encounter Date, Provider Name, Provider License) must NEVER be classified as medical tests or lab results.
   - Demographics belong strictly in the Simple Summary / Overview.
   - DATES (e.g., 1984-11-12, 2026-08-23, 12/11/1984) must NEVER be interpreted as numerical measurements, split into numbers, or assigned invented reference ranges.

2. Tests and Results Section:
   - Contains ONLY actual laboratory tests, vital signs (Blood Pressure: 118/76 mmHg, Heart Rate: 72 bpm, Temperature: 36.7 °C / 98.1 °F, Respiratory Rate: 14 breaths/min, SpO2), and clinically relevant physical examination measurements (Capillary Refill: < 2 seconds, Radial Pulse: 2+ bilaterally, Pain: 3/10).
   - NEVER invent reference ranges. If the source document does not provide a reference range, explicitly write: "Reference range not provided in the source document." (or language equivalent).
   - Preserve complete numerical values and units exactly (e.g., "118/76 mmHg" without broken spaces, "72 bpm", "36.7 °C (98.1 °F)", "14 breaths/min", "3/10", "48 hours", "15 minutes", "2 hours", "7 to 10 business days").

3. Complete Clinical Fact Preservation:
   - Preserve all clinical presentation facts: Chief Complaint, Pain score, Duration, Trauma history (e.g. no recent trauma, falls, or fractures).
   - Preserve all Physical Examination findings (e.g. tenderness over anatomical snuffbox, range of motion preserved, no visible edema/erythema/ecchymosis, sensation intact).
   - Preserve and explain the Primary Impression / Diagnosis (e.g. "Mild acute wrist strain secondary to repetitive occupational stress", ICD-10-CM: M77.9) in clear, simple language.
   - Preserve all treatment recommendations and doctor instructions (Ergonomic adjustments, Scheduled rest intervals, Cold compress: 15 minutes on / 2 hours off, Follow-up: if symptoms fail to resolve within 7 to 10 business days).

4. Language & Tone:
   - Target Language: ${langConfig.name}.
   - ${langConfig.instruction}
   - When Marathi or Hindi is selected, the ENTIRE explanation (Summary, Medical Terms, Tests & Results, Examination, Diagnosis, Instructions, Important Points, and Doctor Questions) must be generated in ${langConfig.name}.
   - Explain medical terms and diagnoses simply (e.g., for wrist strain in Marathi: सतत टायपिंग किंवा कामाच्या ताणामुळे मनगटाला आलेला हलका ताण/मुरगळणे).

5. Output Structure:
You MUST format your output with the following exact markdown section headers:

## Simple Summary
[A friendly, comprehensive 2-3 paragraph overview of the patient's report, summarizing demographics, chief complaint, primary diagnosis/impression, and overall findings]

## Medical Terms Explained
[A bulleted list explaining key medical terms and anatomical findings found in the document into plain language, e.g. * **Term**: Simple meaning]

## Tests and Results
[A structured breakdown of EVERY vital sign and laboratory test found in the report:
* Test / Vital sign name
* Patient's result & unit
* Reference range (if in source document; otherwise state "Reference range not provided in the source document.")
* Status (Normal / Above normal / Below normal / As per report)
* Plain-language explanation of what this test represents]

## Medicines, Dosage and Frequency
[Detailed explanation of all prescribed medications, or clear confirmation if no medications were prescribed]

## Doctor's Instructions
[All treatment plans, physical therapy/rest recommendations, cold compress instructions, ergonomic advice, and follow-up timeline]

## Important Points
[5-6 essential takeaways for the patient regarding recovery, safety, and follow-up care]

## Questions to Ask Your Doctor
[5-6 tailored, smart questions the patient can ask their physician during their next consultation]

---
**Medical Disclaimer**: MedEase AI provides educational explanations of information in user-provided documents. It does not diagnose medical conditions, prescribe medicines, or replace a qualified healthcare professional. Always consult your doctor or pharmacist.`;

  try {
    let response;
    try {
      response = await ai.models.generateContent({
        model: PRIMARY_GEMINI_MODEL,
        contents: [
          {
            text: `Here is the extracted medical document text. Please analyze and explain it thoroughly according to the instructions:\n\n---\n${documentText}\n---`,
          },
        ],
        config: {
          systemInstruction,
          temperature: 0.2,
        },
      });
    } catch (primaryErr: any) {
      const errStr = (primaryErr?.message || '').toLowerCase();
      const status = primaryErr?.status || primaryErr?.statusCode;
      if (status === 503 || errStr.includes('503') || errStr.includes('unavailable') || errStr.includes('high demand')) {
        console.warn(`Primary model ${PRIMARY_GEMINI_MODEL} is experiencing high demand (503). Retrying once with ${FALLBACK_GEMINI_MODEL}.`);
        response = await ai.models.generateContent({
          model: FALLBACK_GEMINI_MODEL,
          contents: [
            {
              text: `Here is the extracted medical document text. Please analyze and explain it thoroughly according to the instructions:\n\n---\n${documentText}\n---`,
            },
          ],
          config: {
            systemInstruction,
            temperature: 0.2,
          },
        });
      } else {
        throw primaryErr;
      }
    }

    let text = response.text;
    if (!text) {
      throw new Error('Gemini did not return any explanation.');
    }

    // Step 12: Source-fact validation check
    const missingFacts = checkMissingSourceFacts(documentText, text);
    if (missingFacts.length > 2) {
      console.log(`Source fact validation detected possible missing values: ${missingFacts.join(', ')}. Executing single corrective pass.`);
      try {
        const correctiveResponse = await ai.models.generateContent({
          model: PRIMARY_GEMINI_MODEL,
          contents: [
            {
              text: `Here is the medical document:\n---\n${documentText}\n---\n\nInitial draft was missing or omitted these specific values/measurements from the source document: ${missingFacts.join(', ')}.\nPlease provide a complete final explanation ensuring ALL of these numerical values, units, reference ranges, medicines, and doctor instructions from the source are explicitly preserved and thoroughly explained in ${langConfig.name}:`,
            },
          ],
          config: {
            systemInstruction,
            temperature: 0.2,
          },
        });
        if (correctiveResponse.text) {
          text = correctiveResponse.text;
        }
      } catch (retryErr) {
        console.warn('Corrective pass skipped due to API response, returning initial high-quality response.', retryErr);
      }
    }

    return text;
  } catch (error: any) {
    console.warn('Gemini request failed. Activating deterministic offline fallback:', error?.message || error);
    return generateOfflineReport(documentText, language);
  }
}

async function answerChatQuestion(documentText: string, question: string, language: string = 'en'): Promise<string> {
  const ai = getGeminiClient();
  if (!ai) {
    return answerOfflineChat(documentText, question, language);
  }

  const langConfig = LANG_CONFIG[language] || LANG_CONFIG.en;

  const prompt = `You are MedEase AI, an educational medical document assistant.
Answer the user's question directly, clearly, concisely, and helpfully, strictly grounded in the medical document provided below.
Target Language: ${langConfig.name}. Respond entirely in ${langConfig.name}.
State the exact requested values, numbers, and units directly (for example, if asked about blood pressure and heart rate, state the exact Blood Pressure and Heart Rate with their units).
Do not output unrelated entire document dumps. Provide a direct, helpful answer to the user's specific question.
If the information cannot be found in the document, politely state that it was not found in the uploaded document and recommend asking their healthcare professional.
Always include a brief polite reminder to verify with their treating physician or healthcare provider.

Document Text:
"""
${documentText}
"""

User Question: "${question}"`;

  try {
    let response;
    try {
      response = await ai.models.generateContent({
        model: PRIMARY_GEMINI_MODEL,
        contents: [{ text: prompt }],
        config: {
          temperature: 0.2,
        },
      });
    } catch (primaryErr: any) {
      const errStr = (primaryErr?.message || '').toLowerCase();
      const status = primaryErr?.status || primaryErr?.statusCode;
      if (status === 503 || errStr.includes('503') || errStr.includes('unavailable') || errStr.includes('high demand')) {
        console.warn(`Chat model ${PRIMARY_GEMINI_MODEL} is experiencing high demand (503). Retrying once with ${FALLBACK_GEMINI_MODEL}.`);
        response = await ai.models.generateContent({
          model: FALLBACK_GEMINI_MODEL,
          contents: [{ text: prompt }],
          config: {
            temperature: 0.2,
          },
        });
      } else {
        throw primaryErr;
      }
    }

    return response.text || 'Unable to generate an answer at this time.';
  } catch (error: any) {
    console.warn('Gemini chat request failed. Activating offline document search fallback:', error?.message || error);
    return answerOfflineChat(documentText, question, language);
  }
}

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '20mb' }));
  app.use(express.urlencoded({ extended: true, limit: '20mb' }));

  // API Health Endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'MedEase AI' });
  });

  // API Explain Endpoint (Supports File Upload and Raw Text)
  app.post('/api/explain', upload.single('file'), async (req: express.Request, res: express.Response) => {
    try {
      const language = (req.body.language || 'en').toString().toLowerCase();
      let extractedText = '';

      if (req.file) {
        const mime = req.file.mimetype.toLowerCase();
        const filename = req.file.originalname.toLowerCase();

        if (mime === 'application/pdf' || filename.endsWith('.pdf')) {
          extractedText = await extractTextFromPDF(req.file.buffer);
          if (!extractedText || extractedText.length < 5) {
            // PDF might be an image-only scanned document; try OCR
            console.log('PDF text is empty, attempting OCR on buffer...');
            try {
              extractedText = await extractTextFromImage(req.file.buffer);
            } catch {
              // ignore
            }
          }
        } else if (
          mime.startsWith('image/') ||
          filename.match(/\.(jpg|jpeg|png|webp)$/i)
        ) {
          extractedText = await extractTextFromImage(req.file.buffer);
        } else {
          return res.status(400).json({
            ok: false,
            error: 'Unsupported file format. Please upload a PDF, JPG, JPEG, or PNG image.',
          });
        }

        if (!extractedText || extractedText.trim().length < 8) {
          return res.status(400).json({
            ok: false,
            error:
              'The image does not contain enough readable text. Please upload a clearer image or paste the report text.',
          });
        }
      } else if (req.body.text && typeof req.body.text === 'string' && req.body.text.trim()) {
        extractedText = req.body.text.trim();
      } else {
        return res.status(400).json({
          ok: false,
          error: 'Please provide either a document file (PDF/Image) or paste medical report text.',
        });
      }

      console.log(`Processing medical document (${extractedText.length} chars) in language: ${language}`);
      const report = await generateMedicalExplanation(extractedText, language);

      return res.json({
        ok: true,
        report,
        document_text: extractedText,
        language,
      });
    } catch (error: any) {
      console.error('Error in /api/explain:', error);
      return res.status(500).json({
        ok: false,
        error: error.message || 'An error occurred while analyzing the document.',
      });
    }
  });

  // API Chat Endpoint
  app.post('/api/chat', async (req: express.Request, res: express.Response) => {
    try {
      const docText = req.body.document || req.body.document_text || req.body.text;
      const question = req.body.question || req.body.message || req.body.query;
      const language = req.body.language || 'en';

      if (!docText || !question) {
        return res.status(400).json({
          ok: false,
          error: 'Both document text and question are required.',
        });
      }

      const answer = await answerChatQuestion(docText, question, language);
      return res.json({
        ok: true,
        answer,
      });
    } catch (error: any) {
      console.error('Error in /api/chat:', error);
      return res.status(500).json({
        ok: false,
        error: error.message || 'An error occurred while answering your question.',
      });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MedEase AI Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
});
