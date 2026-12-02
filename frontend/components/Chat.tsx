import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useRouter } from 'next/router';
import AttachmentMenu from './AttachmentMenu';
import Voice from './Voice';
import VoiceRecorder, { type VoiceRecorderPhase } from './VoiceRecorder';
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
  const [voicePhase, setVoicePhase] = useState<VoiceRecorderPhase>('idle');
  const initialDraftApplied = useRef(false);
  const messageListRef = useRef<HTMLDivElement>(null);
  const shouldFollowMessagesRef = useRef(true);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [voiceResetKey, setVoiceResetKey] = useState(0);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);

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
    if (shouldFollowMessagesRef.current) {
      list.scrollTop = list.scrollHeight;
      setShowJumpToLatest(false);
    } else {
      setShowJumpToLatest(messages.length > 0);
    }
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
    const usesTouchKeyboard = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && !usesTouchKeyboard) {
      event.preventDefault();
      void sendMessage(draft);
    }
  }

  function handleMessageScroll() {
    const list = messageListRef.current;
    if (!list) return;
    const isNearLatest = list.scrollHeight - list.scrollTop - list.clientHeight < 96;
    shouldFollowMessagesRef.current = isNearLatest;
    setShowJumpToLatest(!isNearLatest);
  }

  function jumpToLatest() {
    const list = messageListRef.current;
    if (!list) return;
    shouldFollowMessagesRef.current = true;
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    list.scrollTo({ top: list.scrollHeight, behavior });
    setShowJumpToLatest(false);
  }

  function useSuggestedPrompt(prompt: string) {
    setDraft(prompt);
    composerRef.current?.focus();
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
  const voiceRecordingActive = voicePhase === 'requesting' || voicePhase === 'recording' || voicePhase === 'transcribing';

  return <section className="chat card chat-v9 echo-chat-card" aria-label={`Chat with ${name}`}>
    <h1 className="echo-visually-hidden">Chat with {name}</h1>
    {echoId && conversationId ? <div className="echo-chat-header">
      <button className="echo-button echo-button-secondary" type="button" disabled={busy || loading || deleting} onClick={() => void deleteConversation()}>{deleting ? 'Deleting…' : 'Delete chat'}</button>
    </div> : null}
    <div className="echo-chat-tools">
      {echoId ? <label htmlFor="chat-history-search">Search messages<input id="chat-history-search" type="search" value={historySearch} onChange={event => setHistorySearch(event.target.value)} placeholder="Search this conversation" /></label> : null}
    </div>
    <div className="echo-chat-scroll-wrap">
      <div ref={messageListRef} onScroll={handleMessageScroll} className="messages echo-chat-messages" role="log" aria-live="polite" aria-relevant="additions">
        {loading ? <div className="echo-chat-empty" role="status">Loading conversation…</div> : null}
        {!loading && messages.length === 0 ? <div className="echo-chat-welcome">
          <h2>What can I help you with today?</h2>
          <p>Ask ECHO, or start with one of these.</p>
          <div className="echo-chat-suggestions">
            {[
              'Plan my day.',
              'Help me with a task.',
              'Summarize a document.',
              'What do you know about me?',
            ].map(prompt => <button key={prompt} type="button" onClick={() => useSuggestedPrompt(prompt)}>{prompt}</button>)}
          </div>
        </div> : null}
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
      {showJumpToLatest ? <button type="button" className="echo-jump-to-latest" onClick={jumpToLatest}>Jump to latest</button> : null}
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
      <div className={`echo-composer-main ${voiceRecordingActive ? 'is-recording' : ''}`}>
        <AttachmentMenu
          canAddToBrain={Boolean(echoId)}
          disabled={busy || loading || deleting}
          uploading={uploadingDocument}
          hidden={voiceRecordingActive}
          onAddToBrain={() => fileInputRef.current?.click()}
        />
        <textarea
          ref={composerRef}
          aria-label="Message"
          hidden={voiceRecordingActive}
          autoComplete="off"
          maxLength={2000}
          rows={1}
          value={draft}
          onChange={event => setDraft(event.target.value)}
          onKeyDown={handleComposerKeyDown}
          placeholder="Ask ECHO anything..."
        />
        {echoId ? <VoiceRecorder
          disabled={busy || loading || deleting || uploadingDocument}
          onTranscript={appendTranscript}
          onPhaseChange={setVoicePhase}
          resetKey={voiceResetKey}
          expanded={voiceRecordingActive}
        /> : null}
        <button className="echo-button echo-button-primary echo-send-button" type="submit" hidden={voiceRecordingActive} disabled={busy || loading || deleting || uploadingDocument || !draft.trim()} aria-label={busy ? 'Sending message' : 'Send'} title={busy ? 'Sending message' : 'Send message'} aria-busy={busy}>
          {busy ? <span className="echo-composer-spinner" aria-hidden="true" /> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6" /></svg>}
        </button>
      </div>
    </form>
  </section>;
}
