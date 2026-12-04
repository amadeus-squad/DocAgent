export type Language = 'fr' | 'en' | 'ar';
export const mainActions = ['analyze', 'correct', 'verify', 'structure', 'summarize'] as const;
export type MainAction = typeof mainActions[number];
export type Action = MainAction | 'simplify' | 'chat';
export interface Document {
  id: string;
  title: string;
  content: string;
  version: number;
  updated_at: string;
  /** Original import extension without the dot, when the document came from a file. */
  source_format?: string | null;
}
export interface Issue {
  kind?: 'contradiction' | 'missing' | 'ambiguity';
  severity: 'info' | 'warning' | 'critical';
  description: string;
  evidence: string[];
}
export interface Suggestion {
  original: string;
  replacement: string;
  explanation: string;
}
export interface AgentResult {
  summary: string;
  issues: Issue[];
  suggestions: Suggestion[];
  analysis?: {
    topic: string;
    purpose: string;
    documentLanguage: string;
    sections: string[];
    keyFacts: { fact: string; evidence: string }[];
  };
  structuredDocument?: {
    title: string;
    sections: { heading: string; content: string }[];
    missingInformation: string[];
  };
  synthesis?: {
    overview: string;
    keyPoints: string[];
    decisions: string[];
    nextSteps: string[];
    uncertainties: string[];
  };
}
export interface Run {
  id: string;
  action: Action;
  document_version: number;
  result: AgentResult;
  /** User instruction that produced this answer (older runs may not have one). */
  request?: string;
  created_at: string;
}
export interface Version {
  version: number;
  title: string;
  content: string;
  created_at: string;
}
