import { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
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
      try {
        const draft = sessionStorage.getItem(CHAT_INITIAL_DRAFT_KEY) || '';
        setInitialDraft(draft);
        sessionStorage.removeItem(CHAT_INITIAL_DRAFT_KEY);
      } catch (cause) {
        setError(cause instanceof Error ? `Could not restore your draft: ${cause.message}` : 'Could not restore your draft.');
      }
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
    <Head><title>Chat | ECHO</title><meta name="description" content="A private, knowledge-aware conversation with your ECHO." /></Head>
    <main className="echo-page echo-chat-page">
      <header className="echo-page-heading">
        <div><span className="echo-overline">YOUR PRIVATE ASSISTANT</span><h1>Chat</h1><p>Ask ECHO, review its knowledge references, and use voice or text. Your owner conversation is saved to your account.</p></div>
      </header>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {loading ? <p className="echo-muted" role="status">Loading your ECHOs…</p> : null}
      {!loading && profiles.length === 0 ? <section className="echo-empty-card">
        <h2>Create your representative first</h2>
        <p>Your ECHO is the identity, personality, and approved knowledge behind your private conversations.</p>
        <Link className="echo-button echo-button-primary" href="/creator">Create an ECHO</Link>
      </section> : null}
      {!loading && profiles.length > 0 && selected ? <>
        <label className="echo-select-label" htmlFor="chat-echo-select">Chat with
          <select id="chat-echo-select" value={selectedId} onChange={event => { setSelectedId(event.target.value); setInitialDraft(''); }}>
            {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
          </select>
        </label>
        <Chat key={selected.id} path={`/echoes/${selected.id}/chat`} echoId={selected.id} name={selected.name} initialDraft={initialDraft} />
      </> : null}
    </main>
  </Layout>;
}
