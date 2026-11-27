import { FormEvent, useCallback, useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import Layout from '../../components/Layout';
import { request } from '../../lib/api';

type WorldRoom = { id: string; name: string; is_owner: boolean };
type RoomInvite = { invite_code: string };

export default function Rooms() {
  const [rooms, setRooms] = useState<WorldRoom[]>([]);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [sharingRoomId, setSharingRoomId] = useState('');
  const [inviteUrl, setInviteUrl] = useState('');

  const load = useCallback(async () => {
    try {
      const items = await request<WorldRoom[]>('/world/rooms');
      setRooms(items);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load rooms.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = name.trim();
    if (!normalized || creating) return;
    setCreating(true);
    setError('');
    setNotice('');
    try {
      const room = await request<WorldRoom & RoomInvite>('/world/rooms', { method: 'POST', body: JSON.stringify({ name: normalized }) });
      setName('');
      await load();
      setInviteUrl(`${window.location.origin}/world/immersive/${room.id}#invite=${encodeURIComponent(room.invite_code)}`);
      setNotice('Room created. Copy its invite link below. People you invite still need network access to this ECHO site.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create the room.');
    } finally {
      setCreating(false);
    }
  }

  async function createInvite(roomId: string) {
    setSharingRoomId(roomId);
    setError('');
    setNotice('');
    try {
      const invite = await request<RoomInvite>(`/world/rooms/${encodeURIComponent(roomId)}/invite`, {
        method: 'POST',
        body: '{}',
      });
      setInviteUrl(`${window.location.origin}/world/immersive/${roomId}#invite=${encodeURIComponent(invite.invite_code)}`);
      setNotice('New invitation link created. Any older invite for this room no longer works.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create an invitation link.');
    } finally {
      setSharingRoomId('');
    }
  }

  async function copyInvite() {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setNotice('Invitation link copied. Only share it with people you want in the room.');
    } catch (cause) {
      setError(cause instanceof Error ? `Could not copy the link: ${cause.message}` : 'Could not copy the link. Select and copy the link field instead.');
    }
  }

  return <Layout loggedIn>
    <Head><title>Live Rooms | ECHO World</title><meta name="description" content="Create or join live ECHO World rooms for text chat, browser voice and 3D shared presence." /></Head>
    <main className="container world-rooms-page world-v5 world-v5-rooms">
      <header className="world-v5-rooms-hero">
        <div><span className="section-kicker">ECHO WORLD / LIVE ROOMS</span>
          <h1>Every conversation<br /><em>starts somewhere.</em></h1>
          <p>Create a room, share its invite link and meet by browser voice. ECHO can speak when you ask and take notes only after every attendee opts in.</p>
          <Link className="button button-outline" href="/world">← Back to discovery</Link>
        </div>
        <div className="world-v5-rooms-visual" aria-hidden="true"><span>◎</span><i /><i /><i /></div>
      </header>

      {error ? <p className="error" role="alert">{error}</p> : null}
      {notice ? <p className="voice-status" role="status">{notice}</p> : null}

      <section className="room-create-panel world-v5-room-create">
        <div><span className="section-kicker">CREATE A ROOM</span><h2>Make space for an idea.</h2>
          <p>Give your conversation a name, then share a private invite link with friends.</p></div>
        <form className="room-create-actions" onSubmit={event => void create(event)}>
          <label htmlFor="new-room-name" className="sr-only">Room name</label>
          <input id="new-room-name" placeholder="e.g. Creators' Lounge" minLength={3} maxLength={100} required value={name} onChange={event => setName(event.target.value)} />
          <button type="submit" className="button" disabled={creating || name.trim().length < 3}>{creating ? 'Creating…' : 'Create room'} <span aria-hidden="true">↗</span></button>
        </form>
      </section>

      <div className="world-section-heading"><div><div className="section-kicker">OPEN DOORS</div><h2>Rooms in ECHO World</h2></div>
        <span>{loading ? 'LOADING' : `${rooms.length.toString().padStart(2, '0')} ROOMS`}</span></div>
      {loading ? <div className="world-v5-loading" role="status">Loading available rooms…</div> :
        <div className="room-list world-v5-room-list">
          {rooms.map((room, index) => <div className="room-row" key={room.id}>
            <span className="community-index">{String(index + 1).padStart(2, '0')}</span>
            <span className="room-presence" aria-hidden="true"><i /><i /><i /></span>
            <Link className="community-copy" href={`/world/immersive/${room.id}`}>
              <strong>{room.name}</strong><small>Live chat, voice, ECHO AI and shared 3D scene</small>
            </Link>
            <span className="community-arrow"><Link href={`/world/immersive/${room.id}`}>Enter room <i aria-hidden="true">↗</i></Link>
              {room.is_owner ? <button className="button ghost small" type="button" disabled={Boolean(sharingRoomId)} onClick={() => void createInvite(room.id)}>
                {sharingRoomId === room.id ? 'Creating link…' : 'New invite link'}
              </button> : null}
            </span>
          </div>)}
          {!rooms.length && !error ? <div className="world-v5-empty"><h3>Be the first to open a room.</h3><p>Create a room above to start a conversation.</p></div> : null}
        </div>}
      {inviteUrl ? <section className="room-invite-card" aria-label="Room invitation link">
        <label htmlFor="room-invite-url">Share this room link</label>
        <div><input id="room-invite-url" value={inviteUrl} readOnly onFocus={event => event.currentTarget.select()} />
          <button type="button" className="button" onClick={() => void copyInvite()}>Copy link</button></div>
        <p className="muted">The invite grants room access to anyone who has it. It stays limited to the network this ECHO site is hosted on.</p>
      </section> : null}
      <p className="world-v5-note">Rooms use a live connection. Voice is peer-to-peer where supported, and permissions are requested only when you enable your microphone. Real-time room messaging may not be stored permanently.</p>
    </main>
  </Layout>;
}
