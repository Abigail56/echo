import { FormEvent, useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import Avatar from '../../components/Avatar';
import Layout from '../../components/Layout';
import { auth, CHAT_INITIAL_DRAFT_KEY, echoes, isUnauthorizedError } from '../../lib/api';
import type { Echo, User } from '../../types';

export default function Dashboard() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [items, setItems] = useState<Echo[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const account = await auth.me();
        if (!active) return;
        setUser(account);
      } catch (cause) {
        if (!active) return;
        if (isUnauthorizedError(cause)) {
          void router.replace('/login');
        } else {
          setError(cause instanceof Error ? cause.message : 'Could not load your account.');
        }
        setLoading(false);
        return;
      }

      try {
        const owned = await echoes.list();
        if (!active) return;
        setItems(owned);
        setSelectedId(owned[0]?.id || '');
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not load your ECHOs.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [router]);

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!selectedId || !message || sending) return;
    setSending(true);
    setError('');
    try {
      sessionStorage.setItem(CHAT_INITIAL_DRAFT_KEY, message);
    } catch (cause) {
      setError(cause instanceof Error ? `This browser could not prepare the chat: ${cause.message}` : 'This browser could not prepare the chat.');
      setSending(false);
      return;
    }
    try {
      await router.push({ pathname: '/chat', query: { echoId: selectedId } });
    } catch (cause) {
      sessionStorage.removeItem(CHAT_INITIAL_DRAFT_KEY);
      setError(cause instanceof Error ? cause.message : 'Could not open your conversation.');
      setSending(false);
    }
  }

  return <Layout loggedIn>
    <Head><title>Home | ECHO</title><meta name="description" content="Your private personal AI workspace." /></Head>
    <main className="container">
      <header className="page-head">
        <div>
          <div className="eyebrow">YOUR PRIVATE WORKSPACE</div>
          <h1>{user ? `Welcome back, ${user.name.split(' ')[0]}.` : 'Your ECHO'}</h1>
          <p className="muted">A personal AI that works from the identity and knowledge you choose to share with it.</p>
        </div>
        <Link className="button button-outline" href="/creator">Create representative</Link>
      </header>

      {error ? <p className="error" role="alert">{error}</p> : null}
      {loading ? <p className="muted" role="status">Loading your workspace…</p> : null}
      {!loading && items.length === 0 ? <section className="card empty-state">
        <h2>Start with your ECHO</h2>
        <p>Create a representative to define its identity, personality, and what it knows about you.</p>
        <Link className="button" href="/creator">Create your first ECHO</Link>
      </section> : null}

      {!loading && items.length > 0 ? <>
        <section className="card section-space" aria-labelledby="ask-echo-title">
          <div className="page-head">
            <div><div className="eyebrow">PRIVATE CONVERSATION</div><h2 id="ask-echo-title">Ask your ECHO</h2></div>
            <Link href="/chat" className="text-link">Open chat history ↗</Link>
          </div>
          <form className="form" onSubmit={event => void ask(event)}>
            <label htmlFor="dashboard-echo-select">Choose an ECHO
              <select id="dashboard-echo-select" value={selectedId} onChange={event => setSelectedId(event.target.value)}>
                {items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label htmlFor="dashboard-echo-question">What would you like to ask?
              <textarea id="dashboard-echo-question" value={draft} onChange={event => setDraft(event.target.value)} maxLength={2000} rows={3} placeholder="Ask a question or think something through…" />
            </label>
            <div className="memory-v8-actions">
              <span className="muted smallprint">Your question opens in chat for review before you send it.</span>
              <button className="button" type="submit" disabled={!selectedId || !draft.trim() || sending}>{sending ? 'Opening chat…' : 'Continue in chat ↗'}</button>
            </div>
          </form>
        </section>

        <section className="section-space" aria-labelledby="representatives-heading">
          <header className="page-head">
            <div><div className="eyebrow">YOUR REPRESENTATIVES</div><h2 id="representatives-heading">Your ECHOs</h2></div>
            <Link className="text-link" href="/brain">Manage ECHO Brain ↗</Link>
          </header>
          <div className="echo-grid">
            {items.map(item => <article key={item.id} className="card echo-card">
              <div className="form-preview"><Avatar name={item.name} color={item.avatar_color} style={item.avatar_style} size="small" />
                <div><h3>{item.name}</h3><span className={`badge ${item.is_public ? 'badge-public' : 'badge-private'}`}>{item.is_public ? 'Public profile' : 'Private'}</span></div>
              </div>
              <p>{item.tagline || 'Your personal AI representative'}</p>
              <div className="memory-v8-actions">
                <Link className="button button-outline small" href={`/dashboard/${item.id}`}>Manage identity</Link>
                <Link className="text-link" href={`/chat?echoId=${encodeURIComponent(item.id)}`}>Chat ↗</Link>
              </div>
            </article>)}
          </div>
        </section>
      </> : null}
    </main>
  </Layout>;
}
