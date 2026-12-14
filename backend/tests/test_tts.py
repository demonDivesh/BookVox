import httpx
import pytest

from app.core.config import Settings
from app.core.errors import AppError, Unprocessable
from app.services.tts import DisabledTTS, OpenAICompatibleTTS, TTSNotConfigured, build_tts


def cfg(**kw):
    return Settings(tts_provider="openai_compatible", tts_api_key="tts-secret", tts_model="tts-1",
                    tts_voices="alloy, nova", **kw)


def factory(handler):
    return lambda **kw: httpx.AsyncClient(transport=httpx.MockTransport(handler), **kw)


def test_build_tts_defaults_to_disabled_and_never_guesses_languages():
    assert isinstance(build_tts(Settings()), DisabledTTS)
    assert isinstance(build_tts(Settings(tts_provider="openai_compatible")), DisabledTTS)  # missing key/model
    p = OpenAICompatibleTTS(cfg())
    assert p.voices() == ["alloy", "nova"] and p.languages() is None
    assert OpenAICompatibleTTS(cfg(tts_languages="en-US, hi-IN")).languages() == ["en-US", "hi-IN"]


async def test_disabled_tts_raises_clear_error():
    with pytest.raises(TTSNotConfigured):
        await DisabledTTS().synthesize("hello", voice=None, speed=1)


async def test_synthesize_success_and_payload():
    seen = {}

    def h(req):
        seen["json"], seen["auth"] = req.read(), req.headers["authorization"]
        return httpx.Response(200, content=b"ID3audio", headers={"content-type": "audio/mpeg"})

    audio = await OpenAICompatibleTTS(cfg(), factory(h)).synthesize("hello", voice=None, speed=1.25)
    assert audio.data == b"ID3audio" and audio.media_type == "audio/mpeg" and seen["auth"] == "Bearer tts-secret"
    assert b'"voice":"alloy"' in seen["json"].replace(b" ", b"") and b'"speed":1.25' in seen["json"].replace(b" ", b"")


@pytest.mark.parametrize("resp,code", [(httpx.Response(401), "tts_auth_failed"), (httpx.Response(500), "tts_provider_error"),
                                       (httpx.Response(200, content=b""), "tts_empty_audio")])
async def test_provider_failures(resp, code):
    with pytest.raises(AppError) as e:
        await OpenAICompatibleTTS(cfg(), factory(lambda r: resp)).synthesize("hello", voice="nova", speed=1)
    assert e.value.code == code and "tts-secret" not in e.value.message


async def test_timeout_unreachable_and_bad_text():
    def timeout(_): raise httpx.ReadTimeout("slow")
    def down(_): raise httpx.ConnectError("x")
    with pytest.raises(AppError) as e:
        await OpenAICompatibleTTS(cfg(), factory(timeout)).synthesize("hi", voice=None, speed=1)
    assert e.value.code == "tts_timeout"
    with pytest.raises(AppError) as e:
        await OpenAICompatibleTTS(cfg(), factory(down)).synthesize("hi", voice=None, speed=1)
    assert e.value.code == "tts_unreachable"
    with pytest.raises(Unprocessable):
        await OpenAICompatibleTTS(cfg(), factory(timeout)).synthesize("  ", voice=None, speed=1)


def test_tts_endpoints(make_client):
    c = make_client()
    assert c.get("/api/config").json()["tts"] == {"provider": "none", "configured": False, "voices": [], "languages": None}
    r = c.post("/api/tts/synthesize", json={"text": "hello"})
    assert r.status_code == 503 and r.json()["error"]["code"] == "tts_not_configured"
    assert c.post("/api/tts/synthesize", json={"text": ""}).status_code == 422
    assert c.post("/api/tts/synthesize", json={"text": "x", "speed": 9}).status_code == 422
    ok = make_client(tts=OpenAICompatibleTTS(cfg(), factory(lambda r: httpx.Response(200, content=b"aud"))))
    r = ok.post("/api/tts/synthesize", json={"text": "hello", "speed": 1.5})
    assert r.status_code == 200 and r.content == b"aud"
