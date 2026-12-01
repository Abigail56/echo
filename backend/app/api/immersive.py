"""Shared rooms, and consent-controlled agent dialogues."""
import asyncio
import base64
import binascii
import hashlib
import json
import secrets
import time
from collections import defaultdict
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field
from sqlmodel import Session, select
from app.core.db import session_dep, engine
from app.core.auth import current_user
from app.core.config import allowed_frontend_origins, settings
from app.core.origins import configured_frontend_origins
from app.core.ai import reply, summarize_meeting, translate_room_text
from app.core.limit import limit
from app.api.schemas import ChatRequest
from app.models.entities import User, Echo, Conversation, WorldRoom, Connection, RoomMeetingNote

router = APIRouter()

ROOM_TRANSLATION_LANGUAGES = {
    'en-US': 'English',
    'es-ES': 'Spanish',
    'fr-FR': 'French',
    'pt-BR': 'Portuguese',
    'de-DE': 'German',
    'it-IT': 'Italian',
    'zh-CN': 'Chinese (Simplified)',
    'ja-JP': 'Japanese',
    'ko-KR': 'Korean',
    'ar-SA': 'Arabic',
    'yo-NG': 'Yoruba',
    'ig-NG': 'Igbo',
    'ha-NG': 'Hausa',
}
ROOM_VOICE_MAX_BYTES = 786432
ROOM_VOICE_MAX_BASE64_LENGTH = 1048576

class RoomIn(BaseModel):
    name: str = Field(min_length=3, max_length=100)

class RoomNotesIn(BaseModel):
    transcript: str = Field(min_length=1, max_length=20000)

class RoomAgentIn(BaseModel):
    echo_id: UUID
    message: str = Field(min_length=1, max_length=2000)

@router.get('/world/rooms')
def rooms(user: User = Depends(current_user), db: Session = Depends(session_dep)):
    return [room_public(r, user.id) for r in db.exec(select(WorldRoom).order_by(WorldRoom.created_at.desc()).limit(50)).all() if room_allowed(db, r, user.id)]

@router.post('/world/rooms', status_code=201)
def create_room(body: RoomIn, user: User = Depends(current_user), db: Session = Depends(session_dep)):
    invite_code = secrets.token_urlsafe(24)
    r = WorldRoom(owner_id=user.id, name=body.name, access_code=hash_invite(invite_code))
    db.add(r); db.commit(); db.refresh(r)
    return {**room_public(r, user.id), 'invite_code': invite_code}

def hash_invite(invite_code: str) -> str:
    return hashlib.sha256(invite_code.encode('utf-8')).hexdigest()

def room_public(room: WorldRoom, user_id: UUID | None = None) -> dict:
    return {
        "id": str(room.id),
        "name": room.name,
        "owner_id": str(room.owner_id),
        "is_owner": user_id == room.owner_id,
        "created_at": room.created_at.isoformat(),
    }

@router.post('/world/rooms/{room_id}/invite')
def create_room_invite(room_id: UUID, user: User = Depends(current_user), db: Session = Depends(session_dep)):
    room = db.get(WorldRoom, room_id)
    if not room or room.owner_id != user.id:
        raise HTTPException(404, 'Room not found')
    invite_code = secrets.token_urlsafe(24)
    room.access_code = hash_invite(invite_code)
    db.add(room); db.commit()
    return {'invite_code': invite_code}

@router.get('/world/rooms/{room_id}/notes')
def room_notes(room_id: UUID, user: User = Depends(current_user), db: Session = Depends(session_dep)):
    room = db.get(WorldRoom, room_id)
    if not room or room.owner_id != user.id:
        raise HTTPException(404, 'Room not found')
    notes = db.exec(
        select(RoomMeetingNote)
        .where(RoomMeetingNote.room_id == room_id, RoomMeetingNote.owner_id == user.id)
        .order_by(RoomMeetingNote.created_at.desc())
        .limit(50)
    ).all()
    return [note.model_dump(mode='json') for note in notes]

@router.post('/world/rooms/{room_id}/notes', status_code=201)
async def save_room_notes(
    room_id: UUID,
    body: RoomNotesIn,
    request: Request,
    user: User = Depends(current_user),
    db: Session = Depends(session_dep),
):
    limit(request, f'room-notes:{user.id}', 5, 3600)
    room = db.get(WorldRoom, room_id)
    if not room or room.owner_id != user.id:
        raise HTTPException(404, 'Room not found')
    key = str(room_id)
    if not room_notes_capture_ready(key):
        raise HTTPException(409, 'Every participant must consent and start speech recognition before notes can be generated.')
    summary = await summarize_meeting(body.transcript.strip())
    note = RoomMeetingNote(room_id=room_id, owner_id=user.id, summary=summary)
    db.add(note); db.commit(); db.refresh(note)
    return note.model_dump(mode='json')

