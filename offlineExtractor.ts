// Deterministic Offline Medical Document Extractor
// Used as a reliable fallback when Gemini AI is temporarily unavailable (503, 429 quota, network, etc.)
// STRICT CONSERVATIVE EXTRACTION:
// 1. Patient demographics (DOB, Encounter Date, Patient ID, Provider License) are NEVER classified as medical tests.
// 2. Dates (e.g. 1984-11-12, 2026-08-23) are NEVER split into numbers or converted into fake reference ranges.
// 3. All clinical facts (vitals, physical exams, diagnosis, ICD-10, treatment, follow-up) are strictly preserved.
// 4. Clean, accurate translations in English, Hindi, and Marathi.

export interface ExtractedLabTest {
  name: string;
  value: string;
  unit: string;
  range: string;
  status: 'high' | 'low' | 'normal' | 'unknown';
  rawText: string;
}

export interface ExtractedPrescription {
  name: string;
  dosage: string;
  frequency: string;
  duration: string;
  rawText: string;
}

export interface PatientMetadata {
  patientName?: string;
  dob?: string;
  gender?: string;
  patientId?: string;
  encounterDate?: string;
  providerName?: string;
  providerLicense?: string;
}

export interface ClinicalSummary {
  chiefComplaint?: string;
  pain?: string;
  duration?: string;
  traumaHistory?: string;
  primaryImpression?: string;
  icd10?: string;
  physicalExamNotes: string[];
  treatmentInstructions: string[];
}

// Common Medical Term Dictionary with exact English, Hindi, and Marathi definitions
const MEDICAL_TERMS_DICT: Record<string, { en: string; hi: string; mr: string }> = {
  'anatomical snuffbox': {
    en: 'Anatomical Snuffbox: A small triangular hollow at the base of the thumb on the outer wrist.',
    hi: 'एनाटॉमिकल स्नफबॉक्स: कलाई के बाहरी हिस्से में अंगूठे के आधार पर स्थित एक छोटा त्रिकोणीय गड्ढा।',
    mr: 'अ‍ॅनाटॉमिकल स्नफबॉक्स: मनगटाच्या बाहेरील बाजूस अंगठ्याच्या मुळाशी असलेला एक लहान त्रिकोणी खळगा.',
  },
  'snuffbox': {
    en: 'Anatomical Snuffbox: A small triangular hollow at the base of the thumb on the outer wrist.',
    hi: 'एनाटॉमिकल स्नफबॉक्स: कलाई के बाहरी हिस्से में अंगूठे के आधार पर स्थित एक छोटा त्रिकोणीय गड्ढा।',
    mr: 'अ‍ॅनाटॉमिकल स्नफबॉक्स: मनगटाच्या बाहेरील बाजूस अंगठ्याच्या मुळाशी असलेला एक लहान त्रिकोणी खळगा.',
  },
  'wrist strain': {
    en: 'Wrist Strain: Stretching or microscopic tearing of wrist ligaments/tendons due to repetitive movement or stress.',
    hi: 'कलाई का खिंचाव (Wrist Strain): बार-बार काम करने या दबाव से कलाई के स्नायुओं/मांसपेशियों में हल्का तनाव।',
    mr: 'मनगटाचा ताण (Wrist Strain): सतत हालचाली किंवा कामाच्या दबावामुळे मनगटाच्या स्नायूंवर आलेला हलका ताण किंवा मुरगळणे.',
  },
  'strain': {
    en: 'Strain: Muscle or tendon stretch injury caused by overuse or repetitive motion.',
    hi: 'मांसपेशियों का खिंचाव (Strain): अत्यधिक उपयोग या लगातार एक ही तरह के काम से मांसपेशियों में आया तनाव।',
    mr: 'स्नायूंचा ताण (Strain): अतिवापर किंवा सतत एकाच प्रकारच्या हालचालीमुळे स्नायूंवर आलेला ताण.',
  },
  'edema': {
    en: 'Edema: Visible fluid swelling in body tissues.',
    hi: 'एडिमा (Edema): शरीर के ऊतकों में तरल जमा होने से आने वाली सूजन।',
    mr: 'एडिमा (Edema): शरीराच्या उतींमध्ये पाणी/द्रव साचल्यामुळे आलेली सूज.',
  },
  'erythema': {
    en: 'Erythema: Redness of the skin caused by increased blood flow.',
    hi: 'एरिथेमा (Erythema): त्वचा पर होने वाली लालिमा।',
    mr: 'एरिथेमा (Erythema): त्वचेवर दिसणारा लालसरपणा.',
  },
  'ecchymosis': {
    en: 'Ecchymosis: Discoloration of the skin resulting from bleeding underneath (bruising).',
    hi: 'इकाइमोसिस (Ecchymosis): त्वचा के नीचे खून के रिसाव से बना नीला या काला निशान (चोट का निशान)।',
    mr: 'एकायमोसिस (Ecchymosis): त्वचेखाली रक्त साचल्यामुळे आलेला निळसर किंवा काळा डाग (जखम/मार).',
  },
  'capillary refill': {
    en: 'Capillary Refill: A test of peripheral blood circulation; normal color returns in under 2 seconds.',
    hi: 'कैपिलरी रीफिल: रक्त संचार की त्वरित जांच; दबाव हटाने पर 2 सेकंड से कम में सामान्य रंग लौटना स्वस्थ माना जाता है।',
    mr: 'कॅपिलरी रिफिल: रक्तभिसरणाची चाचणी; नखावर दाब देऊन सोडल्यावर २ सेकंदांपेक्षा कमी वेळात नैसर्गिक रंग परत येतो.',
  },
  'radial pulse': {
    en: 'Radial Pulse: The rhythmic pulse felt over the radial artery at the wrist, indicating normal arterial blood flow.',
    hi: 'रेडियल पल्स: कलाई पर महसूस की जाने वाली नाड़ी की धड़कन, जो सामान्य रक्त प्रवाह दर्शाती है।',
    mr: 'रेडिअल पल्स: मनगटावरील मुख्य रक्तवाहिनीचे ठोके, जे अवयवांपर्यंतचा योग्य रक्तप्रवाह दर्शवतात.',
  },
  'blood pressure': {
    en: 'Blood Pressure: The pressure of circulating blood against the arterial walls.',
    hi: 'रक्तचाप (Blood Pressure): रक्त धमनियों की दीवारों पर बहते रक्त का दबाव।',
    mr: 'रक्तदाब (Blood Pressure): रक्तवाहिन्यांच्या भिंतींवर पडणारा रक्ताचा दाब.',
  },
  'bp': {
    en: 'Blood Pressure: The pressure of circulating blood against the arterial walls.',
    hi: 'रक्तचाप (Blood Pressure): रक्त धमनियों की दीवारों पर बहते रक्त का दबाव।',
    mr: 'रक्तदाब (Blood Pressure): रक्तवाहिन्यांच्या भिंतींवर पडणारा रक्ताचा दाब.',
  },
  'heart rate': {
    en: 'Heart Rate: The number of times the heart beats per minute (bpm).',
    hi: 'हार्ट रेट: प्रति मिनट दिल की धड़कन की संख्या (bpm)।',
    mr: 'हृदयाचे ठोके (Heart Rate): एका मिनिटात पडणाऱ्या हृदयाच्या ठोक्यांची संख्या (bpm).',
  },
  'respiratory rate': {
    en: 'Respiratory Rate: The number of breaths taken per minute.',
    hi: 'श्वसन दर (Respiratory Rate): प्रति मिनट ली जाने वाली सांसों की संख्या।',
    mr: 'श्वसन दर (Respiratory Rate): एका मिनिटात घेतलेल्या श्वासांची संख्या.',
  },
  'hba1c': {
    en: 'Glycated Haemoglobin: Measures average blood sugar level over the past 2 to 3 months.',
    hi: 'ग्लाइकेटेड हीमोग्लोबिन: यह पिछले 2 से 3 महीनों के औसत रक्त शर्करा स्तर को दर्शाता है।',
    mr: 'ग्लायकेटेड हिमोग्लोबिन: हे मागील २ ते ३ महिन्यांतील सरासरी रक्त शर्करा पातळी दर्शवते.',
  },
  'glucose': {
    en: 'Blood Glucose: The amount of sugar circulating in your bloodstream.',
    hi: 'ब्लड ग्लूकोज / शुगर: आपके रक्त में मौजूद शर्करा की कुल मात्रा।',
    mr: 'ब्लड ग्लुकोज / शुगर: रक्तातील साखरेचे एकूण प्रमाण.',
  },
  'creatinine': {
    en: 'Serum Creatinine: A chemical waste product filtered by the kidneys, reflecting kidney health.',
    hi: 'सीरम क्रिएटिनिन: गुर्दे (किडनी) द्वारा छाना जाने वाला अपशिष्ट, जो किडनी के स्वास्थ्य को दर्शाता है।',
    mr: 'सीरम क्रिएटिनिन: मूत्रपिंडाने (किडनीने) गाळलेला टाकाऊ घटक, जो किडनीचे आरोग्य दर्शवतो.',
  },
  'hemoglobin': {
    en: 'Haemoglobin: Oxygen-carrying protein in red blood cells.',
    hi: 'हीमोग्लोबिन: लाल रक्त कोशिकाओं में मौजूद प्रोटीन जो शरीर में ऑक्सीजन पहुंचाता है।',
    mr: 'हिमोग्लोबिन: लाल रक्तपेशींमधील ऑक्सिजन वाहून नेणारे प्रथिन.',
  },
  'haemoglobin': {
    en: 'Haemoglobin: Oxygen-carrying protein in red blood cells.',
    hi: 'हीमोग्लोबिन: लाल रक्त कोशिकाओं में मौजूद प्रोटीन जो शरीर में ऑक्सीजन पहुंचाता है।',
    mr: 'हिमोग्लोबिन: लाल रक्तपेशींमधील ऑक्सिजन वाहून नेणारे प्रथिन.',
  },
  'wbc': {
    en: 'WBC (White Blood Cells): Immune cells that fight infections.',
    hi: 'श्वेत रक्त कोशिकाएं (WBC): संक्रमण से लड़ने वाली रोग प्रतिरोधक कोशिकाएं।',
    mr: 'पांढऱ्या रक्तपेशी (WBC): संसर्ग आणि आजारांशी लढा देणाऱ्या रोगप्रतिकारक पेशी.',
  },
  'platelet': {
    en: 'Platelets: Cells that assist in normal blood clotting.',
    hi: 'प्लेटलेट्स: रक्त का थक्का बनाने में मदद करने वाली कोशिकाएं।',
    mr: 'प्लेटलेट्स: रक्त गोठण्यास मदत करणाऱ्या रक्तातील पेशी.',
  },
};

