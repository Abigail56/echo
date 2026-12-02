import { useEffect, useState } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import Layout from '../components/Layout';
import EchoForm from '../components/EchoForm';
import { auth, echoes, isUnauthorizedError } from '../lib/api';
import type { EchoInput } from '../types';

export default function Creator() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    auth.me().catch(cause => {
      if (!active) return;
      if (isUnauthorizedError(cause)) {
        void router.replace('/login');
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not verify your account.');
      }
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [router]);

  async function save(data: EchoInput) {
    setBusy(true);
    setError('');
    try {
      const echo = await echoes.create(data);
      await router.push(`/chat?echoId=${encodeURIComponent(echo.id)}&new=1`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create your representative.');
    } finally {
      setBusy(false);
    }
  }

  return <Layout loggedIn>
    <Head><title>Create representative | ECHO</title><meta name="description" content="Configure your ECHO profile, approved knowledge, and public visibility." /></Head>
    <main className="echo-page echo-profile-page">
      <header className="echo-page-heading">
        <div><span className="echo-overline">MY REPRESENTATIVE</span><h1>Create your ECHO</h1><p>Set its identity, communication style, and the boundaries for what it may share.</p></div>
      </header>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {loading ? <p className="echo-muted" role="status">Verifying your account…</p> : <EchoForm onSave={save} busy={busy} />}
    </main>
  </Layout>;
}
