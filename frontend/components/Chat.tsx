import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import Voice from './Voice';
import { echoes, isUnauthorizedError } from '../lib/api';
import type { Message } from '../types';

type HistoryTurn = { id: string; user_message: string; assistant_message: string; created_at: string };
type KnowledgeSource = { id: string; title: string };
type ChatDisplayMessage = Message & { sources?: KnowledgeSource[] };

function toMessages(turns: HistoryTurn[]): ChatDisplayMessage[] {
  return turns.flatMap(turn => [
    { role: 'user' as const, content: turn.user_message },
    { role: 'assistant' as const, content: turn.assistant_message },
  ]);
}

/** Owner-only chat uses database history; public conversations remain ephemeral. */
export default function Chat({ path, name, echoId, initialDraft = '' }: { path: string; name: string; echoId?: string; initialDraft?: string }) {
  const router = useRouter();
  const [messages, setMessages] = useState<ChatDisplayMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(Boolean(echoId));
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const initialDraftApplied = useRef(false);

  useEffect(() => {
    if (!echoId) { setMessages([]); setLoading(false); return; }
    let mounted = true;
    setLoading(true);
    echoes.history(echoId).then(turns => {
      if (mounted) { setMessages(toMessages(turns)); setError(''); }
    }).catch(cause => {
      if (!mounted) return;
      if (isUnauthorizedError(cause)) {
        void router.replace('/login');
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not load conversation history.');
      }
    }).finally(() => {
      if (mounted) setLoading(false);
    });
    return () => { mounted = false; };
  }, [echoId, router]);

  useEffect(() => {
    if (!initialDraft || initialDraftApplied.current) return;
    setDraft(initialDraft);
    initialDraftApplied.current = true;
  }, [initialDraft]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || busy || loading || clearing) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      // Server owns history for signed-in owner chat; public chat remains browser-local.
      const history = echoId ? [] : messages.slice(-8);
      const data = await echoes.chat(path, message, history);
      setMessages(current => [...current,
        { role: 'user' as const, content: message },
        { role: 'assistant' as const, content: data.reply + (data.demo ? ' (Demo mode)' : ''), sources: data.sources || [] },
      ].slice(-200));
      setDraft('');
    } catch (cause) {
      if (isUnauthorizedError(cause)) {
        void router.replace('/login');
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not send your message. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function clearHistory() {
    if (!echoId || busy || loading || clearing) return;
    if (!window.confirm('Permanently delete this ECHO conversation history? Saved memories will not be deleted.')) return;
    setClearing(true);
    setError('');
    setNotice('');
    try {
      await echoes.clearHistory(echoId);
      setMessages([]);
      setNotice('Conversation history deleted. Your saved memories are unchanged.');
    } catch (cause) {
      if (isUnauthorizedError(cause)) {
        void router.replace('/login');
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not clear conversation history.');
      }
    } finally {
      setClearing(false);
    }
  }

  async function copyResponse(content: string) {
    setError('');
    setNotice('');
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable in this browser.');
      await navigator.clipboard.writeText(content);
      setNotice('Response copied to clipboard.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not copy this response.');
    }
  }

  const visibleMessages = messages.filter(message => message.content.toLowerCase().includes(historySearch.trim().toLowerCase()));

  return <section className="chat card chat-v9 echo-chat-card" aria-label={`Chat with ${name}`}>
    <div className="echo-chat-header">
      <div><div className="echo-chat-heading"><span className="echo-chat-presence" /> Chat with {name} <span className="echo-muted">· AI assistant</span></div>
        <p>{echoId ? 'Your latest 100 completed exchanges are saved privately for this ECHO. Separate threads and stop-generation are not supported yet.' : 'This public chat is not saved to the ECHO owner’s chat history.'}</p></div>
      {echoId ? <button className="echo-button echo-button-secondary" type="button" disabled={busy || loading || clearing || !messages.length} onClick={() => void clearHistory()}>{clearing ? 'Deleting…' : 'Clear history'}</button> : null}
    </div>
    <div className="echo-chat-tools">
      {echoId ? <label htmlFor="chat-history-search">Search saved messages<input id="chat-history-search" type="search" value={historySearch} onChange={event => setHistorySearch(event.target.value)} placeholder="Search this ECHO history" /></label> : null}
      {echoId ? <Link href="/workspace?tab=documents">Add a document to ECHO Brain ↗</Link> : null}
    </div>
    <div className="messages echo-chat-messages" role="log" aria-live="polite" aria-relevant="additions">
      {loading ? <div className="echo-chat-empty" role="status">Loading conversation history…</div> : null}
      {!loading && messages.length === 0 ? <div className="echo-chat-empty">Start a conversation with your ECHO.</div> : null}
      {!loading && messages.length > 0 && !visibleMessages.length ? <div className="echo-chat-empty">No messages match that search.</div> : null}
      {visibleMessages.map((message, index) => <div key={`${message.role}-${index}`} className={`chat-v12-message ${message.role} echo-chat-message`}>
        <div className={`bubble ${message.role}`}>{message.content}</div>
        {message.role === 'assistant' ? <button className="echo-copy-button" type="button" onClick={() => void copyResponse(message.content)}>Copy response</button> : null}
        {message.role === 'assistant' && message.sources && message.sources.length > 0 ? <details className="chat-v12-knowledge">
          <summary>Saved knowledge considered ({message.sources.length})</summary>
          <ul>{message.sources.map(source => <li key={source.id}>{source.title}</li>)}</ul>
          <p>These memory records were included as context. They are not independently verified citations or proof that every claim is correct.</p>
        </details> : null}
      </div>)}
      {busy ? <div className="bubble assistant echo-thinking" role="status">Thinking…</div> : null}
    </div>
    <p className="echo-attachment-note">Files are added to ECHO Brain as knowledge, not attached to an individual message.</p>
    {error ? <p className="error" role="alert">{error}</p> : null}
    {notice ? <p className="voice-status" role="status">{notice}</p> : null}
    <Voice
      onTranscript={setDraft}
      speakText={[...messages].reverse().find(message => message.role === 'assistant')?.content || ''}
      privateChat={Boolean(echoId)}
    />
    <form onSubmit={send} className="chat-form echo-chat-form">
      <input aria-label="Message" autoComplete="off" maxLength={2000} value={draft} onChange={event => setDraft(event.target.value)} placeholder="Ask ECHO anything…" />
      <button className="echo-button echo-button-primary" type="submit" disabled={busy || loading || clearing || !draft.trim()}>{busy ? 'Sending…' : 'Send'}</button>
    </form>
  </section>;
}
