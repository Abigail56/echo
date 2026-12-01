"""Owner-scoped task CRUD tests."""
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select

import app.api.tasks as tasks
from app.api.privacy import export_account
from app.api.tasks import TaskCreate, TaskUpdate
from app.models.entities import Task, User


def make_db():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(engine)
    return Session(engine)


def test_task_crud_is_scoped_to_owner():
    with make_db() as db:
        owner = User(id=uuid4(), email="task-owner@example.com", name="Owner", password_hash="unused")
        other = User(id=uuid4(), email="task-other@example.com", name="Other", password_hash="unused")
        db.add_all([owner, other])
        db.commit()

        created = tasks.create_task(
            TaskCreate(title="  Review the proposal  ", priority="high"),
            owner,
            db,
        )
        task_id = UUID(created["id"])
        assert created["title"] == "Review the proposal"
        assert created["priority"] == "high"
        assert len(tasks.list_tasks(owner, db)) == 1
        assert tasks.list_tasks(other, db) == []

        with pytest.raises(HTTPException) as forbidden:
            tasks.update_task(task_id, TaskUpdate(completed=True), other, db)
        assert forbidden.value.status_code == 404

        updated = tasks.update_task(task_id, TaskUpdate(completed=True), owner, db)
        assert updated["completed"] is True
        assert tasks.delete_task(task_id, owner, db) is None
        assert db.exec(select(Task).where(Task.id == task_id)).first() is None


def test_task_rejects_empty_titles():
    with pytest.raises(ValueError, match="cannot be blank"):
        TaskCreate(title="   ")


def test_account_export_includes_only_the_owner_tasks():
    with make_db() as db:
        owner = User(id=uuid4(), email="export-owner@example.com", name="Owner", password_hash="unused")
        other = User(id=uuid4(), email="export-other@example.com", name="Other", password_hash="unused")
        owner_task = Task(owner_id=owner.id, title="Owner task")
        db.add_all([owner, other, owner_task, Task(owner_id=other.id, title="Other task")])
        db.commit()

        exported = export_account(owner, db)

        assert [item["title"] for item in exported["tasks"]] == ["Owner task"]
