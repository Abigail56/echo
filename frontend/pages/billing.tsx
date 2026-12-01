import { useEffect, useState } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import Layout from '../components/Layout';
import { isUnauthorizedError, studio, type BillingOverview } from '../lib/api';

export default function BillingPage() {
  const router = useRouter();
  const [data, setData] = useState<BillingOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    studio.billing().then(result => {
      if (active) setData(result);
    }).catch(cause => {
      if (!active) return;
      if (isUnauthorizedError(cause)) {
        void router.replace('/login');
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not load billing usage.');
      }
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [router]);

  const percent = data && data.chat_limit > 0 ? Math.min(100, (100 * data.chat_count) / data.chat_limit) : 0;

  return <Layout loggedIn>
    <Head><title>Plans &amp; usage | ECHO</title><meta name="description" content="View your verified ECHO account usage." /></Head>
    <main className="echo-page echo-billing-page">
      <header className="echo-page-heading">
        <div><span className="echo-overline">ACCOUNT / USAGE</span><h1>Plans &amp; usage</h1><p>Review usage from your account. Paid subscriptions are not active.</p></div>
      </header>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {loading ? <p className="echo-muted" role="status">Loading usage…</p> : null}
      {!loading && data ? <section className="echo-settings-card">
        <span className="echo-overline">CURRENT PLAN</span><h2>{data.plan || 'Free'}</h2>
        <p>{data.chat_count} of {data.chat_limit} owner chats used in {data.period}.</p>
        <div className="echo-usage-meter" role="progressbar" aria-label="Owner chats used" aria-valuemin={0} aria-valuemax={data.chat_limit} aria-valuenow={data.chat_count}><span style={{ width: `${percent}%` }} /></div>
      </section> : null}
      <section className="echo-unavailable-card">
        <span className="echo-overline">SUBSCRIPTIONS</span><h2>Paid plans are not available</h2>
        <p>No payment provider is connected, and ECHO will not start a subscription or charge you from this page.</p>
      </section>
    </main>
  </Layout>;
}
