"""Owner chat persistence and privacy tests (no external AI provider)."""
import asyncio
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException, Request
from starlette.responses import StreamingResponse
from sqlmodel import Session, SQLModel, create_engine, select
from sqlalchemy.pool import StaticPool

import app.api.routes as routes
from app.api.schemas import ChatRequest, ChatResponse
from app.models.entities import ChatConversation, ChatTurn, Echo, Memory, Task, User


def request():
    return Request({
        "type": "http", "method": "POST",
        "path": "/api/v1/echoes/test/chat", "headers": [],
        "client": ("127.0.0.1", 1234),
    })


def make_db():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(engine)
    return Session(engine)


def test_chat_history_is_owner_only_and_deletable():
    with make_db() as db:
        owner = User(id=uuid4(), email="owner@example.com", name="Owner", password_hash="unused")
        other = User(id=uuid4(), email="other@example.com", name="Other", password_hash="unused")
        echo = Echo(owner_id=owner.id, handle="private-test", name="Private Test")
        db.add_all([owner, other, echo])
        db.commit()
        turn = ChatTurn(
            echo_id=echo.id, owner_id=owner.id,
            user_message="Private owner question", assistant_message="Private answer",
        )
        db.add(turn)
        db.commit()

        result = routes.owner_chat_history(echo.id, owner, db)
        assert len(result) == 1
        assert result[0]["user_message"] == "Private owner question"

        with pytest.raises(HTTPException) as exception:
            routes.owner_chat_history(echo.id, other, db)
        assert exception.value.status_code == 404
        with pytest.raises(HTTPException):
            routes.clear_owner_chat_history(echo.id, other, db)

        routes.clear_owner_chat_history(echo.id, owner, db)
        assert routes.owner_chat_history(echo.id, owner, db) == []


def test_conversations_are_owner_scoped_and_deleted_with_their_turns():
    with make_db() as db:
        owner = User(id=uuid4(), email="thread-owner@example.com", name="Owner", password_hash="unused")
        other = User(id=uuid4(), email="thread-other@example.com", name="Other", password_hash="unused")
        echo = Echo(owner_id=owner.id, handle="thread-test", name="Thread Test")
        db.add_all([owner, other, echo])
        db.commit()

        conversation = routes.create_chat_conversation(echo.id, owner, db)
        conversation_id = UUID(conversation["id"])
        db.add(ChatTurn(
            echo_id=echo.id,
            owner_id=owner.id,
            conversation_id=conversation_id,
            user_message="A private question",
            assistant_message="A private answer",
        ))
        db.commit()

        assert len(routes.owner_chat_conversations(echo.id, owner, db)) == 1
        history = routes.chat_conversation_history(echo.id, conversation_id, owner, db)
        assert len(history) == 1
        assert history[0]["user_message"] == "A private question"

        with pytest.raises(HTTPException) as exception:
            routes.chat_conversation_history(echo.id, conversation_id, other, db)
        assert exception.value.status_code == 404

        routes.delete_chat_conversation(echo.id, conversation_id, owner, db)
        assert routes.owner_chat_conversations(echo.id, owner, db) == []
        assert db.exec(select(ChatTurn)).all() == []


def test_chat_task_context_is_owner_scoped_and_discloses_missing_reminders():
    with make_db() as db:
        owner = User(id=uuid4(), email="task-owner@example.com", name="Owner", password_hash="unused")
        other = User(id=uuid4(), email="task-other@example.com", name="Other", password_hash="unused")
        db.add_all([owner, other])
        db.commit()
        db.add_all([
            Task(owner_id=owner.id, title="Submit application"),
            Task(owner_id=other.id, title="Private other task"),
        ])
        db.commit()

        context, sources = routes._task_context_for_question(
            owner.id, "What tasks and reminders do I have?", db,
        )

        assert "Submit application" in context
        assert "Private other task" not in context
        assert "Reminder notifications are not configured" in context
        assert [source.title for source in sources] == ["Task: Submit application"]
        assert routes._task_context_for_question(owner.id, "Create a task", db) == ("", [])


