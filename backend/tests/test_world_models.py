from app.models.entities import Memory, Community, Conversation, Usage
from app.api.immersive import (
    decode_room_voice_audio,
    hash_invite,
    notes_requested,
    presence,
    relay_voice_signal,
    room_notes_capture_ready,
    room_notes_ready,
    room_public,
    room_sockets,
    voice_translation_targets,
)
from app.api.world import ConversationIn, propose_introduction
from app.models.entities import Echo, User, WorldRoom
from fastapi import HTTPException
from uuid import uuid4
import asyncio
import base64
from types import SimpleNamespace

def test_memory_is_private_by_default():
    from uuid import uuid4
    m = Memory(echo_id=uuid4(), title='Skill', content='Python')
    assert m.visibility == 'private'

def test_introductions_require_approval_by_default():
    from uuid import uuid4
    c = Conversation(requester_id=uuid4(), recipient_id=uuid4(), requester_echo_id=uuid4(), recipient_echo_id=uuid4())
    assert c.status == 'pending'

def test_own_echo_cannot_be_an_introduction_target():
    user_id = uuid4()
    echo = Echo(
        id=uuid4(), owner_id=user_id, handle='own-echo', name='Own ECHO',
        is_public=True,
    )
    user = User(id=user_id, email='owner@example.com', name='Owner', password_hash='unused')

    class FakeSession:
        def get(self, model, item_id):
            return echo if model is Echo and item_id == echo.id else None

    request = ConversationIn(requester_echo_id=echo.id, recipient_echo_id=echo.id)
    try:
        propose_introduction(request, user, FakeSession())
    except HTTPException as error:
        assert error.status_code == 400
        assert error.detail == 'You cannot request an introduction to your own ECHO.'
    else:
        raise AssertionError('An ECHO owner must not be able to introduce their ECHO to itself')

def test_usage_starts_free():
    from uuid import uuid4
    u = Usage(user_id=uuid4(), period='2026-11')
    assert u.plan == 'free' and u.chat_count == 0

def test_voice_signals_are_relayed_only_to_current_room_participants():
    class Socket:
        def __init__(self):
            self.messages = []

        async def send_json(self, message):
            self.messages.append(message)

    room, sender, target = 'voice-test-room', 'sender-id', 'target-id'
    recipient = Socket()
    room_sockets[room] = {sender: Socket(), target: recipient}
    presence[room] = {sender: {}, target: {}}

    relayed = asyncio.run(relay_voice_signal(
        room, sender, target, {'type': 'offer', 'sdp': 'session-description'},
    ))

    assert relayed is True
    assert recipient.messages == [{
        'type': 'voice-signal',
        'from': sender,
        'signal': {'type': 'offer', 'sdp': 'session-description'},
    }]
    room_sockets.pop(room)
    presence.pop(room)

def test_voice_signal_rejects_nonmembers_and_oversized_sdp():
    class Socket:
        async def send_json(self, message):
            raise AssertionError('No signal should be sent')

    room, sender, target = 'voice-test-invalid', 'sender-id', 'target-id'
    room_sockets[room] = {sender: Socket(), target: Socket()}
    presence[room] = {sender: {}, target: {}}
    try:
        outsider = asyncio.run(relay_voice_signal(
            room, sender, 'not-in-room', {'type': 'offer', 'sdp': 'valid'},
        ))
        oversized = asyncio.run(relay_voice_signal(
            room, sender, target, {'type': 'offer', 'sdp': 'x' * 16001},
        ))
    finally:
        room_sockets.pop(room)
        presence.pop(room)

    assert outsider is False
    assert oversized is False

def test_room_voice_audio_is_validated_and_bounded():
    audio = b'voice sample'
    encoded = base64.b64encode(audio).decode('ascii')

    decoded, mime_type = decode_room_voice_audio(encoded, 'audio/webm;codecs=opus')

    assert decoded == audio
    assert mime_type == 'audio/webm'
    for bad_audio, bad_mime in (
        ('not base64!', 'audio/webm'),
        (encoded, 'application/octet-stream'),
    ):
        try:
            decode_room_voice_audio(bad_audio, bad_mime)
        except ValueError:
            pass
        else:
            raise AssertionError('Invalid room voice audio must be rejected')

def test_room_voice_translation_requires_speaker_and_recipient_consent():
    room_key = 'voice-translation-consent'
    presence[room_key] = {
        'speaker': {'translation_enabled': True, 'translation_language': 'en-US'},
        'spanish': {'translation_enabled': True, 'translation_language': 'es-ES'},
        'no-consent': {'translation_enabled': False, 'translation_language': 'fr-FR'},
    }
    try:
        assert voice_translation_targets(room_key, 'speaker') == {
            'en-US': ['speaker'],
            'es-ES': ['spanish'],
        }
        presence[room_key]['speaker']['translation_enabled'] = False
        assert voice_translation_targets(room_key, 'speaker') == {}
    finally:
        presence.pop(room_key, None)

def test_room_voice_translation_uses_configured_ai_provider_and_requested_language(monkeypatch):
    from app.core import ai

    requests = []

    class FakeResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {'choices': [{'message': {'content': 'Hola'}}]}

    class FakeClient:
        def __init__(self, timeout):
            assert timeout == 20

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, traceback):
            return None

        async def post(self, url, headers, json):
            requests.append({'url': url, 'headers': headers, 'payload': json})
            return FakeResponse()

    monkeypatch.setattr(ai, 'settings', lambda: SimpleNamespace(
        AI_API_KEY='test-key',
        AI_BASE_URL='https://provider.example/v1',
        AI_MODEL='test-model',
    ))
    monkeypatch.setattr(ai.httpx, 'AsyncClient', FakeClient)

    translation = asyncio.run(ai.translate_room_text('Hello there', 'Spanish'))

    assert translation == 'Hola'
    assert requests[0]['url'] == 'https://provider.example/v1/chat/completions'
    assert requests[0]['payload']['messages'][0]['content'].find('Spanish') >= 0
    assert requests[0]['payload']['messages'][1]['content'] == '<source>Hello there</source>'

def test_room_invites_are_hashed_and_never_in_room_listing():
    owner_id = uuid4()
    invite_code = 'a-high-entropy-invitation-code'
    room = WorldRoom(
        id=uuid4(), owner_id=owner_id, name='Planning',
        access_code=hash_invite(invite_code),
    )

    assert room.access_code != invite_code
    assert len(room.access_code) == 64
    assert 'access_code' not in room_public(room, owner_id)
    assert room_public(room, owner_id)['is_owner'] is True

def test_room_notes_wait_for_consent_from_every_active_participant():
    room_key = 'notes-consent-test'
    notes_requested.add(room_key)
    presence[room_key] = {
        'owner': {'name': 'Host', 'owner': True, 'notes_consent': True},
        'guest': {'name': 'Guest', 'owner': False, 'notes_consent': False},
    }
    try:
        assert room_notes_ready(room_key) is False
        presence[room_key]['guest']['notes_consent'] = True
        assert room_notes_ready(room_key) is True
        assert room_notes_capture_ready(room_key) is False
        presence[room_key]['owner']['transcribing'] = True
        presence[room_key]['guest']['transcribing'] = True
        assert room_notes_capture_ready(room_key) is True
        presence[room_key]['guest']['notes_consent'] = False
        assert room_notes_ready(room_key) is False
        assert room_notes_capture_ready(room_key) is False
    finally:
        notes_requested.discard(room_key)
        presence.pop(room_key, None)
