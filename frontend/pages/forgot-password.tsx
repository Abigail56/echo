import { FormEvent, useState } from 'react';
import Link from 'next/link';
import Head from 'next/head';
import Layout from '../components/Layout';
import { auth } from '../lib/api';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await auth.requestPasswordReset(email.trim());
      setMessage(response.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not request a reset link. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return <Layout>
    <Head><title>Forgot password | ECHO</title><meta name="description" content="Request a secure ECHO password reset link." /></Head>
    <main className="echo-auth">
      <section className="echo-auth-intro">
        <span className="new-section-caption">ACCOUNT RECOVERY</span>
        <h1>Get back<br /><span>to your ECHO.</span></h1>
        <p>Request a one-time link to choose a new password. Reset links expire after 30 minutes.</p>
      </section>
      <form className="echo-auth-form" onSubmit={submit} aria-label="Request password reset">
        <span className="new-section-caption">ECHO ACCOUNT</span>
        <h2>Forgot password?</h2>
        <p>Enter the email address associated with your account.</p>
        <label htmlFor="reset-email">Email address
          <input id="reset-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} placeholder="you@example.com" />
        </label>
        {error ? <p className="error" role="alert">{error}</p> : null}
        {message ? <p className="muted" role="status">{message}</p> : null}
        <button className="button" type="submit" disabled={busy} aria-busy={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
        <p className="echo-auth-foot"><Link href="/login">Back to sign in</Link></p>
      </form>
    </main>
  </Layout>;
}
