export type SupportedLanguage = 'en' | 'hi' | 'mr';

export interface TestResultItem {
  name: string;
  value: string;
  unit?: string;
  referenceRange?: string;
  status?: 'normal' | 'high' | 'low' | 'abnormal' | 'indeterminate';
  meaning?: string;
}

export interface MedicalTermItem {
  term: string;
  meaning: string;
}

export interface PrescriptionItem {
  originalText: string;
  medicineName: string;
  dosage?: string;
  frequency?: string;
  duration?: string;
  explanation: string;
}

export interface ParsedReportData {
  summary: string;
  terms: MedicalTermItem[];
  testResults: TestResultItem[];
  prescriptions: PrescriptionItem[];
  doctorInstructions: string[];
  importantPoints: string[];
  doctorQuestions: string[];
  disclaimer: string;
}

export interface ExplainApiResponse {
  ok: boolean;
  report?: string;
  document_text?: string;
  error?: string;
}

export interface ChatApiResponse {
  ok: boolean;
  answer?: string;
  error?: string;
}
