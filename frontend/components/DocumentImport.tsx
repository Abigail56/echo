import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/router';
import { importKnowledgeDocument, isUnauthorizedError } from '../lib/api';

const MAX_FILE_SIZE = 2 * 1024 * 1024;
const SUPPORTED_EXTENSIONS = ['.pdf', '.txt', '.md'];

export default function DocumentImport({ echoId, onImported, onBusyChange }: {
  echoId: string;
  onImported: (notice: string) => Promise<unknown> | void;
  onBusyChange: (busy: boolean) => void;
}) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [visibility, setVisibility] = useState<'private' | 'public'>('private');
  const [confirmPublic, setConfirmPublic] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    if (!SUPPORTED_EXTENSIONS.some(extension => file.name.toLowerCase().endsWith(extension))) {
      setError('Choose a PDF, TXT or Markdown file.');
      return;
    }
    if (file.size > MAX_FILE_SIZE) { setError('Choose a file smaller than 2 MB.'); return; }
    if (visibility === 'public' && !confirmPublic) { setError('Confirm that this extracted knowledge can be shared publicly.'); return; }
    setBusy(true);
    onBusyChange(true);
    setError('');
    setNotice('');
    try {
      const result = await importKnowledgeDocument(echoId, file, visibility, confirmPublic);
      setNotice(result.notice);
      setFile(null);
      setVisibility('private');
      setConfirmPublic(false);
      const input = document.getElementById(`knowledge-file-${echoId}`) as HTMLInputElement | null;
      if (input) input.value = '';
      await onImported(result.notice);
    } catch (cause) {
      if (isUnauthorizedError(cause)) {
        void router.replace('/login');
      } else {
        setError(cause instanceof Error ? cause.message : 'Document import failed.');
      }
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }

  return <section className="document-import-v11" aria-labelledby="document-import-heading">
    <div className="document-import-intro">
      <span className="echo-overline">DOCUMENT KNOWLEDGE</span>
      <h2 id="document-import-heading">Import from a document</h2>
      <p>PDF, TXT or Markdown · max 2 MB · up to 10 PDF pages and 30,000 characters. Scanned PDFs are not supported; original files are not stored.</p>
    </div>
    <form className="form" onSubmit={event => void submit(event)}>
      <label htmlFor={`knowledge-file-${echoId}`}>Choose a document
        <input id={`knowledge-file-${echoId}`} type="file" accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
          required onChange={event => { setFile(event.target.files?.[0] || null); setError(''); setNotice(''); }} />
      </label>
      {file ? <p className="document-import-file">Selected: {file.name} · {(file.size / 1024).toFixed(0)} KB</p> : null}
      <label>Visibility
        <select value={visibility} onChange={event => { setVisibility(event.target.value as 'private' | 'public'); setConfirmPublic(false); }}>
          <option value="private">Private — owner chat only</option>
          <option value="public">Public — may be used in visitor replies</option>
        </select>
      </label>
      {visibility === 'public' ? <label className="document-import-confirm">
        <input type="checkbox" checked={confirmPublic} onChange={event => setConfirmPublic(event.target.checked)} />
        <span>I reviewed this document and approve all imported sections for public ECHO responses.</span>
      </label> : <p className="document-import-private">Default: private. Every imported section can be edited or deleted in the memory library.</p>}
      {error ? <p className="error" role="alert">{error}</p> : null}
      {notice ? <p className="voice-status" role="status">{notice}</p> : null}
      <button className="button" type="submit" disabled={!file || busy || (visibility === 'public' && !confirmPublic)}>
        {busy ? 'Extracting text…' : 'Import knowledge ↗'}
      </button>
    </form>
  </section>;
}
