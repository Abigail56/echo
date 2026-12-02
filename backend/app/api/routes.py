from uuid import UUID
from datetime import datetime, timezone
from email.message import EmailMessage
import hashlib
import json
import logging
import re
import secrets
import smtplib
import ssl
import time
from urllib.parse import urlencode
from pydantic import BaseModel, EmailStr, Field, field_validator
from fastapi.responses import Response as FastAPIResponse, StreamingResponse
from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile
from sqlalchemy import delete
from sqlmodel import Session, select
from app.core.db import session_dep
from app.core.auth import current_user, hash_password, verify_password, token_for
from app.core.config import secure_cookie_for_origin, settings
from app.core.limit import limit
from app.core.ai import reply, stream_reply
from app.core.knowledge import retrieve_approved_knowledge, retrieve_document_knowledge, followup_retrieval_query
from app.services.local_voice import synthesize_speech, transcribe_audio
from app.models.entities import (
    ChatConversation,
    ChatTurn,
    Conversation,
    Echo,
    KnowledgeDocument,
    Memory,
    PasswordResetToken,
    UploadedDocument,
    Task,
    Usage,
    User,
)
from app.api.schemas import KnowledgeSourceOut
from app.api.schemas import (
    ChatRequest,
    ChatResponse,
    EchoCreate,
    EchoOut,
    EchoUpdate,
    Login,
    PublicEcho,
    Register,
    UserOut,
)

router = APIRouter()
logger = logging.getLogger(__name__)
PASSWORD_RESET_MESSAGE = (
    "If an account exists for that email, ECHO will attempt to send a reset link. "
    "If you do not receive one, contact the ECHO administrator."
)

class SpeechIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    voice: str = Field(
        default="af_heart",
        pattern="^(af_heart|af_bella|am_michael|bf_emma|en-us|en-gb|en-sc)$",
    )

    @field_validator("text")
    @classmethod
    def require_spoken_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Text cannot be blank")
        return value

class PasswordResetRequest(BaseModel):
    email: EmailStr

class PasswordResetConfirm(BaseModel):
    token: str = Field(min_length=32, max_length=200)
    password: str = Field(min_length=10, max_length=128)

def _password_reset_mail_settings():
    config = settings()
    if not config.SMTP_HOST or not config.SMTP_FROM:
        raise HTTPException(
            status_code=503,
            detail="Password reset email is not configured. Contact the ECHO administrator.",
        )
    if bool(config.SMTP_USERNAME) != bool(config.SMTP_PASSWORD):
        raise HTTPException(
            status_code=503,
            detail="Password reset email configuration is incomplete. Contact the ECHO administrator.",
        )
    return config

def send_password_reset_email(recipient: str, reset_url: str):
    config = _password_reset_mail_settings()
    message = EmailMessage()
    message["Subject"] = "Reset your ECHO password"
    message["From"] = config.SMTP_FROM
    message["To"] = recipient
    message.set_content(
        "A password reset was requested for your ECHO account.\n\n"
        f"Use this link within 30 minutes to choose a new password:\n{reset_url}\n\n"
        "If you did not request this, you can ignore this email."
    )

    if config.SMTP_USE_SSL:
        connection = smtplib.SMTP_SSL(
            config.SMTP_HOST,
            config.SMTP_PORT,
            timeout=10,
            context=ssl.create_default_context(),
        )
    else:
        connection = smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=10)

    with connection as server:
        if not config.SMTP_USE_SSL:
            server.ehlo()
            server.starttls(context=ssl.create_default_context())
            server.ehlo()
        if config.SMTP_USERNAME:
            server.login(config.SMTP_USERNAME, config.SMTP_PASSWORD)
        refused = server.send_message(message)
        if refused:
            raise smtplib.SMTPRecipientsRefused(refused)

