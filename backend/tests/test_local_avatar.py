"""Per-ECHO local avatar selection remains independent of ECHO knowledge."""
from uuid import uuid4

from fastapi import HTTPException
from sqlmodel import Session, SQLModel, create_engine, select
from sqlalchemy.pool import StaticPool

import app.api.routes as routes
from app.api.schemas import EchoUpdate
from app.models.entities import Echo, User


def test_owner_can_persist_local_avatar_without_changing_echo_brain():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(engine)

    with Session(engine) as db:
        owner = User(
            id=uuid4(),
            email="avatar-owner@example.com",
            name="Owner",
            password_hash="unused",
        )
        echo = Echo(
            owner_id=owner.id,
            handle="avatar-choice",
            name="Avatar Choice",
            personality="Professional",
            private_knowledge="Private owner knowledge",
            public_knowledge="Public owner knowledge",
        )
        db.add_all([owner, echo])
        db.commit()

        updated = routes.update_echo(
            echo.id,
            EchoUpdate(local_avatar_id="daniel"),
            owner,
            db,
        )
        persisted = db.exec(select(Echo).where(Echo.id == echo.id)).one()

        assert updated.local_avatar_id == "daniel"
        assert persisted.local_avatar_id == "daniel"
        assert persisted.personality == "Professional"
        assert persisted.private_knowledge == "Private owner knowledge"
        assert persisted.public_knowledge == "Public owner knowledge"

        other = User(
            id=uuid4(),
            email="other-owner@example.com",
            name="Other",
            password_hash="unused",
        )
        db.add(other)
        db.commit()
        try:
            routes.update_echo(
                echo.id,
                EchoUpdate(local_avatar_id="emily"),
                other,
                db,
            )
        except HTTPException as error:
            assert error.status_code == 404
        else:
            raise AssertionError("Another owner must not change this ECHO's avatar.")
