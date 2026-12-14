from fastapi import APIRouter, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.core.ratelimit import rate_limit
from app.services.llm import diagnose_llm
from app.services.prompts import LANGUAGES

router = APIRouter(prefix="/api", tags=["system"])


@router.get("/health")
def health(request: Request):
    from sqlalchemy import text
    with request.app.state.session_factory() as db:
        db.execute(text("SELECT 1"))
    return {"status": "ok"}


@router.get("/config")
def config(request: Request):
    st, ocr, tts, llm = request.app.state.settings, request.app.state.ocr, request.app.state.tts, request.app.state.llm
    return {
        "llm": {"configured": st.llm_configured, "provider": llm.name, "model": llm.model or None, "missing": st.llm_missing},
        "tts": {"provider": tts.name, "configured": tts.configured, "voices": tts.voices(),
                "languages": tts.languages()},
        "ocr": {"available": ocr.available(), "languages": ocr.languages()},
        "upload": {"max_mb": st.max_upload_mb, "max_pages": st.max_pages},
        "explanation": {"languages": list(LANGUAGES), "modes": ["simple", "detailed", "deep"]},
    }


class SynthesizeIn(BaseModel):
    text: str = Field(min_length=1, max_length=4000)
    voice: str | None = None
    speed: float = Field(default=1.0, ge=0.25, le=4.0)


@router.post("/tts/synthesize", dependencies=[rate_limit("tts", "rate_tts_per_min")])
async def synthesize(body: SynthesizeIn, request: Request):
    audio = await request.app.state.tts.synthesize(body.text, voice=body.voice, speed=body.speed)
    return Response(audio.data, media_type=audio.media_type)


@router.post("/llm/test", dependencies=[rate_limit("ai", "rate_ai_per_min")])
async def test_llm(request: Request):
    """Real round-trip to the configured LLM so setup problems (key, model id, credits) are visible."""
    return await diagnose_llm(request.app.state.llm)
