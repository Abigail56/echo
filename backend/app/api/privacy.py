from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import Session, select
from uuid import UUID
from app.core.db import session_dep
from app.core.auth import current_user
from app.models.entities import (
    ChatConversation,
    ChatTurn,
    Connection,
    Conversation,
    Echo,
    KnowledgeDocument,
    Membership,
    Memory,
    Post,
    RoomMeetingNote,
    UploadedDocument,
    Task,
    Usage,
    User,
    WorldRoom,
)
router=APIRouter(prefix='/account',tags=['Account privacy'])
@router.get('/export')
def export_account(user:User=Depends(current_user),db:Session=Depends(session_dep)):
    echoes=db.exec(select(Echo).where(Echo.owner_id==user.id)).all()
    ids=[e.id for e in echoes]
    memories = db.exec(select(Memory).where(Memory.echo_id.in_(ids))).all() if ids else []
    document_groups = db.exec(
        select(KnowledgeDocument).where(KnowledgeDocument.echo_id.in_(ids))
    ).all() if ids else []
    return {
        'user': {
            'id': str(user.id),
            'email': user.email,
            'name': user.name,
            'created_at': user.created_at.isoformat(),
        },
        'echoes': [echo.model_dump(mode='json') for echo in echoes],
        'memories': [memory.model_dump(mode='json') for memory in memories],
        'connections': [
            item.model_dump(mode='json')
            for item in db.exec(
                select(Connection).where(
                    (Connection.requester_id == user.id)
                    | (Connection.recipient_id == user.id)
                )
            ).all()
        ],
        'conversations': [
            item.model_dump(mode='json')
            for item in db.exec(
                select(Conversation).where(
                    (Conversation.requester_id == user.id)
                    | (Conversation.recipient_id == user.id)
                )
            ).all()
        ],
        'knowledge_documents': [
            item.model_dump(mode='json') for item in document_groups
        ],
        'document_groups': [
            item.model_dump(mode='json') for item in document_groups
        ],
        'uploaded_documents': [
            item.model_dump(mode='json')
            for item in db.exec(
                select(UploadedDocument).where(UploadedDocument.owner_id == user.id)
            ).all()
        ],
        'private_chat_history': [
            item.model_dump(mode='json')
            for item in db.exec(select(ChatTurn).where(ChatTurn.owner_id == user.id)).all()
        ],
        'private_chat_conversations': [
            item.model_dump(mode='json')
            for item in db.exec(
                select(ChatConversation).where(ChatConversation.owner_id == user.id)
            ).all()
        ],
        'tasks': [
            item.model_dump(mode='json')
            for item in db.exec(select(Task).where(Task.owner_id == user.id)).all()
        ],
        'room_meeting_notes': [
            note.model_dump(mode='json')
            for note in db.exec(
                select(RoomMeetingNote).where(RoomMeetingNote.owner_id == user.id)
            ).all()
        ],
    }
