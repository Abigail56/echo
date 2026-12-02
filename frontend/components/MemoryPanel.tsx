import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { isUnauthorizedError, studio } from '../lib/api';
import DocumentImport from './DocumentImport';
import DocumentLibrary from './DocumentLibrary';

type MemoryVisibility = 'private' | 'public';
type MemoryCategory = 'about_me' | 'education' | 'career' | 'projects' | 'preferences' | 'goals' | 'business' | 'instructions' | 'general';
type Memory = { id: string; title: string; content: string; visibility: MemoryVisibility; category: MemoryCategory; created_at?: string };

const categories: Array<{ value: MemoryCategory; label: string }> = [
  { value: 'about_me', label: 'About Me' },
  { value: 'education', label: 'Education' },
  { value: 'career', label: 'Career' },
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

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : 'Something went wrong.';
}

export default function MemoryPanel({ echoId }: { echoId: string }) {
  const router = useRouter();
  const [items, setItems] = useState<Memory[]>([]);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [visibility, setVisibility] = useState<MemoryVisibility>('private');
  const [category, setCategory] = useState<MemoryCategory>('about_me');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<MemoryCategory | 'all'>('all');
  const [visibilityFilter, setVisibilityFilter] = useState<MemoryVisibility | 'all'>('all');
  const [editingId, setEditingId] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editVisibility, setEditVisibility] = useState<MemoryVisibility>('private');
  const [editCategory, setEditCategory] = useState<MemoryCategory>('general');
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [libraryRevision, setLibraryRevision] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const createDialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = createDialogRef.current;
    if (!dialog) return;
    if (createOpen && !dialog.open) dialog.showModal();
    if (!createOpen && dialog.open) dialog.close();
  }, [createOpen]);

  const refresh = useCallback(async (): Promise<boolean> => {
    try {
      const memories = await studio.memories(echoId) as Memory[];
      setItems(memories);
      setLibraryRevision(current => current + 1);
      setError('');
      return true;
    } catch (cause) {
      if (isUnauthorizedError(cause)) void router.replace('/login');
      else setError(errorMessage(cause));
      return false;
    } finally {
      setLoading(false);
    }
  }, [echoId, router]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    studio.memories(echoId).then(memories => {
      if (!cancelled) { setItems(memories as Memory[]); setError(''); }
    }).catch(cause => {
      if (!cancelled) {
        if (isUnauthorizedError(cause)) void router.replace('/login');
        else setError(errorMessage(cause));
      }
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [echoId]);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await studio.addMemory(echoId, { title: title.trim(), content: content.trim(), visibility, category });
      setTitle('');
      setContent('');
      setVisibility('private');
      setCategory('about_me');
      setCreateOpen(false);
      if (await refresh()) setNotice('Memory saved with your chosen visibility.');
    } catch (cause) {
      if (isUnauthorizedError(cause)) void router.replace('/login');
      else setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function beginEdit(memory: Memory) {
    setEditingId(memory.id);
    setEditTitle(memory.title);
    setEditContent(memory.content);
    setEditVisibility(memory.visibility);
    setEditCategory(memory.category || 'general');
    setNotice('');
    setError('');
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingId || busyId) return;
    setBusyId(editingId);
    setNotice('');
    setError('');
    try {
      await studio.updateMemory(echoId, editingId, {
        title: editTitle.trim(), content: editContent.trim(), visibility: editVisibility, category: editCategory,
      });
      setEditingId('');
      if (await refresh()) setNotice('Memory updated.');
    } catch (cause) {
      if (isUnauthorizedError(cause)) void router.replace('/login');
      else setError(errorMessage(cause));
    } finally {
      setBusyId('');
    }
  }

  async function remove(memory: Memory) {
    if (busyId || !window.confirm(`Delete “${memory.title}” permanently? This cannot be undone.`)) return;
    setBusyId(memory.id);
    setError('');
    setNotice('');
    try {
      await studio.removeMemory(echoId, memory.id);
      if (editingId === memory.id) setEditingId('');
      if (await refresh()) setNotice('Memory deleted.');
    } catch (cause) {
      if (isUnauthorizedError(cause)) void router.replace('/login');
      else setError(errorMessage(cause));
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

  return <section className="echo-memory-center" aria-labelledby="memories-heading" id="echo-memories">
    <header className="echo-section-heading">
      <div><span className="echo-overline">KNOWLEDGE / YOUR RULES</span><h2 id="memories-heading">Saved knowledge</h2>
        <p>Add factual information your ECHO may use. Private records stay in your owner chat; public records may be used in visitor conversations. Never store passwords or credentials.</p></div>
    </header>
    {error ? <p className="error" role="alert">{error}</p> : null}
    {notice ? <p className="voice-status" role="status">{notice}</p> : null}

    <DocumentImport echoId={echoId} onImported={refresh} />
    <DocumentLibrary echoId={echoId} revision={libraryRevision} onChanged={async () => { await refresh(); }} />
    <div className="echo-memory-library">
      <div className="echo-memory-library-heading">
        <div><span className="echo-overline">YOUR KNOWLEDGE</span><h3>Review and organize</h3></div>
        <button className="echo-button echo-button-primary" type="button" onClick={() => setCreateOpen(true)}>Teach ECHO</button>
      </div>
      <div className="echo-brain-library-layout">
        <nav className="echo-category-navigation" aria-label="Knowledge categories">
          <button type="button" aria-pressed={categoryFilter === 'all'} onClick={() => setCategoryFilter('all')}>All knowledge <span>{items.length}</span></button>
          {categories.map(item => <button key={item.value} type="button" aria-pressed={categoryFilter === item.value} onClick={() => setCategoryFilter(item.value)}>
            {item.label}<span>{items.filter(memory => (memory.category || 'general') === item.value).length}</span>
          </button>)}
        </nav>
        <div className="echo-memory-results">
        <div className="echo-memory-filters">
          <label>Search knowledge<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search title or content" /></label>
          <label>Visibility<select value={visibilityFilter} onChange={event => setVisibilityFilter(event.target.value as MemoryVisibility | 'all')}>
            <option value="all">All visibility</option><option value="private">Private</option><option value="public">Public</option>
          </select></label>
        </div>
        {loading ? <p className="echo-empty-message" role="status">Loading saved knowledge…</p> : null}
        {!loading && !items.length && !error ? <div className="echo-empty-message"><strong>Nothing saved yet.</strong><p>Your approved records and imported sections will appear here.</p></div> : null}
        {!loading && items.length > 0 && !visibleItems.length ? <div className="echo-empty-message"><strong>No matching knowledge.</strong><p>Try another search or filter.</p></div> : null}
        <div className="echo-memory-list">
          {visibleItems.map(memory => <article className="echo-memory-item" key={memory.id}>
            {editingId === memory.id ? <form className="form echo-memory-edit" onSubmit={event => void saveEdit(event)}>
              <label>Memory title<input required minLength={2} maxLength={120} value={editTitle} onChange={event => setEditTitle(event.target.value)} /></label>
              <label>Information<textarea required minLength={2} maxLength={5000} rows={5} value={editContent} onChange={event => setEditContent(event.target.value)} /></label>
              <label>Category<select value={editCategory} onChange={event => setEditCategory(event.target.value as MemoryCategory)}>
                {categories.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
              </select></label>
              <label>Visibility<select value={editVisibility} onChange={event => setEditVisibility(event.target.value as MemoryVisibility)}>
                <option value="private">Private — owner chat only</option><option value="public">Public — approved for visitors</option>
              </select></label>
              {editVisibility === 'public' ? <p className="echo-privacy-note is-public">Changing this memory to public allows it to be used in public ECHO responses.</p> : null}
              <div className="echo-memory-actions"><button className="echo-button echo-button-primary" type="submit" disabled={Boolean(busyId)}>{busyId === memory.id ? 'Saving…' : 'Save changes'}</button><button className="echo-button echo-button-secondary" type="button" disabled={Boolean(busyId)} onClick={() => setEditingId('')}>Cancel</button></div>
            </form> : <>
              <div className="echo-memory-item-top"><div><strong>{memory.title}</strong><div className="echo-memory-badges"><span className="echo-category-badge">{categoryName(memory.category || 'general')}</span><span className={`echo-visibility-pill ${memory.visibility === 'public' ? 'is-public' : ''}`}>{memory.visibility}</span></div></div></div>
              <p>{memory.content}</p>
              <div className="echo-memory-actions">
                <button className="echo-button echo-button-secondary" type="button" disabled={Boolean(busyId)} onClick={() => beginEdit(memory)}>Edit</button>
                <button className="echo-delete-button" type="button" disabled={Boolean(busyId)} onClick={() => void remove(memory)}>{busyId === memory.id ? 'Deleting…' : 'Delete'}</button>
              </div>
            </>}
          </article>)}
        </div>
        </div>
      </div>
    </div>
    <dialog
      ref={createDialogRef}
      className="echo-memory-dialog"
      aria-labelledby="teach-echo-heading"
      onClose={() => setCreateOpen(false)}
    >
      <form className="form echo-memory-create" onSubmit={event => void add(event)}>
        <header><div><span className="echo-overline">ADD KNOWLEDGE</span><h3 id="teach-echo-heading">Teach your ECHO</h3><p>Write a specific fact, preference, goal, or instruction.</p></div>
          <button className="echo-dialog-close" type="button" aria-label="Close knowledge form" onClick={() => setCreateOpen(false)}>×</button>
        </header>
        <label>Memory title<input required minLength={2} maxLength={120} value={title} onChange={event => setTitle(event.target.value)} placeholder="e.g. Portfolio projects" /></label>
        <label>Information<textarea required minLength={2} maxLength={5000} rows={5} value={content} onChange={event => setContent(event.target.value)} placeholder="Write the knowledge here…" /></label>
        <label>Category<select value={category} onChange={event => setCategory(event.target.value as MemoryCategory)}>
          {categories.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select></label>
        <label>Visibility<select value={visibility} onChange={event => setVisibility(event.target.value as MemoryVisibility)}>
          <option value="private">Private — owner chat only</option><option value="public">Public — approved for visitors</option>
        </select></label>
        {visibility === 'public' ? <p className="echo-privacy-note is-public">Public knowledge may be included in replies to visitors. Only publish information you are comfortable sharing.</p> : <p className="echo-privacy-note">Private knowledge is only available to your owner chat, never public ECHO chat.</p>}
        <button className="echo-button echo-button-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save knowledge'}</button>
      </form>
    </dialog>
  </section>;
}
