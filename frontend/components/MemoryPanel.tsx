import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { isUnauthorizedError, studio, type KnowledgeDocument, type MemoryCategory, type MemoryRecord, type MemoryVisibility } from '../lib/api';
import DocumentImport from './DocumentImport';

type EntryMode = 'manual' | 'teach';
type EntryStep = 'write' | 'review';

const categories: Array<{ value: MemoryCategory; label: string }> = [
  { value: 'about_me', label: 'About Me' },
  { value: 'career', label: 'Career' },
  { value: 'education', label: 'Education' },
  { value: 'projects', label: 'Projects' },
  { value: 'preferences', label: 'Preferences' },
  { value: 'goals', label: 'Goals' },
  { value: 'business', label: 'Business' },
  { value: 'instructions', label: 'Instructions' },
  { value: 'general', label: 'General' },
];

function categoryName(category: MemoryCategory): string {
  return categories.find(item => item.value === category)?.label || 'General';
}

function errorMessage(cause: unknown, fallback = 'Something went wrong.'): string {
  return cause instanceof Error ? cause.message : fallback;
}

function savedDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleDateString();
}

export default function MemoryPanel({ echoId }: { echoId: string }) {
  const router = useRouter();
  const [items, setItems] = useState<MemoryRecord[]>([]);
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<MemoryCategory | 'all'>('all');
  const [visibilityFilter, setVisibilityFilter] = useState<MemoryVisibility | 'all'>('all');
  const [loading, setLoading] = useState(true);
  const [documentsError, setDocumentsError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [entryMode, setEntryMode] = useState<EntryMode>('manual');
  const [entryStep, setEntryStep] = useState<EntryStep>('write');
  const [entryOpen, setEntryOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [selectedMemoryId, setSelectedMemoryId] = useState<string | null>(null);
  const [detailEditing, setDetailEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [entryError, setEntryError] = useState('');
  const [detailError, setDetailError] = useState('');

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [visibility, setVisibility] = useState<MemoryVisibility>('private');
  const [category, setCategory] = useState<MemoryCategory>('about_me');
  const [confirmPublic, setConfirmPublic] = useState(false);

  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editVisibility, setEditVisibility] = useState<MemoryVisibility>('private');
  const [editCategory, setEditCategory] = useState<MemoryCategory>('general');
  const [confirmEditPublic, setConfirmEditPublic] = useState(false);

  const addMenuRef = useRef<HTMLDetailsElement>(null);
  const entryDialogRef = useRef<HTMLDialogElement>(null);
  const importDialogRef = useRef<HTMLDialogElement>(null);
  const detailDialogRef = useRef<HTMLDialogElement>(null);

  const selectedMemory = items.find(memory => memory.id === selectedMemoryId);
  const documentsById = useMemo(() => new Map(documents.map(document => [document.id, document])), [documents]);

  const refreshMemories = useCallback(async (): Promise<boolean> => {
    setLoading(true);
    try {
      setItems(await studio.memories(echoId));
      setError('');
      return true;
    } catch (cause) {
      if (isUnauthorizedError(cause)) void router.replace('/login');
      else setError(errorMessage(cause, 'Could not load your knowledge.'));
      return false;
    } finally {
      setLoading(false);
    }
  }, [echoId, router]);

  const refreshDocuments = useCallback(async () => {
    try {
      setDocuments(await studio.documents(echoId));
      setDocumentsError('');
    } catch (cause) {
      if (isUnauthorizedError(cause)) void router.replace('/login');
      else setDocumentsError(errorMessage(cause, 'Could not load document sources.'));
    }
  }, [echoId, router]);

  useEffect(() => {
    void refreshMemories();
    void refreshDocuments();
  }, [refreshDocuments, refreshMemories]);

  useEffect(() => {
    const dialog = entryDialogRef.current;
    if (!dialog) return;
    if (entryOpen && !dialog.open) dialog.showModal();
    if (!entryOpen && dialog.open) dialog.close();
  }, [entryOpen]);

  useEffect(() => {
    const dialog = importDialogRef.current;
    if (!dialog) return;
    if (importOpen && !dialog.open) dialog.showModal();
    if (!importOpen && dialog.open) dialog.close();
  }, [importOpen]);

  useEffect(() => {
    const dialog = detailDialogRef.current;
    if (!dialog) return;
    if (selectedMemoryId && !dialog.open) dialog.showModal();
    if (!selectedMemoryId && dialog.open) dialog.close();
  }, [selectedMemoryId]);

  function openEntry(mode: EntryMode) {
    if (addMenuRef.current) addMenuRef.current.open = false;
    setTitle('');
    setContent('');
    setVisibility('private');
    setCategory('about_me');
    setConfirmPublic(false);
    setEntryError('');
    setEntryMode(mode);
    setEntryStep('write');
    setEntryOpen(true);
  }

  function openImport() {
    if (addMenuRef.current) addMenuRef.current.open = false;
    setImportOpen(true);
  }

  async function saveEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (entryMode === 'teach' && entryStep === 'write') {
      setEntryStep('review');
      return;
    }
    if (busy) return;
    if (visibility === 'public' && !confirmPublic) {
      setEntryError('Confirm that this knowledge may be used in public ECHO replies.');
      return;
    }
    setBusy(true);
    setEntryError('');
    setNotice('');
    try {
      await studio.addMemory(echoId, { title: title.trim(), content: content.trim(), visibility, category });
      setEntryOpen(false);
      if (await refreshMemories()) setNotice('Knowledge saved.');
    } catch (cause) {
      if (isUnauthorizedError(cause)) void router.replace('/login');
      else setEntryError(errorMessage(cause, 'Could not save this knowledge.'));
    } finally {
      setBusy(false);
    }
  }

  function openDetails(memory: MemoryRecord) {
    setSelectedMemoryId(memory.id);
    setDetailEditing(false);
    setDetailError('');
    setEditTitle(memory.title);
    setEditContent(memory.content);
    setEditVisibility(memory.visibility);
    setEditCategory(memory.category || 'general');
    setConfirmEditPublic(memory.visibility === 'public');
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedMemory || busyId) return;
    if (editVisibility === 'public' && selectedMemory.visibility !== 'public' && !confirmEditPublic) {
      setDetailError('Confirm that this knowledge may be used in public ECHO replies.');
      return;
    }
    setBusyId(selectedMemory.id);
    setDetailError('');
    setNotice('');
    try {
      await studio.updateMemory(echoId, selectedMemory.id, {
        title: editTitle.trim(),
        content: editContent.trim(),
        visibility: editVisibility,
        category: editCategory,
      });
      setDetailEditing(false);
      if (await refreshMemories()) setNotice('Knowledge updated.');
    } catch (cause) {
      if (isUnauthorizedError(cause)) void router.replace('/login');
      else setDetailError(errorMessage(cause, 'Could not update this knowledge.'));
    } finally {
      setBusyId('');
    }
  }

  async function remove(memory: MemoryRecord) {
    if (busyId || !window.confirm(`Permanently delete “${memory.title}”? This cannot be undone.`)) return;
    setBusyId(memory.id);
    setDetailError('');
    setNotice('');
    try {
      await studio.removeMemory(echoId, memory.id);
      setSelectedMemoryId(null);
      if (await refreshMemories()) {
        await refreshDocuments();
        setNotice('Knowledge deleted.');
      }
    } catch (cause) {
      if (isUnauthorizedError(cause)) void router.replace('/login');
      else setDetailError(errorMessage(cause, 'Could not delete this knowledge.'));
    } finally {
      setBusyId('');
    }
  }

  const visibleItems = items.filter(memory => {
    const matchesSearch = `${memory.title} ${memory.content}`.toLowerCase().includes(search.trim().toLowerCase());
    const matchesCategory = categoryFilter === 'all' || (memory.category || 'general') === categoryFilter;
    const matchesVisibility = visibilityFilter === 'all' || memory.visibility === visibilityFilter;
    return matchesSearch && matchesCategory && matchesVisibility;
  });

  return <section className="echo-memory-center" aria-label="ECHO knowledge library">
    <header className="echo-brain-actions">
      <div>
        <label className="echo-brain-search">
          <span className="echo-brain-search-icon" aria-hidden="true">⌕</span>
          <input
            type="search"
            aria-label="Search your knowledge"
            placeholder="Search your knowledge..."
            value={search}
            onChange={event => setSearch(event.target.value)}
          />
        </label>
      </div>
      <label className="echo-brain-visibility">
        <span>Visibility</span>
        <select aria-label="Filter by visibility" value={visibilityFilter} onChange={event => setVisibilityFilter(event.target.value as MemoryVisibility | 'all')}>
          <option value="all">All</option>
          <option value="private">Private</option>
          <option value="public">Public</option>
        </select>
      </label>
      <details className="echo-add-knowledge" ref={addMenuRef}>
        <summary className="echo-add-knowledge-trigger" aria-haspopup="menu"><span aria-hidden="true">+</span> Add Knowledge</summary>
        <div className="echo-add-knowledge-menu" role="menu" aria-label="Add knowledge">
          <button type="button" role="menuitem" aria-label="Add manually" onClick={() => openEntry('manual')}>
            <strong>Add manually</strong><span>Write a fact or preference</span>
          </button>
          <button type="button" role="menuitem" aria-label="Teach ECHO" onClick={() => openEntry('teach')}>
            <strong>Teach ECHO</strong><span>Review what you want ECHO to remember</span>
          </button>
          <button type="button" role="menuitem" aria-label="Import from document" onClick={openImport}>
            <strong>Import from document</strong><span>Extract searchable knowledge from a file</span>
          </button>
        </div>
      </details>
    </header>

    {error ? <div className="echo-brain-error" role="alert"><span>{error}</span><button type="button" onClick={() => void refreshMemories()}>Retry</button></div> : null}
    {documentsError ? <p className="echo-brain-source-error" role="status">{documentsError} Imported source names may be unavailable.</p> : null}
    {notice ? <p className="echo-brain-notice" role="status">{notice}</p> : null}

    {loading ? <p className="echo-brain-loading" role="status">Loading your knowledge…</p> : null}
    {!loading && !items.length && !error ? <div className="echo-brain-empty">
      <div className="echo-brain-empty-mark" aria-hidden="true">E</div>
      <h2>Your knowledge starts here.</h2>
      <p>Teach ECHO about yourself or import information from a document.</p>
      <div>
        <button className="echo-button echo-button-primary" type="button" onClick={() => openEntry('teach')}>Teach ECHO</button>
        <button className="echo-button echo-button-secondary" type="button" onClick={openImport}>Upload file</button>
      </div>
    </div> : null}

    {!loading && items.length > 0 ? <>
      <nav className="echo-brain-categories" aria-label="Knowledge categories">
        <button type="button" aria-pressed={categoryFilter === 'all'} onClick={() => setCategoryFilter('all')}>All</button>
        {categories.map(item => <button key={item.value} type="button" aria-pressed={categoryFilter === item.value} onClick={() => setCategoryFilter(item.value)}>{item.label}</button>)}
      </nav>
      {!visibleItems.length ? <div className="echo-brain-no-results">
        <strong>No matching knowledge.</strong>
        <p>Try another search or filter.</p>
        <button type="button" onClick={() => { setSearch(''); setCategoryFilter('all'); setVisibilityFilter('all'); }}>Clear filters</button>
      </div> : <div className="echo-memory-list">
        {visibleItems.map(memory => <button
          key={memory.id}
          className="echo-memory-row"
          type="button"
          aria-label={`View ${memory.title} details`}
          onClick={() => openDetails(memory)}
        >
          <span className="echo-memory-row-main">
            <strong>{memory.title}</strong>
            <span className="echo-memory-row-preview">{memory.content}</span>
            <span className="echo-memory-row-meta">
              <span>{categoryName(memory.category || 'general')}</span>
              <span className={`echo-visibility-pill ${memory.visibility === 'public' ? 'is-public' : ''}`}>{memory.visibility === 'public' ? 'Public' : 'Private'}</span>
              {memory.document_id ? <span>From {documentsById.get(memory.document_id)?.title || 'imported document'}</span> : null}
            </span>
          </span>
          <span className="echo-memory-row-arrow" aria-hidden="true">↗</span>
        </button>)}
      </div>}
    </> : null}

    <dialog
      ref={entryDialogRef}
      className="echo-brain-dialog"
      aria-labelledby="knowledge-entry-heading"
      onClose={() => setEntryOpen(false)}
    >
      <form className="echo-brain-dialog-content" onSubmit={event => void saveEntry(event)}>
        <header className="echo-brain-dialog-heading">
          <div>
            <span className="echo-overline">{entryMode === 'teach' ? 'REVIEW BEFORE SAVING' : 'YOUR KNOWLEDGE'}</span>
            <h2 id="knowledge-entry-heading">{entryMode === 'teach' ? 'Teach ECHO' : 'Add knowledge'}</h2>
            <p>{entryMode === 'teach'
              ? entryStep === 'review' ? 'Confirm this is accurate before adding it to ECHO Brain.' : 'Write what ECHO should know. Nothing is saved until you review and approve it.'
              : 'Add a fact, preference, goal, or instruction.'}</p>
          </div>
          <button className="echo-dialog-close" type="button" aria-label="Close knowledge form" onClick={() => setEntryOpen(false)}>×</button>
        </header>
        {entryStep === 'write' ? <>
          <label>Title<input required minLength={2} maxLength={120} value={title} onChange={event => setTitle(event.target.value)} placeholder="e.g. Portfolio projects" /></label>
          <label>Information<textarea required minLength={2} maxLength={5000} rows={5} value={content} onChange={event => setContent(event.target.value)} placeholder="Write the knowledge here…" /></label>
          <div className="echo-brain-form-row">
            <label>Category<select value={category} onChange={event => setCategory(event.target.value as MemoryCategory)}>
              {categories.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select></label>
            <label>Visibility<select value={visibility} onChange={event => { setVisibility(event.target.value as MemoryVisibility); setConfirmPublic(false); }}>
              <option value="private">Private</option><option value="public">Public</option>
            </select></label>
          </div>
          {visibility === 'public' ? <label className="echo-brain-confirm">
            <input type="checkbox" checked={confirmPublic} onChange={event => setConfirmPublic(event.target.checked)} />
            <span>I approve using this knowledge in public ECHO replies.</span>
          </label> : <p className="echo-brain-privacy-copy">Private knowledge is only available to your owner chat.</p>}
        </> : <dl className="echo-brain-review">
          <div><dt>Title</dt><dd>{title}</dd></div>
          <div><dt>Information</dt><dd>{content}</dd></div>
          <div><dt>Category</dt><dd>{categoryName(category)}</dd></div>
          <div><dt>Visibility</dt><dd>{visibility === 'private' ? 'Private — owner chat only' : 'Public — may be used in visitor replies'}</dd></div>
        </dl>}
        {entryError ? <p className="error" role="alert">{entryError}</p> : null}
        <footer className="echo-brain-dialog-actions">
          {entryMode === 'teach' && entryStep === 'review' ? <button className="echo-button echo-button-secondary" type="button" disabled={busy} onClick={() => { setEntryStep('write'); setEntryError(''); }}>Edit</button> : null}
          <button className="echo-button echo-button-secondary" type="button" disabled={busy} onClick={() => setEntryOpen(false)}>Cancel</button>
          <button className="echo-button echo-button-primary" type="submit" disabled={busy || (visibility === 'public' && !confirmPublic)}>
            {busy ? 'Saving…' : entryMode === 'teach' ? entryStep === 'review' ? 'Approve and save' : 'Review knowledge' : 'Save knowledge'}
          </button>
        </footer>
      </form>
    </dialog>

    <dialog
      ref={importDialogRef}
      className="echo-brain-dialog echo-brain-import-dialog"
      aria-labelledby="document-import-heading"
      onClose={() => setImportOpen(false)}
      onCancel={event => { if (importBusy) event.preventDefault(); }}
    >
      {importOpen ? <DocumentImport echoId={echoId} onBusyChange={setImportBusy} onImported={async importNotice => {
        setNotice(importNotice);
        await refreshMemories();
        await refreshDocuments();
      }} /> : null}
      <button className="echo-dialog-close echo-brain-import-close" type="button" aria-label="Close document import" disabled={importBusy} onClick={() => setImportOpen(false)}>×</button>
    </dialog>

    <dialog
      ref={detailDialogRef}
      className="echo-brain-dialog echo-brain-detail-dialog"
      aria-labelledby="knowledge-detail-heading"
      onClose={() => { setSelectedMemoryId(null); setDetailEditing(false); }}
    >
      {selectedMemory ? <div className="echo-brain-dialog-content">
        <header className="echo-brain-dialog-heading">
          <div><span className="echo-overline">SAVED KNOWLEDGE</span><h2 id="knowledge-detail-heading">{detailEditing ? 'Edit knowledge' : selectedMemory.title}</h2></div>
          <button className="echo-dialog-close" type="button" aria-label="Close knowledge details" onClick={() => setSelectedMemoryId(null)}>×</button>
        </header>
        {detailEditing ? <form className="echo-brain-detail-form" onSubmit={event => void saveEdit(event)}>
          <label>Title<input required minLength={2} maxLength={120} value={editTitle} onChange={event => setEditTitle(event.target.value)} /></label>
          <label>Information<textarea required minLength={2} maxLength={5000} rows={7} value={editContent} onChange={event => setEditContent(event.target.value)} /></label>
          <div className="echo-brain-form-row">
            <label>Category<select value={editCategory} onChange={event => setEditCategory(event.target.value as MemoryCategory)}>
              {categories.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select></label>
            <label>Visibility<select
              value={editVisibility}
              disabled={Boolean(selectedMemory.document_id)}
              onChange={event => { setEditVisibility(event.target.value as MemoryVisibility); setConfirmEditPublic(false); }}
            >
              <option value="private">Private</option><option value="public">Public</option>
            </select></label>
          </div>
          {selectedMemory.document_id ? <p className="echo-brain-privacy-copy">Visibility for imported sections is managed together in <Link href="/workspace?tab=documents">Documents</Link>.</p> : editVisibility === 'public' && selectedMemory.visibility !== 'public' ? <label className="echo-brain-confirm">
            <input type="checkbox" checked={confirmEditPublic} onChange={event => setConfirmEditPublic(event.target.checked)} />
            <span>I approve using this knowledge in public ECHO replies.</span>
          </label> : null}
          {detailError ? <p className="error" role="alert">{detailError}</p> : null}
          <footer className="echo-brain-dialog-actions">
            <button className="echo-button echo-button-secondary" type="button" disabled={Boolean(busyId)} onClick={() => setDetailEditing(false)}>Cancel</button>
            <button className="echo-button echo-button-primary" type="submit" disabled={Boolean(busyId) || (editVisibility === 'public' && selectedMemory.visibility !== 'public' && !confirmEditPublic)}>{busyId === selectedMemory.id ? 'Saving…' : 'Save changes'}</button>
          </footer>
        </form> : <>
          <p className="echo-brain-detail-content">{selectedMemory.content}</p>
          <dl className="echo-brain-detail-meta">
            <div><dt>Category</dt><dd>{categoryName(selectedMemory.category || 'general')}</dd></div>
            <div><dt>Visibility</dt><dd><span className={`echo-visibility-pill ${selectedMemory.visibility === 'public' ? 'is-public' : ''}`}>{selectedMemory.visibility === 'public' ? 'Public' : 'Private'}</span></dd></div>
            <div><dt>Source</dt><dd>{selectedMemory.document_id
              ? documentsById.get(selectedMemory.document_id)?.title || 'Imported document'
              : 'Added manually'}</dd></div>
            <div><dt>Added</dt><dd>{savedDate(selectedMemory.created_at)}</dd></div>
          </dl>
          {detailError ? <p className="error" role="alert">{detailError}</p> : null}
          <footer className="echo-brain-dialog-actions">
            <button className="echo-button echo-button-secondary" type="button" disabled={Boolean(busyId)} onClick={() => { setDetailError(''); setDetailEditing(true); }}>Edit</button>
            <button className="echo-delete-button" type="button" disabled={Boolean(busyId)} onClick={() => void remove(selectedMemory)}>{busyId === selectedMemory.id ? 'Deleting…' : 'Delete'}</button>
          </footer>
        </>}
      </div> : null}
    </dialog>
  </section>;
}
