"""Per-owner role routing. No credentials in settings, prompts or exception messages."""

import hashlib
import json
import math
import os
import re
import socket
import threading
import time
from contextlib import contextmanager
from typing import Literal
from urllib.parse import urlsplit

import httpx
from pydantic import BaseModel, ConfigDict, Field, PrivateAttr, model_validator

from shiros.ai_credentials import (
    CredentialError,
    unlock,
)
from shiros.ai_credentials import (
    load_settings as load_settings,
)
from shiros.ai_credentials import (
    provider_state as provider_state,
)
from shiros.ai_credentials import (
    store_settings as store_settings,
)
from shiros.rag_plan import MODES

BASES = {
    "llama.cpp": "http://127.0.0.1",
    "opencode": "",
    "openai": "https://api.openai.com/v1",
    "deepseek": "https://api.deepseek.com",
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai",
    "anthropic": "https://api.anthropic.com/v1",
    "compatible": "",
    "custom": "",
}
ROLES = (
    "chat",
    "reason",
    "rewrite",
    "embedding",
    "rerank",
    "summary",
    "ocr",
    "vision",
    "transcription",
)
TRANSCRIPTION_PROVIDERS = {"openai", "compatible", "custom"}
OPENCODE_ROLES = {"chat", "reason", "rewrite", "summary"}
GRANTS = {
    "query",
    "history",
    "attachment",
    "memory",
    "knowledge",
    "file",
    "music",
    "art",
    "diary",
    "person",
    "conversation",
    "report",
    "finance",
}
_lock = threading.Lock()
_slots = {}


ReasoningEffort = Literal["", "minimal", "low", "medium", "high", "xhigh", "max", "none"]


