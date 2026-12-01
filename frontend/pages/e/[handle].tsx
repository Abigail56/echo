import { useEffect, useState } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import Layout from '../../components/Layout';
import Chat from '../../components/Chat';
import { echoes } from '../../lib/api';
import type { PublicEcho } from '../../types';

export default function PublicProfile() {
  const router = useRouter();
  const handle = typeof router.query.handle === 'string' ? router.query.handle : '';
  const [echo, setEcho] = useState<PublicEcho | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!handle) return;
    let active = true;
    echoes.public(handle).then(result => {
      if (active) setEcho(result);
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : 'This public profile is unavailable.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [handle]);

  const initials = echo?.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() || '').join('') || 'E';

  return <Layout>
    <Head><title>{echo ? `${echo.name} | ECHO representative` : 'ECHO representative'}</title><meta name="description" content={echo?.tagline || 'A public AI representative powered by ECHO.'} /></Head>
    <main className="echo-public-profile">
      {error ? <section className="echo-empty-card" role="alert"><h1>Profile unavailable</h1><p>{error}</p></section> : null}
      {loading && !error ? <p className="echo-muted" role="status">Loading public profile…</p> : null}
      {echo ? <>
        <header className="echo-public-profile-header">
          <div className="echo-public-monogram" aria-hidden="true">{initials}</div>
          <span className="echo-overline">PUBLIC AI REPRESENTATIVE</span>
          <h1>{echo.name}</h1>
          <p>{echo.tagline}</p>
          <span className="echo-ai-disclosure">AI representative · Not a human</span>
        </header>
        <div className="echo-public-chat">
          <Chat path={`/public/${encodeURIComponent(echo.handle)}/chat`} name={echo.name} />
        </div>
        <p className="echo-public-safety">Responses are AI-generated. Do not share sensitive personal information.</p>
      </> : null}
    </main>
  </Layout>;
}
