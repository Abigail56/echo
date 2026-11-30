import dynamic from 'next/dynamic';
import Head from 'next/head';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Layout from '../components/Layout';
import { auth } from '../lib/api';
import AvatarVoiceStudio from '../components/AvatarVoiceStudio';

const MeetingAvatar = dynamic(() => import('../components/MeetingAvatar'), {
  ssr: false,
  loading: () => <div className="presence-loading" role="status">Loading avatar session…</div>,
});

export default function Meeting() {
  const router = useRouter();
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [advancedProvidersOpen, setAdvancedProvidersOpen] = useState(false);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      if (!active) return;
      controller.abort();
      setAuthenticated(false);
      void router.replace('/login');
    }, 12000);

    auth.me({ signal: controller.signal })
      .then(() => { if (active) setAuthenticated(true); })
      .catch(() => {
        if (!active || controller.signal.aborted) return;
        setAuthenticated(false);
        void router.replace('/login');
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [router]);

  if (authenticated !== true) {
    return <Layout><main className="container narrow">
      <p className="muted" role="status">
        {authenticated === null ? 'Checking your ECHO session…' : <>Sign-in is required. <Link href="/login">Continue to sign in</Link>.</>}
      </p>
    </main></Layout>;
  }

  return <Layout loggedIn>
    <Head>
      <title>Live Studio | ECHO</title>
      <meta name="description" content="Talk to your ECHO using its local avatar engine, with optional premium avatar services." />
    </Head>
    <main className="container meeting-page presence-v4">
      <header className="presence-simple-header">
        <div>
          <span className="section-kicker">LOCAL BY DEFAULT</span>
          <h1>Live Studio</h1>
          <p>Talk to your ECHO with the local engine. Premium avatar sessions are optional and require your explicit start.</p>
        </div>
        <Link href="/world/rooms" className="button button-outline">Meet friends in a room <span aria-hidden="true">↗</span></Link>
      </header>

      <section id="session-controls" className="presence-session local-live-studio" aria-labelledby="presence-session-title">
        <div className="presence-section-heading">
          <div><span className="section-kicker">CREDIT-FREE AVATAR PATH</span><h2 id="presence-session-title">Start with local ECHO</h2></div>
          <p>Typed chat and local speech. This lightweight 3D preview is not photorealistic video and does not use a microphone.</p>
        </div>
        <AvatarVoiceStudio />
        <details className="studio-advanced-tools premium-provider-settings" onToggle={event => setAdvancedProvidersOpen(event.currentTarget.open)}>
          <summary><span><strong>Advanced Settings · HeyGen LiveAvatar and Tavus</strong><small>Premium provider selection, microphone, diagnostics, and session controls</small></span><i aria-hidden="true">+</i></summary>
          {advancedProvidersOpen ? <div className="studio-advanced-content"><MeetingAvatar /></div> : null}
        </details>
      </section>
    </main>
  </Layout>;
}
