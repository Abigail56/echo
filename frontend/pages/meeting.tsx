import dynamic from 'next/dynamic';
import Head from 'next/head';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Layout from '../components/Layout';
import { auth } from '../lib/api';

const MeetingAvatar = dynamic(() => import('../components/MeetingAvatar'), {
  ssr: false,
  loading: () => <div className="presence-loading" role="status">Loading live avatar controls…</div>,
});

export default function Meeting() {
  const router = useRouter();
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    auth.me()
      .then(() => { if (active) setAuthenticated(true); })
      .catch(() => {
        if (!active) return;
        setAuthenticated(false);
        void router.replace('/login');
      });
    return () => { active = false; };
  }, [router]);

  if (authenticated !== true) {
    return <Layout><main className="container narrow"><p className="muted" role="status">{authenticated === null ? 'Checking your ECHO session…' : 'Redirecting to sign in…'}</p></main></Layout>;
  }

  return <Layout loggedIn>
    <Head>
      <title>Live Presence | ECHO</title>
      <meta name="description" content="Configure a supported video avatar session, check your microphone and manage your ECHO presence with consent." />
    </Head>
    <main className="container meeting-page presence-v4">
      <section id="session-controls" className="presence-session" aria-labelledby="presence-session-title">
        <div className="presence-section-heading live-studio-heading">
          <div><span className="section-kicker">ECHO STUDIO / LIVE AVATAR</span><h1 id="presence-session-title">Live Studio</h1></div>
          <p>Choose how your avatar speaks. Start only when you're ready; advanced provider diagnostics are optional.</p>
        </div>
        <MeetingAvatar />
      </section>
      <p className="muted smallprint studio-privacy-note">Disclose AI-operated avatar use and third-party audio processing to anyone in the conversation. A browser preview does not join external meetings or create a virtual camera.</p>
    </main>
  </Layout>;
}
