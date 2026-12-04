import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Action, Document, Language, Run, Version } from '../../shared/types';
import { mainActions } from '../../shared/types';
import { importAccept, type ImportedDocument } from '../../shared/formats';
import { resultMarkdown, reportLabels } from '../../shared/reports';
import { uniqueOccurrence } from '../../shared/text';
import { messages } from './i18n';
import { defaultDesign, designById, designFromCommand, designs, type DesignId } from './themes';
import { ApiError, request, requestFile } from './api';
import './style.css';
import french from '../examples/rapport-fr.txt?raw';
import english from '../examples/report-en.txt?raw';
import arabic from '../examples/rapport-ar.txt?raw';

const samples = { fr: french, en: english, ar: arabic };
type User = { id: string; email: string };
type Decision = 'accepted' | 'rejected';

export interface DocAgentProps {
  /** Same-origin backend path; proxy it to Express in the host application. */
  apiBase?: string;
}

export default function DocAgent({ apiBase = '/api' }: DocAgentProps) {
  function api<T>(path: string, options: RequestInit = {}) {
    return request<T>(path, options, apiBase);
  }
  const [language, setLanguage] = useState<Language>(() => {
    const saved = localStorage.getItem('docagent-language');
    return saved === 'en' || saved === 'ar' ? saved : 'fr';
  });
  const t = messages[language];
  const [design, setDesign] = useState<DesignId>(() => designById(localStorage.getItem('docagent-design'))?.id ?? defaultDesign);
  const [designOpen, setDesignOpen] = useState(false);
  const [designCommand, setDesignCommand] = useState('');
  const [designError, setDesignError] = useState('');
  const designInput = useRef<HTMLInputElement>(null);
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [documents, setDocuments] = useState<Document[]>([]);
  const [doc, setDoc] = useState<Document | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [draftText, setDraftText] = useState('');
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [error, setError] = useState('');
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [sourceFormat, setSourceFormat] = useState('');
  const [run, setRun] = useState<Run | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [decisions, setDecisions] = useState<Record<number, Decision>>({});
  const [manualEdit, setManualEdit] = useState(false);
  const [question, setQuestion] = useState('');
  const [selection, setSelection] = useState('');
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [undo, setUndo] = useState<string[]>([]);
  const [exportOpen, setExportOpen] = useState(false);
  const [resultsTab, setResultsTab] = useState<'results' | 'recent'>('results');
  const [toast, setToast] = useState('');
  const exportMenu = useRef<HTMLDivElement>(null);
  const [exportView, setExportView] = useState<'main' | 'files'>('main');
  const input = useRef<HTMLInputElement>(null);
  const documentId = useRef<string | null>(null);
  const dirty = doc ? title !== doc.title || content !== doc.content : draftText.length > 0;
  const locked = busy || aiBusy;
  const stale = !!run && !!doc && run.document_version !== doc.version;

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    localStorage.setItem('docagent-language', language);
  }, [language]);
  useEffect(() => {
    document.documentElement.dataset.theme = design;
    localStorage.setItem('docagent-design', design);
  }, [design]);
  useEffect(() => {
    if (!designOpen) return;
    designInput.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDesignOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [designOpen]);
  useEffect(() => {
    if (!exportOpen) return;
    exportMenu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !exportMenu.current?.parentElement?.contains(event.target as Node)) setExportOpen(false);
    };
    window.addEventListener('keydown', close);
    window.addEventListener('mousedown', close);
    return () => { window.removeEventListener('keydown', close); window.removeEventListener('mousedown', close); };
  }, [exportOpen]);
  useEffect(() => {
    if (exportOpen) exportMenu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
  }, [exportView, exportOpen]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    api<User>('/auth/me').then(setUser).catch(error => {
      if (!(error instanceof ApiError && error.status === 401)) setError(error.message);
    }).finally(() => setChecking(false));
  }, []);
  useEffect(() => {
    if (user) api<Document[]>('/documents').then(setDocuments).catch(e => setError(e.message));
  }, [user]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty || locked) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, locked]);

  async function perform(task: () => Promise<void>) {
    setBusy(true); setError('');
    try { await task(); } catch (e) { setError(e instanceof Error ? e.message : t.error); }
    finally { setBusy(false); }
  }
  function mayLeave() { return !dirty || window.confirm(t.discard); }
  function chooseDesign(id: DesignId) {
    setDesign(id);
    setDesignOpen(false);
    setDesignCommand('');
    setDesignError('');
    setError(current => current === t.designInvalid ? '' : current);
  }
  function submitDesignCommand(value: string) {
    const chosen = designFromCommand(value);
    if (!chosen) { setDesignError(t.designInvalid); return false; }
    chooseDesign(chosen.id);
    return true;
  }
  function load(item: Document) {
    documentId.current = item.id;
    setDoc(item); setTitle(item.title); setContent(item.content);
    setDraftText('');
    setRun(null); setRuns([]); setDecisions({}); setManualEdit(false);
    setVersions(null); setUndo([]); setQuestion(''); setSelection(''); setError('');
    setImportWarnings([]); setSourceFormat(item.source_format || '');
    api<Run[]>(`/documents/${item.id}/runs`).then(result => {
      if (documentId.current === item.id) setRuns(result);
    }).catch(e => { if (documentId.current === item.id) setError(e.message); });
  }
  function updateList(item: Document) {
    setDocuments(list => [item, ...list.filter(d => d.id !== item.id)]);
  }
  async function save(): Promise<Document> {
    if (!doc) throw new Error(t.error);
    if (!dirty) return doc;
    const saved = await api<Document>(`/documents/${doc.id}`, {
      method: 'PUT', body: JSON.stringify({ title: title.trim() || t.untitled, content, version: doc.version }),
    });
    setDoc(saved); setTitle(saved.title); updateList(saved);
    return saved;
  }
  async function create(text = '', name = t.untitled, fromDraft = false) {
    if (!fromDraft && !mayLeave()) return;
    await perform(async () => {
      const item = await api<Document>('/documents', { method: 'POST', body: JSON.stringify({ title: name, content: text }) });
      updateList(item); load(item);
    });
  }
  /** The first line of a sample is its title: keep it out of the body so it is not shown twice. */
  function createSample(lang: Language) {
    const [first, ...rest] = samples[lang].split('\n');
    return create(rest.join('\n').replace(/^\s+/, ''), first.trim());
  }
  async function act(action: Action) {
    if (!doc || !content.trim() || locked) return;
    setAiBusy(true); setError(''); setRun(null);
    try {
      const saved = await save();
      const result = await api<Run>(`/documents/${saved.id}/run`, {
        method: 'POST',
        body: JSON.stringify({
          action, language, version: saved.version,
          request: question, selection,
        }),
      });
      setRun(result); setRuns(list => [result, ...list].slice(0, 20));
      setDecisions({}); setManualEdit(false); setUndo([]); setQuestion('');
    } catch (e) { setError(e instanceof Error ? e.message : t.error); }
    finally { setAiBusy(false); }
  }
  function accept(index: number) {
    const suggestion = run?.result.suggestions[index];
    if (!suggestion || stale || manualEdit || locked || decisions[index]) return;
    if (!uniqueOccurrence(content, suggestion.original)) { setError(t.conflict); return; }
    setUndo(list => [...list, content]);
    setContent(content.replace(suggestion.original, () => suggestion.replacement));
    setDecisions(list => ({ ...list, [index]: 'accepted' }));
  }
  async function importFile(file?: File) {
    if (!file || !mayLeave()) return;
    await perform(async () => {
      if (file.size > 8 * 1024 * 1024) throw new Error(t.formats);
      const form = new FormData(); form.append('file', file);
      const parsed = await api<ImportedDocument>('/import', { method: 'POST', body: form });
      const item = await api<Document>('/documents', {
        method: 'POST',
        body: JSON.stringify({ title: parsed.title, content: parsed.content, source_format: parsed.format }),
      });
      updateList(item); load(item);
      setImportWarnings(parsed.warnings);
      setSourceFormat(parsed.format);
    });
  }
  function saveBlob(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = name;
    document.body.appendChild(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  async function download(format: string) {
    if (format === 'json') {
      saveBlob(new Blob([JSON.stringify({ title, content, savedVersion: doc?.version, hasUnsavedChanges: dirty, language }, null, 2)], { type: 'application/json;charset=utf-8' }),
        `${title.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 80) || 'document'}.json`);
      return;
    }
    await perform(async () => {
      const file = await requestFile('/export', {
        method: 'POST',
        body: JSON.stringify({ title: title.trim() || t.untitled, content, format }),
      }, apiBase);
      saveBlob(file.blob, file.filename);
    });
  }
  /** Export without a file: clipboard copies and an in-browser PDF preview. */
  async function copyToClipboard(text: string) {
    setExportOpen(false);
    try {
      await navigator.clipboard.writeText(text);
      setToast(t.copied);
    } catch {
      setError(t.copyFailed);
    }
  }
  async function previewPdf() {
    setExportOpen(false);
    // Open the tab synchronously so the click is not treated as an unsolicited pop-up.
    const tab = window.open('', '_blank');
    if (!tab) { setError(t.popupBlocked); return; }
    await perform(async () => {
      try {
        const file = await requestFile('/export', {
          method: 'POST',
          body: JSON.stringify({ title: title.trim() || t.untitled, content, format: 'pdf' }),
        }, apiBase);
        const url = URL.createObjectURL(file.blob);
        tab.location.href = url;
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } catch (e) { tab.close(); throw e; }
    });
  }
  function downloadResult(format: 'md' | 'json') {
    if (!run) return;
    const text = format === 'json'
      ? JSON.stringify({ documentId: doc?.id, sourceVersion: run.document_version, action: run.action, status: 'proposal', result: run.result }, null, 2)
      : `> ${t.proposal} · v${run.document_version}\n\n${resultMarkdown(run.result, language)}`;
    const url = URL.createObjectURL(new Blob([text], { type: format === 'json' ? 'application/json;charset=utf-8' : 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `docagent-${run.action}-v${run.document_version}.${format}`;
    link.click(); URL.revokeObjectURL(url);
  }

  const languageSelect = (
    <select aria-label="Langue / Language / اللغة" value={language} onChange={e => setLanguage(e.target.value as Language)} disabled={locked}>
      <option value="fr">Français</option><option value="en">English</option><option value="ar">العربية</option>
    </select>
  );
  const designTrigger = (
    <button type="button" className="design-trigger" onClick={() => setDesignOpen(true)} aria-label={t.designs} title={t.designHint}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" /><circle cx="8" cy="9" r="1" /><circle cx="15" cy="8" r="1" /><circle cx="7" cy="15" r="1" /><path d="M15 14a2 2 0 1 0 4 0c0-1.1-.9-2-2-2s-2 .9-2 2Z" />
      </svg>
      {t.designs} <span className="design-number" dir="ltr">/{design}</span>
    </button>
  );
  const designGallery = designOpen && (
    <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setDesignOpen(false); }}>
      <section className="design-modal" role="dialog" aria-modal="true" aria-labelledby="design-title">
        <div className="modal-heading">
          <div><h2 id="design-title">{t.designTitle}</h2><p>{t.designIntro}</p></div>
          <button type="button" onClick={() => setDesignOpen(false)} aria-label={t.close}>×</button>
        </div>
        <div className="design-grid">
          {designs.map(option => <button type="button" key={option.id} className={`design-card ${design === option.id ? 'selected' : ''}`}
            aria-pressed={design === option.id} aria-label={`/${option.id} · ${option.name[language]}`}
            onClick={() => chooseDesign(option.id)}
            style={{ '--d-bg': option.swatches[0], '--d-accent': option.swatches[1], '--d-hi': option.swatches[2] } as CSSProperties}>
            <span className="design-preview" aria-hidden="true">
              <span className="dp-side" /><span className="dp-line" /><span className="dp-line" /><span className="dp-card" /><span className="dp-dot" />
            </span>
            <span className="design-card-copy"><strong><kbd dir="ltr">/{option.id}</kbd> {option.name[language]}</strong>
              <small>{option.tagline[language]}</small></span>
            {design === option.id && <span className="design-check" title={t.designCurrent} aria-hidden="true">✓</span>}
          </button>)}
        </div>
        <form className="design-command" onSubmit={event => { event.preventDefault(); submitDesignCommand(designCommand); }}>
          <label htmlFor="docagent-design-command">{t.designCommand}</label>
          <input ref={designInput} id="docagent-design-command" dir="ltr" value={designCommand} maxLength={3}
            placeholder="/5" onChange={event => { setDesignCommand(event.target.value); setDesignError(''); }}
            aria-describedby="design-command-hint" aria-invalid={!!designError} />
          <button className="primary" type="submit">{t.designApply}</button>
        </form>
        <small className="design-hint" id="design-command-hint">{designError || t.designHint}</small>
      </section>
    </div>
  );
  const uploadIcon = (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 16V3m-5 5 5-5 5 5M4 15v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5" />
    </svg>
  );
  const downloadIcon = (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v12m-5-5 5 5 5-5M5 21h14" />
    </svg>
  );
  const fileIcon = (
    <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h5" />
    </svg>
  );
  const historyIcon = (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" />
    </svg>
  );
  const undoIcon = (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" />
    </svg>
  );
  const plusIcon = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
  );
  const sparkIcon = (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2z" /></svg>
  );
  const logoutIcon = (
    <svg className="flip-rtl" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg>
  );
  const checkIcon = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
  );
  const lockIcon = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
  );
  const copyIcon = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" /></svg>
  );
  const caretIcon = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
  );
  const externalIcon = (
    <svg className="flip-rtl" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 3h7v7M10 14 21 3M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5" /></svg>
  );
  const arrowUpIcon = (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
  );
  const backIcon = (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M11 18l-6-6 6-6" /></svg>
  );
  const brand = <div className="brand"><span className="brand-first">D</span>ocAgent</div>;
  const arrowIcon = (
    <svg className="flip-rtl" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
  );
  const actionIcons = [
    <svg key="analyze" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.6-3.6M8 11h6M11 8v6" /></svg>,
    <svg key="correct" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>,
    <svg key="verify" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" /><path d="m9 12 2 2 4-4" /></svg>,
    <svg key="structure" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h16M4 12h10M4 18h7" /><path d="M18 14v6m-3-3h6" /></svg>,
    <svg key="summarize" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z" /><path d="M19 16v4m-2-2h4" /></svg>,
  ];
  const commonExports = [
    { value: 'pdf', label: 'PDF (.pdf)' },
    { value: 'docx', label: 'Word (.docx)' },
    { value: 'xlsx', label: 'Excel (.xlsx)' },
    { value: 'pptx', label: 'PowerPoint (.pptx)' },
    { value: 'odt', label: 'OpenDocument texte (.odt)' },
    { value: 'ods', label: 'OpenDocument tableau (.ods)' },
    { value: 'rtf', label: 'RTF (.rtf)' },
    { value: 'html', label: 'HTML (.html)' },
    { value: 'htm', label: 'HTML (.htm)' },
    { value: 'csv', label: 'CSV (.csv)' },
    { value: 'xml', label: 'XML (.xml)' },
    { value: 'txt', label: 'Texte (.txt)' },
    { value: 'md', label: 'Markdown (.md)' },
    { value: 'xls', label: 'Excel 97-2003 (.xls)' },
    { value: 'doc', label: 'Word 97-2003 (.doc → .docx)' },
    { value: 'ppt', label: 'PowerPoint 97-2003 (.ppt → .pptx)' },
    { value: 'json', label: 'JSON (.json)' },
  ];
  const originalLabel = sourceFormat === 'doc' ? '.doc → .docx'
    : sourceFormat === 'ppt' ? '.ppt → .pptx'
    : `.${sourceFormat}`;
  if (checking) return <div className="loading-screen">{t.loading}</div>;
  if (!user) return (
    <div className="auth-shell">
      <section className="auth-story">
        {brand}
        <div className="story-content"><span className="eyebrow">{t.welcome}</span>
          <h1>{t.authTitle}</h1><p>{t.authText}</p>
          <div className="story-features">{[t.authFeature1, t.authFeature2, t.authFeature3].map(text => <div key={text}>{checkIcon}{text}</div>)}</div>
        </div>
      </section>
      <section className="auth-form-section">
        <div className="auth-language">{designTrigger}{languageSelect}</div>
        <form className="auth-form" onSubmit={e => {
          e.preventDefault();
          void perform(async () => {
            const result = await api<User>(`/auth/${register ? 'register' : 'login'}`, { method: 'POST', body: JSON.stringify({ email, password }) });
            setPassword(''); setRegister(false); setUser(result);
          });
        }}>
          <span className="eyebrow">DOCAGENT</span><h2>{register ? t.register : t.signin}</h2>
          <p className="muted">{t.savedHint}</p>
          {error && <div className="error" role="alert">{error}</div>}
          <label>{t.email}<input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required maxLength={254} /></label>
          <label>{t.password}<input type="password" autoComplete={register ? 'new-password' : 'current-password'} value={password} onChange={e => setPassword(e.target.value)} required minLength={10} maxLength={128} /></label>
          <small className="muted">{t.passwordHelp}</small>
          <button className="primary auth-submit" disabled={locked}>{locked ? t.loading : register ? t.register : t.signin}{!locked && arrowIcon}</button>
          <button className="text-button" type="button" disabled={locked} onClick={() => { setRegister(!register); setError(''); }}>{register ? t.signin : t.register}</button>
          <p className="privacy-note">{lockIcon}<span>{t.consent}</span></p>
        </form>
      </section>
      {designGallery}
    </div>
  );

  const issueCounts = run ? run.result.issues.reduce<Record<string, number>>((acc, issue) => {
    const key = issue.kind ?? issue.severity; acc[key] = (acc[key] ?? 0) + 1; return acc;
  }, {}) : {};
  const countChips = Object.entries(issueCounts).map(([key, count]) =>
    <span key={key} className={`count-chip ${key}`}><span className="dot" />{count} · {t[`kind_${key}` as `kind_${'contradiction'}`]}</span>);
  const logout = () => {
    if (!mayLeave()) return;
    void perform(async () => {
      await api('/auth/logout', { method: 'POST' });
      setUser(null); setDoc(null); setDocuments([]); documentId.current = null;
      setContent(''); setDraftText(''); setTitle(''); setRun(null); setRuns([]); setVersions(null); setUndo([]); setQuestion(''); setSourceFormat('');
    });
  };
  const openHistory = () => { if (doc) void perform(async () => setVersions(await api<Version[]>(`/documents/${doc.id}/versions`))); };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        {brand}
        <button className="new-button" disabled={locked} onClick={() => void create()}>{plusIcon} {t.newDoc}</button>
        <div className="sidebar-tools">
          <button disabled={locked} title={t.formats} onClick={() => input.current?.click()}>{uploadIcon} {t.import}</button>
          <select aria-label={t.examples} value="" disabled={locked} onChange={e => { const lang = e.target.value as Language; if (lang) void createSample(lang); }}>
            <option value="">{t.examples}</option><option value="fr">Français</option><option value="en">English</option><option value="ar">العربية</option>
          </select>
          <input ref={input} type="file" accept={importAccept} hidden onChange={e => { void importFile(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
        <div className="sidebar-heading">{t.recentDocs}<span>{documents.length}</span></div>
        <nav aria-label={t.documents}>
          {documents.map(item => <button className={`doc-link ${doc?.id === item.id ? 'active' : ''}`} key={item.id} disabled={locked} onClick={() => { if (mayLeave()) load(item); }}>
            <span className="doc-icon">{fileIcon}</span><span><strong dir="auto">{item.title}</strong><small>v{item.version} · {new Date(item.updated_at).toLocaleDateString(language)}</small></span>
          </button>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="privacy-card">{lockIcon}<p>{t.privacy}</p></div>
          <div className="user-row">
            <span className="avatar" aria-hidden="true">{user.email[0].toUpperCase()}</span>
            <span className="user-name" title={user.email}>{user.email}</span>
            <button className="sidebar-logout" disabled={locked} aria-label={t.signout} title={t.signout} onClick={logout}>{logoutIcon}</button>
          </div>
          <div className="user-settings">{languageSelect}{designTrigger}</div>
        </div>
      </aside>
      <main className="workspace">
        <header className="topbar">
          <div className="topbar-title"><strong dir="auto">{doc ? (title.trim() || t.untitled) : t.documents}</strong>
            {doc && <><span className="version-pill">v{doc.version}</span>
              <span className={`save-status ${dirty ? 'dirty' : ''}`}>{dirty ? <span className="status-dot" /> : checkIcon}{dirty ? t.unsaved : t.saved}</span>
              {dirty && <button className="save-button" disabled={locked} onClick={() => void perform(async () => { await save(); })}>{t.save}</button>}</>}
          </div>
          {doc && <div className="topbar-controls">
            <div className="view-tabs" role="group">
              <button type="button" className="on" aria-pressed="true">{t.editTab}</button>
              <button type="button" className="toolbar-history" disabled={locked} onClick={openHistory}>{t.history}</button>
            </div>
            <button className="icon-button" disabled={locked || !undo.length} title={t.undo} aria-label={t.undo} onClick={() => {
              setContent(undo[undo.length - 1]); setUndo(list => list.slice(0, -1)); setManualEdit(true);
            }}>{undoIcon}</button>
            <div className="export-menu-wrap">
              <button type="button" className="primary export-trigger" aria-haspopup="menu" aria-expanded={exportOpen} disabled={locked || !content.trim()}
                onClick={() => { setExportView('main'); setExportOpen(open => !open); }}>{downloadIcon} {t.export} {caretIcon}</button>
              {exportOpen && <div className="export-menu" role="menu" aria-label={t.exportMenu} ref={exportMenu}
                onKeyDown={event => {
                  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                  event.preventDefault();
                  const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
                  const index = items.indexOf(document.activeElement as HTMLButtonElement);
                  items[(index + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
                }}>
                {exportView === 'files' ? <>
                  <button type="button" role="menuitem" className="menu-back" onClick={() => setExportView('main')}><span className="flip-rtl">{backIcon}</span><span><strong>{t.downloadFile}</strong><small>{t.exportHint}</small></span></button>
                  <hr />
                  <div className="format-list">
                    {sourceFormat && <button type="button" role="menuitem" data-format={sourceFormat} onClick={() => { setExportOpen(false); void download(sourceFormat); }}><span><strong>{t.originalFormat}</strong><small>{originalLabel}</small></span></button>}
                    {commonExports.filter(option => option.value !== sourceFormat).map(option =>
                      <button type="button" role="menuitem" key={option.value} data-format={option.value} onClick={() => { setExportOpen(false); void download(option.value); }}><span><strong>{option.label}</strong></span></button>)}
                  </div>
                </> : <>
                  <span className="export-menu-title">{t.exportMenu}</span>
                  <button type="button" role="menuitem" onClick={() => void copyToClipboard(content)}>{copyIcon}<span><strong>{t.copyText}</strong><small>{t.copyTextHint}</small></span><kbd>Ctrl C</kbd></button>
                  <button type="button" role="menuitem" onClick={() => void copyToClipboard(`# ${title.trim() || t.untitled}\n\n${content}`)}>{fileIcon}<span><strong>{t.copyMd}</strong><small>{t.copyMdHint}</small></span></button>
                  <button type="button" role="menuitem" onClick={() => void previewPdf()}>{externalIcon}<span><strong>{t.pdfPreview}</strong><small>{t.pdfPreviewHint}</small></span></button>
                  {run && <button type="button" role="menuitem" onClick={() => void copyToClipboard(`> ${t.proposal} · v${run.document_version}\n\n${resultMarkdown(run.result, language)}`)}>{sparkIcon}<span><strong>{t.copyRun}</strong><small>{t.copyRunHint}</small></span></button>}
                  <hr />
                  <button type="button" role="menuitem" data-action="files" onClick={() => setExportView('files')}>{downloadIcon}<span><strong>{t.downloadFile}</strong><small>{t.downloadFileHint}</small></span></button>
                </>}
              </div>}
            </div>
          </div>}
        </header>
        <div className="workspace-body">
          {toast && <div className="toast" role="status">{checkIcon}{toast}</div>}
          {error && <div className="error global-error" role="alert">{error}<button onClick={() => setError('')} aria-label={t.close}>×</button></div>}
          {importWarnings.length > 0 && <aside className="notice import-warnings" role="status"><strong>{t.extractionNotes}</strong><ul>{importWarnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul><button aria-label={t.close} onClick={() => setImportWarnings([])}>×</button></aside>}
          {!doc ? <>
            <div className="page-heading"><div><h1>{t.documents}</h1><p>{t.editorHint}</p></div></div>
            <section className="empty-workspace">
              <div className="empty-copy">
                <h2>{t.emptyTitle}</h2><p>{t.emptyText}</p>
                <div className="empty-points">
                  {[t.authFeature1, t.authFeature2, t.authFeature3].map(feature => <div key={feature}>{checkIcon}{feature}</div>)}
                </div>
              </div>
              <div className="empty-composer">
                <form className="text-composer" onSubmit={e => {
                  e.preventDefault();
                  if (draftText.trim()) void create(draftText, t.untitled, true);
                }}>
                  <label htmlFor="docagent-draft">{t.editor}</label>
                  <textarea id="docagent-draft" aria-describedby="docagent-import-formats" value={draftText} onChange={e => setDraftText(e.target.value)}
                    placeholder={t.placeholder} maxLength={40000} disabled={locked} dir="auto" />
                  <div className="composer-toolbar">
                    <button className="upload-icon-button" type="button" disabled={locked} onClick={() => input.current?.click()} aria-label={t.import} title={`${t.import} — ${t.formats}`}>
                      {uploadIcon}<span>{t.import}</span>
                    </button>
                    <span className="composer-count">{draftText.length.toLocaleString(language)} / 40 000</span>
                    <button className="primary" disabled={locked || !draftText.trim()} type="submit">{locked ? t.loading : t.start}{!locked && arrowIcon}</button>
                  </div>
                </form>
                <div className="empty-meta">
                  <button className="text-button" disabled={locked} onClick={() => void createSample(language)}>{t.example}</button>
                  <small id="docagent-import-formats" className="muted">{t.formats}</small>
                </div>
                <details className="import-format-help"><summary>{t.supportedFormats}</summary><p>{importAccept.replace(/,/g, ' · ')}</p><small>{t.extractionHint}</small></details>
              </div>
            </section>
          </> : <div className="editor-layout">
              <section className="editor-panel">
                <div className="panel-label">
                  <span>{t.editor}</span>
                  {sourceFormat && <span className="source-format" title={t.contentOnly}>.{sourceFormat}</span>}
                  <span className="panel-count">{content.length.toLocaleString(language)} / 40 000 {t.chars}</span>
                </div>
                <textarea className="document-title" rows={1} aria-label={t.title} value={title} maxLength={160} disabled={locked} dir="auto"
                  onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} onChange={e => setTitle(e.target.value.replace(/\n/g, ' '))} />
                <p className="doc-meta">{sourceFormat && <>{t.importedFrom} .{sourceFormat} · </>}{t.modifiedOn} {new Date(doc.updated_at).toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' })}{sourceFormat && <> · {t.contentOnly}</>}</p>
                <textarea className="document-editor" aria-label={t.editor} placeholder={t.placeholder} value={content} maxLength={40000} disabled={locked} dir="auto"
                  onChange={e => { setContent(e.target.value); setManualEdit(true); setSelection(''); }}
                  onSelect={e => { const el = e.currentTarget; setSelection(el.value.substring(el.selectionStart, el.selectionEnd)); }} />
                <div className="editor-footer">
                  <div className="footer-counts">{countChips}</div>
                  <button className="danger-text" disabled={locked} onClick={() => {
                    if (!window.confirm(t.deleteConfirm)) return;
                    void perform(async () => {
                      await api(`/documents/${doc.id}`, { method: 'DELETE' });
                      setDocuments(list => list.filter(d => d.id !== doc.id)); setDoc(null); documentId.current = null;
                    });
                  }}>{t.delete}</button>
                </div>
              </section>
              <section className="assistant-panel">
                <div className="assistant-header"><div><span className="ai-symbol">{sparkIcon}</span><strong>{t.assistant}</strong></div></div>
                <div className="action-grid">
                  {mainActions.map((action, i) => <button key={action} title={t[`${action}Help`]}
                    className={run?.action === action ? 'current' : ''} aria-pressed={run?.action === action}
                    disabled={locked || !content.trim()} onClick={() => { setResultsTab('results'); void act(action); }}>
                    <span>{actionIcons[i]}</span>{t[action]}
                  </button>)}
                </div>
                <div className="assist-tabs" role="tablist">
                  <button type="button" role="tab" aria-selected={resultsTab === 'results'} onClick={() => setResultsTab('results')}>{t.resultsTab}{run && <span className="count">{run.result.issues.length + run.result.suggestions.length}</span>}</button>
                  <button type="button" role="tab" aria-selected={resultsTab === 'recent'} onClick={() => setResultsTab('recent')}>{t.recent}<span className="count">{runs.length}</span></button>
                </div>
                <div className="assistant-results" aria-live="polite">
                  {resultsTab === 'recent' ? <div className="recent-list">{runs.length === 0 ? <p className="muted">{t.noRuns}</p>
                    : runs.map(item => <button key={item.id} disabled={locked || dirty} onClick={() => { setRun(item); setDecisions({}); setManualEdit(false); setResultsTab('results'); }}>
                      <strong>{t[item.action]}</strong><small>v{item.document_version} · {new Date(item.created_at).toLocaleString(language)}</small></button>)}</div>
                  : aiBusy ? <div className="result-empty"><div className="spinner" /><h3>{t.running}</h3><p>{t.runningHelp}</p></div>
                    : !run ? <div className="result-empty"><span className="large-spark">{sparkIcon}</span><h3>{t.ready}</h3><p>{t.readyText}</p></div>
                    : <div className="result-content">
                      <div className="result-meta">{t[run.action]} <span>v{run.document_version}</span></div>
                      {(stale || manualEdit) && <div className="notice">{stale ? t.stale : t.manual}</div>}
                      {(run.action === 'verify' || run.result.issues.length > 0) && <div className="issue-summary">
                        <strong>{t.toReview}</strong>
                        <div>{countChips.length ? countChips : <span className="muted">{t.noIssues}</span>}</div>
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
                            <button disabled={locked || stale || manualEdit} onClick={() => setDecisions(list => ({ ...list, [index]: 'rejected' }))}>{t.reject}</button>
                          </>}</div>
                        </article>)}</>}
                      <div className="result-export"><span>{t.resultExport}</span><button disabled={locked} onClick={() => downloadResult('md')}>Markdown</button><button disabled={locked} onClick={() => downloadResult('json')}>JSON</button></div>
                    </div>}
                </div>
                <form className="chat-box" onSubmit={e => {
                  e.preventDefault();
                  if (/^\/\d+$/.test(question.trim())) {
                    if (submitDesignCommand(question)) setQuestion('');
                    else setError(t.designInvalid);
                    return;
                  }
                  if (question.trim()) void act('chat');
                }}>
                  <label htmlFor="docagent-request" className="visually-hidden">{t.instruction}</label>
                  {selection && <small className="selection-note">{t.selection}</small>}
                  <div><textarea id="docagent-request" rows={1} aria-label={t.instruction} aria-describedby="docagent-instruction-help" placeholder={t.question} value={question} maxLength={2000} disabled={locked} onChange={e => setQuestion(e.target.value)} />
                    <button className="primary" aria-label={t.send} title={t.send} disabled={locked || !question.trim() || (!content.trim() && !/^\/\d+$/.test(question.trim()))}>{arrowUpIcon}</button></div>
                  <small id="docagent-instruction-help">{t.instructionHelp}</small>
                </form>
              </section>
            </div>}
        </div>
      </main>
      {designGallery}
      {versions && <div className="modal-backdrop"><section className="history-modal" role="dialog" aria-modal="true" aria-label={t.history}>
        <div className="modal-heading"><h2>{t.history}</h2><button onClick={() => setVersions(null)} aria-label={t.close}>×</button></div>
        {versions.map(item => <article key={item.version}><div><strong>{t.version} {item.version}</strong><small>{new Date(item.created_at).toLocaleString(language)}</small></div>
          <details><summary dir="auto">{item.title}</summary><pre dir="auto">{item.content}</pre></details>
          <button disabled={locked || item.version === doc?.version} onClick={() => {
            if (!doc || !window.confirm(t.restoreConfirm) || !mayLeave()) return;
            void perform(async () => {
              const restored = await api<Document>(`/documents/${doc.id}`, { method: 'PUT', body: JSON.stringify({ title: item.title, content: item.content, version: doc.version }) });
              updateList(restored); load(restored);
            });
          }}>{t.restore}</button>
        </article>)}
        <button onClick={() => setVersions(null)}>{t.close}</button>
      </section></div>}
    </div>
  );
}
