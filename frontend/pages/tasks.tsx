import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import Layout from '../components/Layout';
import { isUnauthorizedError, tasks, type TaskInput, type TaskRecord } from '../lib/api';

type TaskFilter = 'all' | 'today' | 'upcoming' | 'completed';

function localDateTime(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 16);
}

function isToday(value: string | null): boolean {
  if (!value) return false;
  const date = new Date(value);
  const now = new Date();
  return date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate();
}

function isUpcoming(value: string | null): boolean {
  if (!value) return false;
  const date = new Date(value);
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  return date > today;
}

export default function TasksPage() {
  const router = useRouter();
  const titleRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<TaskRecord[]>([]);
  const [filter, setFilter] = useState<TaskFilter>('all');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [priority, setPriority] = useState<TaskInput['priority']>('normal');
  const [editingId, setEditingId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadTasks = useCallback(async (): Promise<boolean> => {
    try {
      setItems(await tasks.list());
      setError('');
      return true;
    } catch (cause) {
      if (isUnauthorizedError(cause)) {
        void router.replace('/login');
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not load your tasks.');
      }
      return false;
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  useEffect(() => {
    if (router.isReady && router.query.new === '1') titleRef.current?.focus();
  }, [router.isReady, router.query.new]);

  function resetForm() {
    setTitle('');
    setDescription('');
    setDueAt('');
    setPriority('normal');
    setEditingId('');
  }

  async function saveTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    const body: TaskInput = {
      title: title.trim(),
      description: description.trim(),
      due_at: dueAt ? new Date(dueAt).toISOString() : null,
      priority,
    };
    try {
      if (editingId) {
        await tasks.update(editingId, body);
      } else {
        await tasks.create(body);
      }
      resetForm();
      const refreshed = await loadTasks();
      if (refreshed) setNotice(editingId ? 'Task updated.' : 'Task added.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your task.');
    } finally {
      setBusy(false);
    }
  }

  function editTask(task: TaskRecord) {
    setEditingId(task.id);
    setTitle(task.title);
    setDescription(task.description);
    setDueAt(localDateTime(task.due_at));
    setPriority(task.priority);
    setNotice('');
    setError('');
    titleRef.current?.focus();
  }

  async function toggleComplete(task: TaskRecord) {
    if (busyId) return;
    setBusyId(task.id);
    setError('');
    setNotice('');
    try {
      await tasks.update(task.id, { completed: !task.completed });
      if (await loadTasks()) setNotice(task.completed ? 'Task reopened.' : 'Task completed.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update this task.');
    } finally {
      setBusyId('');
    }
  }

  async function deleteTask(task: TaskRecord) {
    if (busyId || !window.confirm(`Delete “${task.title}” permanently?`)) return;
    setBusyId(task.id);
    setError('');
    setNotice('');
    try {
      await tasks.remove(task.id);
      if (editingId === task.id) resetForm();
      if (await loadTasks()) setNotice('Task deleted.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not delete this task.');
    } finally {
      setBusyId('');
    }
  }

  const visibleTasks = useMemo(() => items.filter(task => {
    if (filter === 'completed') return task.completed;
    if (task.completed) return false;
    if (filter === 'today') return isToday(task.due_at);
    if (filter === 'upcoming') return isUpcoming(task.due_at);
    return true;
  }).sort((left, right) => {
    if (left.due_at && right.due_at) return new Date(left.due_at).getTime() - new Date(right.due_at).getTime();
    if (left.due_at) return -1;
    if (right.due_at) return 1;
    return new Date(right.created_at).getTime() - new Date(left.created_at).getTime();
  }), [filter, items]);

  return <Layout loggedIn>
    <Head><title>Tasks | ECHO</title><meta name="description" content="Create and manage your personal tasks." /></Head>
    <main className="echo-page echo-tasks-page">
      <header className="echo-page-heading">
        <div><span className="echo-overline">KEEP YOUR DAY IN VIEW</span><h1>Tasks</h1><p>Create tasks, set due dates, and choose a priority. Changes are saved to your account.</p></div>
      </header>
      <section className="echo-task-create-card" aria-labelledby="task-form-title">
        <div className="echo-section-heading"><div><span className="echo-overline">{editingId ? 'UPDATE TASK' : 'NEW TASK'}</span><h2 id="task-form-title">{editingId ? 'Edit task' : 'Add a task'}</h2></div></div>
        <form className="echo-task-form" onSubmit={event => void saveTask(event)}>
          <label htmlFor="task-title">Task<input ref={titleRef} id="task-title" required minLength={1} maxLength={160} value={title} onChange={event => setTitle(event.target.value)} placeholder="What needs to get done?" /></label>
          <label htmlFor="task-description">Details <span className="echo-optional">(optional)</span><textarea id="task-description" maxLength={2000} rows={2} value={description} onChange={event => setDescription(event.target.value)} placeholder="Add helpful context" /></label>
          <div className="echo-task-form-row">
            <label htmlFor="task-due-date">Due date <span className="echo-optional">(optional)</span><input id="task-due-date" type="datetime-local" value={dueAt} onChange={event => setDueAt(event.target.value)} /></label>
            <label htmlFor="task-priority">Priority<select id="task-priority" value={priority} onChange={event => setPriority(event.target.value as TaskInput['priority'])}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></label>
          </div>
          <p className="echo-privacy-note">Due dates are saved with your task. Reminder notifications are not supported yet.</p>
          <div className="echo-task-form-actions">
            {editingId ? <button className="echo-button echo-button-secondary" type="button" disabled={busy} onClick={resetForm}>Cancel edit</button> : null}
            <button className="echo-button echo-button-primary" type="submit" disabled={busy || !title.trim()}>{busy ? 'Saving…' : editingId ? 'Save changes' : 'Add task'}</button>
          </div>
        </form>
      </section>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {notice ? <p className="voice-status" role="status">{notice}</p> : null}
      <section className="echo-task-list-section" aria-labelledby="task-list-title">
        <header className="echo-task-list-heading">
          <div><span className="echo-overline">YOUR LIST</span><h2 id="task-list-title">Tasks</h2></div>
          <div className="echo-task-filters" role="group" aria-label="Filter tasks">
            {(['all', 'today', 'upcoming', 'completed'] as TaskFilter[]).map(value => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{value[0].toUpperCase() + value.slice(1)}</button>)}
          </div>
        </header>
        {loading ? <p className="echo-muted" role="status">Loading your tasks…</p> : null}
        {!loading && !items.length ? <div className="echo-empty-card"><h3>No tasks yet</h3><p>Add a task above to start organizing your day.</p></div> : null}
        {!loading && items.length > 0 && !visibleTasks.length ? <div className="echo-empty-card"><h3>No tasks in this view</h3><p>Choose another filter or add a new task.</p></div> : null}
        <ul className="echo-task-list">
          {visibleTasks.map(task => <li className={`echo-task-row ${task.completed ? 'is-completed' : ''}`} key={task.id}>
            <button className="echo-task-check" type="button" aria-label={task.completed ? `Mark ${task.title} incomplete` : `Complete ${task.title}`} disabled={Boolean(busyId)} aria-pressed={task.completed} onClick={() => void toggleComplete(task)}>{task.completed ? '✓' : ''}</button>
            <div className="echo-task-copy"><strong>{task.title}</strong>{task.description ? <p>{task.description}</p> : null}{task.due_at ? <time dateTime={task.due_at}>{new Date(task.due_at).toLocaleString()}</time> : null}</div>
            <span className={`echo-priority-label ${task.priority}`}>{task.priority}</span>
            <div className="echo-task-row-actions">
              <button type="button" className="echo-button echo-button-secondary" disabled={Boolean(busyId)} onClick={() => editTask(task)}>Edit</button>
              <button type="button" className="echo-delete-button" disabled={Boolean(busyId)} onClick={() => void deleteTask(task)}>{busyId === task.id ? 'Working…' : 'Delete'}</button>
            </div>
          </li>)}
        </ul>
      </section>
    </main>
  </Layout>;
}
