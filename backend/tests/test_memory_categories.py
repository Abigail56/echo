"""Memory category defaults and owner edits."""
from uuid import UUID, uuid4

from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select

import app.api.world as world
from app.api.world import MemoryIn, MemoryUpdate
from app.models.entities import Echo, Memory, User


def make_db():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(engine)
    return Session(engine)


def test_memory_category_is_saved_and_editable():
    with make_db() as db:
        owner = User(id=uuid4(), email="memory-category@example.com", name="Owner", password_hash="unused")
        echo = Echo(owner_id=owner.id, handle="memory-category", name="ECHO")
        db.add_all([owner, echo])
        db.commit()

        created = world.add_memory(
            echo.id,
            MemoryIn(title="Work history", content="Career information", category="career"),
            owner,
            db,
        )
        memory_id = UUID(created["id"])
        assert created["category"] == "career"

        updated = world.update_memory(
            echo.id,
            memory_id,
            MemoryUpdate(category="projects"),
            owner,
            db,
        )
        assert updated["category"] == "projects"
        assert db.exec(select(Memory).where(Memory.id == memory_id)).one().category == "projects"


def test_legacy_memory_category_defaults_to_general():
    with make_db() as db:
        owner = User(id=uuid4(), email="legacy-memory@example.com", name="Owner", password_hash="unused")
        echo = Echo(owner_id=owner.id, handle="legacy-memory", name="ECHO")
        db.add_all([owner, echo])
        db.commit()

        memory = Memory(echo_id=echo.id, title="Existing fact", content="Already saved")
        db.add(memory)
        db.commit()
        db.refresh(memory)
        assert memory.category == "general"
