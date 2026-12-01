import { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import Layout from '../components/Layout';
import MemoryPanel from '../components/MemoryPanel';
import { echoes, isUnauthorizedError } from '../lib/api';
import type { Echo } from '../types';

export default function BrainPage() {
  const router = useRouter();
  const [profiles, setProfiles] = useState<Echo[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    echoes.list().then(items => {
      if (!active) return;
      setProfiles(items);
      setSelectedId(items[0]?.id || '');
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
  }, [router]);

  const selected = profiles.find(profile => profile.id === selectedId);

  return <Layout loggedIn>
    <Head><title>ECHO Brain | ECHO</title><meta name="description" content="Manage the private and public knowledge used by your ECHO." /></Head>
    <main className="echo-page echo-brain-page">
      <header className="echo-page-heading">
        <div><span className="echo-overline">YOUR KNOWLEDGE, YOUR RULES</span><h1>ECHO Brain</h1><p>Save facts and documents your assistant can use. You control what stays private and what may be shared publicly.</p></div>
        <Link className="echo-button echo-button-secondary" href="/workspace?tab=documents">Open documents</Link>
      </header>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {loading ? <p className="echo-muted" role="status">Loading your ECHOs…</p> : null}
      {!loading && profiles.length === 0 ? <section className="echo-empty-card">
        <div className="echo-empty-mark" aria-hidden="true">E</div><h2>Create your ECHO first</h2>
        <p>Each ECHO has its own saved knowledge and public-sharing controls.</p>
        <Link className="echo-button echo-button-primary" href="/creator">Create an ECHO</Link>
      </section> : null}
      {!loading && profiles.length > 0 ? <>
        <div className="echo-brain-toolbar">
          <label htmlFor="brain-echo-select">Knowledge belongs to</label>
          <select id="brain-echo-select" value={selectedId} onChange={event => setSelectedId(event.target.value)}>
            {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
          </select>
          {selected ? <span className={`echo-visibility-pill ${selected.is_public ? 'is-public' : ''}`}>{selected.is_public ? 'Public profile enabled' : 'Private profile'}</span> : null}
        </div>
        {selectedId ? <MemoryPanel key={selectedId} echoId={selectedId} /> : null}
      </> : null}
    </main>
  </Layout>;
}