class Profile(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    _credential: tuple[str, bytes] | None = PrivateAttr(default=None)
    provider: Literal[
        "llama.cpp", "opencode", "openai", "deepseek", "gemini", "anthropic", "compatible", "custom"
    ] = "llama.cpp"
    base: str = ""
    key_env: str = Field("", pattern=r"^(SHIROS_AI_[A-Z0-9_]{1,64})?$")
    model: str = Field("gemma3:4b-it-q4_K_M", min_length=1, max_length=200)
    window: int = Field(8192, ge=1024, le=4194304)
    output: int = Field(1024, ge=32, le=393216)
    temperature: float | None = Field(0.1, ge=0, le=2)
    timeout: float | None = Field(90, ge=1, le=1800)
    concurrency: int = Field(1, ge=1, le=32)
    retries: int = Field(0, ge=0, le=3)
    fallback: str = ""
    enabled: bool = False
    image_input: bool = False
    effort: ReasoningEffort = ""
    effort_levels: list[ReasoningEffort] = Field(default_factory=list, max_length=8)
    allow: set[str] = Field(default_factory=set)
    input_price: float | None = Field(None, ge=0)
    output_price: float | None = Field(None, ge=0)

    @property
    def managed_local(self):
        return self.provider == "llama.cpp" or (self.provider == "opencode" and not self.base)

    @property
    def endpoint(self):
        if self.managed_local:
            return BASES["llama.cpp"]
        return self.base.rstrip("/") or BASES[self.provider]

    @property
    def modern_gpt(self):
        return self.endpoint == BASES["openai"] and bool(
            re.match(r"^(?:gpt-[56](?:[.-]|$)|o[134](?:-|$))", self.model)
        )

    @property
    def deepseek_chat(self):
        # The official Chat Completions endpoint also accepts /v1 for OpenAI SDKs.
        base = BASES["deepseek"]
        return self.provider == "deepseek" or self.endpoint in {base, base + "/v1"}

    @model_validator(mode="after")
    def check(self):
        u = urlsplit(self.endpoint)
        if (
            self.allow - GRANTS
            or self.output >= self.window
            or not u.hostname
            or u.username
            or u.password
            or u.query
            or u.fragment
        ):
            raise ValueError("invalid profile")
        if self.managed_local:
            from shiros.local_gguf import MODELS

            if self.base or self.key_env or self.model not in MODELS or self.timeout is None:
                raise ValueError("invalid local profile")
        elif u.scheme != "https" and not (
            u.scheme == "http" and u.hostname in ("127.0.0.1", "::1")
        ):
            raise ValueError("HTTPS required")
        if "\\" in self.endpoint or any(c.isspace() for c in self.endpoint):
            raise ValueError("invalid endpoint")
        return self


class Resource(BaseModel):
    model_config = ConfigDict(extra="forbid")
    path: str = Field(min_length=1, max_length=300)
    content: str = Field(max_length=262144)
    enabled: bool = False


class Skill(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=120)
    content: str = Field(min_length=1, max_length=262144)
    enabled: bool = True
    resources: list[Resource] = Field(default_factory=list, max_length=256)

    def render(self):
        return "\n\n".join(
            [
                f"Skill · {self.name}\n{self.content}",
                *(f"{r.path}\n{r.content}" for r in self.resources if r.enabled),
            ]
        )


class Settings(BaseModel):
    system_prompt: str = Field("", max_length=64000)
    skills: list[Skill] = Field(default_factory=list, max_length=128)
    external_instructions: bool = False

    def instructions(self, external=False):
        if external and not self.external_instructions:
            return ""
        return "\n\n".join(
            filter(
                None,
                [
                    self.system_prompt.strip(),
                    *(s.render() for s in self.skills if s.enabled),
                ],
            )
        )

    model_config = ConfigDict(extra="forbid")
    mode: str = "auto"
    profiles: dict[str, Profile] = Field(
        default_factory=lambda: {
            "GGUF": Profile(enabled=True),
            "检索专用": Profile(
                enabled=True, model="shiros-retriever:4b", window=4096, output=192, temperature=0
            ),
        }
    )
    roles: dict[str, str] = Field(
        default_factory=lambda: {
            role: "GGUF" for role in ("chat", "reason", "summary", "vision", "ocr")
        }
    )

    @model_validator(mode="after")
    def valid(self):
        if self.mode not in MODES or set(self.roles) - set(ROLES) or "chat" not in self.roles:
            raise ValueError("invalid roles")
        if not all(re.fullmatch(r"[\w .-]{1,64}", k) for k in self.profiles):
            raise ValueError("invalid name")
        for name in [
            *self.roles.values(),
            *(p.fallback for p in self.profiles.values() if p.fallback),
        ]:
            if name not in self.profiles:
                raise ValueError("unknown profile")
        for role, name in self.roles.items():
            profile = self.profiles[name]
            if profile.provider == "opencode" and role not in OPENCODE_ROLES:
                raise ValueError("unsupported OpenCode role")
            if role == "transcription" and profile.provider not in TRANSCRIPTION_PROVIDERS:
                raise ValueError("unsupported transcription provider")
            if profile.managed_local:
                from shiros.local_gguf import BASE_MODEL

                if role in {"embedding", "rerank"} or (
                    role in {"vision", "ocr"} and profile.model != BASE_MODEL
                ):
                    raise ValueError("unsupported local role")
        return self


class PolicyDenied(RuntimeError):
    pass


class ModelError(RuntimeError):
    pass


def tokens(s):
    # Estimate conservatively for mixed scripts. Provider counters supersede this estimate.
    return math.ceil((len(s) + len(s.encode("utf8")) * 1.5) / 4)


def _ordered_rows(rows, count):
    """An upstream batch must contain each input position exactly once."""
    if not isinstance(rows, list) or len(rows) != count:
        raise ValueError()
    ordered = [None] * count
    for row in rows:
        index = row["index"]
        # JSON booleans compare equal to 0/1 in Python. Never coerce response indices.
        if type(index) is not int or not 0 <= index < count or ordered[index] is not None:
            raise ValueError()
        ordered[index] = row
    return ordered


@contextmanager
def _abort_stream(cancelled):
    """Interrupt the dedicated HTTP socket even before a provider returns headers."""
    if cancelled is None:
        yield {}
        return
    complete = threading.Event()
    sock = None

    def trace(name, info):
        nonlocal sock
        if name in ("connection.connect_tcp.complete", "connection.start_tls.complete"):
            connection = info.get("return_value")
            if connection is not None:
                sock = connection.get_extra_info("socket")
        if cancelled.is_set() and name.endswith("send_request_headers.started"):
            raise ModelError("stopped")

    def watch():
        while not complete.wait(0.15):
            if cancelled.is_set() and sock is not None:
                try:
                    sock.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass
                finally:
                    sock.close()
                return

    watcher = threading.Thread(target=watch, daemon=True)
    watcher.start()
    try:
        yield {"extensions": {"trace": trace}}
    finally:
        complete.set()
        watcher.join(0.5)


class Runtime:
    def __init__(self, settings=None):
        self.settings = settings or Settings()
        self.calls = []
        self.history_sources = set()
        self.inside_shircode = False
        self.continuation = []
        self.use_instructions = False
        self.on_summary = None
        self.on_reasoning = None
        self.prompt_cache_key = None
        self.cancel = None
        self.warnings = []

    def assigned(self, role):
        return role in self.settings.roles

    def profile(self, role):
        if role not in self.settings.roles:
            raise ModelError("unassigned")
        return self.settings.profiles[self.settings.roles[role]]

    def accepts_images(self, name):
        profile = self.settings.profiles[name]
        if not profile.enabled:
            return False
        if profile.managed_local:
            from shiros.local_gguf import BASE_MODEL

            return profile.model == BASE_MODEL
        return "attachment" in profile.allow and (
            profile.image_input or self.settings.roles.get("vision") == name
        )

    def space(self):
        p = self.profile("embedding")
        return "configured-v1/" + hashlib.sha256((p.endpoint + "\n" + p.model).encode()).hexdigest()

    def _request(self, p, role, kinds, body, path, stream=False):
        if "history" in kinds:
            kinds = kinds | self.history_sources
        if p.provider == "opencode" and role not in OPENCODE_ROLES:
            raise ModelError("unsupported_opencode_role")
        if p.managed_local:
            from shiros.local_gguf import runner

            if not p.enabled:
                raise PolicyDenied("disabled")
            if path != "/chat/completions":
                raise ModelError("unsupported_local_role")
            started = time.monotonic()
            options = {"cancel": self.cancel} if self.cancel is not None else {}
            vision = role in ("ocr", "vision") or (
                role == "chat" and isinstance(body["messages"][-1]["content"], list)
            )
            with runner(p, vision=vision, **options) as (endpoint, key, alias):
                wait_ms = round((time.monotonic() - started) * 1000)
                yield from self._send(
                    p, role, kinds, {**body, "model": alias}, path, stream, endpoint, key, wait_ms
                )
        else:
            yield from self._send(p, role, kinds, body, path, stream, p.endpoint, None)

    def _send(self, p, role, kinds, body, path, stream, endpoint, capability, wait_ms=0):
        if not p.enabled or (not capability and not kinds <= p.allow):
            raise PolicyDenied("outbound.scope_denied")
        key = os.environ.get(p.key_env, "") if p.key_env else ""
        if p.key_env and not key:
            raise ModelError("key_unavailable")
        if p._credential is not None:
            try:
                key = unlock(p._credential)
            except CredentialError:
                raise ModelError("key_unavailable") from None
        key = capability or key
        headers = {"Authorization": "Bearer " + key} if key else {}
        slot_key = (p.endpoint, p.model, p.concurrency)
        with _lock:
            slot = _slots.setdefault(slot_key, threading.BoundedSemaphore(p.concurrency))
        deadline = time.monotonic() + p.timeout if p.timeout else None
        while not slot.acquire(timeout=0.2):
            if self.cancel and self.cancel.is_set():
                raise ModelError("stopped")
            if deadline is not None and time.monotonic() >= deadline:
                raise ModelError("queue_timeout")
        started = time.monotonic()
        call = dict(
            role=role,
            model=p.model,
            provider=p.provider,
            scope=sorted(kinds),
            input=None,
            output=None,
            cost=None,
            status="interrupted",
        )
        self.calls.append(call)
        try:
            sent = False
            for attempt in range(p.retries + 1):
                if self.cancel and self.cancel.is_set():
                    raise ModelError("stopped")
                try:
                    with httpx.Client(
                        trust_env=False,
                        timeout=p.timeout or httpx.Timeout(30, read=None),
                        follow_redirects=False,
                    ) as client:
                        upload = (
                            {"data": {"model": p.model}, "files": {"file": body}}
                            if path == "/audio/transcriptions"
                            else {"json": body}
                        )
                        with (
                            _abort_stream(self.cancel) as options,
                            client.stream(
                                "POST", endpoint + path, headers=headers, **upload, **options
                            ) as response,
                        ):
                            response.raise_for_status()
                            if not stream:
                                events = [response.read().decode()]
                            else:
                                events = response.iter_lines()
                            done = False
                            for line in events:
                                if self.cancel and self.cancel.is_set():
                                    raise ModelError("stopped")
                                if not line or line.startswith(":"):
                                    continue
                                if stream and not line.startswith("data:"):
                                    continue
                                line = line.removeprefix("data:").strip()
                                if line == "[DONE]":
                                    done = True
                                    break
                                d = json.loads(line)
                                if d.get("error"):
                                    raise ModelError("provider_error")
                                usage = d.get("usage") or {}
                                for name, metric in [
                                    ("input", "prompt_tokens"),
                                    ("output", "completion_tokens"),
                                ]:
                                    count = usage.get(metric)
                                    if isinstance(count, int):
                                        call[name] = count
                                cached = (usage.get("prompt_tokens_details") or {}).get(
                                    "cached_tokens", usage.get("prompt_cache_hit_tokens")
                                )
                                if type(cached) is int and cached >= 0:
                                    call["cached"] = cached
                                for choice in d.get("choices", []):
                                    if finish := choice.get("finish_reason"):
                                        done = True
                                        if finish == "length":
                                            self.warnings.append(role + ".output_limit")
                                # Only published summaries are kept with the call receipt.
                                if role == "chat":
                                    first = (d.get("choices") or [{}])[0]
                                    summary = (first.get("delta") or {}).get("reasoning_summary")
                                    if isinstance(summary, str) and summary:
                                        call["reasoning_summary"] = (
                                            call.get("reasoning_summary", "") + summary
                                        )[:8192]
                                sent = True
                                yield d
                            if stream and not done:
                                raise ModelError("incomplete_stream")
                    call["status"] = "ok"
                    return
                except (
                    httpx.HTTPError,
                    ValueError,
                    KeyError,
                    TypeError,
                    IndexError,
                    AttributeError,
                ) as exc:
                    if self.cancel and self.cancel.is_set():
                        raise ModelError("stopped") from None
                    if sent or attempt >= p.retries:
                        raise ModelError(type(exc).__name__) from None
                    time.sleep(0.3 * 2**attempt)
        finally:
            slot.release()
            call["ms"] = round((time.monotonic() - started) * 1000)
            if p.managed_local:
                call["load_and_queue_ms"] = wait_ms
                call["ms"] += wait_ms
                call["cost"] = 0
            elif None not in (p.input_price, p.output_price, call["input"], call["output"]):
                call["cost"] = (
                    p.input_price * call["input"] + p.output_price * call["output"]
                ) / 1e6

    def chat(self, role, system, prompt, kinds, limit=None, schema=None, image=None):
        if role == "transcription":
            raise ModelError("transcription.requires_audio")
        p = self.profile(role)
        if image:
            kinds = kinds | {"attachment"}
        emitted = False
        answered = False
        # Original images stay with the selected model, even if it fails.
        fallback = (
            self.settings.profiles[p.fallback]
            if p.fallback and not (image and role == "chat")
            else None
        )
        for profile in [p] + ([fallback] if fallback else []):
            try:
                out = min(limit or profile.output, profile.output)
                custom = (
                    self.settings.instructions(not profile.managed_local)
                    if self.use_instructions
                    else ""
                )
                if custom and not profile.managed_local:
                    from shiros.knowledge_base import _check_no_secrets

                    _check_no_secrets(custom)
                base_system = system + ("\n\n" + custom if custom else "")
                history_tokens = sum(tokens(m["content"]) + 5 for m in self.continuation)
                if tokens(base_system + prompt) + history_tokens + out + 128 > profile.window:
                    raise ModelError("context_overflow")
                user = dict(role="user", content=prompt)
                if image:
                    images = image if isinstance(image, list) else [image]
                    user["content"] = [
                        dict(type="text", text=prompt),
                        *(dict(type="image_url", image_url={"url": value}) for value in images),
                    ]
                body = dict(
                    model=profile.model,
                    stream=True,
                    temperature=profile.temperature,
                    max_tokens=out,
                    messages=[dict(role="system", content=base_system), user, *self.continuation],
                )
                if profile.modern_gpt or profile.temperature is None:
                    body.pop("temperature")
                if profile.modern_gpt:
                    body["max_completion_tokens"] = body.pop("max_tokens")
                if profile.deepseek_chat and profile.effort:
                    if profile.effort == "none":
                        body["thinking"] = {"type": "disabled"}
                    else:
                        body["thinking"] = {"type": "enabled"}
                        body["reasoning_effort"] = profile.effort
                        body.pop("temperature", None)
                elif profile.effort and not profile.managed_local:
                    body["reasoning_effort"] = profile.effort
                if self.prompt_cache_key and profile.endpoint == BASES["openai"]:
                    body["prompt_cache_key"] = self.prompt_cache_key
                path = "/chat/completions"
                if schema and profile.managed_local:
                    body["response_format"] = {"type": "json_object", "schema": schema}
                if profile.provider != "anthropic":
                    body["stream_options"] = {"include_usage": True}

                def chunks(profile=profile, body=body, path=path):
                    for d in self._request(profile, role, kinds, body, path, True):
                        choices = d.get("choices") or [{}]
                        delta = choices[0].get("delta") or {}
                        if delta.get("tool_calls") or delta.get("function_call"):
                            raise ModelError("unexpected_tool_call")
                        # Wake the UI even on process-only SSE frames. Never mix these
                        # channels into the answer, tool inputs or conversation replay.
                        if role == "chat":
                            summary = delta.get("reasoning_summary")
                            reasoning = (
                                delta.get("reasoning_content") if profile.deepseek_chat else None
                            )
                            updated = False
                            if self.on_summary and isinstance(summary, str) and summary:
                                self.on_summary(summary)
                                updated = True
                            if self.on_reasoning and isinstance(reasoning, str) and reasoning:
                                self.on_reasoning(reasoning)
                                updated = True
                            if updated:
                                yield ""
                        chunk = delta.get("content")
                        if isinstance(chunk, str) and chunk:
                            yield chunk

                if profile.provider == "opencode" and not self.inside_shircode:
                    from shiros.shircode_core import text_session

                    requested = kinds | (self.history_sources if "history" in kinds else set())
                    if not profile.enabled or (
                        not profile.managed_local and not requested <= profile.allow
                    ):
                        raise PolicyDenied("outbound.scope_denied")
                    parts = text_session(chunks)
                else:
                    parts = chunks()
                for chunk in parts:
                    emitted = True
                    answered |= bool(chunk)
                    yield chunk
                if not answered:
                    raise ModelError("empty_result")
                return
            except (PolicyDenied, ModelError) as exc:
                self.warnings.append(role + "." + str(exc))
                if emitted or profile is not p or not fallback or isinstance(exc, PolicyDenied):
                    raise

    def complete(self, *args, **kwargs):
        return "".join(self.chat(*args, **kwargs))

    def transcribe(self, raw: bytes, extension: str, mime: str) -> str:
        """Use the assigned audio endpoint without forwarding the original filename."""
        profile = self.profile("transcription")
        if profile.provider not in TRANSCRIPTION_PROVIDERS:
            raise ModelError("unsupported_transcription_provider")
        (data,) = self._request(  # type: ignore[no-untyped-call]
            profile,
            "transcription",
            {"attachment"},
            ("audio." + extension, raw, mime),
            "/audio/transcriptions",
        )
        transcript = data.get("text")
        if not isinstance(transcript, str):
            raise ModelError("transcription_shape")
        return transcript

    def embed(self, values, kinds):
        p = self.profile("embedding")
        try:
            (d,) = self._request(
                p,
                "embedding",
                kinds,
                dict(model=p.model, input=values),
                "/embeddings",
            )
            result = [x["embedding"] for x in _ordered_rows(d["data"], len(values))]
            if not result or any(
                not isinstance(v, list)
                or not v
                or len(v) != len(result[0])
                or not all(type(x) in (int, float) and math.isfinite(x) for x in v)
                for v in result
            ):
                raise ValueError()
            return result
        except (KeyError, IndexError, OverflowError, TypeError, ValueError):
            raise ModelError("embedding_shape") from None

    def rerank(self, q, docs, kinds):
        p = self.profile("rerank")
        try:
            (d,) = self._request(
                p,
                "rerank",
                kinds,
                dict(model=p.model, query=q, documents=docs, top_n=len(docs)),
                "/rerank",
            )
            scores = [r["relevance_score"] for r in _ordered_rows(d["results"], len(docs))]
            if any(isinstance(x, bool) for x in scores):
                raise ValueError()
            result = [float(x) for x in scores]
            if not all(math.isfinite(x) for x in result):
                raise ValueError()
            return result
        except (KeyError, IndexError, OverflowError, TypeError, ValueError):
            raise ModelError("rerank_shape") from None
