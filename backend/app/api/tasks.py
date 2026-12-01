from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlmodel import Session, select

from app.core.auth import current_user
from app.core.db import session_dep
from app.models.entities import Task, User

router = APIRouter()


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(default="", max_length=2000)
    due_at: datetime | None = None
    priority: str = Field(default="normal", pattern="^(low|normal|high)$")

    @field_validator("title")
    @classmethod
    def title_must_not_be_blank(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Task title cannot be blank.")
        return normalized


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=2000)
    due_at: datetime | None = None
    priority: str | None = Field(default=None, pattern="^(low|normal|high)$")
    completed: bool | None = None

    @field_validator("title")
    @classmethod
    def title_must_not_be_blank(cls, value: str | None) -> str | None:
        if value is None:
            return value
        normalized = value.strip()
        if not normalized:
            raise ValueError("Task title cannot be blank.")
        return normalized


def serialize(task: Task) -> dict:
    return task.model_dump(mode="json")


@router.get("/tasks")
def list_tasks(user: User = Depends(current_user), db: Session = Depends(session_dep)):
    tasks = db.exec(
        select(Task)
        .where(Task.owner_id == user.id)
        .order_by(Task.completed, Task.created_at.desc())
    ).all()
    return [serialize(task) for task in tasks]


@router.post("/tasks", status_code=201)
def create_task(
    body: TaskCreate,
    user: User = Depends(current_user),
    db: Session = Depends(session_dep),
):
    task = Task(owner_id=user.id, **body.model_dump())
    db.add(task)
    db.commit()
    db.refresh(task)
    return serialize(task)


@router.patch("/tasks/{task_id}")
def update_task(
    task_id: UUID,
    body: TaskUpdate,
    user: User = Depends(current_user),
    db: Session = Depends(session_dep),
):
    task = db.exec(
        select(Task).where(Task.id == task_id, Task.owner_id == user.id)
    ).first()
    if not task:
        raise HTTPException(404, "Task not found")
    for key, value in body.model_dump(exclude_unset=True).items():
        if value is not None or key == "due_at":
            setattr(task, key, value)
    task.updated_at = datetime.now(timezone.utc)
    db.add(task)
    db.commit()
    db.refresh(task)
    return serialize(task)


@router.delete("/tasks/{task_id}", status_code=204)
def delete_task(
    task_id: UUID,
    user: User = Depends(current_user),
    db: Session = Depends(session_dep),
):
    task = db.exec(
        select(Task).where(Task.id == task_id, Task.owner_id == user.id)
    ).first()
    if not task:
        raise HTTPException(404, "Task not found")
    db.delete(task)
    db.commit()