@router.post("/auth/password-reset/request", status_code=202)
def request_password_reset(
    body: PasswordResetRequest,
    request: Request,
    db: Session = Depends(session_dep),
):
    limit(request, "password-reset-request", 5, 3600)
    config = _password_reset_mail_settings()
    email = str(body.email).lower()
    user = db.exec(select(User).where(User.email == email)).first()
    if user is None:
        return {"message": PASSWORD_RESET_MESSAGE}

    raw_token = secrets.token_urlsafe(32)
    token = PasswordResetToken(
        user_id=user.id,
        token_hash=hashlib.sha256(raw_token.encode("utf-8")).hexdigest(),
        expires_at=int(time.time()) + 1800,
    )
    db.exec(delete(PasswordResetToken).where(PasswordResetToken.user_id == user.id))
    db.add(token)
    db.commit()

    reset_url = f"{config.FRONTEND_URL.rstrip('/')}/reset-password?{urlencode({'token': raw_token})}"
    try:
        send_password_reset_email(email, reset_url)
    except (OSError, smtplib.SMTPException):
        db.delete(token)
        db.commit()
        logger.exception("Password reset email delivery failed")
    return {"message": PASSWORD_RESET_MESSAGE}

@router.post("/auth/password-reset/confirm")
def confirm_password_reset(
    body: PasswordResetConfirm,
    request: Request,
    db: Session = Depends(session_dep),
):
    limit(request, "password-reset-confirm", 10, 3600)
    token_hash = hashlib.sha256(body.token.encode("utf-8")).hexdigest()
    token = db.exec(
        select(PasswordResetToken).where(PasswordResetToken.token_hash == token_hash)
    ).first()
    if token is None or token.expires_at <= int(time.time()):
        raise HTTPException(status_code=400, detail="This reset link is invalid or expired.")

    user = db.get(User, token.user_id)
    if user is None:
        raise HTTPException(status_code=400, detail="This reset link is invalid or expired.")

    consumed = db.execute(
        delete(PasswordResetToken).where(
            PasswordResetToken.id == token.id,
            PasswordResetToken.expires_at > int(time.time()),
        )
    )
    if consumed.rowcount != 1:
        db.rollback()
        raise HTTPException(status_code=400, detail="This reset link is invalid or expired.")

    user.password_hash = hash_password(body.password)
    user.session_version += 1
    db.add(user)
    db.execute(delete(PasswordResetToken).where(PasswordResetToken.user_id == user.id))
    db.commit()
    return {"message": "Password updated. Sign in with your new password."}

@router.post("/avatar/speech")
def avatar_speech(body: SpeechIn, request: Request, user: User = Depends(current_user)):
    limit(request, f"avatar-speech:{user.id}", 10, 60)
    try:
        audio = synthesize_speech(body.text, body.voice)
        return FastAPIResponse(content=audio, media_type="audio/wav")
    except FileNotFoundError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.post("/avatar/transcribe")
async def avatar_transcribe(
    request: Request,
    audio: UploadFile = File(...),
    user: User = Depends(current_user),
):
    limit(request, f"avatar-transcribe:{user.id}", 6, 60)
    recording = await audio.read(10 * 1024 * 1024 + 1)
    if len(recording) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Voice recording is larger than 10 MB.")
    if not recording:
        raise HTTPException(status_code=400, detail="Record a short voice question or type it instead.")
    try:
        transcript = transcribe_audio(recording)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    if not transcript:
        raise HTTPException(status_code=422, detail="No speech detected. Try again or type your question.")
    return {"text": transcript}
def set_cookie(response: Response, user: User, request: Request):
    response.set_cookie("echo_session", token_for(user), httponly=True,
        secure=secure_cookie_for_origin(request.headers.get("origin")),
        samesite="lax", max_age=604800, path="/")

@router.post("/auth/register", response_model=UserOut, status_code=201)
def register(body: Register, response: Response, request: Request, db: Session = Depends(session_dep)):
    limit(request, "register", 8, 3600)
    email = str(body.email).lower()
    if db.exec(select(User).where(User.email == email)).first():
        raise HTTPException(status_code=409, detail="Email already registered")
    user = User(email=email, name=body.name.strip(), password_hash=hash_password(body.password))
    db.add(user)
    try: db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=409, detail="Account already exists")
    db.refresh(user)
    set_cookie(response, user, request)
    return user

@router.post("/auth/login", response_model=UserOut)
def login(body: Login, response: Response, request: Request, db: Session = Depends(session_dep)):
    limit(request, "login", 12, 900)
    user = db.exec(select(User).where(User.email == str(body.email).lower())).first()
    if not user or not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid credentials")
    set_cookie(response, user, request)
    return user

@router.post("/auth/logout")
def logout(response: Response, user: User = Depends(current_user), db: Session = Depends(session_dep)):
    user.session_version += 1
    db.add(user); db.commit()
    response.delete_cookie("echo_session", path="/")
    return {"ok": True}

