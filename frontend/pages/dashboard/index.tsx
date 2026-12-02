import { FormEvent, useEffect, useMemo, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import Layout from '../../components/Layout';
import { auth, CHAT_INITIAL_DRAFT_KEY, echoes, isUnauthorizedError, tasks } from '../../lib/api';
import type { Echo, User } from '../../types';
import type { TaskRecord } from '../../lib/api';

type Activity = { id: string; user_message: string; created_at: string };

function isToday(value: string | null): boolean {
  if (!value) return false;
  const date = new Date(value);
  const now = new Date();
  return date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate();
}

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() || '').join('');
}

export default function Dashboard() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [items, setItems] = useState<Echo[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [draft, setDraft] = useState('');
  const [allTasks, setAllTasks] = useState<TaskRecord[]>([]);
  const [recentActivity, setRecentActivity] = useState<Activity[]>([]);
  const [greeting, setGreeting] = useState('Hello');
  const [loading, setLoading] = useState(true);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [activityLoading, setActivityLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [tasksError, setTasksError] = useState('');
  const [activityError, setActivityError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const account = await auth.me();
        if (!active) return;
        setUser(account);
        const owned = await echoes.list();
        if (!active) return;
        setItems(owned);
        const initialEchoId = owned[0]?.id || '';
        setSelectedId(initialEchoId);
        setTasksLoading(true);
        const [taskResult] = await Promise.allSettled([tasks.list()]);
        if (!active) return;
        if (taskResult.status === 'fulfilled') {
          setAllTasks(taskResult.value);
        } else {
          if (isUnauthorizedError(taskResult.reason)) {
            void router.replace('/login');
          } else {
            setTasksError(taskResult.reason instanceof Error ? taskResult.reason.message : 'Could not load today’s tasks.');
          }
        }
      } catch (cause) {
        if (!active) return;
        if (isUnauthorizedError(cause)) {
          void router.replace('/login');
        } else {
          setError(cause instanceof Error ? cause.message : 'Could not load your workspace.');
        }
      } finally {
        if (active) {
          setLoading(false);
          setTasksLoading(false);
        }
      }
    }
    void load();
    return () => { active = false; };
  }, [router]);

  useEffect(() => {
    const hour = new Date().getHours();
    setGreeting(hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening');
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setRecentActivity([]);
      return;
    }
    let active = true;
    setActivityLoading(true);
    setActivityError('');
    echoes.history(selectedId).then(turns => {
      if (!active) return;
      setRecentActivity(turns.slice(-3).reverse().map(turn => ({
        id: turn.id,
        user_message: turn.user_message,
        created_at: turn.created_at,
      })));
    }).catch(cause => {
      if (!active) return;
      if (isUnauthorizedError(cause)) {
        void router.replace('/login');
      } else {
        setActivityError(cause instanceof Error ? cause.message : 'Could not load recent activity.');
      }
    }).finally(() => {
      if (active) setActivityLoading(false);
    });
    return () => { active = false; };
  }, [router, selectedId]);

  const selectedEcho = useMemo(() => items.find(item => item.id === selectedId), [items, selectedId]);

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!selectedId || !message || sending) return;
    await startChat(message);
  }

  async function startChat(message: string) {
    if (!selectedId || sending) return;
    setSending(true);
    setError('');
    try {
      sessionStorage.setItem(CHAT_INITIAL_DRAFT_KEY, message);
      await router.push({ pathname: '/chat', query: { echoId: selectedId, new: '1' } });
    } catch (cause) {
      sessionStorage.removeItem(CHAT_INITIAL_DRAFT_KEY);
      setError(cause instanceof Error ? `Could not prepare your chat: ${cause.message}` : 'Could not open your conversation.');
      setSending(false);
    }
  }

  const firstName = user?.name.trim().split(/\s+/)[0] || 'there';
  const todayTasks = allTasks.filter(task => !task.completed && isToday(task.due_at));
  const pendingTasks = allTasks.filter(task => !task.completed).slice(0, 4);

  return <Layout loggedIn>
    <Head><title>Dashboard | ECHO</title><meta name="description" content="Your personal AI, knowledge, tasks, and everyday workspace." /></Head>
    <main className="echo-page echo-dashboard">
      {error ? <p className="error" role="alert">{error}</p> : null}
      <section className="echo-welcome">
        <div>
          <span className="echo-overline">YOUR PERSONAL WORKSPACE</span>
          <h1>{greeting}, {firstName}.</h1>
          <p>What would you like to accomplish?</p>
        </div>
        <Link className="echo-text-link" href="/representative">Manage your representative <span aria-hidden="true">↗</span></Link>
      </section>

      <section className="echo-ask-card" aria-labelledby="echo-ask-title">
        <div className="echo-ask-heading">
          <div className="echo-avatar-mark" aria-hidden="true">E</div>
          <div><h2 id="echo-ask-title">Ask ECHO</h2><p>Your private AI, grounded in the knowledge you approve.</p></div>
        </div>
        {loading ? <p className="echo-muted" role="status">Loading your workspace…</p> : null}
        {!loading && items.length === 0 ? <div className="echo-inline-empty">
          <p>Create your ECHO before starting a private conversation.</p>
          <Link className="echo-button echo-button-primary" href="/creator">Create your ECHO</Link>
        </div> : null}
        {!loading && items.length > 0 ? <form className="echo-ask-form" onSubmit={event => void ask(event)}>
          <label htmlFor="dashboard-echo-select">Choose your ECHO</label>
          <select id="dashboard-echo-select" value={selectedId} onChange={event => setSelectedId(event.target.value)}>
            {items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <label className="echo-visually-hidden" htmlFor="dashboard-echo-question">Message ECHO</label>
          <textarea id="dashboard-echo-question" value={draft} onChange={event => setDraft(event.target.value)} maxLength={2000} rows={3} placeholder="Ask a question, plan your day, or think something through…" />
          <div className="echo-ask-actions">
            <span className="echo-muted">Your message opens in Chat for review before it is sent.</span>
            <button className="echo-button echo-button-primary" type="submit" disabled={!selectedId || !draft.trim() || sending}>{sending ? 'Opening Chat…' : 'Start Chat'}</button>
          </div>
        </form> : null}
      </section>

      <section className="echo-quick-actions" aria-label="Quick actions">
        <button type="button" disabled={!selectedId || sending} onClick={() => void startChat('Help me plan my day around what matters most.')}>
          <span className="echo-quick-icon" aria-hidden="true">◷</span><span><strong>Plan my day</strong><small>Think through your priorities</small></span><span className="echo-action-arrow" aria-hidden="true">↗</span>
        </button>
        <Link href="/tasks?new=1"><span className="echo-quick-icon" aria-hidden="true">＋</span><span><strong>Create a task</strong><small>Capture what’s next</small></span><span className="echo-action-arrow" aria-hidden="true">↗</span></Link>
        <Link href="/workspace?tab=documents"><span className="echo-quick-icon" aria-hidden="true">↥</span><span><strong>Analyze a document</strong><small>Upload to ECHO Brain</small></span><span className="echo-action-arrow" aria-hidden="true">↗</span></Link>
        <button type="button" disabled={!selectedId || sending} onClick={() => void startChat('Help me prepare a reply. I will share the message and context.')}>
          <span className="echo-quick-icon" aria-hidden="true">↗</span><span><strong>Prepare a reply</strong><small>Draft with ECHO’s help</small></span><span className="echo-action-arrow" aria-hidden="true">↗</span>
        </button>
      </section>

      <section className="echo-overview-grid">
        <article className="echo-overview-card">
          <header><div><span className="echo-overline">TODAY</span><h2>Tasks</h2></div><Link href="/tasks">View all <span aria-hidden="true">↗</span></Link></header>
          {tasksLoading ? <p className="echo-muted" role="status">Loading tasks…</p> : tasksError ? <p className="echo-inline-error" role="alert">{tasksError}</p> : todayTasks.length ? <ul className="echo-task-preview">
            {todayTasks.slice(0, 3).map(task => <li key={task.id}><span className={`echo-priority-dot ${task.priority}`} /><span>{task.title}</span></li>)}
          </ul> : <p className="echo-muted">No tasks due today.</p>}
        </article>
        <article className="echo-overview-card echo-recent-card">
          <header><div><span className="echo-overline">YOUR ECHO</span><h2>Recent activity</h2></div><Link href={selectedEcho ? `/chat?echoId=${encodeURIComponent(selectedEcho.id)}` : '/chat'}>Open Chat <span aria-hidden="true">↗</span></Link></header>
          {activityLoading ? <p className="echo-muted" role="status">Loading recent activity…</p> : activityError ? <p className="echo-inline-error" role="alert">{activityError}</p> : recentActivity.length ? <ul className="echo-activity-list">
            {recentActivity.map(activity => <li key={activity.id}><span>{activity.user_message}</span><time dateTime={activity.created_at}>{new Date(activity.created_at).toLocaleDateString()}</time></li>)}
          </ul> : <p className="echo-muted">{selectedEcho ? 'Your recent conversations will appear here.' : 'Create an ECHO to start a conversation.'}</p>}
        </article>
        <article className="echo-overview-card">
          <header><div><span className="echo-overline">UP NEXT</span><h2>Pending tasks</h2></div><Link href="/tasks">View all <span aria-hidden="true">↗</span></Link></header>
          {tasksLoading ? <p className="echo-muted" role="status">Loading tasks…</p> : tasksError ? <p className="echo-inline-error" role="alert">{tasksError}</p> : pendingTasks.length ? <ul className="echo-task-preview">
            {pendingTasks.map(task => <li key={task.id}><span className={`echo-priority-dot ${task.priority}`} /><span>{task.title}</span></li>)}
          </ul> : <p className="echo-muted">You’re all caught up.</p>}
        </article>
      </section>

      {!loading && items.length > 0 ? <section className="echo-representative-strip" aria-labelledby="your-echo-heading">
        <header><div><span className="echo-overline">YOUR ASSISTANT</span><h2 id="your-echo-heading">Your ECHO</h2></div><Link href="/representative">View representative <span aria-hidden="true">↗</span></Link></header>
        <div className="echo-identity-row">
          <div className="echo-avatar-mark" aria-hidden="true">{initials(selectedEcho?.name || 'E')}</div>
          <div><strong>{selectedEcho?.name || 'Your ECHO'}</strong><p>{selectedEcho?.tagline || 'Your everyday assistant'}</p></div>
          <span className={`echo-visibility-pill ${selectedEcho?.is_public ? 'is-public' : ''}`}>{selectedEcho?.is_public ? 'Public profile' : 'Private profile'}</span>
        </div>
      </section> : null}
    </main>
  </Layout>;
}
