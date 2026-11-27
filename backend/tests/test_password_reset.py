import hashlib
from types import SimpleNamespace
from urllib.parse import parse_qs, urlparse
from uuid import uuid4

import pytest
from fastapi import HTTPException, Request
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine, select

from app.api import routes
from app.core.auth import hash_password, verify_password
from app.models.entities import PasswordResetToken, User


def make_session():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(engine)
    return Session(engine)


def make_request():
    return Request({
        "type": "http",
        "method": "POST",
        "path": "/api/v1/auth/password-reset",
        "headers": [],
        "client": ("127.0.0.1", 1234),
    })


def smtp_settings():
    return SimpleNamespace(
        SMTP_HOST="smtp.example.test",
        SMTP_PORT=587,
        SMTP_USERNAME="echo",
        SMTP_PASSWORD="secret",
        SMTP_FROM="ECHO <noreply@example.test>",
        SMTP_USE_SSL=False,
        FRONTEND_URL="https://echo.example.test",
    )


def test_reset_request_sends_link_and_stores_only_token_hash(monkeypatch):
    db = make_session()
    user = User(
        id=uuid4(),
        email="person@example.com",
        name="Person",
        password_hash=hash_password("OldPassword123"),
    )
    db.add(user)
    db.commit()
    sent = []

    monkeypatch.setattr(routes, "limit", lambda *args: None)
    monkeypatch.setattr(routes, "settings", smtp_settings)
    monkeypatch.setattr(
        routes,
        "send_password_reset_email",
        lambda recipient, reset_url: sent.append((recipient, reset_url)),
    )

    response = routes.request_password_reset(
        routes.PasswordResetRequest(email="person@example.com"),
        make_request(),
        db,
    )

    assert response["message"] == routes.PASSWORD_RESET_MESSAGE
    assert len(sent) == 1
    assert sent[0][0] == "person@example.com"
    raw_token = parse_qs(urlparse(sent[0][1]).query)["token"][0]
    saved_token = db.exec(select(PasswordResetToken)).one()
    assert saved_token.token_hash == hashlib.sha256(raw_token.encode()).hexdigest()
    assert raw_token not in saved_token.token_hash


def test_password_reset_is_single_use_and_invalidates_sessions(monkeypatch):
    db = make_session()
    user = User(
        id=uuid4(),
        email="person@example.com",
        name="Person",
        password_hash=hash_password("OldPassword123"),
        session_version=4,
    )
    raw_token = "A" * 43
    db.add(user)
    db.add(
        PasswordResetToken(
            user_id=user.id,
            token_hash=hashlib.sha256(raw_token.encode()).hexdigest(),
            expires_at=4_000_000_000,
        )
    )
    db.commit()
    monkeypatch.setattr(routes, "limit", lambda *args: None)

    response = routes.confirm_password_reset(
        routes.PasswordResetConfirm(token=raw_token, password="NewPassword123"),
        make_request(),
        db,
    )

    db.refresh(user)
    assert response["message"] == "Password updated. Sign in with your new password."
    assert verify_password("NewPassword123", user.password_hash)
    assert user.session_version == 5
    assert db.exec(select(PasswordResetToken)).all() == []

    with pytest.raises(HTTPException) as exc_info:
        routes.confirm_password_reset(
            routes.PasswordResetConfirm(token=raw_token, password="NewPassword456"),
            make_request(),
            db,
        )
    assert exc_info.value.status_code == 400


def test_reset_request_reports_missing_smtp_configuration(monkeypatch):
    db = make_session()
    monkeypatch.setattr(routes, "limit", lambda *args: None)
    monkeypatch.setattr(
        routes,
        "settings",
        lambda: SimpleNamespace(SMTP_HOST="", SMTP_FROM="", SMTP_USERNAME="", SMTP_PASSWORD=""),
    )

    with pytest.raises(HTTPException) as exc_info:
        routes.request_password_reset(
            routes.PasswordResetRequest(email="person@example.com"),
            make_request(),
            db,
        )
    assert exc_info.value.status_code == 503
    assert "not configured" in exc_info.value.detail


def test_reset_request_does_not_disclose_unknown_email(monkeypatch):
    db = make_session()
    monkeypatch.setattr(routes, "limit", lambda *args: None)
    monkeypatch.setattr(routes, "settings", smtp_settings)
    monkeypatch.setattr(
        routes,
        "send_password_reset_email",
        lambda *args: pytest.fail("No email should be sent for an unknown account"),
    )

    response = routes.request_password_reset(
        routes.PasswordResetRequest(email="unknown@example.com"),
        make_request(),
        db,
    )

    assert response["message"] == routes.PASSWORD_RESET_MESSAGE
