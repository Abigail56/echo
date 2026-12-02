import { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import Layout from '../components/Layout';
import { account, auth, isUnauthorizedError } from '../lib/api';
import {
  DEFAULT_VOICE_ID,
  isVoiceId,
  readVoicePreference,
  VOICE_OPTIONS,
  writeVoicePreference,
  type VoiceId,
} from '../lib/voice';
import type { User } from '../types';

export default function SettingsPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [voicePreference, setVoicePreference] = useState<VoiceId>(DEFAULT_VOICE_ID);

  useEffect(() => {
    let active = true;
    auth.me().then(result => {
      if (active) setUser(result);
    }).catch(cause => {
      if (!active) return;
      if (isUnauthorizedError(cause)) {
        void router.replace('/login');
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not load your account.');
      }
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [router]);

  useEffect(() => {
    try {
      setVoicePreference(readVoicePreference());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load your voice preference.');
    }
  }, []);

  async function sendPasswordReset() {
    if (!user || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await auth.requestPasswordReset(user.email);
      setNotice(result.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not request a password reset.');
    } finally {
      setBusy(false);
    }
  }

  async function exportAccountData() {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const data = await account.exportData();
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'echo-account-export.json';
      link.click();
      URL.revokeObjectURL(url);
      setNotice('Your account export was downloaded.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not export your account data.');
    } finally {
      setBusy(false);
    }
  }

  function updateVoicePreference(value: string) {
    if (!isVoiceId(value)) return;
    setError('');
    setNotice('');
    try {
      writeVoicePreference(value);
      setVoicePreference(value);
      setNotice('Voice preference saved in this browser.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your voice preference.');
    }
  }

  return <Layout loggedIn>
    <Head><title>Settings | ECHO</title><meta name="description" content="Manage your ECHO account and privacy." /></Head>
    <main className="echo-page echo-settings-page">
      <header className="echo-page-heading">
        <div><span className="echo-overline">ACCOUNT / PREFERENCES</span><h1>Settings</h1><p>Review your account, security, and privacy options.</p></div>
      </header>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {notice ? <p className="voice-status" role="status">{notice}</p> : null}
      {loading ? <p className="echo-muted" role="status">Loading account details…</p> : null}
      {!loading && user ? <div className="echo-settings-grid">
        <section className="echo-settings-card">
          <span className="echo-overline">ACCOUNT</span><h2>Your account</h2>
          <dl><div><dt>Name</dt><dd>{user.name}</dd></div><div><dt>Email</dt><dd>{user.email}</dd></div></dl>
          <p>Changing your account name or email is not supported in this build.</p>
        </section>
        <section className="echo-settings-card">
          <span className="echo-overline">SECURITY</span><h2>Password</h2>
          <p>Request a password reset link for the email address on your account.</p>
          <button className="echo-button echo-button-secondary" type="button" disabled={busy} onClick={() => void sendPasswordReset()}>{busy ? 'Working…' : 'Send password reset link'}</button>
        </section>
        <section className="echo-settings-card">
          <span className="echo-overline">PRIVACY</span><h2>Your data</h2>
          <p>Download a copy of your ECHO profiles, knowledge, private chat history, and tasks.</p>
          <button className="echo-button echo-button-secondary" type="button" disabled={busy} onClick={() => void exportAccountData()}>{busy ? 'Preparing…' : 'Download account data'}</button>
        </section>
        <section className="echo-settings-card">
          <span className="echo-overline">APPEARANCE</span><h2>Theme</h2>
          <p>Switch between light and dark themes using the appearance control in the top bar. Your preference is saved in this browser.</p>
        </section>
        <section className="echo-settings-card echo-settings-voice">
          <span className="echo-overline">VOICE</span><h2>Spoken replies</h2>
          <p>Choose the local neural voice used when you play an ECHO reply. This preference is stored in this browser.</p>
          <label htmlFor="echo-voice-preference">Voice
            <select
              id="echo-voice-preference"
              value={voicePreference}
              onChange={event => updateVoicePreference(event.target.value)}
            >
              {VOICE_OPTIONS.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select>
          </label>
        </section>
        <section className="echo-settings-card">
          <span className="echo-overline">PLAN</span><h2>Usage and billing</h2>
          <p>Review current usage. Paid subscriptions are not active.</p>
          <Link className="echo-button echo-button-secondary" href="/billing">View plans &amp; usage</Link>
        </section>
      </div> : null}
    </main>
  </Layout>;
}
