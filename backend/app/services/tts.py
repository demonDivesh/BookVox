"""Server-side TTS provider interface (optional). The default browser voices live in the frontend."""
from dataclasses import dataclass
from typing import Protocol

import httpx

from app.core.config import Settings
from app.core.errors import ServiceUnavailable, Unprocessable, UpstreamError

MAX_TTS_CHARS = 4000


class TTSNotConfigured(ServiceUnavailable):
    code = "tts_not_configured"


class TTSProviderError(UpstreamError):
    code = "tts_provider_error"


@dataclass
class Audio:
    data: bytes
    media_type: str


class TTSProvider(Protocol):
    name: str
    configured: bool

    def voices(self) -> list[str]: ...
    def languages(self) -> list[str] | None: ...
    async def synthesize(self, text: str, *, voice: str | None, speed: float) -> Audio: ...


class DisabledTTS:
    name, configured = "none", False

    def voices(self): return []
    def languages(self): return None

    async def synthesize(self, text, *, voice, speed):
        raise TTSNotConfigured("No server-side TTS provider is configured. Browser voices are used instead.")


class OpenAICompatibleTTS:
    name, configured = "openai_compatible", True

    def __init__(self, s: Settings, client_factory=httpx.AsyncClient):
        self._s, self._cf = s, client_factory

    def voices(self): return [v.strip() for v in self._s.tts_voices.split(",") if v.strip()]

    def languages(self):
        langs = [v.strip() for v in self._s.tts_languages.split(",") if v.strip()]
        return langs or None  # None = provider-defined / not declared; we never guess

    async def synthesize(self, text, *, voice, speed):
        s = self._s
        if not text.strip() or len(text) > MAX_TTS_CHARS:
            raise Unprocessable(f"Text must be 1-{MAX_TTS_CHARS} characters.", code="invalid_tts_text")
        voice = voice or (self.voices()[0] if self.voices() else "alloy")
        try:
            async with self._cf(timeout=s.tts_timeout_s) as client:
                resp = await client.post(f"{s.tts_base_url.rstrip('/')}/audio/speech",
                                         headers={"Authorization": f"Bearer {s.tts_api_key.get_secret_value()}"},
                                         json={"model": s.tts_model, "voice": voice, "input": text,
                                               "speed": speed, "response_format": "mp3"})
        except httpx.TimeoutException:
            raise TTSProviderError("The voice provider timed out.", code="tts_timeout", status_code=504) from None
        except httpx.HTTPError:
            raise TTSProviderError("Could not reach the voice provider.", code="tts_unreachable") from None
        if resp.status_code in (401, 403):
            raise TTSProviderError("The voice provider rejected the API key.", code="tts_auth_failed")
        if resp.status_code >= 400:
            raise TTSProviderError(f"The voice provider returned an error (HTTP {resp.status_code}).")
        if not resp.content:
            raise TTSProviderError("The voice provider returned no audio.", code="tts_empty_audio")
        return Audio(resp.content, resp.headers.get("content-type", "audio/mpeg"))


def build_tts(s: Settings, client_factory=httpx.AsyncClient) -> TTSProvider:
    if s.tts_provider == "openai_compatible" and s.tts_api_key and s.tts_model:
        return OpenAICompatibleTTS(s, client_factory)
    return DisabledTTS()
