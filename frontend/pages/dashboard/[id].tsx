import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import Head from 'next/head';
import Layout from '../../components/Layout';
import EchoForm from '../../components/EchoForm';
import { echoes, isUnauthorizedError } from '../../lib/api';
import type { Echo, EchoInput } from '../../types';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function Studio() {
  const router = useRouter();
  const id = typeof router.query.id === 'string' ? router.query.id : '';
  const [echo, setEcho] = useState<Echo | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!router.isReady) return;
    if (!UUID_PATTERN.test(id)) {
      void router.replace('/dashboard');
      return;
    }

    let active = true;
    setLoading(true);
    setError('');
    echoes.get(id)
      .then(result => {
        if (active) setEcho(result);
      })
      .catch(cause => {
        if (!active) return;
        if (isUnauthorizedError(cause)) {
          void router.replace('/login');
        } else {
          setError(cause instanceof Error ? cause.message : 'Could not load this ECHO.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [id, router]);

  async function save(data: EchoInput) {
    setBusy(true);
    try {
      setEcho(await echoes.update(id, data));
    } catch (cause) {
      if (isUnauthorizedError(cause)) void router.replace('/login');
      throw cause;
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!confirm('Permanently delete this ECHO?')) return;
    try {
      await echoes.remove(id);
      await router.push('/dashboard');
    } catch (cause) {
      if (isUnauthorizedError(cause)) {
        void router.replace('/login');
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not delete this ECHO.');
      }
    }
  }

  return <Layout loggedIn>
    <Head><title>{echo ? `${echo.name} | ECHO` : 'Representative | ECHO'}</title></Head>
    <main className="container narrow">
      <Link href="/representative" className="echo-back-link">← My Representative</Link>
      {error && <p className="error" role="alert">{error}</p>}
      {loading ? <p className="muted" role="status">Loading ECHO…</p> : echo ? <>
        <div className="echo-profile-heading">
          <div>
            <div className="echo-overline">MY REPRESENTATIVE</div>
            <h1>{echo.name}</h1>
            <p className="echo-muted">Manage this profile, approved biography, and public-sharing permissions.</p>
          </div>
          <div className="echo-profile-actions">
            <Link className="echo-button echo-button-secondary" href={`/chat?echoId=${encodeURIComponent(echo.id)}`}>Open private chat</Link>
            <Link className="echo-button echo-button-secondary" href="/brain">Manage ECHO Brain</Link>
            {echo.is_public ? <Link className="echo-text-link" href={`/e/${echo.handle}`}>Preview public profile ↗</Link> : null}
          </div>
        </div>
        <EchoForm key={echo.id} initial={echo} onSave={save} busy={busy} />
        <div className="echo-danger-zone">
          <div><h2>Delete representative</h2><p>This permanently removes this ECHO and its associated memories and chat history.</p></div>
          <button className="echo-delete-button" type="button" onClick={() => void remove()}>Delete ECHO permanently</button>
        </div>
      </> : <p className="muted">This ECHO could not be loaded. <Link href="/dashboard">Return to your identities</Link>.</p>}
    </main>
  </Layout>;
}
