"""No account, network, desktop credential, or database is required for these checks."""

from datetime import datetime

import httpx
import pytest

from shiros import model_balance as service
from shiros import model_catalog
from shiros.ai_models import ModelError, Profile
from shiros.model_catalog import CatalogRequest

ROW = {
    "currency": "CNY",
    "total_balance": "23.12345600",
    "granted_balance": "3.12345600",
    "topped_up_balance": "20.00",
}
INFO = {"is_available": True, "balance_infos": [ROW]}


def draft(**kwargs):
    return CatalogRequest(**({"provider": "deepseek", "auth": "key", "key": "fake"} | kwargs))


@pytest.fixture(autouse=True)
def network(monkeypatch):
    monkeypatch.setattr(service, "_cache", {})
    client = httpx.Client
    calls = []
    responses = []

    def respond(request):
        calls.append(request)
        assert request.method == "GET"
        assert str(request.url) == "https://api.deepseek.com/user/balance"
        assert request.headers["Authorization"].startswith("Bearer fake")
        if responses:
            return responses.pop(0)
        return httpx.Response(200, json=INFO)

    def fake_client(**kwargs):
        assert kwargs.get("follow_redirects") is False
        assert kwargs.get("trust_env") is False
        return client(transport=httpx.MockTransport(respond), **kwargs)

    monkeypatch.setattr(httpx, "Client", fake_client)
    return calls, responses


def test_draft_binds_official_balance_url_and_preserves_precision(network):
    calls, responses = network
    rows = [ROW, dict(ROW, currency="USD", total_balance="-0.00001")]
    responses.append(
        httpx.Response(
            200,
            json={"is_available": False, "balance_infos": [dict(r, debug="fake") for r in rows]},
        )
    )
    result = service.balance(
        draft(provider="compatible", base="https://api.deepseek.com/v1/"), None
    )
    assert len(calls) == 1 and calls[0].headers["Authorization"] == "Bearer fake"
    assert result["balance_infos"] == rows and "fake" not in str(result)
    assert result["is_available"] is False and result["cached"] is False
    assert datetime.fromisoformat(result["checked_at"]).tzinfo is not None


def test_opencode_official_route_only(network):
    with pytest.raises(ModelError, match="balance.unsupported"):
        service.balance(draft(provider="opencode"), None)
    assert service.balance(draft(provider="opencode", base="https://api.deepseek.com"), None)[
        "is_available"
    ]
    assert len(network[0]) == 1


@pytest.mark.parametrize(
    "base",
    [
        "https://api.deepseek.com.evil.invalid",
        "https://api.deepseek.com@evil.invalid",
        "https://api.deepseek.com/other",
        "https://api.deepseek.com:9000",
        "http://127.0.0.1",
        "https://unofficial.invalid/v1",
    ],
)
def test_refuses_third_party_before_resolving_keys(network, monkeypatch, base):
    monkeypatch.setattr(CatalogRequest, "credentials", lambda *args: pytest.fail("unexpected key"))
    with pytest.raises(ModelError, match="balance.unsupported"):
        service.balance(draft(base=base), None)
    assert not network[0]


def test_cache_requires_credentials_respects_expiry_rotation_and_force(network, monkeypatch):
    now = 100
    monkeypatch.setattr(service, "monotonic", lambda: now)
    value = service.balance(draft(), None)
    value["balance_infos"][0]["currency"] = "USD"
    assert service.balance(draft(), None)["balance_infos"] == [ROW]
    with pytest.raises(ModelError, match="key_unavailable"):
        service.balance(draft(auth="stored", key=None), None)
    assert service.balance(draft(), None)["cached"]
    assert not service.balance(draft(), None, force=True)["cached"]
    assert not service.balance(draft(key="fake2"), None)["cached"]
    now += 60
    assert not service.balance(draft(), None)["cached"]
    assert len(network[0]) == 4


def test_saved_key_and_environment_are_bound_to_original_profile(network, monkeypatch):
    saved = Profile(provider="deepseek")
    saved._credential = ("blob", b"binding")
    monkeypatch.setattr(model_catalog, "unlock", lambda token: "fake-dpapi")
    assert service.balance(None, saved)["is_available"]
    with pytest.raises(ModelError, match="key_unavailable"):
        service.balance(draft(auth="stored", key=None, base="https://api.deepseek.com/v1"), saved)
    env = Profile(provider="deepseek", key_env="SHIROS_AI_EXAMPLE")
    monkeypatch.setenv(env.key_env, "fake-env")
    assert service.balance(None, env)["is_available"]
    with pytest.raises(ModelError, match="catalog.save_env"):
        service.balance(draft(auth="env", key_env="SHIROS_AI_OTHER", key=None), env)
    assert [r.headers["authorization"] for r in network[0]] == [
        "Bearer fake-dpapi",
        "Bearer fake-env",
    ]


@pytest.mark.parametrize(
    ("status", "error"),
    [
        (307, "balance.unavailable"),
        (401, "balance.auth"),
        (403, "balance.auth"),
        (429, "balance.rate_limit"),
        (500, "balance.unavailable"),
    ],
)
def test_never_follows_redirects_or_exposes_provider_errors(network, status, error):
    calls, responses = network
    responses.append(
        httpx.Response(status, text="fake secret", headers={"Location": "https://evil.invalid"})
    )
    with pytest.raises(ModelError) as exc:
        service.balance(draft(), None)
    assert len(calls) == 1 and str(exc.value) == error
    assert not service.balance(draft(), None)["cached"]


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"is_available": "false", "balance_infos": []},
        {"is_available": True, "balance_infos": []},
        dict(INFO, balance_infos=[ROW, ROW]),
        dict(INFO, balance_infos=[dict(ROW, currency="EUR")]),
        dict(INFO, balance_infos=[dict(ROW, total_balance="not an amount")]),
        dict(INFO, balance_infos=[dict(ROW, granted_balance=None)]),
        dict(INFO, balance_infos=[dict(ROW, topped_up_balance="<script>")]),
    ],
)
def test_invalid_response_is_never_treated_as_zero(network, payload):
    network[1].append(httpx.Response(200, json=payload))
    with pytest.raises(ModelError, match="balance.invalid"):
        service.balance(draft(), None)