@router.get("/auth/me", response_model=UserOut)
def me(user: User = Depends(current_user)): return user

@router.get("/diagnostics")
def diagnostics(user: User = Depends(current_user)):
    config = settings()
    return {
        "backend": "healthy",
        "authentication": "authenticated",
        "provider_credentials": {
            "avatar_sdk": bool(config.AVATAR_SDK_ENABLED and config.AVATAR_SDK_CLIENT_ID and config.AVATAR_SDK_CLIENT_SECRET),
            "liveavatar": bool(config.LIVEAVATAR_ENABLED and config.LIVEAVATAR_API_KEY),
            "tavus": bool(config.TAVUS_API_KEY),
        },
        "capabilities": {
            "avatar_sdk_rigged_3d": config.AVATAR_SDK_ENABLED,
            "photorealistic_video": config.LIVEAVATAR_ENABLED and bool(config.LIVEAVATAR_API_KEY),
            "native_webrtc": True,
            "virtual_camera": False,
            "external_meeting_attendance": False,
            "autonomous_meeting_participation": False,
        },
        "network": {"api": "reachable"},
    }

def owned(echo_id: UUID, user: User, db: Session) -> Echo:
    echo = db.get(Echo, echo_id)
    if not echo or echo.owner_id != user.id: raise HTTPException(status_code=404, detail="ECHO not found")
    return echo

@router.get("/echoes", response_model=list[EchoOut])
def list_echoes(user: User = Depends(current_user), db: Session = Depends(session_dep)):
    return db.exec(select(Echo).where(Echo.owner_id == user.id).order_by(Echo.created_at.desc())).all()

@router.post("/echoes", response_model=EchoOut, status_code=201)
def create_echo(body: EchoCreate, user: User = Depends(current_user), db: Session = Depends(session_dep)):
    if db.exec(select(Echo).where(Echo.handle == body.handle)).first():
        raise HTTPException(status_code=409, detail="Handle is already taken")
    echo = Echo(**body.model_dump(), owner_id=user.id)
    db.add(echo)
    try: db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=409, detail="Handle is already taken")
    db.refresh(echo)
    return echo

@router.get("/echoes/{echo_id}", response_model=EchoOut)
def get_echo(echo_id: UUID, user: User = Depends(current_user), db: Session = Depends(session_dep)):
    return owned(echo_id, user, db)

@router.patch("/echoes/{echo_id}", response_model=EchoOut)
def update_echo(echo_id: UUID, body: EchoUpdate, user: User = Depends(current_user), db: Session = Depends(session_dep)):
    echo = owned(echo_id, user, db)
    changes = body.model_dump(exclude_unset=True)
    if "handle" in changes and changes["handle"] != echo.handle:
        if db.exec(select(Echo).where(Echo.handle == changes["handle"])).first():
            raise HTTPException(status_code=409, detail="Handle is already taken")
    for key, value in changes.items():
        if value is not None: setattr(echo, key, value)
    db.add(echo)
    try: db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=409, detail="Handle is already taken")
    db.refresh(echo)
    return echo

@router.delete("/echoes/{echo_id}", status_code=204)
def delete_echo(echo_id: UUID, user: User = Depends(current_user), db: Session = Depends(session_dep)):
    echo = owned(echo_id, user, db)
    # Remove dependent records before deleting the identity.
    for memory in db.exec(select(Memory).where(Memory.echo_id == echo_id)).all(): db.delete(memory)
    for document in db.exec(select(KnowledgeDocument).where(KnowledgeDocument.echo_id == echo_id)).all(): db.delete(document)
    for document in db.exec(select(UploadedDocument).where(UploadedDocument.echo_id == echo_id)).all(): db.delete(document)
    for turn in db.exec(select(ChatTurn).where(ChatTurn.echo_id == echo_id)).all(): db.delete(turn)
    for chat_conversation in db.exec(
        select(ChatConversation).where(ChatConversation.echo_id == echo_id)
    ).all():
        db.delete(chat_conversation)
    for convo in db.exec(select(Conversation).where((Conversation.requester_echo_id == echo_id) | (Conversation.recipient_echo_id == echo_id))).all(): db.delete(convo)
    db.delete(echo); db.commit()

