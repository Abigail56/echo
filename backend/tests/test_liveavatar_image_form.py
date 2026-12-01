from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

from app.core.auth import current_user
from app.core.db import session_dep
from app.models.entities import User
import app.api.live_avatar as live_avatar


@pytest.mark.parametrize(
    ("resolution", "expected_status", "expected_provider_resolution"),
    [
        ("720", 201, 720),
        ("1080", 201, 1080),
        ("480", 422, None),
    ],
)
def test_liveavatar_image_form_accepts_only_supported_integer_resolutions(
    monkeypatch,
    resolution,
    expected_status,
    expected_provider_resolution,
):
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(engine)
    user = User(
        id=uuid4(),
        email="liveavatar-image-test@example.com",
        name="Avatar Test",
        password_hash="unused",
    )
    with Session(engine, expire_on_commit=False) as db:
        db.add(user)
        db.commit()

    app = FastAPI()
    app.include_router(live_avatar.router, prefix="/api/v1")
    app.dependency_overrides[current_user] = lambda: user

    def override_session():
        with Session(engine) as db:
            yield db

    app.dependency_overrides[session_dep] = override_session
    requested_resolutions = []

    async def create_provider_avatar(_file, requested_resolution, _emotion):
        requested_resolutions.append(requested_resolution)
        return {"id": "test-provider-avatar", "name": "Test avatar", "status": "INIT"}

    monkeypatch.setattr(live_avatar, "create_liveavatar_image", create_provider_avatar)
    monkeypatch.setattr(live_avatar, "limit", lambda *_args: None)

    with TestClient(app) as client:
        response = client.post(
            "/api/v1/avatar/live/avatars/image",
            files={"file": ("avatar.jpg", b"test image", "image/jpeg")},
            data={"consent": "true", "resolution": resolution},
        )

    assert response.status_code == expected_status
    assert requested_resolutions == (
        [expected_provider_resolution] if expected_provider_resolution is not None else []
    )
