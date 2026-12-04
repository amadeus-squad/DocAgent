import type { AgentResult, Language } from './types.js';

export const reportLabels = {
  fr: { missing: 'Informations à compléter', overview: 'Synthèse', keyPoints: 'Points clés', decisions: 'Décisions confirmées', nextSteps: 'Prochaines étapes', uncertainties: 'Incertitudes et informations manquantes' },
  en: { missing: 'Information to complete', overview: 'Overview', keyPoints: 'Key points', decisions: 'Confirmed decisions', nextSteps: 'Next steps', uncertainties: 'Uncertainties and missing information' },
  ar: { missing: 'معلومات تحتاج إلى استكمال', overview: 'الملخص', keyPoints: 'النقاط الرئيسية', decisions: 'القرارات المؤكدة', nextSteps: 'الخطوات التالية', uncertainties: 'نقاط الغموض والمعلومات الناقصة' },
};

export function structuredMarkdown(result: NonNullable<AgentResult['structuredDocument']>, language: Language) {
  const sections = result.sections.map(section => `## ${section.heading}\n\n${section.content}`);
  if (result.missingInformation.length) {
    sections.push(`## ${reportLabels[language].missing}\n\n${result.missingInformation.map(item => `- ${item}`).join('\n')}`);
  }
  return `# ${result.title}\n\n${sections.join('\n\n')}`;
}

export function synthesisMarkdown(result: NonNullable<AgentResult['synthesis']>, language: Language) {
  const labels = reportLabels[language];
  return [
    `# ${labels.overview}\n\n${result.overview}`,
    ...(['keyPoints', 'decisions', 'nextSteps', 'uncertainties'] as const)
      .filter(key => result[key].length > 0)
      .map(key => `## ${labels[key]}\n\n${result[key].map(text => `- ${text}`).join('\n')}`),
  ].join('\n\n');
}

export function resultMarkdown(result: AgentResult, language: Language) {
  if (result.structuredDocument) return structuredMarkdown(result.structuredDocument, language);
  if (result.synthesis) return synthesisMarkdown(result.synthesis, language);
  return [
    result.summary,
    ...(result.analysis ? [
      `## ${result.analysis.topic}\n\n${result.analysis.purpose}`,
      result.analysis.sections.map(item => `- ${item}`).join('\n'),
      result.analysis.keyFacts.map(item => `- ${item.fact}\n\n> ${item.evidence}`).join('\n\n'),
    ] : []),
    ...result.issues.map(issue => `- [${issue.kind || issue.severity}] ${issue.description}\n${issue.evidence.map(quote => `> ${quote}`).join('\n')}`),
    ...result.suggestions.map(s => `- ${s.explanation}\n\n${s.original}\n\n→ ${s.replacement}`),
  ].join('\n\n');
}