@router.get("/public/{handle}", response_model=PublicEcho)
def public_echo(handle: str, db: Session = Depends(session_dep)):
    echo = db.exec(select(Echo).where(Echo.handle == handle, Echo.is_public == True)).first()
    if not echo: raise HTTPException(status_code=404, detail="Public ECHO not found")
    return echo

@router.get("/echoes/{echo_id}/chat/history")
def owner_chat_history(echo_id: UUID, user: User = Depends(current_user),
                       db: Session = Depends(session_dep)):
    owned(echo_id, user, db)
    turns = db.exec(
        select(ChatTurn)
        .where(ChatTurn.echo_id == echo_id, ChatTurn.owner_id == user.id)
        .order_by(ChatTurn.created_at.desc(), ChatTurn.id.desc())
        .limit(100)
    ).all()
    return [turn.model_dump(mode="json") for turn in reversed(turns)]


def _owned_chat_conversation(echo_id: UUID, conversation_id: UUID, user: User, db: Session) -> ChatConversation:
    conversation = db.exec(
        select(ChatConversation).where(
            ChatConversation.id == conversation_id,
            ChatConversation.echo_id == echo_id,
            ChatConversation.owner_id == user.id,
        )
    ).first()
    if not conversation:
        raise HTTPException(status_code=404, detail="Chat conversation not found")
    return conversation


def _task_context_for_question(user_id: UUID, question: str, db: Session) -> tuple[str, list[KnowledgeSourceOut]]:
    asks_for_tasks = bool(
        re.search(r"\b(?:task|tasks|reminder|reminders)\b", question, re.IGNORECASE)
        and re.search(
            r"\b(?:what|show|list|find|check|which|do|are|have|upcoming|due|open|pending|overdue)\b",
            question,
            re.IGNORECASE,
        )
    )
    if not asks_for_tasks:
        return "", []

    saved_tasks = db.exec(
        select(Task)
        .where(Task.owner_id == user_id)
        .order_by(Task.completed, Task.due_at, Task.created_at.desc())
        .limit(50)
    ).all()
    if not saved_tasks:
        return "The user's saved task list is empty.", []

    lines = ["Owner's saved tasks (authoritative current records):"]
    for task in saved_tasks:
        status = "completed" if task.completed else "open"
        due = task.due_at.isoformat() if task.due_at else "no due date"
        lines.append(f"- {task.title} | {status} | due: {due} | priority: {task.priority}")
    if re.search(r"\breminders?\b", question, re.IGNORECASE):
        lines.append("Reminder notifications are not configured; a task due date is not a scheduled notification.")
    sources = [KnowledgeSourceOut(id=task.id, title=f"Task: {task.title}") for task in saved_tasks]
    return "\n".join(lines), sources


@router.get("/echoes/{echo_id}/conversations")
def owner_chat_conversations(echo_id: UUID, user: User = Depends(current_user),
                             db: Session = Depends(session_dep)):
    owned(echo_id, user, db)
    conversations = db.exec(
        select(ChatConversation)
        .where(ChatConversation.echo_id == echo_id, ChatConversation.owner_id == user.id)
        .order_by(ChatConversation.updated_at.desc(), ChatConversation.id.desc())
        .limit(100)
    ).all()
    return [conversation.model_dump(mode="json") for conversation in conversations]


@router.post("/echoes/{echo_id}/conversations", status_code=201)
def create_chat_conversation(echo_id: UUID, user: User = Depends(current_user),
                             db: Session = Depends(session_dep)):
    owned(echo_id, user, db)
    conversation = ChatConversation(echo_id=echo_id, owner_id=user.id)
    db.add(conversation)
    db.commit()
    db.refresh(conversation)
    return conversation.model_dump(mode="json")


@router.get("/echoes/{echo_id}/conversations/{conversation_id}/history")
def chat_conversation_history(echo_id: UUID, conversation_id: UUID,
                              user: User = Depends(current_user),
                              db: Session = Depends(session_dep)):
    owned(echo_id, user, db)
    conversation = _owned_chat_conversation(echo_id, conversation_id, user, db)
    turns = db.exec(
        select(ChatTurn)
        .where(ChatTurn.conversation_id == conversation.id)
        .order_by(ChatTurn.created_at, ChatTurn.id)
        .limit(100)
    ).all()
    return [turn.model_dump(mode="json") for turn in turns]


