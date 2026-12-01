import Head from 'next/head';
import Link from 'next/link';
import Layout from '../components/Layout';

export default function NotificationsPage() {
  return <Layout loggedIn>
    <Head><title>Notifications | ECHO</title><meta name="description" content="Notification availability for your ECHO workspace." /></Head>
    <main className="echo-page echo-notifications-page">
      <header className="echo-page-heading">
        <div><span className="echo-overline">STAY UP TO DATE</span><h1>Notifications</h1><p>Important updates for your tasks and ECHO workspace.</p></div>
      </header>
      <section className="echo-unavailable-card">
        <span className="echo-unavailable-icon" aria-hidden="true">—</span>
        <span className="echo-overline">NOT AVAILABLE YET</span>
        <h2>Notifications are not connected</h2>
        <p>This build does not have a notification delivery or inbox API. No alerts are shown as if they were real. Task due dates are saved, but reminder notifications are not sent.</p>
        <Link className="echo-button echo-button-secondary" href="/tasks">View your tasks</Link>
      </section>
    </main>
  </Layout>;
}
