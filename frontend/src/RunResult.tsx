import type { ReactNode } from 'react';
import type { Language, Run } from '../../shared/types';
import { reportLabels } from '../../shared/reports';
import { messages } from './i18n';

interface RunResultProps {
  run: Run;
  language: Language;
  stale: boolean;
  manualEdit: boolean;
  locked: boolean;
  decisions: Record<number, 'accepted' | 'rejected'>;
  conversation: Run[];
  countChips: ReactNode;
  hasIssues: boolean;
  checkIcon: ReactNode;
  accept: (index: number) => void;
  reject: (index: number) => void;
  downloadResult: (format: 'md' | 'json') => void;
}

/** Rendering only: decisions, versioning and API requests remain in DocAgent. */
export default function RunResult({
  run, language, stale, manualEdit, locked, decisions, conversation, countChips, hasIssues, checkIcon, accept, reject, downloadResult,
}: RunResultProps) {
  const t = messages[language];
  return <div className="result-content">
    <div className="result-meta">{t[run.action]} <span>v{run.document_version}</span></div>
    {(stale || manualEdit) && <div className="notice">{stale ? t.stale : t.manual}</div>}
    {run.action === 'chat' && <section className="conversation" aria-label={t.conversationHistory}>
      {conversation.map(item => <div className="conversation-turn" key={item.id}>
        {item.request && <p className="conversation-question" dir="auto"><strong>{t.you}</strong>{item.request}</p>}
        <p className="conversation-answer" dir="auto"><strong>{t.assistant}</strong>{item.result.summary}</p>
      </div>)}
      {run.request && <p className="conversation-question" dir="auto"><strong>{t.you}</strong>{run.request}</p>}
    </section>}
    {(run.action === 'verify' || run.result.issues.length > 0) && <div className="issue-summary">
      <strong>{t.toReview}</strong>
      <div>{hasIssues ? countChips : <span className="muted">{t.noIssues}</span>}</div>
    </div>}
    <h3>{t.summary}</h3><div className="summary-text" dir="auto">{run.result.summary}</div>
    {run.result.analysis && <section className="analysis-details">
      <h3 dir="auto">{run.result.analysis.topic}</h3>
      <p className="summary-text" dir="auto"><strong>{t.purpose} : </strong>{run.result.analysis.purpose}</p>
      <p className="muted">{t.sourceLanguage} : {run.result.analysis.documentLanguage}</p>
      <h3>{t.sections}</h3><ul>{run.result.analysis.sections.map((section, i) => <li key={i} dir="auto">{section}</li>)}</ul>
      <h3>{t.facts}</h3>{run.result.analysis.keyFacts.map((fact, i) => <article className="fact-card" key={i}><p dir="auto">{fact.fact}</p><blockquote dir="auto">{fact.evidence}</blockquote></article>)}
    </section>}
    {run.result.structuredDocument && <section className="report-preview">
      <h3>{t.structuredReport}</h3><h4 dir="auto">{run.result.structuredDocument.title}</h4>
      {run.result.structuredDocument.sections.map((section, i) => <div key={i}><h4 dir="auto">{section.heading}</h4><p dir="auto">{section.content}</p></div>)}
      {run.result.structuredDocument.missingInformation.length > 0 && <><h4>{reportLabels[language].missing}</h4><ul>{run.result.structuredDocument.missingInformation.map((item, i) => <li dir="auto" key={i}>{item}</li>)}</ul></>}
    </section>}
    {run.result.synthesis && <section className="report-preview">
      <h3>{t.synthesisReport}</h3><p dir="auto">{run.result.synthesis.overview}</p>
      {(['keyPoints', 'decisions', 'nextSteps', 'uncertainties'] as const).map(key => run.result.synthesis![key].length > 0 && <div key={key}><h4>{reportLabels[language][key]}</h4><ul>{run.result.synthesis![key].map((item, i) => <li dir="auto" key={i}>{item}</li>)}</ul></div>)}
    </section>}
    {run.result.issues.length > 0 && <><h3>{t.findings} <span className="count">{run.result.issues.length}</span></h3>
      {run.result.issues.map((issue, index) => <article className={`issue ${issue.severity} ${issue.kind ?? ''}`} key={index}>
        <div className="issue-head"><span className="issue-number">{index + 1}</span>
          <span className="issue-badge">{t[`kind_${issue.kind ?? issue.severity}`]}</span></div>
        <p dir="auto">{issue.description}</p>
        {issue.evidence.length > 0 && <details><summary>{t.evidence}</summary>{issue.evidence.map((text, i) => <blockquote dir="auto" key={i}>{text}</blockquote>)}</details>}
      </article>)}</>}
    {!run.result.issues.length && run.action === 'verify' && <p className="muted">{t.allClear}</p>}
    {run.result.suggestions.length > 0 && <><h3>{t.suggestions} <span className="count">{run.result.suggestions.length}</span></h3>
      {run.result.suggestions.map((suggestion, index) => <article className="suggestion" key={index}>
        <p className="suggestion-explanation" dir="auto">{suggestion.explanation}</p>
        <div className="diff-before"><small>{t.before}</small><del dir="auto">{suggestion.original}</del></div>
        <div className="diff-after"><small>{t.after}</small><ins dir="auto">{suggestion.replacement}</ins></div>
        <div className="suggestion-actions">{decisions[index] ? <span className="decision">{t[decisions[index]]}</span> : <>
          <button disabled={locked || stale || manualEdit} className="accept" onClick={() => accept(index)}>{checkIcon} {t.accept}</button>
          <button disabled={locked || stale || manualEdit} onClick={() => reject(index)}>{t.reject}</button>
        </>}</div>
      </article>)}</>}
    <div className="result-export"><span>{t.resultExport}</span><button disabled={locked} onClick={() => downloadResult('md')}>Markdown</button><button disabled={locked} onClick={() => downloadResult('json')}>JSON</button></div>
  </div>;
}
