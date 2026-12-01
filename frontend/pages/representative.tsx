import { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import Layout from '../components/Layout';
import { echoes, isUnauthorizedError } from '../lib/api';
import type { Echo } from '../types';

export default function RepresentativePage() {
  const router = useRouter();
  const [profiles, setProfiles] = useState<Echo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    echoes.list().then(items => {
      if (active) setProfiles(items);
    }).catch(cause => {
      if (!active) return;
      if (isUnauthorizedError(cause)) {
        void router.replace('/login');
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not load your representatives.');
      }
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [router]);

  async function copyProfile(handle: string) {
    const url = `${window.location.origin}/e/${handle}`;
    setError('');
    setNotice('');
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable in this browser.');
      await navigator.clipboard.writeText(url);
      setNotice('Public profile link copied.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not copy the profile link.');
    }
  }

  return <Layout loggedIn>
    <Head><title>My Representative | ECHO</title><meta name="description" content="Configure your ECHO representative and public profile." /></Head>
    <main className="echo-page echo-representative-page">
      <header className="echo-page-heading">
        <div><span className="echo-overline">PUBLIC PROFILE / PRIVATE ASSISTANT</span><h1>My Representative</h1><p>Configure what your public AI representative may share. Its public profile is separate from your private owner workspace.</p></div>
        <Link className="echo-button echo-button-primary" href="/creator">Create representative</Link>
      </header>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {notice ? <p className="voice-status" role="status">{notice}</p> : null}
      {loading ? <p className="echo-muted" role="status">Loading your representatives…</p> : null}
      {!loading && profiles.length === 0 ? <section className="echo-empty-card"><h2>No representative configured</h2><p>Create an ECHO to set its approved public biography and sharing permissions.</p><Link className="echo-button echo-button-primary" href="/creator">Create your representative</Link></section> : null}
      {!loading && profiles.length > 0 ? <section className="echo-representative-list" aria-label="Your representatives">
        {profiles.map(profile => <article className="echo-representative-card" key={profile.id}>
          <div className="echo-representative-card-heading">
            <div className="echo-avatar-mark" aria-hidden="true">{profile.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() || '').join('') || 'E'}</div>
            <div><span className="echo-overline">YOUR AI REPRESENTATIVE</span><h2>{profile.name}</h2><p>{profile.tagline || 'Personal AI assistant'}</p></div>
            <span className={`echo-visibility-pill ${profile.is_public ? 'is-public' : ''}`}>{profile.is_public ? 'Public profile' : 'Private profile'}</span>
          </div>
          <div className="echo-representative-details">
            <div><span>Approved biography</span><p>{profile.public_knowledge.trim() || 'No public biography has been added.'}</p></div>
            <div><span>Knowledge visibility</span><p>Public responses use public-approved information only. Private records remain in owner chat.</p><Link href="/brain">Review ECHO Brain ↗</Link></div>
          </div>
          <div className="echo-representative-actions">
            <Link className="echo-button echo-button-secondary" href={`/dashboard/${profile.id}`}>Configure profile</Link>
            {profile.is_public ? <>
              <button className="echo-button echo-button-secondary" type="button" onClick={() => void copyProfile(profile.handle)}>Copy public link</button>
              <Link className="echo-text-link" href={`/e/${profile.handle}`}>Preview public profile ↗</Link>
            </> : <span className="echo-muted">Publish the profile to create a public link.</span>}
          </div>
        </article>)}
      </section> : null}
      <section className="echo-unavailable-card echo-inquiries-unavailable">
        <span className="echo-overline">INQUIRY MANAGEMENT</span><h2>Public inquiries</h2>
        <p>There is no representative inquiry API in this build. No messages or approvals are shown until an owner-scoped inquiry workflow is available.</p>
        <span className="echo-status-pill">Not available yet</span>
      </section>
    </main>
  </Layout>;
}
