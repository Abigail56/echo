import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useRouter } from 'next/router';
import Voice from './Voice';
import VoiceRecorder from './VoiceRecorder';
import { documents, echoes, isUnauthorizedError, tasks } from '../lib/api';
import type { Message } from '../types';

type HistoryTurn = { id: string; user_message: string; assistant_message: string; created_at: string };
type KnowledgeSource = { id: string; title: string };
type TaskProposal = { id: string; title: string; dueAt: string | null };
type ChatDisplayMessage = Message & { sources?: KnowledgeSource[]; taskProposal?: TaskProposal };

function taskProposalFromMessage(message: string): TaskProposal | null {
  const patterns = [
    /^(?:please\s+)?remind me to\s+(.+)$/i,
    /^(?:please\s+)?(?:create|add|make)(?: me)?(?: a)? task(?:\s+(?:to|for))?(?::)?\s+(.+)$/i,
  ];
  const match = patterns.map(pattern => message.trim().match(pattern)).find(Boolean);
  if (!match?.[1]) return null;

  let title = match[1].trim().replace(/[.!?]+$/, '').trim();
  let dueAt: string | null = null;
  const dueMatch = title.match(/\s+(today|tomorrow)$/i);
  if (dueMatch) {
    title = title.slice(0, dueMatch.index).trim();
    const dueDate = new Date();
    if (dueMatch[1].toLowerCase() === 'tomorrow') dueDate.setDate(dueDate.getDate() + 1);
    dueDate.setHours(9, 0, 0, 0);
    dueAt = dueDate.toISOString();
  }
  if (!title || title.length > 160) return null;
  return { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, title, dueAt };
}

function toMessages(turns: HistoryTurn[]): ChatDisplayMessage[] {
  return turns.flatMap(turn => [
    { role: 'user' as const, content: turn.user_message },
    { role: 'assistant' as const, content: turn.assistant_message },
  ]);
}

function inlineMarkdown(text: string): ReactNode[] {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, index) => {
    if (part.startsWith('`') && part.endsWith('`')) return <code key={index}>{part.slice(1, -1)}</code>;
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('*') && part.endsWith('*')) return <em key={index}>{part.slice(1, -1)}</em>;
    return part;
  });
}

