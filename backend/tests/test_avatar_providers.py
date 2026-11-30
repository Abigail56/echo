from types import SimpleNamespace

from app.core.config import Settings
from app.services.avatar_providers import avatar_provider_registry


def test_default_avatar_provider_is_local(monkeypatch):
    monkeypatch.delenv("AVATAR_PROVIDER", raising=False)

    config = Settings(_env_file=None, JWT_SECRET_KEY="test-secret")

    assert config.AVATAR_PROVIDER == "local"


def test_local_engine_is_nonbillable_and_premium_engines_remain_optional():
    providers = avatar_provider_registry(SimpleNamespace(
        LIVEAVATAR_API_KEY="configured",
        LIVEAVATAR_ENABLED=True,
        TAVUS_API_KEY="configured",
        TAVUS_PAL_ID="configured",
        TAVUS_ENABLED=True,
    ))

    local = providers["local"]
    assert local["available"] is True
    assert local["billable"] is False
    assert local["capabilities"]["text_conversation"] is True
    assert local["capabilities"]["speech_synthesis"] is True
    assert local["capabilities"]["speech_recognition"] is False
    assert local["capabilities"]["live_video"] is False

    for provider_id in ("liveavatar", "tavus"):
        premium = providers[provider_id]
        assert premium["enabled"] is True
        assert premium["configured"] is True
        assert premium["billable"] is True
