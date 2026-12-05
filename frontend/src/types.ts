export type AnnotationType = 'match' | 'improvement' | 'missing';

export interface Annotation {
  line_id: number;
  feedback: string;
  type: AnnotationType | string;
  improved_text?: string;
}

export interface ResumeLine {
  id: number;
  text: string;
}

export interface AnalysisResults {
  overall_assessment: string;
  match_score: number;
  matched_skills: string[];
  missing_skills: string[];
  experience_feedback: string;
  recommendations: string[];
  keywords: string[];
  annotations: Annotation[];
  resume_lines?: ResumeLine[];
  // The Ollama model that produced the review, e.g. "llama3.2:3b".
  model?: string;
  // Set by the reviewer page from extracted_resume_text, used as a fallback.
  originalText?: string;
  // The file the user uploaded, kept in the browser so the resume page can show
  // the real PDF instead of the extracted text.
  sourceFile?: File | null;
}

export const TYPE_LABELS: Record<string, string> = {
  improvement: 'Could be stronger',
  missing: 'Unclear or missing',
  match: 'Good as-is',
};
