"""Provider-independent LLM access. Add a provider by implementing `LLMProvider`."""
from dataclasses import dataclass
from typing import Protocol

import httpx

from app.core.config import Settings
from app.core.errors import AppError, ServiceUnavailable, UpstreamError


@dataclass
class LLMMessage:
    role: str  # system | user | assistant
    content: str


class LLMNotConfigured(ServiceUnavailable):
    code = "llm_not_configured"


class LLMProviderError(UpstreamError):
    code = "llm_provider_error"


class LLMProvider(Protocol):
    name: str
    model: str

    async def complete(self, messages: list[LLMMessage], *, max_tokens: int, temperature: float = 0.3) -> str: ...


def _provider_message(resp: httpx.Response, secret: str) -> str | None:
    """The provider's own error text (e.g. 'not a valid model ID'), with the API key redacted."""
    try:
        body = resp.json()
    except ValueError:
        return None
    err = body.get("error") if isinstance(body, dict) else None
    msg = err.get("message") if isinstance(err, dict) else err
    if not isinstance(msg, str) or not msg.strip():
        return None
    return (msg.replace(secret, "***") if secret else msg).strip()[:200]


def _raise_for_status(resp: httpx.Response, secret: str = "") -> None:
    s = resp.status_code
    if s < 400:
        return
    detail = _provider_message(resp, secret)
    details = {"status": s, **({"provider_message": detail} if detail else {})}
    if s in (401, 403):
        raise LLMProviderError("The AI provider rejected the API key. Check BOOKVOX_LLM_API_KEY.",
                               code="llm_auth_failed", details=details)
    if s == 402:
        raise LLMProviderError("The AI provider reports insufficient credits or a billing problem.",
                               code="llm_payment_required", details=details)
    if s == 429:
        raise AppError("The AI provider rate limit was reached. Try again shortly.", code="llm_rate_limited",
                       status_code=429, details=details)
    if s == 404:
        raise LLMProviderError("The AI provider could not find the model or endpoint. "
                               "Check BOOKVOX_LLM_MODEL and BOOKVOX_LLM_BASE_URL.",
                               code="llm_model_not_found", details=details)
    if s == 400:
        raise LLMProviderError("The AI provider rejected the request" + (f": {detail}" if detail else ".")
                               + " (is BOOKVOX_LLM_MODEL a valid model id?)", code="llm_bad_request", details=details)
    raise LLMProviderError(f"The AI provider returned an error (HTTP {s}).", details=details)


async def _post(client_factory, url: str, headers: dict, payload: dict, timeout: float, secret: str = "") -> dict:
    try:
        async with client_factory(timeout=timeout) as client:
            resp = await client.post(url, headers=headers, json=payload)
    except httpx.TimeoutException:
        raise LLMProviderError("The AI provider timed out.", code="llm_timeout", status_code=504) from None
    except httpx.HTTPError:
        raise LLMProviderError("Could not reach the AI provider.", code="llm_unreachable") from None
    _raise_for_status(resp, secret)
    try:
        return resp.json()
    except ValueError:
        raise LLMProviderError("The AI provider returned an unreadable response.", code="llm_bad_response") from None


class OpenAICompatibleLLM:
    name = "openai_compatible"

    def __init__(self, s: Settings, client_factory=httpx.AsyncClient):
        self.model, self._s, self._cf = s.llm_model, s, client_factory

    async def complete(self, messages, *, max_tokens, temperature=0.3) -> str:
        s = self._s
        data = await _post(self._cf, f"{s.llm_base_url.rstrip('/')}/chat/completions",
                           {"Authorization": f"Bearer {s.llm_api_key.get_secret_value()}"},
                           {"model": self.model, "max_tokens": max_tokens, "temperature": temperature,
                            "messages": [{"role": m.role, "content": m.content} for m in messages]}, s.llm_timeout_s,
                           s.llm_api_key.get_secret_value())
        try:
            text = data["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError):
            raise LLMProviderError("The AI provider returned an unexpected response shape.", code="llm_bad_response") from None
        if not isinstance(text, str) or not text.strip():
            raise LLMProviderError("The AI provider returned an empty answer.", code="llm_empty_response")
        return text.strip()


class AnthropicLLM:
    name = "anthropic"

    def __init__(self, s: Settings, client_factory=httpx.AsyncClient):
        self.model, self._s, self._cf = s.llm_model, s, client_factory

    async def complete(self, messages, *, max_tokens, temperature=0.3) -> str:
        s = self._s
        base = s.llm_base_url if "anthropic" in s.llm_base_url else "https://api.anthropic.com/v1"
        system = "\n\n".join(m.content for m in messages if m.role == "system")
        data = await _post(self._cf, f"{base.rstrip('/')}/messages",
                           {"x-api-key": s.llm_api_key.get_secret_value(), "anthropic-version": "2023-06-01"},
                           {"model": self.model, "max_tokens": max_tokens, "temperature": temperature,
                            "system": system,
                            "messages": [{"role": m.role, "content": m.content} for m in messages if m.role != "system"]},
                           s.llm_timeout_s, s.llm_api_key.get_secret_value())
        try:
            text = "".join(b["text"] for b in data["content"] if b.get("type") == "text")
        except (KeyError, TypeError):
            raise LLMProviderError("The AI provider returned an unexpected response shape.", code="llm_bad_response") from None
        if not text.strip():
            raise LLMProviderError("The AI provider returned an empty answer.", code="llm_empty_response")
        return text.strip()


class UnconfiguredLLM:
    name, model = "none", ""

    def __init__(self, missing: list[str] | None = None):
        self.missing = missing or ["BOOKVOX_LLM_API_KEY", "BOOKVOX_LLM_MODEL"]

    async def complete(self, messages, *, max_tokens, temperature=0.3) -> str:
        raise LLMNotConfigured(f"AI features are not configured. Missing: {', '.join(self.missing)} (see README).",
                               details={"missing": self.missing})


def build_llm(s: Settings, client_factory=httpx.AsyncClient) -> LLMProvider:
    if not s.llm_configured:
        return UnconfiguredLLM(s.llm_missing)
    providers = {"openai_compatible": OpenAICompatibleLLM, "anthropic": AnthropicLLM}
    cls = providers.get(s.llm_provider)
    return cls(s, client_factory) if cls else UnconfiguredLLM([f"BOOKVOX_LLM_PROVIDER (unknown value '{s.llm_provider}')"])


async def diagnose_llm(llm: LLMProvider) -> dict:
    """Send a tiny real request and report the outcome in a UI/CLI friendly shape (never raises)."""
    base = {"provider": llm.name, "model": llm.model or None}
    try:
        reply = await llm.complete([LLMMessage("user", "Reply with the single word OK.")], max_tokens=16, temperature=0)
    except AppError as e:
        return {**base, "ok": False, "code": e.code, "message": e.message, "details": e.details}
    return {**base, "ok": True, "reply": reply[:80]}