function MarkdownContent({ content }: { content: string }) {
  const blocks: ReactNode[] = [];
  const codeFence = /```([^\n]*)\n([\s\S]*?)```/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = codeFence.exec(content))) {
    const prose = content.slice(cursor, match.index);
    prose.split(/\n{2,}/).filter(Boolean).forEach((paragraph, index) => {
      const lines = paragraph.split('\n');
      if (lines.every(line => /^\s*[-*]\s+/.test(line))) {
        blocks.push(<ul key={`list-${cursor}-${index}`}>{lines.map((line, lineIndex) => <li key={lineIndex}>{inlineMarkdown(line.replace(/^\s*[-*]\s+/, ''))}</li>)}</ul>);
      } else if (/^#{1,3}\s+/.test(paragraph)) {
        blocks.push(<h3 key={`heading-${cursor}-${index}`}>{inlineMarkdown(paragraph.replace(/^#{1,3}\s+/, ''))}</h3>);
      } else {
        blocks.push(<p key={`paragraph-${cursor}-${index}`}>{lines.map((line, lineIndex) => <span key={lineIndex}>{lineIndex ? <br /> : null}{inlineMarkdown(line)}</span>)}</p>);
      }
    });
    blocks.push(<pre key={`code-${match.index}`}><code>{match[2]}</code></pre>);
    cursor = codeFence.lastIndex;
  }
  const remainder = content.slice(cursor);
  remainder.split(/\n{2,}/).filter(Boolean).forEach((paragraph, index) => {
    const lines = paragraph.split('\n');
    if (lines.every(line => /^\s*[-*]\s+/.test(line))) {
      blocks.push(<ul key={`list-final-${index}`}>{lines.map((line, lineIndex) => <li key={lineIndex}>{inlineMarkdown(line.replace(/^\s*[-*]\s+/, ''))}</li>)}</ul>);
    } else if (/^#{1,3}\s+/.test(paragraph)) {
      blocks.push(<h3 key={`heading-final-${index}`}>{inlineMarkdown(paragraph.replace(/^#{1,3}\s+/, ''))}</h3>);
    } else {
      blocks.push(<p key={`paragraph-final-${index}`}>{lines.map((line, lineIndex) => <span key={lineIndex}>{lineIndex ? <br /> : null}{inlineMarkdown(line)}</span>)}</p>);
    }
  });
  return <div className="echo-markdown">{blocks}</div>;
}

/** Owner-only chat uses database history; public conversations remain ephemeral. */
export default function Chat({ path, name, echoId, conversationId, initialDraft = '', onConversationTitleChange }: {
  path: string;
  name: string;
  echoId?: string;
  conversationId?: string;
  initialDraft?: string;
  onConversationTitleChange?: (title: string) => void;
}) {
  const router = useRouter();
  const [messages, setMessages] = useState<ChatDisplayMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [streamingReply, setStreamingReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploadingDocument, setUploadingDocument] = useState(false);
  const [savingTaskId, setSavingTaskId] = useState('');
  const [loading, setLoading] = useState(Boolean(echoId));
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [failedMessage, setFailedMessage] = useState('');
  const initialDraftApplied = useRef(false);
  const messageListRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [voiceResetKey, setVoiceResetKey] = useState(0);

  useEffect(() => {
    if (!echoId) { setMessages([]); setLoading(false); return; }
    let mounted = true;
    setLoading(true);
    const history = conversationId
      ? echoes.conversationHistory(echoId, conversationId)
      : echoes.history(echoId);
    history.then(turns => {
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
  }, [echoId, conversationId, router]);

  useEffect(() => {
    if (!initialDraft || initialDraftApplied.current) return;
    setDraft(initialDraft);
    initialDraftApplied.current = true;
  }, [initialDraft]);

  useEffect(() => {
    const list = messageListRef.current;
    if (!list) return;
    list.scrollTop = list.scrollHeight;
  }, [messages.length, streamingReply, busy]);

  useEffect(() => {
    const composer = composerRef.current;
    if (!composer) return;
    composer.style.height = 'auto';
    composer.style.height = `${Math.min(composer.scrollHeight, 160)}px`;
  }, [draft]);

  async function sendMessage(rawMessage: string, retry = false) {
    const message = rawMessage.trim();
    if (!message || busy || loading || deleting || uploadingDocument) return;
    setError('');
    setNotice('');
    if (!retry && echoId && conversationId) {
      const taskProposal = taskProposalFromMessage(message);
      if (taskProposal) {
        setMessages(current => [...current,
          { role: 'user' as const, content: message },
          {
            role: 'assistant' as const,
            content: 'Review the task below and confirm before it is saved. ECHO cannot send reminder notifications.',
            taskProposal,
          },
        ].slice(-200));
        setDraft('');
        setVoiceResetKey(value => value + 1);
        setFailedMessage('');
        return;
      }
    }
    setBusy(true);
    setStreamingReply('');
    setFailedMessage('');
    if (!retry) setMessages(current => [...current, { role: 'user' as const, content: message }].slice(-200));
    try {
      // Server owns history for signed-in owner chat; public chat remains browser-local.
      const history = echoId ? [] : (retry ? messages.slice(0, -1) : messages).slice(-8);
      const data = await echoes.chatStream(path, message, history, token => {
        setStreamingReply(current => current + token);
      }, conversationId);
      setMessages(current => [...current,
        { role: 'assistant' as const, content: data.reply + (data.demo ? ' (Demo mode)' : ''), sources: data.sources || [] },
      ].slice(-200));
      if (echoId && conversationId && messages.length === 0) {
        onConversationTitleChange?.(message.slice(0, 120));
      }
      setStreamingReply('');
      setDraft('');
      setVoiceResetKey(value => value + 1);
      setFailedMessage('');
    } catch (cause) {
      if (isUnauthorizedError(cause)) {
        void router.replace('/login');
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not send your message. Please try again.');
        setStreamingReply(current => current ? `${current}\n\n(Response interrupted.)` : '');
        setFailedMessage(message);
      }
    } finally {
      setBusy(false);
    }
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(draft);
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void sendMessage(draft);
    }
  }

  function appendTranscript(transcript: string) {
    setDraft(current => current.trim()
      ? `${current.replace(/\s+$/, '')}\n${transcript}`
      : transcript);
    setNotice('Transcript added. Review and edit it before sending.');
    window.requestAnimationFrame(() => {
      const composer = composerRef.current;
      if (!composer) return;
      composer.focus();
      composer.setSelectionRange(composer.value.length, composer.value.length);
    });
  }

  async function confirmTaskProposal(proposal: TaskProposal) {
    if (savingTaskId) return;
    setSavingTaskId(proposal.id);
    setError('');
    setNotice('');
    try {
      const saved = await tasks.create({
        title: proposal.title,
        description: '',
        due_at: proposal.dueAt,
        priority: 'normal',
      });
      setMessages(current => current.map(message => message.taskProposal?.id === proposal.id
        ? {
          role: 'assistant',
          content: `Task saved: ${saved.title}. It appears in your Tasks list. Reminder notifications are not configured.`,
        }
        : message));
    } catch (cause) {
      if (isUnauthorizedError(cause)) {
        void router.replace('/login');
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not save this task.');
      }
    } finally {
      setSavingTaskId('');
    }
  }

  function dismissTaskProposal(proposalId: string) {
    setMessages(current => current.map(message => message.taskProposal?.id === proposalId
      ? { role: 'assistant', content: 'No task was created.' }
      : message));
  }

  async function uploadDocument(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !echoId || uploadingDocument) return;
    setUploadingDocument(true);
    setError('');
    setNotice('');
    try {
      const saved = await documents.upload(echoId, file, 'private');
      setNotice(`Added "${saved.filename}" to your private ECHO Brain. Ask ECHO to summarize it or answer a question about it.`);
    } catch (cause) {
      if (isUnauthorizedError(cause)) {
        void router.replace('/login');
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not add this document.');
      }
    } finally {
      setUploadingDocument(false);
    }
  }

  async function deleteConversation() {
    if (!echoId || !conversationId || busy || loading || deleting) return;
    if (!window.confirm('Delete this conversation and all its messages? Saved knowledge will not be deleted.')) return;
    setDeleting(true);
    setError('');
    setNotice('');
    try {
      await echoes.removeConversation(echoId, conversationId);
      setMessages([]);
      setFailedMessage('');
      setStreamingReply('');
      await router.push(`/chat?echoId=${encodeURIComponent(echoId)}&new=1`);
    } catch (cause) {
      if (isUnauthorizedError(cause)) {
        void router.replace('/login');
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not delete this conversation.');
      }
    } finally {
      setDeleting(false);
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
      <h1 className="echo-chat-heading">Chat with {name}</h1>
      {echoId && conversationId ? <button className="echo-button echo-button-secondary" type="button" disabled={busy || loading || deleting} onClick={() => void deleteConversation()}>{deleting ? 'Deleting…' : 'Delete chat'}</button> : null}
    </div>
    <div className="echo-chat-tools">
      {echoId ? <label htmlFor="chat-history-search">Search messages<input id="chat-history-search" type="search" value={historySearch} onChange={event => setHistorySearch(event.target.value)} placeholder="Search this conversation" /></label> : null}
    </div>
    <div ref={messageListRef} className="messages echo-chat-messages" role="log" aria-live="polite" aria-relevant="additions">
      {loading ? <div className="echo-chat-empty" role="status">Loading conversation…</div> : null}
      {!loading && messages.length === 0 ? <div className="echo-chat-empty">Start a conversation with your ECHO.</div> : null}
      {!loading && messages.length > 0 && !visibleMessages.length ? <div className="echo-chat-empty">No messages match that search.</div> : null}
      {visibleMessages.map((message, index) => <div key={`${message.role}-${index}`} className={`chat-v12-message ${message.role} echo-chat-message`}>
        <div className={`bubble ${message.role}`}>{message.role === 'assistant' ? <MarkdownContent content={message.content} /> : message.content}</div>
        {message.role === 'assistant' ? <div className="echo-chat-message-actions">
          <button className="echo-copy-button" type="button" onClick={() => void copyResponse(message.content)}>Copy response</button>
          <Voice speakText={message.content} privateChat={Boolean(echoId)} />
        </div> : null}
        {message.taskProposal ? <section className="echo-task-proposal" aria-label="Task proposal">
          <strong>Proposed task</strong>
          <p>{message.taskProposal.title}</p>
          <p>{message.taskProposal.dueAt ? `Due ${new Date(message.taskProposal.dueAt).toLocaleDateString()}` : 'No due date'}</p>
          <p>Saving creates a task only. Reminder notifications are unavailable.</p>
          <div>
            <button type="button" className="echo-button echo-button-primary" disabled={Boolean(savingTaskId)} onClick={() => void confirmTaskProposal(message.taskProposal!)}>{savingTaskId === message.taskProposal.id ? 'Saving…' : 'Confirm and create task'}</button>
            <button type="button" className="echo-button echo-button-secondary" disabled={Boolean(savingTaskId)} onClick={() => dismissTaskProposal(message.taskProposal!.id)}>Cancel</button>
          </div>
        </section> : null}
        {message.role === 'assistant' && message.sources && message.sources.length > 0 ? <details className="chat-v12-knowledge">
          <summary>Context sources considered ({message.sources.length})</summary>
          <ul>{message.sources.map(source => <li key={source.id}>{source.title}</li>)}</ul>
          <p>These knowledge records or documents were included as context. They are not independently verified citations or proof that every claim is correct.</p>
        </details> : null}
      </div>)}
      {busy || streamingReply ? <div className="bubble assistant echo-thinking" role={busy ? 'status' : 'log'} aria-live="polite">
        {streamingReply ? <MarkdownContent content={streamingReply} /> : 'Thinking…'}
      </div> : null}
    </div>
    <div className="echo-chat-feedback">
      {error ? <p className="error" role="alert">{error}</p> : null}
      {failedMessage ? <button className="echo-button echo-button-secondary echo-retry-button" type="button" disabled={busy} onClick={() => void sendMessage(failedMessage, true)}>Retry response</button> : null}
      {notice ? <p className="voice-status" role="status">{notice}</p> : null}
    </div>
    {echoId ? <input
      ref={fileInputRef}
      className="echo-chat-file-input"
      type="file"
      accept=".txt,.md,.pdf,.docx"
      aria-label="Choose a private document to upload"
      onChange={event => void uploadDocument(event)}
    /> : null}
    <form onSubmit={send} className="chat-form echo-chat-form">
      <textarea
        ref={composerRef}
        aria-label="Message"
        autoComplete="off"
        maxLength={2000}
        rows={1}
        value={draft}
        onChange={event => setDraft(event.target.value)}
        onKeyDown={handleComposerKeyDown}
        placeholder="Message ECHO…"
      />
      <div className="echo-composer-controls">
        {echoId ? <button
          className="echo-composer-icon-button"
          type="button"
          disabled={busy || loading || deleting || uploadingDocument}
          onClick={() => fileInputRef.current?.click()}
          aria-label={uploadingDocument ? 'Adding private document' : 'Add a private document to ECHO Brain'}
          title="Add a private document to ECHO Brain"
        >
          {uploadingDocument ? <span className="echo-composer-spinner" aria-hidden="true" /> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m8 12.5 6.7-6.7a3 3 0 0 1 4.2 4.2l-8.5 8.5a5 5 0 0 1-7.1-7.1l8.5-8.5" />
          </svg>}
        </button> : null}
        {echoId ? <VoiceRecorder
          disabled={busy || loading || deleting || uploadingDocument}
          onTranscript={appendTranscript}
          resetKey={voiceResetKey}
        /> : null}
        <button className="echo-button echo-button-primary echo-send-button" type="submit" disabled={busy || loading || deleting || uploadingDocument || !draft.trim()} aria-label={busy ? 'Sending message' : 'Send'}>
          {busy ? 'Sending…' : <>Send <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14m-7-7 7 7-7 7" /></svg></>}
        </button>
      </div>
    </form>
    {echoId ? <p className="echo-composer-note">Attachments are added privately to ECHO Brain. They are never sent until you ask ECHO to use them.</p> : null}
  </section>;
}
