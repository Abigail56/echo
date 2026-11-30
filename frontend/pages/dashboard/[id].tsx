import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import Layout from '../../components/Layout';
import EchoForm from '../../components/EchoForm';
import Chat from '../../components/Chat';
import MemoryPanel from '../../components/MemoryPanel';
import DocumentPanel from '../../components/DocumentPanel';
import { echoes } from '../../lib/api';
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
        if (cause instanceof Error && cause.message === 'Login required') {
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
      setError(cause instanceof Error ? cause.message : 'Could not delete this ECHO.');
    }
  }

  return <Layout loggedIn>
    <main className="container narrow">
      <Link href="/dashboard" className="back">← All ECHOs</Link>
      {error && <p className="error" role="alert">{error}</p>}
      {loading ? <p className="muted" role="status">Loading ECHO…</p> : echo ? <>
        <div className="page-head">
          <div>
            <div className="eyebrow">ECHO STUDIO</div>
            <h1>{echo.name}</h1>
            <p className="muted">Edit your identity and test its conversation.</p>
          </div>
          {echo.is_public && <Link className="button ghost" href={`/e/${echo.handle}`}>View public profile ↗</Link>}
        </div>
        <EchoForm key={echo.id} initial={echo} onSave={save} busy={busy} />
        <MemoryPanel echoId={echo.id}/>
        <DocumentPanel echoId={echo.id}/>
        <div className="section-space">
          <Chat key={echo.id} echoId={echo.id} path={`/echoes/${echo.id}/chat`} name={echo.name} />
        </div>
        <button className="danger" onClick={remove}>Delete ECHO permanently</button>
      </> : <p className="muted">This ECHO could not be loaded. <Link href="/dashboard">Return to your identities</Link>.</p>}
    </main>
  </Layout>;
}
