import pytest
from fastapi.testclient import TestClient

from app.core.origins import configured_frontend_origins


def test_configured_frontend_origins_includes_additional_origins():
    assert configured_frontend_origins(
        "https://studio.example.com",
        " https://review.example.com,https://studio.example.com ",
    ) == ("https://studio.example.com", "https://review.example.com")


def test_configured_frontend_origins_normalizes_default_ports_and_trailing_slashes():
    assert configured_frontend_origins(
        "https://STUDIO.example.com:443/",
        "http://localhost:80/",
    ) == ("https://studio.example.com", "http://localhost")


@pytest.mark.parametrize(
    "origin",
    [
        "https://studio.example.com/path",
        "https://user@studio.example.com",
        "http://studio.example.com",
        "*",
    ],
)
def test_configured_frontend_origins_rejects_non_origin_or_insecure_values(origin):
    with pytest.raises(ValueError):
        configured_frontend_origins("https://studio.example.com", origin)


def test_configured_frontend_origins_requires_a_primary_or_additional_origin():
    with pytest.raises(ValueError):
        configured_frontend_origins(" ", " , ")


def test_write_guard_accepts_only_configured_origins(monkeypatch):
    import app.main as main

    public_origin = "https://review.example.com"
    monkeypatch.setattr(main, "frontend_origins", (public_origin,))
    client = TestClient(main.app)

    allowed = client.post(
        "/api/v1/health",
        headers={"Origin": public_origin},
        json={},
    )
    rejected = client.post(
        "/api/v1/health",
        headers={"Origin": "https://unlisted.example.com"},
        json={},
    )

    assert allowed.status_code == 405
    assert rejected.status_code == 403


def test_write_guard_rejects_cookie_authenticated_request_without_origin():
    from app.main import app

    client = TestClient(app)
    response = client.post(
        "/api/v1/health",
        headers={"Cookie": "echo_session=opaque"},
        json={},
    )

    assert response.status_code == 403


def test_cors_preflight_allows_liveavatar_preference_put():
    import app.main as main

    origin = main.frontend_origins[0]
    client = TestClient(main.app)
    response = client.options(
        "/api/v1/avatar/live/preference",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "PUT",
            "Access-Control-Request-Headers": "content-type",
        },
    )

    assert response.status_code == 200
    assert "PUT" in response.headers["access-control-allow-methods"]
