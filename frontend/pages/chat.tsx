import { useEffect, useRef, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import Chat from '../components/Chat';
import Layout from '../components/Layout';
import { CHAT_INITIAL_DRAFT_KEY, echoes, isUnauthorizedError } from '../lib/api';
import type { Echo } from '../types';

type ChatConversation = { id: string; title: string; created_at: string; updated_at: string };

function routeToChat(echoId: string, conversationId: string) {
  return { pathname: '/chat', query: { echoId, conversationId } };
}

export default function ChatPage() {
  const router = useRouter();
  const [profiles, setProfiles] = useState<Echo[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [selectedConversationId, setSelectedConversationId] = useState('');
  const [initialDraft, setInitialDraft] = useState('');
  const [conversationSearch, setConversationSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const draftRestored = useRef(false);
  const pendingNewConversation = useRef<{ echoId: string; promise: Promise<ChatConversation> } | null>(null);

  useEffect(() => {
    if (!router.isReady) return;
    let active = true;

    async function loadChat() {
      setLoading(true);
      setError('');
      try {
        const items = await echoes.list();
        if (!active) return;
        setProfiles(items);
        const requestedEchoId = typeof router.query.echoId === 'string' ? router.query.echoId : '';
        const selectedEcho = items.find(item => item.id === requestedEchoId) || items[0];
        if (!selectedEcho) {
          setSelectedId('');
          setConversations([]);
          setSelectedConversationId('');
          return;
        }
        setSelectedId(selectedEcho.id);

        if (router.query.new === '1') {
          let pending = pendingNewConversation.current;
          if (!pending || pending.echoId !== selectedEcho.id) {
            pending = {
              echoId: selectedEcho.id,
              promise: echoes.createConversation(selectedEcho.id),
            };
            pendingNewConversation.current = pending;
          }
          let created: ChatConversation;
          try {
            created = await pending.promise;
          } catch (cause) {
            if (pendingNewConversation.current === pending) pendingNewConversation.current = null;
            throw cause;
          }
          if (pendingNewConversation.current === pending) pendingNewConversation.current = null;
          if (!active) return;
          setConversations(current => [created, ...current.filter(item => item.id !== created.id)]);
          setSelectedConversationId(created.id);
          await router.replace(routeToChat(selectedEcho.id, created.id), undefined, { shallow: true });
        } else {
          const savedConversations = await echoes.conversations(selectedEcho.id);
          if (!active) return;
          let selectedConversation = savedConversations.find(
            item => item.id === router.query.conversationId,
          ) || savedConversations[0];
          let allConversations = savedConversations;
          if (!selectedConversation) {
            selectedConversation = await echoes.createConversation(selectedEcho.id);
            if (!active) return;
            allConversations = [selectedConversation];
          }
          setConversations(allConversations);
          setSelectedConversationId(selectedConversation.id);
          if (
            router.query.echoId !== selectedEcho.id
            || router.query.conversationId !== selectedConversation.id
          ) {
            await router.replace(routeToChat(selectedEcho.id, selectedConversation.id), undefined, { shallow: true });
          }
        }

        if (!draftRestored.current) {
          try {
            setInitialDraft(sessionStorage.getItem(CHAT_INITIAL_DRAFT_KEY) || '');
            sessionStorage.removeItem(CHAT_INITIAL_DRAFT_KEY);
          } catch (cause) {
            setError(cause instanceof Error ? `Could not restore your draft: ${cause.message}` : 'Could not restore your draft.');
          }
          draftRestored.current = true;
        }
      } catch (cause) {
        if (!active) return;
        if (isUnauthorizedError(cause)) {
          void router.replace('/login');
        } else {
          setError(cause instanceof Error ? cause.message : 'Could not load your conversations.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadChat();
    return () => { active = false; };
  }, [router.isReady, router.query.echoId, router.query.conversationId, router.query.new]);

  const selected = profiles.find(profile => profile.id === selectedId);
  const visibleConversations = conversations.filter(conversation =>
    conversation.title.toLowerCase().includes(conversationSearch.trim().toLowerCase()),
  );

  function startNewChat(echoId = selectedId) {
    void router.push({ pathname: '/chat', query: { ...(echoId ? { echoId } : {}), new: '1' } });
  }

  return <Layout loggedIn>
    <Head><title>Chat | ECHO</title><meta name="description" content="Chat with ECHO using your private saved knowledge and authorized documents." /></Head>
    <main className="echo-page echo-chat-page">
      <header className="echo-page-heading">
        <div><span className="echo-overline">YOUR PRIVATE ASSISTANT</span><h1>Chat</h1><p>Ask ECHO about your approved knowledge, documents, and tasks. Replies use your real saved context.</p></div>
      </header>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {loading ? <p className="echo-muted" role="status">Loading your conversations…</p> : null}
      {!loading && profiles.length === 0 ? <section className="echo-empty-card">
        <h2>Create your ECHO to begin</h2>
        <p>Your ECHO is the identity and approved knowledge behind your private conversations.</p>
        <Link className="echo-button echo-button-primary" href="/creator">Create an ECHO</Link>
      </section> : null}
      {!loading && selected && selectedConversationId ? <div className="echo-chat-workspace">
        <aside className="echo-chat-history" aria-label="Conversation history">
          <div className="echo-chat-history-heading">
            <h2>Conversations</h2>
            <button type="button" className="echo-button echo-button-primary" onClick={() => startNewChat()} aria-label="Start a new chat">New chat</button>
          </div>
          <label htmlFor="echo-conversation-search">Search conversations
            <input id="echo-conversation-search" type="search" value={conversationSearch} onChange={event => setConversationSearch(event.target.value)} placeholder="Find a conversation" />
          </label>
          <nav className="echo-conversation-list" aria-label="Saved conversations">
            {visibleConversations.map(conversation => <button
              type="button"
              key={conversation.id}
              className={`echo-conversation-item ${conversation.id === selectedConversationId ? 'is-active' : ''}`}
              aria-current={conversation.id === selectedConversationId ? 'page' : undefined}
              onClick={() => void router.push(routeToChat(selected.id, conversation.id))}
            >
              <span>{conversation.title}</span>
              <time dateTime={conversation.updated_at}>{new Date(conversation.updated_at).toLocaleDateString()}</time>
            </button>)}
            {visibleConversations.length === 0 ? <p className="echo-muted">No conversations match your search.</p> : null}
          </nav>
          <p className="echo-chat-availability">Email, calendar, and reminders are not connected in this workspace.</p>
        </aside>
        <section className="echo-chat-main" aria-label="Active conversation">
          <label className="echo-select-label" htmlFor="chat-echo-select">Chat with
            <select id="chat-echo-select" value={selectedId} onChange={event => startNewChat(event.target.value)}>
              {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
            </select>
          </label>
          <Chat
            key={`${selected.id}-${selectedConversationId}`}
            path={`/echoes/${selected.id}/chat`}
            echoId={selected.id}
            conversationId={selectedConversationId}
            name={selected.name}
            initialDraft={initialDraft}
            onConversationTitleChange={title => setConversations(current => current.map(conversation =>
              conversation.id === selectedConversationId
                ? { ...conversation, title, updated_at: new Date().toISOString() }
                : conversation,
            ))}
          />
        </section>
      </div> : null}
    </main>
  </Layout>;
}
