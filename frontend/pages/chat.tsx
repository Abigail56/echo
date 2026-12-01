import { useEffect, useState } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import Link from 'next/link';
import Chat from '../components/Chat';
import Layout from '../components/Layout';
import { CHAT_INITIAL_DRAFT_KEY, echoes, isUnauthorizedError } from '../lib/api';
import type { Echo } from '../types';

export default function ChatPage() {
  const router = useRouter();
  const [profiles, setProfiles] = useState<Echo[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [initialDraft, setInitialDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!router.isReady) return;
    let active = true;
    echoes.list().then(items => {
      if (!active) return;
      setProfiles(items);
      const requestedId = typeof router.query.echoId === 'string' ? router.query.echoId : '';
      setSelectedId(items.some(item => item.id === requestedId) ? requestedId : items[0]?.id || '');
      const draft = sessionStorage.getItem(CHAT_INITIAL_DRAFT_KEY) || '';
      sessionStorage.removeItem(CHAT_INITIAL_DRAFT_KEY);
      setInitialDraft(draft);
    }).catch(cause => {
      if (!active) return;
      if (isUnauthorizedError(cause)) {
        void router.replace('/login');
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not load your ECHOs.');
      }
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [router, router.isReady, router.query.echoId]);

  const selected = profiles.find(profile => profile.id === selectedId);

  return <Layout loggedIn>
    <Head><title>Chat | ECHO</title><meta name="description" content="A private conversation with your ECHO." /></Head>
    <main className="container narrow">
      <header className="page-head">
        <div><div className="eyebrow">YOUR PERSONAL AI</div><h1>Chat</h1><p className="muted">Talk with an ECHO. Owner conversations are private and saved to your account.</p></div>
      </header>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {loading ? <p className="muted" role="status">Loading your ECHOs…</p> : null}
      {!loading && profiles.length === 0 ? <section className="card empty-state">
        <h2>Create your representative first</h2>
        <p>Your ECHO is the identity, personality, and approved knowledge behind your private conversations.</p>
        <Link className="button" href="/creator">Create an ECHO</Link>
      </section> : null}
      {!loading && profiles.length > 0 && selected ? <>
        <label className="form">Choose an ECHO
          <select value={selectedId} onChange={event => { setSelectedId(event.target.value); setInitialDraft(''); }}>
            {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
          </select>
        </label>
        <Chat key={selected.id} path={`/echoes/${selected.id}/chat`} echoId={selected.id} name={selected.name} initialDraft={initialDraft} />
      </> : null}
    </main>
  </Layout>;
}
