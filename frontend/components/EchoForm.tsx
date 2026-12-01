import { useState, type FormEvent } from 'react';
import type { EchoInput } from '../types';

export const emptyEcho: EchoInput = {
  handle: '',
  name: '',
  tagline: '',
  personality: 'Friendly, helpful and professional',
  private_knowledge: '',
  public_knowledge: '',
  avatar_color: 'cyan',
  avatar_style: 'orb',
  is_public: false,
};

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() || '').join('') || 'E';
}

export default function EchoForm({ initial = emptyEcho, onSave, busy }: { initial?: EchoInput; onSave: (data: EchoInput) => Promise<void>; busy: boolean }) {
  const [form, setForm] = useState<EchoInput>(initial);
  const [error, setError] = useState('');
  function update<K extends keyof EchoInput>(key: K, value: EchoInput[K]) {
    setForm(current => ({ ...current, [key]: value }));
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    try {
      await onSave(form);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your ECHO.');
    }
  }

  return <form className="echo-profile-form" onSubmit={event => void submit(event)}>
    <div className="echo-profile-preview">
      <div className="echo-avatar-mark" aria-hidden="true">{initials(form.name || 'ECHO')}</div>
      <div><span className="echo-overline">YOUR PERSONAL AI</span><h2>{form.name || 'Your ECHO'}</h2><p>{form.tagline || 'Your knowledge. Your direction.'}</p></div>
    </div>
    <div className="echo-form-grid">
      <label htmlFor="echo-name">ECHO name<input id="echo-name" required minLength={2} maxLength={80} value={form.name} onChange={event => update('name', event.target.value)} placeholder="ECHO" /></label>
      <label htmlFor="echo-handle">Public link handle<input id="echo-handle" required minLength={3} maxLength={40} pattern="[a-z0-9-]+" value={form.handle} onChange={event => update('handle', event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} placeholder="my-echo" /><small>Used in your profile link: /e/{form.handle || 'your-handle'}</small></label>
    </div>
    <label htmlFor="echo-tagline">Approved short introduction<input id="echo-tagline" maxLength={180} value={form.tagline} onChange={event => update('tagline', event.target.value)} placeholder="A short, clear introduction for your representative" /></label>
    <label htmlFor="echo-personality">How ECHO should communicate<textarea id="echo-personality" maxLength={500} rows={3} value={form.personality} onChange={event => update('personality', event.target.value)} /></label>
    <label htmlFor="echo-private-knowledge">Private context <span className="echo-optional">Owner chat only</span><textarea id="echo-private-knowledge" rows={4} maxLength={12000} value={form.private_knowledge} onChange={event => update('private_knowledge', event.target.value)} placeholder="Personal context that should never be shared with public visitors" /></label>
    <label htmlFor="echo-public-knowledge">Public-approved biography <span className="echo-optional">May be used in public responses</span><textarea id="echo-public-knowledge" rows={4} maxLength={12000} value={form.public_knowledge} onChange={event => update('public_knowledge', event.target.value)} placeholder="Approved biography, projects, expertise, or contact preferences" /></label>
    <label className="echo-public-toggle" htmlFor="echo-publish">
      <input id="echo-publish" type="checkbox" checked={form.is_public} onChange={event => update('is_public', event.target.checked)} />
      <span><strong>Publish my representative</strong><small>Visitors may use the public profile and approved public knowledge only. Private context and owner tools remain unavailable to visitors.</small></span>
    </label>
    {error ? <p className="error" role="alert">{error}</p> : null}
    <div className="echo-profile-form-actions"><button disabled={busy} className="echo-button echo-button-primary" type="submit">{busy ? 'Saving…' : 'Save representative'}</button></div>
  </form>;
}