@router.delete("/echoes/{echo_id}/conversations/{conversation_id}", status_code=204)
def delete_chat_conversation(echo_id: UUID, conversation_id: UUID,
                             user: User = Depends(current_user),
                             db: Session = Depends(session_dep)):
    owned(echo_id, user, db)
    conversation = _owned_chat_conversation(echo_id, conversation_id, user, db)
    for turn in db.exec(
        select(ChatTurn).where(ChatTurn.conversation_id == conversation.id)
    ).all():
        db.delete(turn)
    db.delete(conversation)
    db.commit()


@router.delete("/echoes/{echo_id}/chat/history", status_code=204)
def clear_owner_chat_history(echo_id: UUID, user: User = Depends(current_user),
                             db: Session = Depends(session_dep)):
    owned(echo_id, user, db)
    for turn in db.exec(select(ChatTurn).where(ChatTurn.echo_id == echo_id, ChatTurn.owner_id == user.id)).all():
        db.delete(turn)
    for conversation in db.exec(
        select(ChatConversation).where(
            ChatConversation.echo_id == echo_id,
            ChatConversation.owner_id == user.id,
        )
    ).all():
        db.delete(conversation)
    db.commit()


@router.post("/echoes/{echo_id}/chat", response_model=None)
async def private_chat(echo_id: UUID, body: ChatRequest, request: Request,
    user: User = Depends(current_user), db: Session = Depends(session_dep)):
    limit(request, "chat-private", 30, 3600)
    echo = owned(echo_id, user, db)
    period = datetime.now(timezone.utc).strftime('%Y-%m')
    usage = db.exec(select(Usage).where(Usage.user_id == user.id, Usage.period == period)).first()
    if usage and usage.chat_count >= 100: raise HTTPException(429, 'Monthly free chat limit reached')
    chat_conversation = _get_private_chat_conversation(
        echo_id, user, db, body.conversation_id,
    )
    approved = db.exec(select(Memory).where(Memory.echo_id == echo_id)).all()
    # Use persisted owner history instead of untrusted client-authored assistant turns.
    previous = db.exec(
        select(ChatTurn).where(ChatTurn.conversation_id == chat_conversation.id)
        .order_by(ChatTurn.created_at.desc(), ChatTurn.id.desc()).limit(4)
    ).all()
    trusted_history = []
    for turn in reversed(previous):
        trusted_history.extend([
            {"role": "user", "content": turn.user_message},
            {"role": "assistant", "content": turn.assistant_message[:2000]},
        ])
    retrieval_question = followup_retrieval_query(
        body.message, [turn.user_message for turn in reversed(previous)],
    )
    retrieval = retrieve_approved_knowledge(approved, retrieval_question, public=False)
    documents = db.exec(
        select(UploadedDocument).where(
            UploadedDocument.echo_id == echo_id,
            UploadedDocument.owner_id == user.id,
        )
    ).all()
    document_retrieval = retrieve_document_knowledge(
        documents, retrieval_question, public=False,
    )
    task_context, task_sources = _task_context_for_question(user.id, body.message, db)
    context = "\n".join(
        part for part in (document_retrieval.context, task_context, retrieval.context) if part
    )
    sources = [*document_retrieval.sources, *task_sources, *retrieval.sources]
    if "text/event-stream" in request.headers.get("accept", ""):
        async def events():
            chunks = []
            try:
                async for chunk in stream_reply(
                    echo,
                    ChatRequest(message=body.message, history=trusted_history, engine=body.engine),
                    public=False,
                    additional_knowledge=context,
                ):
                    chunks.append(chunk)
                    yield f"data: {json.dumps({'token': chunk}, ensure_ascii=False)}\n\n"
                answer = "".join(chunks)
                response = ChatResponse(
                    reply=answer,
                    demo=False,
                    sources=[KnowledgeSourceOut(id=source.id, title=source.title) for source in sources],
                )
                _persist_private_chat(
                    db, echo, user, usage, chat_conversation, body.message, response.reply, period,
                )
                yield f"data: {json.dumps({'done': True, 'demo': response.demo, 'sources': [source.model_dump(mode='json') for source in response.sources]})}\n\n"
            except HTTPException as error:
                yield f"data: {json.dumps({'error': error.detail}, ensure_ascii=False)}\n\n"

        return StreamingResponse(
            events(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )
    response = await reply(
        echo, ChatRequest(
            message=body.message,
            history=trusted_history,
            engine=body.engine,
        ),
        public=False, additional_knowledge=context,
    )
    response.sources = [
        KnowledgeSourceOut(id=source.id, title=source.title)
        for source in sources
    ]
    _persist_private_chat(
        db, echo, user, usage, chat_conversation, body.message, response.reply, period,
    )
    return response


def _get_private_chat_conversation(
    echo_id: UUID,
    user: User,
    db: Session,
    conversation_id: UUID | None,
) -> ChatConversation:
    if conversation_id is not None:
        return _owned_chat_conversation(echo_id, conversation_id, user, db)
    conversation = db.exec(
        select(ChatConversation)
        .where(ChatConversation.echo_id == echo_id, ChatConversation.owner_id == user.id)
        .order_by(ChatConversation.updated_at.desc(), ChatConversation.id.desc())
    ).first()
    if conversation:
        return conversation
    conversation = ChatConversation(echo_id=echo_id, owner_id=user.id)
    db.add(conversation)
    db.flush()
    return conversation


def _persist_private_chat(
    db: Session,
    echo: Echo,
    user: User,
    usage: Usage | None,
    conversation: ChatConversation,
    message: str,
    answer: str,
    period: str,
) -> None:
    if not usage:
        usage = Usage(user_id=user.id, period=period)
    usage.chat_count += 1
    db.add(usage)
    db.add(ChatTurn(
        echo_id=echo.id, owner_id=user.id,
        conversation_id=conversation.id,
        user_message=message, assistant_message=answer[:8000],
    ))
    if conversation.title == "New chat":
        conversation.title = message.strip()[:120] or "New chat"
    conversation.updated_at = datetime.now(timezone.utc)
    db.add(conversation)
    db.flush()
    old_turns = db.exec(
        select(ChatTurn).where(ChatTurn.conversation_id == conversation.id)
        .order_by(ChatTurn.created_at.desc(), ChatTurn.id.desc()).offset(100)
    ).all()
    for old_turn in old_turns:
        db.delete(old_turn)
    db.commit()


@router.post("/public/{handle}/chat", response_model=None)
async def public_chat(handle: str, body: ChatRequest, request: Request, db: Session = Depends(session_dep)):
    limit(request, "chat-public", 20, 3600)
    echo = db.exec(select(Echo).where(Echo.handle == handle, Echo.is_public == True)).first()
    if not echo: raise HTTPException(status_code=404, detail="Public ECHO not found")
    approved = db.exec(select(Memory).where(Memory.echo_id == echo.id, Memory.visibility == 'public')).all()
    public_uploads = db.exec(
        select(UploadedDocument).where(
            UploadedDocument.echo_id == echo.id, UploadedDocument.visibility == 'public',
        )
    ).all()
    # Only user-authored text from this request can influence public retrieval.
    # Public chat history is client-supplied and is never treated as trusted facts.
    prior_questions = [message.content for message in body.history if message.role == 'user']
    retrieval_question = followup_retrieval_query(body.message, prior_questions)
    retrieval = retrieve_approved_knowledge(approved, retrieval_question, public=True)
    document_retrieval = retrieve_document_knowledge(
        public_uploads, retrieval_question, public=True,
    )
    context = "\n".join(
        part for part in (document_retrieval.context, retrieval.context) if part
    )
    available_sources = [*document_retrieval.sources, *retrieval.sources]
    if "text/event-stream" in request.headers.get("accept", ""):
        async def events():
            try:
                async for chunk in stream_reply(
                    echo,
                    ChatRequest(message=body.message, history=body.history, engine=body.engine),
                    public=True,
                    additional_knowledge=context,
                ):
                    yield f"data: {json.dumps({'token': chunk}, ensure_ascii=False)}\n\n"
                source_outputs = [
                    KnowledgeSourceOut(id=source.id, title=source.title)
                    for source in available_sources
                ]
                yield f"data: {json.dumps({'done': True, 'demo': False, 'sources': [source.model_dump(mode='json') for source in source_outputs]})}\n\n"
            except HTTPException as error:
                yield f"data: {json.dumps({'error': error.detail}, ensure_ascii=False)}\n\n"

        return StreamingResponse(
            events(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )
    response = await reply(
        echo,
        ChatRequest(message=body.message, history=body.history),
        public=True,
        additional_knowledge=context,
    )
    response.sources = [
        KnowledgeSourceOut(id=source.id, title=source.title)
        for source in available_sources
    ]
    return response
