"""Model discovery tests use an isolated HTTP transport."""

import httpx
import pytest

from shiros.ai_models import ModelError, Profile
from shiros.model_catalog import CatalogRequest, discover


def test_models_follow_pages_and_do_not_forward_secrets(monkeypatch):
    calls = []

    def respond(_, request):
        assert request.headers["authorization"] == "Bearer temporary-token"
        calls.append(request)
        if len(calls) == 1:
            return httpx.Response(
                200,
                json={
                    "data": [
                        {
                            "id": "first",
                            "context_length": 200000,
                            "max_output_tokens": 384000,
                            "supported_reasoning_efforts": ["low", "high", "bogus"],
                            "input_modalities": ["image", "text"],
                        }
                    ],
                    "has_more": True,
                    "last_id": "first",
                },
            )
        assert request.url.params["after"] == "first"
        return httpx.Response(
            200, json={"data": [{"id": "second"}, {"id": "secret-temporary-token"}, {"id": ""}]}
        )

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", respond)
    result = discover(CatalogRequest(provider="openai", auth="key", key="temporary-token"), None)
    assert len(calls) == 2
    assert result["models"] == [
        dict(id="first", window=200000, output=384000, images=True, efforts=["low", "high"]),
        dict(id="second"),
    ]


def test_never_send_stored_key_to_different_endpoint():
    profile = Profile(provider="openai")
    profile._credential = ("fake", b"key")
    with pytest.raises(ModelError, match="key_unavailable"):
        discover(
            CatalogRequest(provider="openai", base="https://else.invalid/v1", auth="stored"),
            profile,
        )


def test_models_do_not_follow_redirects(monkeypatch):
    calls = []

    def respond(_, request):
        calls.append(request)
        return httpx.Response(307, headers={"location": "https://else.invalid"})

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", respond)
    with pytest.raises(ModelError, match="catalog.invalid"):
        discover(CatalogRequest(provider="openai", auth="key", key="fake"), None)
    assert len(calls) == 1