@router.post('/world/rooms/{room_id}/agent-response')
async def room_agent_response(
    room_id: UUID,
    body: RoomAgentIn,
    request: Request,
    user: User = Depends(current_user),
    db: Session = Depends(session_dep),
):
    limit(request, f'room-agent:{user.id}', 20, 3600)
    room = db.get(WorldRoom, room_id)
    echo = db.get(Echo, body.echo_id)
    if not room or room.owner_id != user.id or not echo or echo.owner_id != user.id:
        raise HTTPException(404, 'Room or ECHO not found')
    result = await reply(
        echo,
        ChatRequest(message=body.message.strip(), history=[]),
        public=True,
    )
    return {'echo_name': echo.name, 'reply': result.reply}

def room_allowed(db: Session, room: WorldRoom, user_id: UUID) -> bool:
    if room.owner_id == user_id:
        return True
    return db.exec(select(Connection).where(Connection.status == 'accepted').where(
        ((Connection.requester_id == room.owner_id) & (Connection.recipient_id == user_id)) |
        ((Connection.recipient_id == room.owner_id) & (Connection.requester_id == user_id))
    )).first() is not None

# Process-local sockets: use one backend worker for this MVP; use Redis pub/sub at scale.
clients: dict[str, set[WebSocket]] = defaultdict(set)
presence: dict[str, dict[str, dict]] = defaultdict(dict)
room_sockets: dict[str, dict[str, WebSocket]] = defaultdict(dict)
notes_requested: set[str] = set()

def room_notes_ready(room_key: str) -> bool:
    participants = list(presence.get(room_key, {}).values())
    return (
        room_key in notes_requested
        and any(person.get('owner') for person in participants)
        and bool(participants)
        and all(person.get('notes_consent') for person in participants)
    )

def room_notes_capture_ready(room_key: str) -> bool:
    participants = list(presence.get(room_key, {}).values())
    return room_notes_ready(room_key) and all(person.get('transcribing') for person in participants)

