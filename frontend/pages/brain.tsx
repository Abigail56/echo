import { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import DocumentPanel from '../components/DocumentPanel';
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

  return <Layout loggedIn>
    <Head><title>ECHO Brain | ECHO</title><meta name="description" content="Manage the knowledge your ECHO is allowed to use." /></Head>
    <main className="container">
      <header className="page-head">
        <div><div className="eyebrow">OWNER-CONTROLLED KNOWLEDGE</div><h1>ECHO Brain</h1><p className="muted">Add, review, and manage the facts your ECHO may use. Private knowledge stays out of public conversations.</p></div>
      </header>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {loading ? <p className="muted" role="status">Loading your ECHOs…</p> : null}
      {!loading && profiles.length === 0 ? <section className="card empty-state">
        <h2>Start with an ECHO</h2>
        <p>Create a representative before adding its knowledge.</p>
        <Link className="button" href="/creator">Create an ECHO</Link>
      </section> : null}
      {!loading && profiles.length > 0 ? <>
        <label className="form brain-profile-select">ECHO
          <select value={selectedId} onChange={event => setSelectedId(event.target.value)}>
            {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
          </select>
        </label>
        {selectedId ? <>
          <MemoryPanel key={selectedId} echoId={selectedId} />
          <details className="card section-space">
            <summary>Manage previously uploaded knowledge documents</summary>
            <p className="muted">These documents use your existing document library. They are kept separately from saved memories.</p>
            <DocumentPanel key={`documents-${selectedId}`} echoId={selectedId} />
          </details>
        </> : null}
      </> : null}
    </main>
  </Layout>;
}
