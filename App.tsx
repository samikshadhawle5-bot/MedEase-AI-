import React, { useState, useEffect, useCallback } from 'react';
import { Navbar } from './components/Navbar';
import { HomePage } from './components/HomePage';
import { UploadPage } from './components/UploadPage';
import { PastePage } from './components/PastePage';
import { ProcessingPage } from './components/ProcessingPage';
import { ResultsPage } from './components/ResultsPage';
import { ChatPage } from './components/ChatPage';
import { LanguagePage } from './components/LanguagePage';
import { AboutPage } from './components/AboutPage';
import { PrivacyPage } from './components/PrivacyPage';
import { DisclaimerPage } from './components/DisclaimerPage';
import { ShareModal } from './components/ShareModal';
import { Footer } from './components/Footer';
import { SupportedLanguage } from './types';
import { SAMPLE_REPORTS, SampleReport } from './data/sampleReports';
import { LANG_NAMES } from './data/translations';

export default function App() {
  const [activePage, setActivePage] = useState<string>('home');
  const [currentLanguage, setCurrentLanguage] = useState<SupportedLanguage>('en');
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('medease_theme') === 'dark' ||
        window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  });

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pastedText, setPastedText] = useState<string>('');
  const [documentText, setDocumentText] = useState<string>('');
  const [reportText, setReportText] = useState<string>('');
  const [parsedReport, setParsedReport] = useState<SampleReport | null>(null);
  const [documentSourceLabel, setDocumentSourceLabel] = useState<string>('');
  const [processingStep, setProcessingStep] = useState<number>(1);
  const [isShareModalOpen, setIsShareModalOpen] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [isImageOCR, setIsImageOCR] = useState<boolean>(false);

  // Sync dark mode class on html tag
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('medease_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('medease_theme', 'light');
    }
  }, [isDarkMode]);

  // Check backend service health on mount
  useEffect(() => {
    fetch('/api/health')
      .then((res) => {
        if (!res.ok) {
          console.warn('Backend returned non-200 status on health check');
        }
      })
      .catch((err) => {
        console.error('Cannot reach backend:', err);
        setGlobalError('Cannot reach the MedEase AI service. Make sure the server is running.');
      });
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 3000);
  };

  const handleToggleDarkMode = () => {
    setIsDarkMode((prev) => !prev);
  };

  const handleNavigate = (page: string) => {
    setActivePage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Load sample report for instant demo
  const handleLoadSample = () => {
    const sample = SAMPLE_REPORTS[currentLanguage] || SAMPLE_REPORTS.en;
    setParsedReport(sample);
    setReportText('');
    setDocumentSourceLabel('Standard Health Checkup & Blood Test (Demo Sample)');
    setDocumentText(
      `Patient: Priya S., Female, 42 yrs. Fasting Blood Glucose: 126 mg/dL, HbA1c: 7.2%, Haemoglobin: 11.2 g/dL, Cholesterol: 198 mg/dL. Rx: Tab Metformin 500mg 1-0-1, Tab Amlodipine 5mg 0-0-1.`
    );
    handleNavigate('results');
    showToast('Loaded sample report for instant preview.');
  };

  // Start analysis via /api/explain
  const handleStartAnalyze = useCallback(
    async (file: File | null, text: string) => {
      const isImg = file ? file.type.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/i.test(file.name) : false;
      setIsImageOCR(isImg);
      setActivePage('processing');
      setProcessingStep(1);

      const label = file ? file.name : 'Pasted medical text';
      setDocumentSourceLabel(label);

      // Animate progress steps
      const t1 = setTimeout(() => setProcessingStep(2), 1200);
      const t2 = setTimeout(() => setProcessingStep(3), 2600);

      try {
        let res: Response;

        if (file) {
          const formData = new FormData();
          formData.append('file', file);
          formData.append('language', currentLanguage);

          res = await fetch('/api/explain', {
            method: 'POST',
            body: formData,
          });
        } else {
          res = await fetch('/api/explain', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text,
              language: currentLanguage,
            }),
          });
        }

        const data = await res.json();
        clearTimeout(t1);
        clearTimeout(t2);

        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Failed to process document.');
        }

        setReportText(data.report);
        setDocumentText(data.document_text || text);
        setParsedReport(null);
        setGlobalError(null);
        setActivePage('results');
        showToast('Medical report explained successfully.');
      } catch (err: any) {
        clearTimeout(t1);
        clearTimeout(t2);
        console.error('Explanation error:', err);
        const errText = err.message || 'An error occurred while processing the document.';
        setGlobalError(errText);
        setActivePage(file ? 'upload' : 'paste');
        showToast(`Error: ${errText}`);
      }
    },
    [currentLanguage]
  );

  // Apply new language and re-render/re-generate
  const handleApplyLanguage = async (newLang: SupportedLanguage) => {
    setCurrentLanguage(newLang);
    if (documentText) {
      // Re-analyze document text in new language
      handleStartAnalyze(null, documentText);
    } else {
      // Switch sample report to new language
      setParsedReport(SAMPLE_REPORTS[newLang] || SAMPLE_REPORTS.en);
      setActivePage('results');
      showToast(`Language updated to ${LANG_NAMES[newLang]}.`);
    }
  };

  // Reset entire workflow
  const handleReset = () => {
    setSelectedFile(null);
    setPastedText('');
    setDocumentText('');
    setReportText('');
    setParsedReport(null);
    setDocumentSourceLabel('');
    setActivePage('home');
    showToast('Reset application to home.');
  };

  // Plaintext compilation of entire visible report for sharing/exporting
  const getFullReportPlaintext = useCallback((): string => {
    const langName = LANG_NAMES[currentLanguage];
    const divider = '─'.repeat(50);
    const dateStr = new Date().toLocaleString();

    if (parsedReport) {
      return [
        `MedEase AI — Medical Report Explanation`,
        `Language: ${langName}`,
        `Generated: ${dateStr}`,
        documentSourceLabel ? `Source: ${documentSourceLabel}` : '',
        divider,
        `📖 SIMPLE SUMMARY`,
        parsedReport.summary,
        divider,
        `🔍 MEDICAL TERMS EXPLAINED`,
        ...parsedReport.terms.map((t) => `• ${t.term}: ${t.meaning}`),
        divider,
        `📊 TEST RESULTS EXPLAINED`,
        ...parsedReport.tests.map(
          (t) => `• ${t.name}: ${t.result} (Ref: ${t.range.replace(/\n/g, ', ')}) [${t.statusText}]\n  Meaning: ${t.meaning}`
        ),
        divider,
        `💊 MEDICINES & PRESCRIPTIONS`,
        ...parsedReport.prescriptions.map((r) => `• Original: ${r.original}\n  Explanation: ${r.explanation}`),
        divider,
        `📋 DOCTOR'S INSTRUCTIONS`,
        ...parsedReport.doctorInstructions.map((d) => `• ${d}`),
        divider,
        `⚠️ IMPORTANT POINTS TO REMEMBER`,
        ...parsedReport.importantPoints.map((p) => `• ${p}`),
        divider,
        `❓ QUESTIONS TO ASK YOUR DOCTOR`,
        ...parsedReport.questions.map((q, i) => `${i + 1}. ${q}`),
        divider,
        `⚠️ MEDICAL DISCLAIMER`,
        parsedReport.disclaimer,
      ]
        .filter(Boolean)
        .join('\n\n');
    }

    if (reportText) {
      return [
        `MedEase AI — Medical Report Explanation`,
        `Language: ${langName}`,
        `Generated: ${dateStr}`,
        documentSourceLabel ? `Source: ${documentSourceLabel}` : '',
        divider,
        reportText,
      ].join('\n\n');
    }

    return 'No report available.';
  }, [currentLanguage, parsedReport, reportText, documentSourceLabel]);

  // Copy to clipboard
  const handleCopyReport = () => {
    const text = getFullReportPlaintext();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        showToast('✓ Full report copied to clipboard!');
      });
    } else {
      showToast('✓ Report ready in memory.');
    }
  };

  // Download .txt
  const handleDownloadTxt = () => {
    const text = getFullReportPlaintext();
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MedEase-Report-${currentLanguage}.txt`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      document.body.removeChild(a);
    }, 1000);
    showToast('⬇️ Report downloaded as .txt file.');
  };

  // Download as PDF via formatted print dialog
  const handleDownloadPdf = () => {
    const fullText = getFullReportPlaintext();
    const printWin = window.open('', '_blank', 'width=860,height=960');
    if (!printWin) {
      handleDownloadTxt();
      showToast('Pop-up blocked: downloaded as .txt instead.');
      return;
    }

    printWin.document.write(`<!DOCTYPE html>
<html lang="${currentLanguage}">
<head>
  <meta charset="UTF-8" />
  <title>MedEase AI — Medical Report</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; font-size: 14px; line-height: 1.6; color: #1f2937; padding: 2.5cm 2cm; margin: 0; }
    h1 { color: #1a6e5c; font-size: 22px; margin-bottom: 4px; }
    .meta { color: #6b7280; font-size: 12px; margin-bottom: 20px; border-bottom: 2px solid #e5e7eb; padding-bottom: 8px; }
    pre { white-space: pre-wrap; word-wrap: break-word; font-family: inherit; font-size: 13px; }
    .disclaimer { background: #fff8e1; border-left: 4px solid #f59e0b; padding: 12px; border-radius: 6px; font-size: 12px; margin-top: 24px; color: #78350f; }
    @media print { body { padding: 1.5cm; } }
  </style>
</head>
<body>
  <h1>🩺 MedEase AI — Medical Report Explanation</h1>
  <div class="meta">
    Language: ${LANG_NAMES[currentLanguage]} &bull; Generated on: ${new Date().toLocaleString()}
    ${documentSourceLabel ? `<br>Source Document: ${documentSourceLabel}` : ''}
  </div>
  <pre>${fullText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</pre>
  <div class="disclaimer">
    <strong>Medical Disclaimer:</strong> MedEase AI provides educational explanations of information in user-provided documents. It does not diagnose medical conditions, prescribe medicines, or replace a qualified healthcare professional.
  </div>
</body>
</html>`);

    printWin.document.close();
    setTimeout(() => {
      printWin.focus();
      printWin.print();
    }, 600);
    showToast('📄 Print dialog opened (Select "Save as PDF").');
  };

  // Device Web Share API
  const handleShareDevice = () => {
    if (navigator.share) {
      navigator
        .share({
          title: 'MedEase AI — Medical Report Explanation',
          text: getFullReportPlaintext(),
        })
        .catch(() => {});
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100 transition-colors duration-200">
      {/* Navbar */}
      <Navbar
        currentLanguage={currentLanguage}
        onLanguageChange={(lang) => {
          if (activePage === 'results') {
            handleApplyLanguage(lang);
          } else {
            setCurrentLanguage(lang);
          }
        }}
        isDarkMode={isDarkMode}
        onToggleDarkMode={handleToggleDarkMode}
        onNavigate={handleNavigate}
        activePage={activePage}
      />

      {/* Main Content View Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {globalError && (
          <div
            id="global-error-banner"
            className="bg-red-50 dark:bg-red-950/50 border-l-4 border-red-500 p-4 rounded-r-2xl text-sm text-red-800 dark:text-red-200 flex items-start justify-between gap-3 shadow-xs"
          >
            <div className="flex items-start gap-2">
              <span className="font-bold shrink-0">⚠️ Error:</span>
              <span>{globalError}</span>
            </div>
            <button
              onClick={() => setGlobalError(null)}
              className="text-red-500 hover:text-red-700 font-bold text-xs"
            >
              Dismiss
            </button>
          </div>
        )}

        {activePage === 'home' && (
          <HomePage
            currentLanguage={currentLanguage}
            onNavigate={handleNavigate}
            onLoadSample={handleLoadSample}
          />
        )}

        {activePage === 'upload' && (
          <UploadPage
            currentLanguage={currentLanguage}
            onLanguageChange={setCurrentLanguage}
            onStartAnalyze={handleStartAnalyze}
            onNavigate={handleNavigate}
            selectedFile={selectedFile}
            setSelectedFile={setSelectedFile}
          />
        )}

        {activePage === 'paste' && (
          <PastePage
            currentLanguage={currentLanguage}
            onLanguageChange={setCurrentLanguage}
            onStartAnalyze={handleStartAnalyze}
            onNavigate={handleNavigate}
            initialText={pastedText}
          />
        )}

        {activePage === 'processing' && (
          <ProcessingPage
            currentLanguage={currentLanguage}
            step={processingStep}
            isImageOCR={isImageOCR}
          />
        )}

        {activePage === 'results' && (
          <ResultsPage
            currentLanguage={currentLanguage}
            reportText={reportText}
            parsedReport={parsedReport}
            documentSourceLabel={documentSourceLabel}
            onNavigate={handleNavigate}
            onOpenShareModal={() => setIsShareModalOpen(true)}
            onCopyReport={handleCopyReport}
            onDownloadTxt={handleDownloadTxt}
            onDownloadPdf={handleDownloadPdf}
            onReset={handleReset}
          />
        )}

        {activePage === 'chat' && (
          <ChatPage
            currentLanguage={currentLanguage}
            documentText={documentText}
            onNavigate={handleNavigate}
            onReset={handleReset}
          />
        )}

        {activePage === 'language' && (
          <LanguagePage
            currentLanguage={currentLanguage}
            onApplyLanguage={handleApplyLanguage}
            onNavigate={handleNavigate}
          />
        )}

        {activePage === 'about' && <AboutPage onNavigate={handleNavigate} />}

        {activePage === 'privacy' && <PrivacyPage onNavigate={handleNavigate} />}

        {activePage === 'disclaimer' && <DisclaimerPage onNavigate={handleNavigate} />}
      </main>

      {/* Share Modal */}
      <ShareModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        onShareDevice={handleShareDevice}
        onCopy={handleCopyReport}
        onDownloadTxt={handleDownloadTxt}
        onDownloadPdf={handleDownloadPdf}
        currentLanguage={currentLanguage}
      />

      {/* Toast Notification */}
      {toastMessage && (
        <div
          id="app-toast-message"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-[#1a6e5c] dark:bg-emerald-700 text-white px-5 py-2.5 rounded-full text-xs sm:text-sm font-semibold shadow-xl flex items-center gap-2 animate-in slide-in-from-bottom-3 duration-200"
        >
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Footer */}
      <Footer onNavigate={handleNavigate} />
    </div>
  );
}
