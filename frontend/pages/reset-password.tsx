import { FormEvent, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import Head from 'next/head';
import Layout from '../components/Layout';
import { auth } from '../lib/api';

export default function ResetPassword() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [error, setError] = useState('');
  const [complete, setComplete] = useState(false);
  const [busy, setBusy] = useState(false);
  const token = typeof router.query.token === 'string' ? router.query.token : '';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!token) {
      setError('This reset link is invalid or missing. Request a new one.');
      return;
    }
    if (password !== confirmPassword) {
      setError('The passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await auth.confirmPasswordReset({ token, password });
      setComplete(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not reset your password. Request a new link.');
    } finally {
      setBusy(false);
    }
  }

  return <Layout>
    <Head><title>Reset password | ECHO</title><meta name="description" content="Choose a new ECHO account password." /></Head>
    <main className="echo-auth">
      <section className="echo-auth-intro">
        <span className="new-section-caption">ACCOUNT RECOVERY</span>
        <h1>Choose a<br /><span>new password.</span></h1>
        <p>Your reset link is single-use and expires after 30 minutes.</p>
      </section>
      <form className="echo-auth-form" onSubmit={submit} aria-label="Reset password">
        <span className="new-section-caption">ECHO ACCOUNT</span>
        <h2>Reset password</h2>
        <p>Use at least 10 characters for your new password.</p>
        {complete ? <>
          <p className="muted" role="status">Your password has been updated. Sign in with your new password.</p>
          <Link className="button" href="/login">Back to sign in</Link>
        </> : <>
          <label htmlFor="new-password">New password</label>
          <div className="password-input-wrap">
            <input id="new-password" type={showPasswords ? 'text' : 'password'} autoComplete="new-password" required minLength={10} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} />
            <button className="password-toggle" type="button" aria-controls="new-password confirm-password" aria-pressed={showPasswords} onClick={() => setShowPasswords(visible => !visible)}>
              {showPasswords ? 'Hide' : 'Show'}
            </button>
          </div>
          <label htmlFor="confirm-password">Confirm new password
            <input id="confirm-password" type={showPasswords ? 'text' : 'password'} autoComplete="new-password" required minLength={10} maxLength={128} value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} />
          </label>
          {error ? <p className="error" role="alert">{error}</p> : null}
          <button className="button" type="submit" disabled={busy || !router.isReady} aria-busy={busy}>{busy ? 'Updating…' : 'Set new password'}</button>
        </>}
        {!complete ? <p className="echo-auth-foot"><Link href="/forgot-password">Request another reset link</Link></p> : null}
      </form>
    </main>
  </Layout>;
}
