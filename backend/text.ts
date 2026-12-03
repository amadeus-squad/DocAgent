import { z } from 'zod';
import { uniqueOccurrence } from '../shared/text.js';
import type { Action, Language } from '../shared/types.js';
import { structuredMarkdown } from '../shared/reports.js';
export { uniqueOccurrence } from '../shared/text.js';

export const MAX_TEXT = 40_000;
export const resultSchema = z.object({
  summary: z.string().trim().min(1).max(30_000),
  issues: z.array(z.object({
    kind: z.enum(['contradiction', 'missing', 'ambiguity']).optional(),
    severity: z.enum(['info', 'warning', 'critical']),
    description: z.string().max(3000),
    evidence: z.array(z.string().min(1).max(MAX_TEXT)).max(10),
  })).max(40),
  analysis: z.object({
    topic: z.string().min(1).max(2000),
    purpose: z.string().min(1).max(3000),
    documentLanguage: z.string().min(1).max(100),
    sections: z.array(z.string().min(1).max(1000)).min(1).max(40),
    keyFacts: z.array(z.object({
      fact: z.string().min(1).max(3000),
      evidence: z.string().min(1).max(MAX_TEXT),
    })).max(40),
  }).optional(),
  structuredDocument: z.object({
    title: z.string().min(1).max(300),
    sections: z.array(z.object({ heading: z.string().min(1).max(300), content: z.string().min(1).max(MAX_TEXT) })).min(1).max(30),
    missingInformation: z.array(z.string().min(1).max(2000)).max(30),
  }).optional(),
  synthesis: z.object({
    overview: z.string().min(1).max(6000),
    keyPoints: z.array(z.string().min(1).max(2000)).max(30),
    decisions: z.array(z.string().min(1).max(2000)).max(30),
    nextSteps: z.array(z.string().min(1).max(2000)).max(30),
    uncertainties: z.array(z.string().min(1).max(2000)).max(30),
  }).optional(),
  suggestions: z.array(z.object({
    original: z.string().min(1).max(MAX_TEXT),
    replacement: z.string().max(MAX_TEXT),
    explanation: z.string().max(3000),
  })).max(40),
});

export function providerSchema(action: Action) {
  const issue = resultSchema.shape.issues.element.extend({
    kind: z.enum(['contradiction', 'missing', 'ambiguity']),
  });
  const base = z.object({
    summary: resultSchema.shape.summary,
    issues: z.array(issue).max(['verify', 'chat'].includes(action) ? 40 : 0),
    suggestions: resultSchema.shape.suggestions.max(['correct', 'simplify', 'chat'].includes(action) ? 40 : 0),
  });
  const schema = action === 'analyze' ? base.extend({ analysis: resultSchema.shape.analysis.unwrap() })
    : action === 'structure' ? base.extend({ structuredDocument: resultSchema.shape.structuredDocument.unwrap() })
    : action === 'summarize' ? base.extend({ synthesis: resultSchema.shape.synthesis.unwrap() })
    : base;
  return z.toJSONSchema(schema);
}

function contract(detail: string): never {
  throw Object.assign(new Error('AI_CONTRACT'), { detail });
}

export function validateGrounding(content: string, raw: unknown) {
  const result = resultSchema.parse(raw);
  if (result.issues.some(issue => issue.evidence.some(quote => !content.includes(quote)))) {
    throw new Error('AI_GROUNDING');
  }
  if (result.suggestions.some(s => !uniqueOccurrence(content, s.original))) {
    throw new Error('AI_GROUNDING');
  }
  if (result.analysis?.keyFacts.some(fact => !content.includes(fact.evidence))) throw new Error('AI_GROUNDING');
  const ranges = result.suggestions.map(s => ({ start: content.indexOf(s.original), end: content.indexOf(s.original) + s.original.length })).sort((a, b) => a.start - b.start);
  if (ranges.some((range, index) => index > 0 && range.start < ranges[index - 1].end)) contract('Suggestions overlap. Return disjoint source passages.');
  if (result.suggestions.some(s => s.original === s.replacement)) contract('A replacement equals its original. Omit unchanged suggestions.');
  // Editing a cell must never add table separators or new rows: structure is non-negotiable.
  for (const suggestion of result.suggestions) {
    const index = content.indexOf(suggestion.original);
    const lineStart = content.lastIndexOf('\n', index) + 1;
    const lineEnd = content.indexOf('\n', index);
    const line = content.slice(lineStart, lineEnd === -1 ? content.length : lineEnd);
    if (line.trim().startsWith('|') && /[\n|]/.test(suggestion.replacement.replace(/\\\|/g, ''))) {
      contract('A replacement inside a table cell cannot add separators or line breaks. Keep the table structure intact.');
    }
  }
  return result;
}

export function validateActionResult(action: Action, content: string, raw: unknown, selection = '', language: Language = 'fr') {
  const result = validateGrounding(content, raw);
  if (action === 'analyze' && !result.analysis) contract('Missing analysis object. Nest topic, purpose, documentLanguage, sections and keyFacts inside analysis.');
  if (action === 'structure' && !result.structuredDocument) contract('Missing structuredDocument object.');
  if (action === 'summarize' && !result.synthesis) contract('Missing synthesis object.');
  if ((action !== 'analyze' && result.analysis) || (action !== 'structure' && result.structuredDocument) ||
      (action !== 'summarize' && result.synthesis)) contract(`Remove extra task objects; the current task is ${action}.`);
  if (['analyze', 'verify', 'structure', 'summarize'].includes(action) && result.suggestions.length) contract(`For ${action}, suggestions must be an empty array.`);
  if (!['verify', 'chat'].includes(action) && result.issues.length) contract(`For ${action}, issues must be an empty array.`);
  if (result.issues.some(issue => !issue.kind ||
      (issue.kind === 'contradiction' && new Set(issue.evidence).size < 2) ||
       (issue.kind === 'ambiguity' && !issue.evidence.length))) contract('Every issue needs kind. Contradictions need two distinct exact quotes; ambiguities need at least one quote.');
  if (selection && result.suggestions.length) {
    if (!uniqueOccurrence(content, selection)) throw new Error('AI_SELECTION');
    const start = content.indexOf(selection);
    if (result.suggestions.some(s => {
      const index = content.indexOf(s.original);
      return index < start || index + s.original.length > start + selection.length;
    })) throw new Error('AI_SELECTION');
  }
  // Whole-document restructuring is previewed and approved through the same suggestion workflow.
  if (result.structuredDocument) {
    const replacement = structuredMarkdown(result.structuredDocument, language);
    if (replacement.length > MAX_TEXT) throw new Error('AI_CONTRACT');
    if (replacement !== content) result.suggestions = [{
      original: content, replacement,
      explanation: { fr: 'Remplacer le document par le rapport structuré proposé, après votre validation.', en: 'Replace the document with the proposed structured report, after your approval.', ar: 'استبدال المستند بالتقرير المنظم المقترح بعد موافقتك.' }[language],
    }];
  }
  return result;
}
