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
    <Head><title>ECHO Brain | ECHO</title><meta name="description" content="Manage what ECHO knows about you." /></Head>
    <main className="echo-page echo-brain-page">
      <header className="echo-page-heading">
        <div><h1>ECHO Brain</h1><p>Manage what ECHO knows about you.</p></div>
        {!loading && profiles.length > 1 ? <label className="echo-brain-profile-select">
          <span>ECHO profile</span>
          <select aria-label="Select ECHO profile" value={selectedId} onChange={event => setSelectedId(event.target.value)}>
            {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
          </select>
        </label> : null}
      </header>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {loading ? <p className="echo-muted" role="status">Loading your ECHOs…</p> : null}
      {!loading && profiles.length === 0 ? <section className="echo-empty-card">
        <div className="echo-empty-mark" aria-hidden="true">E</div><h2>Create your ECHO first</h2>
        <p>Each ECHO has its own saved knowledge and public-sharing controls.</p>
        <Link className="echo-button echo-button-primary" href="/creator">Create an ECHO</Link>
      </section> : null}
      {!loading && selected ? <MemoryPanel key={selectedId} echoId={selectedId} /> : null}
    </main>
  </Layout>;
}