def test_owner_chat_persists_only_after_success(monkeypatch):
    monkeypatch.setattr(routes, "limit", lambda *args: None)
    with make_db() as db:
        owner = User(id=uuid4(), email="owner2@example.com", name="Owner", password_hash="unused")
        echo = Echo(owner_id=owner.id, handle="private-chat", name="Private Chat")
        db.add_all([owner, echo])
        db.commit()
        conversation = ChatConversation(echo_id=echo.id, owner_id=owner.id)
        db.add(conversation)
        db.commit()

        async def successful_reply(echo, payload, public, additional_knowledge=""):
            assert not public
            return ChatResponse(reply="Here is your answer.", demo=False)

        monkeypatch.setattr(routes, "reply", successful_reply)
        output = asyncio.run(routes.private_chat(
            echo.id,
            ChatRequest(message="What is my plan?", conversation_id=conversation.id),
            request(),
            owner,
            db,
        ))
        assert output.reply == "Here is your answer."
        stored = db.exec(select(ChatTurn).where(ChatTurn.echo_id == echo.id)).all()
        assert len(stored) == 1
        assert stored[0].user_message == "What is my plan?"
        assert stored[0].conversation_id == conversation.id
        assert len(routes.chat_conversation_history(echo.id, conversation.id, owner, db)) == 1

        async def failed_reply(*args, **kwargs):
            raise HTTPException(503, "Provider unavailable")

        monkeypatch.setattr(routes, "reply", failed_reply)
        with pytest.raises(HTTPException):
            asyncio.run(routes.private_chat(
                echo.id,
                ChatRequest(message="Try again", conversation_id=conversation.id),
                request(),
                owner,
                db,
            ))
        assert len(db.exec(select(ChatTurn)).all()) == 1


def test_chat_history_is_isolated_to_the_selected_conversation(monkeypatch):
    monkeypatch.setattr(routes, "limit", lambda *args: None)
    with make_db() as db:
        owner = User(id=uuid4(), email="isolated-owner@example.com", name="Owner", password_hash="unused")
        echo = Echo(owner_id=owner.id, handle="isolated-chat", name="Isolated Chat")
        first = ChatConversation(echo_id=echo.id, owner_id=owner.id, title="First")
        second = ChatConversation(echo_id=echo.id, owner_id=owner.id, title="Second")
        db.add_all([owner, echo, first, second])
        db.commit()
        db.add_all([
            ChatTurn(
                echo_id=echo.id, owner_id=owner.id, conversation_id=first.id,
                user_message="First thread private question", assistant_message="First thread answer",
            ),
            ChatTurn(
                echo_id=echo.id, owner_id=owner.id, conversation_id=second.id,
                user_message="Second thread question", assistant_message="Second thread answer",
            ),
        ])
        db.commit()
        received_history = []

        async def fake_reply(echo, payload, public, additional_knowledge=""):
            received_history.extend(payload.history)
            return ChatResponse(reply="Answer in the second thread.", demo=False)

        monkeypatch.setattr(routes, "reply", fake_reply)
        asyncio.run(routes.private_chat(
            echo.id,
            ChatRequest(message="Continue this", conversation_id=second.id),
            request(),
            owner,
            db,
        ))

        assert [item.content for item in received_history] == [
            "Second thread question",
            "Second thread answer",
        ]


def test_owner_chat_streams_tokens_and_persists_completed_reply(monkeypatch):
    monkeypatch.setattr(routes, "limit", lambda *args: None)
    with make_db() as db:
        owner = User(id=uuid4(), email="stream@example.com", name="Owner", password_hash="unused")
        echo = Echo(owner_id=owner.id, handle="stream-chat", name="Stream Chat")
        db.add_all([owner, echo])
        db.commit()

        async def streamed_reply(*args, **kwargs):
            yield "Hello"
            yield " there."

        monkeypatch.setattr(routes, "stream_reply", streamed_reply)
        stream_request = Request({
            "type": "http", "method": "POST",
            "path": f"/api/v1/echoes/{echo.id}/chat",
            "headers": [(b"accept", b"text/event-stream")],
            "client": ("127.0.0.1", 1234),
        })
        response = asyncio.run(routes.private_chat(
            echo.id, ChatRequest(message="Hello"), stream_request, owner, db,
        ))
        assert isinstance(response, StreamingResponse)

        async def read_stream():
            chunks = [chunk async for chunk in response.body_iterator]
            return "".join(chunk.decode() if isinstance(chunk, bytes) else chunk for chunk in chunks)

        output = asyncio.run(read_stream())
        assert '"token": "Hello"' in output
        assert '"token": " there."' in output
        assert '"done": true' in output
        stored = db.exec(select(ChatTurn).where(ChatTurn.echo_id == echo.id)).first()
        assert stored is not None
        assert stored.assistant_message == "Hello there."


def test_echo_deletion_removes_private_chat_turns():
    with make_db() as db:
        owner = User(id=uuid4(), email="owner3@example.com", name="Owner", password_hash="unused")
        echo = Echo(owner_id=owner.id, handle="deleted-echo", name="Deleted ECHO")
        db.add_all([owner, echo])
        db.commit()
        db.add(ChatTurn(echo_id=echo.id, owner_id=owner.id, user_message="Hi", assistant_message="Hello"))
        db.commit()
        routes.delete_echo(echo.id, owner, db)
        assert db.exec(select(ChatTurn).where(ChatTurn.echo_id == echo.id)).first() is None