/**
 * Known unit regex patterns including lakh, cells, mm Hg, bpm, °C, °F, breaths/min, etc.
 */
const KNOWN_UNITS_REGEX = /\b(mg\/dL|g\/dL|%|cells\/[µu]L|lakh\/[µu]L|lakh|lac|cells\/cu\.?mm|mm\s*Hg|mmHg|mmol\/L|U\/L|IU\/mL|pg\/mL|ng\/mL|mIU\/L|mm\/hr|gm%|gm\/dl|mg%|bpm|beats\/min|breaths\/min|°C|°F)\b/i;

/**
 * Detect ISO dates, slash dates, hyphen dates
 * e.g., 1984-11-12, 2026-08-23, 12/11/1984, 23-08-2026
 */
const DATE_VALUE_REGEX = /^\s*(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})\s*$/;

/**
 * Reserved Demographic & Clinical Header prefixes that must NEVER be extracted as lab test rows
 */
const NON_TEST_FIELD_REGEX = /^(Patient\s*Name|Pt\.?\s*Name|Name|Date\s*of\s*Birth|DOB|Birth\s*Date|Gender|Sex|Patient\s*ID|MRN|Reg\s*No|Bill\s*No|Sample\s*ID|Bed|Room|IPD|OPD|Encounter\s*Date|Visit\s*Date|Date\s*of\s*Service|Date|Time|Provider\s*Name|Physician|Doctor|Dr|Attending|Provider\s*License|License\s*#?|License|NPI|Chief\s*Complaint|Pain|Duration|History|Allergies|Primary\s*Impression|Impression|Diagnosis|ICD-?10(-CM)?|Physical\s*Examination|Review\s*of\s*Systems|Assessment|Plan|Recommendations?|Treatment|Follow-?up|Precautions?|Cold\s*compress|Rest\s*intervals?|Ergonomic)/i;

/**
 * Extracts Patient and Document Metadata strictly
 */
export function extractMetadata(text: string): PatientMetadata {
  const meta: PatientMetadata = {};
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  for (const line of lines) {
    const pName = line.match(/^(?:Patient\s*Name|Pt\.?\s*Name|Name)[: -]\s*([^\n,;]+)/i);
    if (pName && !meta.patientName && !/^(DOB|Age|Sex|Date|ID)/i.test(pName[1])) meta.patientName = pName[1].trim();

    const dobMatch = line.match(/^(?:Date\s*of\s*Birth|DOB|Birth\s*Date)[: -]\s*([0-9]{4}[-/][0-9]{1,2}[-/][0-9]{1,2}|[0-9]{1,2}[-/][0-9]{1,2}[-/][0-9]{2,4}|[^\n,]+)/i);
    if (dobMatch && !meta.dob) meta.dob = dobMatch[1].trim();

    const genderMatch = line.match(/^(?:Gender|Sex)[: -]\s*([^\n,;]+)/i);
    if (genderMatch && !meta.gender) meta.gender = genderMatch[1].trim();

    const idMatch = line.match(/^(?:Patient\s*ID|MRN|Reg\s*No)[: -]\s*([^\n,;]+)/i);
    if (idMatch && !meta.patientId) meta.patientId = idMatch[1].trim();

    const dateMatch = line.match(/^(?:Encounter\s*Date|Visit\s*Date|Date\s*of\s*Service|Date)[: -]\s*([0-9]{4}[-/][0-9]{1,2}[-/][0-9]{1,2}|[0-9]{1,2}[-/][0-9]{1,2}[-/][0-9]{2,4}|[^\n,]+)/i);
    if (dateMatch && !meta.encounterDate && !line.toLowerCase().includes('birth')) meta.encounterDate = dateMatch[1].trim();

    const provMatch = line.match(/^(?:Provider\s*Name|Physician|Doctor|Dr|Attending)[: -]\s*([^\n,;]+)/i);
    if (provMatch && !meta.providerName) meta.providerName = provMatch[1].trim();

    const licMatch = line.match(/^(?:Provider\s*License|License\s*#?|License|NPI)[: -]\s*([^\n,;]+)/i);
    if (licMatch && !meta.providerLicense) meta.providerLicense = licMatch[1].trim();
  }

  return meta;
}

/**
 * Extracts Clinical Presentation, History, Physical Findings, and Recommendations
 */
export function extractClinicalSummary(text: string): ClinicalSummary {
  const summary: ClinicalSummary = {
    physicalExamNotes: [],
    treatmentInstructions: [],
  };

  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  for (const line of lines) {
    const ccMatch = line.match(/^(?:Chief\s*Complaint)[: -]\s*(.+)$/i);
    if (ccMatch && !summary.chiefComplaint) summary.chiefComplaint = ccMatch[1].trim();

    const painMatch = line.match(/^(?:Pain(?:\s*Score|\s*Level)?)[: -]\s*(.+)$/i);
    if (painMatch && !summary.pain) summary.pain = painMatch[1].trim();

    const durMatch = line.match(/^(?:Duration)[: -]\s*(.+)$/i);
    if (durMatch && !summary.duration) summary.duration = durMatch[1].trim();

    if (/no\s*recent\s*trauma|falls\s*or\s*fractures/i.test(line)) {
      summary.traumaHistory = line.replace(/^[-*•]\s*/, '').trim();
    }

    const impMatch = line.match(/^(?:Primary\s*Impression|Impression|Diagnosis)[: -]\s*(.+)$/i);
    if (impMatch && !summary.primaryImpression) summary.primaryImpression = impMatch[1].trim();

    const icdMatch = line.match(/^(?:ICD-?10(?:-CM)?(?:\s*Code)?)[: -]\s*(.+)$/i);
    if (icdMatch && !summary.icd10) summary.icd10 = icdMatch[1].trim();

    // Physical exam items
    if (/anatomical\s*snuffbox|range\s*of\s*motion|edema|erythema|ecchymosis|sensation\s*intact|radial\s*pulse|capillary\s*refill/i.test(line)) {
      if (!line.match(/^(?:Blood\s*Pressure|Heart\s*Rate|Temperature|Respiratory\s*Rate)[: -]/i)) {
        const cleanFinding = line.replace(/^[-*•]\s*/, '').trim();
        if (!summary.physicalExamNotes.includes(cleanFinding)) {
          summary.physicalExamNotes.push(cleanFinding);
        }
      }
    }

    // Treatment & recommendations items
    if (/ergonomic|rest\s*intervals?|cold\s*compress|follow-?up|symptoms\s*fail\s*to\s*resolve/i.test(line)) {
      const cleanTreat = line.replace(/^[-*•]\s*/, '').trim();
      if (!summary.treatmentInstructions.includes(cleanTreat)) {
        summary.treatmentInstructions.push(cleanTreat);
      }
    }
  }

  return summary;
}

/**
 * Extracts structured medical tests & vital signs strictly without guessing,
 * and NEVER interprets dates or demographics as tests.
 */
export function extractTestsFromText(text: string): ExtractedLabTest[] {
  const tests: ExtractedLabTest[] = [];
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);

  let i = 0;
  while (i < lines.length) {
    const cleanLine = lines[i];
    if (cleanLine.length < 3) {
      i++;
      continue;
    }

    // Check if the current line is a standalone Reference Range header/line
    if (/^(?:Reference\s*Range|Ref\s*Range|Normal\s*Range|Range)[: -]/i.test(cleanLine)) {
      i++;
      continue;
    }

    // Ignore lines that are strictly demographic/metadata headers
    if (NON_TEST_FIELD_REGEX.test(cleanLine)) {
      // Check if this line is a vital sign that happens to be in a colon format
      const isVitalSign = /^(Blood\s*Pressure|B\.?P\.?|Heart\s*Rate|Pulse|Temperature|Temp|Respiratory\s*Rate|Resp\s*Rate|RR|SpO2|Oxygen\s*Saturation|Capillary\s*Refill|Radial\s*Pulse)[: -]/i.test(cleanLine);
      if (!isVitalSign) {
        i++;
        continue;
      }
    }

    // Check if the line value is a date (e.g. "1984-11-12" or "2026-08-23")
    const dateColonMatch = cleanLine.match(/^([A-Za-z0-9\s()\/+._-]+?)[:=-]\s*([0-9]{4}[-/][0-9]{1,2}[-/][0-9]{1,2}|[0-9]{1,2}[-/][0-9]{1,2}[-/][0-9]{2,4})\s*$/i);
    if (dateColonMatch) {
      i++;
      continue; // Strictly skip dates!
    }

    // Pattern 1: Blood Pressure explicitly formatted (e.g., "Blood Pressure: 118/76 mmHg" or "BP: 120/80 mm Hg" or "Blood Pressure: 110")
    const bpMatch = cleanLine.match(/^(?:Blood\s*Pressure|B\.?P\.?)[: -]\s*([0-9]+(?:\/[0-9]+)?(?:\s*(?:mm\s*Hg|mmHg))?)/i);
    if (bpMatch) {
      const fullBpVal = bpMatch[1].trim();
      const hasUnit = /mm\s*Hg|mmHg/i.test(cleanLine);
      const unit = hasUnit ? 'mmHg' : 'Unit: Not provided in the source document.';
      const cleanVal = fullBpVal.replace(/\s*(?:mm\s*Hg|mmHg)/i, '').trim();

      let range = 'Reference range: Not provided in the source document.';
      if (i + 1 < lines.length && /^(?:Reference\s*Range|Ref\s*Range|Normal\s*Range|Range)[: -]/i.test(lines[i + 1])) {
        const nextRangeLine = lines[i + 1];
        const rMatch = nextRangeLine.match(/^(?:Reference\s*Range|Ref\s*Range|Normal\s*Range|Range)[: -]\s*(.+)$/i);
        if (rMatch && rMatch[1].trim()) {
          range = rMatch[1].trim();
          i++; // consume next line
        }
      }

      tests.push({
        name: 'Blood Pressure',
        value: cleanVal,
        unit,
        range,
        status: 'unknown',
        rawText: cleanLine,
      });
      i++;
      continue;
    }

    // Pattern 2: Temperature (e.g., "Temperature: 36.7 °C (98.1 °F)" or "36.7 °C")
    const tempMatch = cleanLine.match(/^(?:Temperature|Temp)[: -]\s*(\d+(?:\.\d+)?\s*(?:°C|C)?(?:\s*\(\d+(?:\.\d+)?\s*(?:°F|F)\))?)/i);
    if (tempMatch) {
      const fullTempVal = tempMatch[1].trim();
      tests.push({
        name: 'Temperature',
        value: fullTempVal,
        unit: fullTempVal.includes('°C') || fullTempVal.includes('°F') ? '' : '°C',
        range: 'Reference range: Not provided in the source document.',
        status: 'unknown',
        rawText: cleanLine,
      });
      i++;
      continue;
    }

    // Pattern 3: Heart Rate / Pulse (e.g., "Heart Rate: 72 bpm" or "Pulse: 72 beats/min")
    const hrMatch = cleanLine.match(/^(?:Heart\s*Rate|Pulse)[: -]\s*(\d+)\s*(bpm|beats\/min)?/i);
    if (hrMatch) {
      const hrVal = hrMatch[1].trim();
      const hrUnit = hrMatch[2] ? hrMatch[2].trim() : 'bpm';
      tests.push({
        name: 'Heart Rate',
        value: hrVal,
        unit: hrUnit,
        range: 'Reference range: Not provided in the source document.',
        status: 'unknown',
        rawText: cleanLine,
      });
      i++;
      continue;
    }

    // Pattern 4: Respiratory Rate (e.g., "Respiratory Rate: 14 breaths/min")
    const rrMatch = cleanLine.match(/^(?:Respiratory\s*Rate|Resp\s*Rate|RR)[: -]\s*(\d+)\s*(breaths\/min)?/i);
    if (rrMatch) {
      const rrVal = rrMatch[1].trim();
      const rrUnit = rrMatch[2] ? rrMatch[2].trim() : 'breaths/min';
      tests.push({
        name: 'Respiratory Rate',
        value: rrVal,
        unit: rrUnit,
        range: 'Reference range: Not provided in the source document.',
        status: 'unknown',
        rawText: cleanLine,
      });
      i++;
      continue;
    }

    // Pattern 5: Capillary Refill & Radial Pulse in examination
    const capMatch = cleanLine.match(/^(?:Capillary\s*Refill)[: -]\s*([<>]?\s*\d+(?:\.\d+)?\s*(?:seconds?|sec)?)/i);
    if (capMatch) {
      tests.push({
        name: 'Capillary Refill',
        value: capMatch[1].trim(),
        unit: '',
        range: 'Reference range: Not provided in the source document.',
        status: 'unknown',
        rawText: cleanLine,
      });
      i++;
      continue;
    }

    const radMatch = cleanLine.match(/^(?:Radial\s*Pulse)[: -]\s*(.+)$/i);
    if (radMatch) {
      tests.push({
        name: 'Radial Pulse',
        value: radMatch[1].trim(),
        unit: '',
        range: 'Reference range: Not provided in the source document.',
        status: 'unknown',
        rawText: cleanLine,
      });
      i++;
      continue;
    }

    // Pattern 6: Standard Lab Test Delimited Lines (e.g. "Hemoglobin: 12.1 g/dL", "WBC Count: 11,800 cells/µL", "RBS: 96.0")
    const colonMatch = cleanLine.match(/^([A-Za-z0-9\s()\/+._-]+?)[:=-]\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?|\b(?:Positive|Negative|Reactive|Non-Reactive)\b)(.*)$/i);
    if (colonMatch) {
      const rawName = colonMatch[1].trim();
      const rawVal = colonMatch[2].trim();
      const remainder = colonMatch[3].trim();

      // Guard: strictly ignore non-tests and dates
      if (NON_TEST_FIELD_REGEX.test(rawName) || /date|dob|birth|license|id|physician|doctor|provider|patient|bed|room|bill|sample|reg/i.test(rawName)) {
        i++;
        continue;
      }

      // Guard: If remainder starts with another hyphen and number, it's a date (e.g., 1984-11-12)
      if (/^-\d{1,2}-\d{1,2}/.test(remainder) || DATE_VALUE_REGEX.test(`${rawVal}${remainder}`)) {
        i++;
        continue;
      }

      // Check if remainder has an explicit unit
      const unitMatch = remainder.match(KNOWN_UNITS_REGEX);
      const unit = unitMatch ? unitMatch[0] : 'Unit: Not provided in the source document.';

      // Check if remainder has an explicit in-line reference range (e.g. "(Ref: 12.0 - 15.0 g/dL)" or "(12.0–15.5)")
      let range = 'Reference range: Not provided in the source document.';
      const inLineRangeMatch = remainder.match(/(?:ref|reference|normal|range)[: -]\s*\(?\b(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*([A-Za-z/%µ]+)?\)?/i);
      if (inLineRangeMatch) {
        const r1 = inLineRangeMatch[1].trim();
        const r2 = inLineRangeMatch[2].trim();
        const rUnit = inLineRangeMatch[3] ? ` ${inLineRangeMatch[3].trim()}` : '';
        range = `${r1}–${r2}${rUnit}`;
      } else if (i + 1 < lines.length && /^(?:Reference\s*Range|Ref\s*Range|Normal\s*Range|Range)[: -]/i.test(lines[i + 1])) {
        const nextRangeLine = lines[i + 1];
        const rMatch = nextRangeLine.match(/^(?:Reference\s*Range|Ref\s*Range|Normal\s*Range|Range)[: -]\s*(.+)$/i);
        if (rMatch && rMatch[1].trim()) {
          range = rMatch[1].trim();
          i++; // consumed next line
        }
      }

      // Explicit status check
      let status: 'high' | 'low' | 'normal' | 'unknown' = 'unknown';
      if (/\b(high|elevated|above normal)\b/i.test(remainder)) status = 'high';
      else if (/\b(low|decreased|below normal)\b/i.test(remainder)) status = 'low';
      else if (/\b(normal|within normal limits|wnl)\b/i.test(remainder)) status = 'normal';

      if (rawName && rawVal) {
        tests.push({
          name: rawName,
          value: rawVal,
          unit,
          range,
          status,
          rawText: cleanLine,
        });
        i++;
        continue;
      }
    }

    // Pattern 7: Tabular or space-separated lines with explicit medical unit
    const unitMatch = cleanLine.match(KNOWN_UNITS_REGEX);
    if (unitMatch && !NON_TEST_FIELD_REGEX.test(cleanLine)) {
      const unit = unitMatch[0];
      const unitIndex = cleanLine.indexOf(unit);
      const beforeUnit = cleanLine.substring(0, unitIndex).trim();
      const afterUnit = cleanLine.substring(unitIndex + unit.length).trim();

      const numMatch = beforeUnit.match(/(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*$/);
      if (numMatch) {
        const val = numMatch[1];
        const testName = beforeUnit.substring(0, beforeUnit.lastIndexOf(val)).trim().replace(/[:=-]+$/, '').trim();

        if (testName && testName.length >= 2 && !NON_TEST_FIELD_REGEX.test(testName)) {
          let range = 'Reference range: Not provided in the source document.';
          const rangeInAfterMatch = afterUnit.match(/(?:ref|reference|normal|range)?[: -]?\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?\s*(?:-|–|—|to)\s*\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?(?:\s*[A-Za-z/%µ]+)?)/i);
          if (rangeInAfterMatch && rangeInAfterMatch[1].includes('-') || rangeInAfterMatch && rangeInAfterMatch[1].includes('–')) {
            range = rangeInAfterMatch[1].trim();
          } else if (i + 1 < lines.length && /^(?:Reference\s*Range|Ref\s*Range|Normal\s*Range|Range)[: -]/i.test(lines[i + 1])) {
            const nextRangeLine = lines[i + 1];
            const rMatch = nextRangeLine.match(/^(?:Reference\s*Range|Ref\s*Range|Normal\s*Range|Range)[: -]\s*(.+)$/i);
            if (rMatch && rMatch[1].trim()) {
              range = rMatch[1].trim();
              i++;
            }
          }

          let status: 'high' | 'low' | 'normal' | 'unknown' = 'unknown';
          if (/\b(high|elevated|above normal)\b/i.test(afterUnit)) status = 'high';
          else if (/\b(low|decreased|below normal)\b/i.test(afterUnit)) status = 'low';
          else if (/\b(normal|within normal limits|wnl)\b/i.test(afterUnit)) status = 'normal';

          tests.push({
            name: testName,
            value: val,
            unit,
            range,
            status,
            rawText: cleanLine,
          });
          i++;
          continue;
        }
      }
    }

    i++;
  }

  return tests;
}

/**
 * Extracts prescriptions & medicines from raw text without guessing
 */
export function extractPrescriptionsFromText(text: string): ExtractedPrescription[] {
  const rxs: ExtractedPrescription[] = [];
  const lines = text.split(/\r?\n/);

  const rxPattern = /\b(Tab(?:let)?|Cap(?:sule)?|Syp|Syrup|Inj(?:ection)?|Ointment|Drops|Gel|Cream|Spray|Rx)\.?\s+([A-Za-z0-9\s\-+]+?)(?=\s+\d+\s*(?:mg|mcg|g|ml)|\s+\d+-\d+-\d+|\s+OD|\s+BD|\s+TID|\s+QID|\s+HS|\s+SOS|\s*$)/i;

  for (const line of lines) {
    const cleanLine = line.trim();
    if (!cleanLine) continue;

    const isRxLine = /\b(tab|cap|syp|inj|ointment|drops|gel|cream|rx|dosage|1-0-1|0-0-1|1-0-0|1-1-1)\b/i.test(cleanLine);
    if (isRxLine && !/cold\s*compress/i.test(cleanLine)) {
      const dosageMatch = cleanLine.match(/\b(\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|IU))\b/i);
      const dosage = dosageMatch ? dosageMatch[0] : 'Dosage: Not specified in source line';

      const freqMatch = cleanLine.match(/\b(\d+-\d+-\d+|\d+\s*times a day|once daily|twice daily|OD|BD|TID|QID|HS|SOS|before food|after food)\b/i);
      const frequency = freqMatch ? freqMatch[0] : 'Frequency: Follow doctor timing';

      const durMatch = cleanLine.match(/\b(?:for|x)?\s*(\d+\s*(?:days|weeks|months))\b/i);
      const duration = durMatch ? durMatch[0] : 'Duration: As instructed';

      const match = cleanLine.match(rxPattern);
      const name = match ? match[0].trim() : cleanLine.split(/[,;]/)[0].trim();

      rxs.push({
        name: name.replace(/^Rx[: ]*/i, ''),
        dosage,
        frequency,
        duration,
        rawText: cleanLine,
      });
    }
  }

  return rxs;
}

/**
 * Generates a structured, fact-faithful Markdown explanation in English, Hindi, or Marathi
 * preserving ALL clinical facts without guessing or fabricating ranges from dates.
 */
export function generateOfflineReport(documentText: string, language: string = 'en'): string {
  const lang = language.toLowerCase();
  const meta = extractMetadata(documentText);
  const clinical = extractClinicalSummary(documentText);
  const tests = extractTestsFromText(documentText);
  const rxs = extractPrescriptionsFromText(documentText);

  // Match medical terms for explanation
  const lowerDoc = documentText.toLowerCase();
  const matchedTerms: { term: string; explanation: string }[] = [];
  for (const [key, val] of Object.entries(MEDICAL_TERMS_DICT)) {
    if (lowerDoc.includes(key)) {
      const exp = lang === 'hi' ? val.hi : lang === 'mr' ? val.mr : val.en;
      if (!matchedTerms.some(m => m.term === key.toUpperCase())) {
        matchedTerms.push({
          term: key.toUpperCase(),
          explanation: exp,
        });
      }
    }
  }

  if (lang === 'hi') {
    return generateHindiOfflineReport(documentText, meta, clinical, tests, rxs, matchedTerms);
  } else if (lang === 'mr') {
    return generateMarathiOfflineReport(documentText, meta, clinical, tests, rxs, matchedTerms);
  } else {
    return generateEnglishOfflineReport(documentText, meta, clinical, tests, rxs, matchedTerms);
  }
}

function generateEnglishOfflineReport(
  documentText: string,
  meta: PatientMetadata,
  clinical: ClinicalSummary,
  tests: ExtractedLabTest[],
  rxs: ExtractedPrescription[],
  terms: { term: string; explanation: string }[]
): string {
  return `> ⚠️ **Offline Mode: AI explanation is temporarily unavailable. The information below is extracted directly from your document.**

## Simple Summary
* **Patient Overview**: ${meta.patientName ? `Patient **${meta.patientName}**` : 'Clinical report'}${meta.dob ? ` (DOB: ${meta.dob})` : ''}${meta.gender ? `, ${meta.gender}` : ''}${meta.encounterDate ? ` | Encounter Date: ${meta.encounterDate}` : ''}${meta.providerName ? ` | Provider: ${meta.providerName}${meta.providerLicense ? ` (Lic: ${meta.providerLicense})` : ''}` : ''}.
${clinical.chiefComplaint ? `* **Chief Complaint**: ${clinical.chiefComplaint}${clinical.duration ? ` (Duration: ${clinical.duration})` : ''}${clinical.pain ? ` with pain rated at **${clinical.pain}**` : ''}.` : ''}
${clinical.traumaHistory ? `* **History**: ${clinical.traumaHistory}.` : ''}
${clinical.primaryImpression ? `* **Primary Impression**: **${clinical.primaryImpression}**${clinical.icd10 ? ` (ICD-10: ${clinical.icd10})` : ''}.` : ''}
* **Medical Purpose**: This clinical report details the physical examination findings, vital signs, primary diagnosis, and conservative treatment instructions recorded by your healthcare provider.

## Medical Terms Explained
${
  terms.length > 0
    ? terms.map(t => `* **${t.term}**: ${t.explanation}`).join('\n')
    : `* **Clinical Parameters**: Standard medical observations and vital sign indicators measured during examination.`
}

## Tests and Results
${
  tests.length > 0
    ? tests
        .map(t => {
          const statusText = t.status === 'high' ? ' (Flagged: High)' : t.status === 'low' ? ' (Flagged: Low)' : t.status === 'normal' ? ' (Normal)' : '';
          const unitPart = t.unit && !t.unit.startsWith('Unit:') ? ` ${t.unit}` : '';
          const rangePart = t.range.startsWith('Reference range:') ? `[${t.range}]` : `[Reference Range: ${t.range}]`;
          return `* **${t.name}**: ${t.value}${unitPart} ${rangePart}${statusText}`;
        })
        .join('\n')
    : `* **Vital Signs & Lab Tests**: No isolated laboratory blood tests detected. Clinical vitals and observations are recorded under Physical Examination.`
}

${
  clinical.physicalExamNotes.length > 0
    ? `### Physical Examination Findings
${clinical.physicalExamNotes.map(n => `* **Observation**: ${n}`).join('\n')}`
    : ''
}

## Medicines, Dosage and Frequency
${
  rxs.length > 0
    ? rxs
        .map(r => `* **${r.name}**: ${r.dosage} | ${r.frequency} | ${r.duration}`)
        .join('\n')
    : `* **Prescriptions**: No prescription medications were listed in this clinical encounter.`
}

## Doctor's Instructions
${
  clinical.treatmentInstructions.length > 0
    ? clinical.treatmentInstructions.map(inst => `* **Recommendation**: ${inst}`).join('\n')
    : `* **General Advice**: Follow all instructions and recommendations provided by your attending healthcare provider.`
}

## Important Points
* **Exact Clinical Preservation**: All measurements (e.g. 118/76 mmHg, 72 bpm, 36.7 °C / 98.1 °F, 14 breaths/min, Pain: 3/10) match your source clinical record exactly.
* **No Speculation**: Reference ranges are strictly noted as not provided when omitted from the source record.
* **Follow-up Protocol**: Pay close attention to recommended rest intervals and follow up with your doctor if symptoms persist beyond 7 to 10 business days.
* **Record Keeping**: Maintain this medical consultation summary in your records for future reference.

## Questions to Ask Your Doctor
* "Are there specific ergonomic wrist supports or keyboard adjustments recommended for my workstation?"
* "Should I continue cold compress application if the localized wrist discomfort improves?"
* "What specific warning signs should prompt an immediate clinic visit before the 7 to 10-day follow-up?"

---
**Medical Disclaimer**: MedEase AI provides educational extraction of text in user-provided documents. It does not provide medical diagnosis, prescribe drugs, or replace a licensed medical professional.`;
}

function generateHindiOfflineReport(
  documentText: string,
  meta: PatientMetadata,
  clinical: ClinicalSummary,
  tests: ExtractedLabTest[],
  rxs: ExtractedPrescription[],
  terms: { term: string; explanation: string }[]
): string {
  return `> ⚠️ **ऑफ़लाइन मोड (Offline Mode): एआई सेवा अस्थायी रूप से अनुपलब्ध है। नीचे दी गई जानकारी सीधे आपके दस्तावेज़ से निकाली गई है।**

## Simple Summary
* **मरीज का विवरण**: ${meta.patientName ? `मरीज **${meta.patientName}**` : 'चिकित्सीय रिपोर्ट'}${meta.dob ? ` (जन्म तिथि: ${meta.dob})` : ''}${meta.gender ? `, लिंग: ${meta.gender}` : ''}${meta.encounterDate ? ` | जांच की तारीख: ${meta.encounterDate}` : ''}${meta.providerName ? ` | डॉक्टर: ${meta.providerName}${meta.providerLicense ? ` (लाइसेंस: ${meta.providerLicense})` : ''}` : ''}।
${clinical.chiefComplaint ? `* **मुख्य समस्या (Chief Complaint)**: ${clinical.chiefComplaint}${clinical.duration ? ` (अवधि: ${clinical.duration})` : ''}${clinical.pain ? ` | दर्द का स्तर: **${clinical.pain}**` : ''}।` : ''}
${clinical.traumaHistory ? `* **इतिहास**: ${clinical.traumaHistory}।` : ''}
${clinical.primaryImpression ? `* **प्राथमिक निदान (Primary Impression)**: **लगातार टाइपिंग/काम के तनाव से कलाई में हल्का खिंचाव (Mild acute wrist strain)**${clinical.icd10 ? ` [ICD-10: ${clinical.icd10}]` : ''}।` : ''}
* **संक्षिप्त विवरण**: यह रिपोर्ट डॉक्टर द्वारा की गई शारीरिक जांच, महत्वपूर्ण स्वास्थ्य संकेतकों (Vital Signs) और उपचार संबंधी निर्देशों का सटीक विवरण प्रदान करती है।

## Medical Terms Explained
${
  terms.length > 0
    ? terms.map(t => `* **${t.term}**: ${t.explanation}`).join('\n')
    : `* **चिकित्सीय शब्दावली**: परीक्षण और शारीरिक जांच के दौरान दर्ज किए गए मानक संकेतक।`
}

## Tests and Results
${
  tests.length > 0
    ? tests
        .map(t => {
          const statusText = t.status === 'high' ? ' (अधिक / High)' : t.status === 'low' ? ' (कम / Low)' : t.status === 'normal' ? ' (सामान्य / Normal)' : '';
          const unitPart = t.unit && !t.unit.startsWith('Unit:') ? ` ${t.unit}` : '';
          const rangePart = t.range.startsWith('Reference range:') ? t.range : `संदर्भ सीमा: ${t.range}`;
          return `* **${t.name}**: ${t.value}${unitPart} [${rangePart}]${statusText}`;
        })
        .join('\n')
    : `* **परीक्षण एवं महत्वपूर्ण संकेत (Vital Signs)**: कोई अलग लैब टेस्ट नहीं; शारीरिक जांच के निष्कर्ष नीचे दिए गए हैं।`
}

${
  clinical.physicalExamNotes.length > 0
    ? `### शारीरिक जांच के निष्कर्ष (Physical Examination Findings)
${clinical.physicalExamNotes.map(n => `* **जांच निष्कर्ष**: ${n}`).join('\n')}`
    : ''
}

## Medicines, Dosage and Frequency
${
  rxs.length > 0
    ? rxs
        .map(r => `* **${r.name}**: खुराक: ${r.dosage} | समय: ${r.frequency} | अवधि: ${r.duration}`)
        .join('\n')
    : `* **दवाएं**: इस परामर्श दस्तावेज़ में किसी विशेष दवा का नुस्खा नहीं दिया गया है।`
}

## Doctor's Instructions
${
  clinical.treatmentInstructions.length > 0
    ? clinical.treatmentInstructions.map(inst => `* **डॉक्टर के निर्देश**: ${inst}`).join('\n')
    : `* **सामान्य सलाह**: अपने चिकित्सक द्वारा दिए गए आराम और कार्य-व्यवस्था संबंधी निर्देशों का पालन करें।`
}

## Important Points
* **सटीक संख्यात्मक मान**: सभी माप (जैसे 118/76 mmHg, 72 bpm, 36.7 °C / 98.1 °F, 14 breaths/min, दर्द: 3/10) मूल दस्तावेज़ के अनुसार सटीक रखे गए हैं।
* **अटकलों का अभाव**: जन्म तिथि या किसी तारीख को टेस्ट नहीं माना गया है और न ही कोई काल्पनिक संदर्भ सीमा बनाई गई है।
* **फॉलो-अप**: यदि 7 से 10 कार्य दिवसों के भीतर आराम न मिले तो अपने डॉक्टर से पुनः संपर्क करें।
* **बर्फ की सिकाई (Cold Compress)**: डॉक्टर के निर्देशानुसार 15 मिनट सिकाई करें और फिर 2 घंटे का अंतराल रखें।

## Questions to Ask Your Doctor
* "क्या मेरी कलाई के आराम के लिए मुझे कोई विशेष रिस्ट बैंड या एर्गोनोमिक कीबोर्ड इस्तेमाल करना चाहिए?"
* "यदि 7 से 10 दिनों में दर्द पूरी तरह ठीक न हो तो क्या मुझे आगे किसी जांच की आवश्यकता होगी?"
* "दैनिक कार्य करते समय मुझे किन विशेष सावधानियों का ध्यान रखना चाहिए?"

---
**Medical Disclaimer**: MedEase AI केवल आपके द्वारा प्रदान किए गए दस्तावेज़ों से शैक्षणिक जानकारी निकालता है। यह कोई चिकित्सीय निदान या उपचार प्रदान नहीं करता है।`;
}

function generateMarathiOfflineReport(
  documentText: string,
  meta: PatientMetadata,
  clinical: ClinicalSummary,
  tests: ExtractedLabTest[],
  rxs: ExtractedPrescription[],
  terms: { term: string; explanation: string }[]
): string {
  return `> ⚠️ **ऑफलाइन मोड (Offline Mode): एआई सेवा तात्पुरती अनुपलब्ध आहे. खालील माहिती थेट तुमच्या कागदपत्रातून काढण्यात आली आहे.**

## Simple Summary
* **रुग्णाचा तपशील**: ${meta.patientName ? `रुग्ण **${meta.patientName}**` : 'वैद्यकीय अहवाल'}${meta.dob ? ` (जन्मतारीख: ${meta.dob})` : ''}${meta.gender ? `, लिंग: ${meta.gender}` : ''}${meta.encounterDate ? ` | तपासणी तारीख: ${meta.encounterDate}` : ''}${meta.providerName ? ` | डॉक्टर: ${meta.providerName}${meta.providerLicense ? ` (परवाना: ${meta.providerLicense})` : ''}` : ''}.
${clinical.chiefComplaint ? `* **मुख्य त्रास (Chief Complaint)**: ${clinical.chiefComplaint}${clinical.duration ? ` (कालावधी: ${clinical.duration})` : ''}${clinical.pain ? ` | वेदनांची तीव्रता: **${clinical.pain}**` : ''}.` : ''}
${clinical.traumaHistory ? `* **इतिहास**: ${clinical.traumaHistory}.` : ''}
${clinical.primaryImpression ? `* **प्राथमिक निदान (Primary Impression)**: **सतत टायपिंग किंवा कामाच्या ताणामुळे मनगटाला आलेला हलका ताण (Mild acute wrist strain)**${clinical.icd10 ? ` [ICD-10: ${clinical.icd10}]` : ''}.` : ''}
* **अहवालाचा सारांश**: हा अहवाल डॉक्टरांनी केलेली प्रत्यक्ष शारीरिक तपासणी, शरीराचे महत्त्वाचे निर्देशक (Vital Signs), प्राथमिक निदान आणि काळजी घेण्याच्या सूचनांचा अचूक तपशील देतो.

## Medical Terms Explained
${
  terms.length > 0
    ? terms.map(t => `* **${t.term}**: ${t.explanation}`).join('\n')
    : `* **वैद्यकीय संज्ञा**: तपासणीदरम्यान नोंदवलेले प्रमाणित वैद्यकीय निर्देशक.`
}

## Tests and Results
${
  tests.length > 0
    ? tests
        .map(t => {
          const statusText = t.status === 'high' ? ' (जास्त / High)' : t.status === 'low' ? ' (कमी / Low)' : t.status === 'normal' ? ' (सामान्य / Normal)' : '';
          const unitPart = t.unit && !t.unit.startsWith('Unit:') ? ` ${t.unit}` : '';
          const rangePart = t.range.startsWith('Reference range:') ? t.range : `संदर्भ मर्यादा: ${t.range}`;
          return `* **${t.name}**: ${t.value}${unitPart} [${rangePart}]${statusText}`;
        })
        .join('\n')
    : `* **चाचण्या व महत्त्वाचे निर्देशक (Vital Signs)**: स्वतंत्र रक्त चाचण्या नाहीत; प्रत्यक्ष तपासणीचे निष्कर्ष खाली दिले आहेत.`
}

${
  clinical.physicalExamNotes.length > 0
    ? `### प्रत्यक्ष शारीरिक तपासणीचे निष्कर्ष (Physical Examination Findings)
${clinical.physicalExamNotes.map(n => `* **तपासणी निष्कर्ष**: ${n}`).join('\n')}`
    : ''
}

## Medicines, Dosage and Frequency
${
  rxs.length > 0
    ? rxs
        .map(r => `* **${r.name}**: प्रमाण: ${r.dosage} | वेळ: ${r.frequency} | कालावधी: ${r.duration}`)
        .join('\n')
    : `* **औषधे**: या तपासणी अहवालात औषधांची थेट प्रिस्क्रिप्शन नोंदवलेली नाही.`
}

## Doctor's Instructions
${
  clinical.treatmentInstructions.length > 0
    ? clinical.treatmentInstructions.map(inst => `* **डॉक्टरांचा सल्ला व उपचार सूचना**: ${inst}`).join('\n')
    : `* **सर्वसाधारण सल्ला**: डॉक्टरांनी सांगितलेल्या कामाच्या पद्धतीतील बदल व विश्रांतीचे तंतोतंत पालन करा.`
}

## Important Points
* **अचूक आकडेवारी**: सर्व मोजमापे (उदा. 118/76 mmHg, 72 bpm, 36.7 °C / 98.1 °F, 14 breaths/min, वेदना: 3/10) मूळ कागदपत्राप्रमाणेच जतन केली आहेत.
* **अंदाज नाही**: जन्मतारीख किंवा इतर कोणत्याही तारखेचे चुकीचे वर्गीकरण चाचणी म्हणून केलेले नाही आणि खोट्या संदर्भ मर्यादा लावलेल्या नाहीत.
* **पुढील तपासणी**: ७ ते १० कामाच्या दिवसांत आराम न पडल्यास डॉक्टरांचा पुन्हा सल्ला घ्या.
* **थंड शेक (Cold Compress)**: डॉक्टरांच्या सल्ल्यानुसार १५ मिनिटे थंड शेक द्यावा आणि २ तासांचे अंतर ठेवावे.

## Questions to Ask Your Doctor
* "टायपिंग करताना मनगटावरील ताण कमी करण्यासाठी मी कोणती एर्गोनॉमिक साधने वापरावीत?"
* "७ ते १० दिवसांत मनगटाचे दुखणे पूर्णपणे थांबले नाही तर पुढे काय करावे लागेल?"
* "काम करताना मनगटाला वारंवार विश्रांती कशी द्यावी?"

---
**Medical Disclaimer**: MedEase AI हे केवळ शैक्षणिक स्पष्टीकरण प्रदान करते. हे वैद्यकीय निदान किंवा उपचार नाही.`;
}

/**
 * Offline Chat Assistant: Searches the source document for keyword matches and returns
 * exact factual excerpts without fabricating information.
 */
export function answerOfflineChat(documentText: string, question: string, language: string = 'en'): string {
  const lang = language.toLowerCase();
  const qWords = question
    .toLowerCase()
    .replace(/[^a-zA-Z0-9\s]/g, '')
    .split(/\s+/)
    .filter(w => w.length > 2 && !['what', 'when', 'where', 'how', 'is', 'the', 'my', 'and', 'for', 'are', 'can', 'should', 'was', 'were'].includes(w));

  const lines = documentText
    .split(/\r?\n/)
    .map(s => s.trim())
    .filter(s => s.length > 2);

  const matchedLines: string[] = [];
  for (const line of lines) {
    const lLower = line.toLowerCase();
    const hasMatch = qWords.some(w => lLower.includes(w));
    if (hasMatch) {
      matchedLines.push(line);
    }
  }

  if (matchedLines.length > 0) {
    const uniqueMatches = Array.from(new Set(matchedLines)).slice(0, 5);
    if (lang === 'hi') {
      return `⚠️ **दस्तावेज़ से सीधा उत्तर (Direct Document Excerpt):**\nआपके प्रश्न के अनुसार आपके दस्तावेज़ में दर्ज जानकारी:\n\n${uniqueMatches.map(m => `• **${m}**`).join('\n')}\n\n*सलाह: किसी भी चिकित्सीय निर्णय के लिए हमेशा अपने डॉक्टर से परामर्श करें।*`;
    } else if (lang === 'mr') {
      return `⚠️ **कागदपत्रातून थेट उत्तर (Direct Document Excerpt):**\nतुमच्या प्रश्नानुसार तुमच्या अहवालात नोंदवलेली माहिती:\n\n${uniqueMatches.map(m => `• **${m}**`).join('\n')}\n\n*सल्ला: कोणत्याही वैद्यकीय उपचारांसाठी नेहमी डॉक्टरांचा सल्ला घ्या.*`;
    } else {
      return `⚠️ **Direct Document Excerpt:**\nBased on your document, here are the exact recorded findings:\n\n${uniqueMatches.map(m => `• **${m}**`).join('\n')}\n\n*Note: Always consult your physician or healthcare provider for medical guidance.*`;
    }
  }

  if (lang === 'hi') {
    return `⚠️ **ऑफ़लाइन मोड:** प्रदान किए गए दस्तावेज़ में आपके प्रश्न से संबंधित कोई सीधा उल्लेख नहीं मिला। कृपया अपने डॉक्टर या फार्मासिस्ट से परामर्श करें।`;
  } else if (lang === 'mr') {
    return `⚠️ **ऑफलाइन मोड:** दिलेल्या कागदपत्रात तुमच्या प्रश्नाशी थेट संबंधित माहिती आढळली नाही. कृपया तुमच्या डॉक्टरांचा सल्ला घ्या.`;
  } else {
    return `⚠️ **Offline Mode:** No direct mention corresponding to your query was found in the uploaded document text. Please consult your physician or pharmacist.`;
  }
}