def decode_room_voice_audio(audio_base64: object, mime_type: object) -> tuple[bytes, str]:
    if not isinstance(audio_base64, str) or not audio_base64 or len(audio_base64) > ROOM_VOICE_MAX_BASE64_LENGTH:
        raise ValueError('Voice message is empty or too large.')
    if not isinstance(mime_type, str):
        raise ValueError('Voice message format is not supported.')
    audio_type = mime_type.split(';', 1)[0].strip().lower()
    if audio_type not in {'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/wav'}:
        raise ValueError('Voice message format is not supported.')
    try:
        audio = base64.b64decode(audio_base64, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError('Voice message data is invalid.')
    if not audio or len(audio) > ROOM_VOICE_MAX_BYTES:
        raise ValueError('Voice message is empty or too large.')
    return audio, audio_type

def voice_translation_targets(room_key: str, sender_id: str) -> dict[str, list[str]]:
    sender = presence.get(room_key, {}).get(sender_id, {})
    if not sender.get('translation_enabled'):
        return {}
    targets: dict[str, list[str]] = {}
    for participant_id, participant in presence.get(room_key, {}).items():
        language = participant.get('translation_language')
        if (
            participant.get('translation_enabled')
            and isinstance(language, str)
            and language in ROOM_TRANSLATION_LANGUAGES
        ):
            targets.setdefault(language, []).append(participant_id)
    return targets

async def broadcast_notes_state(room_key: str):
    people = list(presence.get(room_key, {}).values())
    await broadcast(room_key, {
        'type': 'notes-state',
        'requested': room_key in notes_requested,
        'ready': room_notes_ready(room_key),
        'capture_ready': room_notes_capture_ready(room_key),
        'participants': [
            {
                'name': person['name'],
                'consented': bool(person.get('notes_consent')),
                'transcribing': bool(person.get('transcribing')),
            }
            for person in people
        ],
    })

async def relay_voice_signal(room_key: str, sender_id: str, target_id: object, signal: object) -> bool:
    if not isinstance(target_id, str) or target_id == sender_id or len(target_id) > 32:
        return False
    if sender_id not in room_sockets[room_key] or target_id not in presence[room_key]:
        return False
    if not isinstance(signal, dict) or signal.get('type') not in {'offer', 'answer', 'candidate'}:
        return False
    try:
        if len(json.dumps(signal, separators=(',', ':'))) > 20000:
            return False
    except (TypeError, ValueError):
        return False
    if signal['type'] in {'offer', 'answer'}:
        if not isinstance(signal.get('sdp'), str) or len(signal['sdp']) > 16000:
            return False
    else:
        candidate = signal.get('candidate')
        if not isinstance(candidate, dict) or not isinstance(candidate.get('candidate'), str):
            return False
        if len(candidate['candidate']) > 4096:
            return False
    target_socket = room_sockets[room_key].get(target_id)
    if target_socket is None:
        return False
    await target_socket.send_json({
        'type': 'voice-signal',
        'from': sender_id,
        'signal': signal,
    })
    return True

@router.websocket('/world/rooms/{room_id}/live')
async def live_room(ws: WebSocket, room_id: UUID):
    # WebSocket origin and cookie checks are required because HTTP middleware does not guard WS.
    from jwt import decode, PyJWTError
    origin = ws.headers.get('origin')
    allowed_origins = set(configured_frontend_origins(settings().FRONTEND_URL, settings().FRONTEND_ORIGINS))
    allowed_origins.update(allowed_frontend_origins())
    if not origin or origin not in allowed_origins:
        await ws.close(code=1008); return
    token = ws.cookies.get('echo_session')
    identity: UUID | None = None
    authenticated_user: User | None = None
    if token:
        try:
            payload = decode(token, settings().JWT_SECRET_KEY, algorithms=['HS256'])
            identity = UUID(payload['sub'])
        except (PyJWTError, KeyError, ValueError):
            identity = None
    with Session(engine) as db:
        room = db.get(WorldRoom, room_id)
        user = db.get(User, identity) if identity else None
        if user and payload.get('sv') == user.session_version:
            authenticated_user = user
    if not room:
        await ws.accept()
        await ws.send_json({'type': 'room-error', 'message': 'This room does not exist.'})
        await ws.close(code=1008); return
    await ws.accept()
    try:
        join_message = await asyncio.wait_for(ws.receive_json(), timeout=8)
    except (TimeoutError, WebSocketDisconnect, ValueError):
        await ws.close(code=1008); return
    if not isinstance(join_message, dict) or join_message.get('type') != 'join':
        await ws.close(code=1008); return
    invite_code = join_message.get('invite_code')
    invite_valid = (
        isinstance(invite_code, str)
        and len(invite_code) <= 128
        and secrets.compare_digest(room.access_code, hash_invite(invite_code))
    )
    with Session(engine) as db:
        can_join_as_user = bool(
            authenticated_user
            and identity
            and room_allowed(db, room, identity)
        )
    if not can_join_as_user and not invite_valid:
        await ws.close(code=1008); return
    if authenticated_user:
        display_name = authenticated_user.name[:80]
        is_owner = authenticated_user.id == room.owner_id
    else:
        raw_name = join_message.get('display_name')
        display_name = ' '.join(raw_name.split())[:50] if isinstance(raw_name, str) and len(raw_name) <= 100 else ''
        if not display_name:
            await ws.close(code=1008); return
        is_owner = False
    key = str(room_id); clients[key].add(ws)
    participant_id = secrets.token_hex(8)
    translation_language = join_message.get('translation_language')
    if not isinstance(translation_language, str) or translation_language not in ROOM_TRANSLATION_LANGUAGES:
        translation_language = 'en-US'
    room_sockets[key][participant_id] = ws
    presence[key][participant_id] = {
        'id': participant_id,
        'name': display_name,
        'x': 0,
        'z': 0,
        'color': '#42d6e7',
        'owner': is_owner,
        'camera_enabled': False,
        'notes_consent': False,
        'transcribing': False,
        'translation_enabled': False,
        'translation_language': translation_language,
        'voice_chat_times': [],
    }
    if key in notes_requested:
        for person in presence[key].values():
            person['transcribing'] = False
    try:
        await ws.send_json({
            'type': 'welcome',
            'participant_id': participant_id,
            'is_owner': is_owner,
            'participants': list(presence[key].values()),
        })
        await broadcast(key, {'type':'join','participant':presence[key][participant_id]})
        if key in notes_requested:
            await broadcast(key, {'type': 'notes-requested'})
            await broadcast_notes_state(key)
        while True:
            data = await ws.receive_json()
            if not isinstance(data, dict): continue
            if data.get('type') == 'move':
                try:
                    x, z = float(data.get('x',0)), float(data.get('z',0))
                    if not (-20 <= x <= 20 and -20 <= z <= 20): continue
                except (ValueError, TypeError): continue
                presence[key][participant_id].update(x=x,z=z)
                await broadcast(key, {'type':'move','id':participant_id,'x':x,'z':z})
                continue
            if data.get('type') == 'voice-state':
                speaking = data.get('speaking')
                muted = data.get('muted')
                if not isinstance(speaking, bool) or not isinstance(muted, bool):
                    continue
                state = {'speaking': speaking and not muted, 'muted': muted}
                presence[key][participant_id].update(state)
                await broadcast(key, {'type':'voice-state','id':participant_id, **state})
                continue
            if data.get('type') == 'camera-state':
                enabled = data.get('enabled')
                if isinstance(enabled, bool):
                    presence[key][participant_id]['camera_enabled'] = enabled
                    await broadcast(key, {
                        'type': 'camera-state',
                        'id': participant_id,
                        'enabled': enabled,
                    })
                continue
            if data.get('type') == 'voice-signal':
                await relay_voice_signal(key, participant_id, data.get('target'), data.get('signal'))
                continue
            if data.get('type') == 'translation-settings':
                enabled = data.get('enabled')
                language = data.get('language')
                if isinstance(enabled, bool):
                    if isinstance(language, str) and language in ROOM_TRANSLATION_LANGUAGES:
                        presence[key][participant_id]['translation_language'] = language
                    presence[key][participant_id]['translation_enabled'] = (
                        enabled
                        and isinstance(language, str)
                        and language in ROOM_TRANSLATION_LANGUAGES
                    )
                continue
            if data.get('type') == 'voice-chat':
                participant = presence[key][participant_id]
                timestamps = participant['voice_chat_times']
                now = time.monotonic()
                timestamps[:] = [sent_at for sent_at in timestamps if now - sent_at < 60]
                if len(timestamps) >= 8:
                    await ws.send_json({
                        'type': 'voice-error',
                        'message': 'Voice chat is temporarily rate-limited. Please wait a minute.',
                    })
                    continue
                timestamps.append(now)
                raw_text = data.get('text', '')
                if not isinstance(raw_text, str) or len(raw_text) > 2000:
                    await ws.send_json({'type': 'voice-error', 'message': 'Voice transcript is too long.'})
                    continue
                text = ' '.join(raw_text.split())[:2000]
                audio_base64 = data.get('audio_base64', '')
                audio_mime_type = ''
                if audio_base64:
                    try:
                        _, audio_mime_type = decode_room_voice_audio(audio_base64, data.get('mime_type'))
                    except ValueError as error:
                        await ws.send_json({'type': 'voice-error', 'message': str(error)})
                        continue
                elif not text:
                    await ws.send_json({'type': 'voice-error', 'message': 'No speech or voice recording was received.'})
                    continue
                message_id = secrets.token_urlsafe(12)
                await broadcast(key, {
                    'type': 'voice-chat',
                    'id': message_id,
                    'name': display_name,
                    'text': text,
                    'audio_base64': audio_base64,
                    'mime_type': audio_mime_type,
                })
                if not text:
                    continue
                for language_code, target_ids in voice_translation_targets(key, participant_id).items():
                    try:
                        translated = await translate_room_text(
                            text,
                            ROOM_TRANSLATION_LANGUAGES[language_code],
                        )
                    except HTTPException as error:
                        translation_error = (
                            'Translation is not configured by the host.'
                            if error.status_code == 503
                            else 'Translation is temporarily unavailable.'
                        )
                        for target_id in target_ids:
                            target = presence.get(key, {}).get(target_id, {})
                            if (
                                not target.get('translation_enabled')
                                or target.get('translation_language') != language_code
                            ):
                                continue
                            target_socket = room_sockets[key].get(target_id)
                            if target_socket is not None:
                                await target_socket.send_json({
                                    'type': 'voice-translation-error',
                                    'id': message_id,
                                    'message': translation_error,
                                })
                    else:
                        for target_id in target_ids:
                            target = presence.get(key, {}).get(target_id, {})
                            if (
                                not target.get('translation_enabled')
                                or target.get('translation_language') != language_code
                            ):
                                continue
                            target_socket = room_sockets[key].get(target_id)
                            if target_socket is not None:
                                await target_socket.send_json({
                                    'type': 'voice-translation',
                                    'id': message_id,
                                    'language': language_code,
                                    'text': translated,
                                })
                continue
            if data.get('type') == 'notes-start' and is_owner:
                notes_requested.add(key)
                for person in presence[key].values():
                    if person.get('owner'):
                        person['notes_consent'] = True
                        person['transcribing'] = False
                await broadcast(key, {'type': 'notes-requested'})
                await broadcast_notes_state(key)
                continue
            if data.get('type') == 'agent-state' and is_owner:
                speaking = data.get('speaking')
                name = data.get('name')
                if isinstance(speaking, bool) and (
                    name is None or (isinstance(name, str) and len(name) <= 160)
                ):
                    await broadcast(key, {
                        'type': 'agent-state',
                        'speaking': speaking,
                        'name': ' '.join(name.split())[:80] if isinstance(name, str) else '',
                    })
                continue
            if data.get('type') == 'notes-stop' and is_owner:
                notes_requested.discard(key)
                for person in presence[key].values():
                    person['notes_consent'] = False
                    person['transcribing'] = False
                await broadcast(key, {'type': 'notes-requested', 'stopped': True})
                await broadcast_notes_state(key)
                continue
            if data.get('type') == 'notes-consent' and key in notes_requested and not is_owner:
                consent = data.get('consented')
                if isinstance(consent, bool):
                    presence[key][participant_id]['notes_consent'] = consent
                    for person in presence[key].values():
                        person['transcribing'] = False
                    await broadcast_notes_state(key)
                continue
            if data.get('type') == 'note-capture' and room_notes_ready(key):
                active = data.get('active')
                if isinstance(active, bool) and presence[key][participant_id].get('notes_consent'):
                    presence[key][participant_id]['transcribing'] = active
                    await broadcast_notes_state(key)
                continue
            if data.get('type') == 'note-transcript':
                transcript = data.get('text')
                if (
                    not room_notes_capture_ready(key)
                    or not presence[key][participant_id].get('notes_consent')
                    or not presence[key][participant_id].get('transcribing')
                    or not isinstance(transcript, str)
                    or len(transcript) > 2000
                ):
                    continue
                text = ' '.join(transcript.split())[:1000]
                if not text:
                    continue
                for target_id, target_socket in room_sockets[key].items():
                    if presence[key].get(target_id, {}).get('owner'):
                        await target_socket.send_json({
                            'type': 'note-transcript',
                            'name': display_name,
                            'text': text,
                        })
                continue
            if data.get('type') != 'chat': continue
            raw_message = data.get('message')
            if not isinstance(raw_message, str) or len(raw_message) > 1000:
                continue
            message = raw_message.strip()[:500]
            if not message: continue
            event = {'type':'chat','name':display_name,'message':message}
            await broadcast(key, event)
    except WebSocketDisconnect: pass
    finally:
        clients[key].discard(ws)
        room_sockets[key].pop(participant_id, None)
        presence[key].pop(participant_id, None)
        if not clients[key]:
            clients.pop(key, None)
            room_sockets.pop(key, None)
            presence.pop(key, None)
            notes_requested.discard(key)
        else:
            await broadcast(key, {'type':'leave','id':participant_id})
            if key in notes_requested:
                await broadcast_notes_state(key)

async def broadcast(key: str, event: dict):
    for peer in list(clients[key]):
        try: await peer.send_json(event)
        except Exception: clients[key].discard(peer)

@router.post('/world/agent-introductions/{conversation_id}/dialogue')
async def agent_dialogue(conversation_id: UUID, request: Request, user: User = Depends(current_user), db: Session = Depends(session_dep)):
    from app.core.limit import limit
    limit(request, 'agent-dialogue', 3, 3600)
    c = db.get(Conversation, conversation_id)
    if not c or user.id not in (c.requester_id, c.recipient_id) or c.status != 'approved':
        raise HTTPException(403, 'Both owners must approve the introduction first')
    if c.transcript: return c.model_dump(mode='json')
    a, b = db.get(Echo, c.requester_echo_id), db.get(Echo, c.recipient_echo_id)
    if not a or not b or not a.is_public or not b.is_public:
        raise HTTPException(400, 'Both ECHOs must be public')
    # Only public knowledge is passed, no private memories or personal data.
    prompt = 'Introduce your professional interests and ask one collaboration question. Never promise anything or claim to be human.'
    transcript = []
    for speaker, listener in [(a,b),(b,a),(a,b),(b,a)]:
        history = [{'role':'user','content': f'{x["name"]}: {x["message"]}'} for x in transcript[-3:]]
        result = await reply(speaker, ChatRequest(message=f'You are speaking to the AI representative {listener.name}. {prompt}', history=history), public=True)
        transcript.append({'name':speaker.name + ' (AI)', 'message':result.reply[:1200]})
    c.transcript = '\n'.join(f'{x["name"]}: {x["message"]}' for x in transcript)
    c.status = 'completed'; db.add(c); db.commit(); db.refresh(c)
    return c.model_dump(mode='json')
