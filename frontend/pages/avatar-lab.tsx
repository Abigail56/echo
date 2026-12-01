import Link from 'next/link';
import Head from 'next/head';
import Layout from '../components/Layout';
import AvatarVoiceStudio from '../components/AvatarVoiceStudio';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { auth } from '../lib/api';

export default function AvatarLab() {
  const router = useRouter();
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);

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
    <Head><title>Avatar Studio | ECHO</title><meta name="description" content="Talk with a local ECHO avatar, or configure optional premium avatar services." /></Head>
    <main className="container avatar-studio-page avatar-studio-v3">
      <header className="avatar-v3-intro">
        <div>
          <span className="new-section-caption">STUDIO / AVATAR</span>
          <h1>Avatar Studio</h1>
          <p>Start with ECHO's local avatar and conversation engine. Premium avatar services stay optional.</p>
        </div>
        <Link href="/meeting" className="button button-outline small">Open live session <span aria-hidden="true">↗</span></Link>
      </header>

      <section className="avatar-v3-section" aria-labelledby="avatar-tools-heading">
        <div className="avatar-v3-section-head">
          <div>          <div className="section-kicker">YOUR REPRESENTATION</div><h2 id="avatar-tools-heading">Choose a local avatar</h2></div>
          <p>Choose one of three lightweight local styles. Existing custom and premium assets remain in advanced settings.</p>
        </div>
        <AvatarVoiceStudio />
      </section>
    </main>
  </Layout>;
}
