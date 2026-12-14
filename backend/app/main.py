import logging
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api import ai, annotations, books, system
from app.core.config import Settings, get_settings
from app.core.db import make_engine, make_session_factory, run_migrations
from app.core.errors import AppError
from app.core.logging import setup_logging
from app.core.ratelimit import RateLimiter
from app.services.llm import build_llm
from app.services.ocr import TesseractOcr
from app.services.retrieval import FtsRetriever
from app.services.tts import build_tts

log = logging.getLogger("bookvox")


def _error(status: int, code: str, message: str, details=None, headers=None) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message, "details": details}},
                        status_code=status, headers=headers)


def create_app(settings: Settings | None = None, *, llm=None, tts=None, ocr=None, retriever=None) -> FastAPI:
    cfg = settings or get_settings()
    setup_logging(cfg.log_level)
    cfg.data_dir.mkdir(parents=True, exist_ok=True)
    cfg.upload_dir.mkdir(parents=True, exist_ok=True)
    run_migrations(cfg.db_url)

    app = FastAPI(title="BookVox AI", version="1.0.0", docs_url="/api/docs", openapi_url="/api/openapi.json")
    app.state.settings = cfg
    app.state.session_factory = make_session_factory(make_engine(cfg.db_url))
    app.state.llm = llm or build_llm(cfg)
    app.state.tts = tts or build_tts(cfg)
    app.state.ocr = ocr or TesseractOcr()
    app.state.retriever = retriever or FtsRetriever()
    app.state.rate_limiter = RateLimiter()

    app.add_middleware(CORSMiddleware, allow_origins=cfg.cors_list, allow_methods=["*"], allow_headers=["*"])
    for r in (system.router, books.router, annotations.router, ai.router):
        app.include_router(r)

    @app.exception_handler(AppError)
    async def _app_error(_: Request, exc: AppError):
        return _error(exc.status_code, exc.code, exc.message, exc.details, exc.headers)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError):
        fields = [{"field": ".".join(str(p) for p in e["loc"][1:]) or str(e["loc"][0]), "message": e["msg"]}
                  for e in exc.errors()]
        return _error(422, "validation_error", "The request is invalid.", {"fields": fields})

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException):
        return _error(exc.status_code, "http_error", str(exc.detail))

    @app.exception_handler(Exception)
    async def _unhandled(request: Request, exc: Exception):
        log.error("unhandled error on %s %s: %s", request.method, request.url.path, type(exc).__name__)
        return _error(500, "internal_error", "Something went wrong on the server.")

    dist = cfg.frontend_dist
    if dist and Path(dist, "index.html").exists():
        app.mount("/assets", StaticFiles(directory=Path(dist) / "assets"), name="assets")

        @app.get("/{path:path}", include_in_schema=False)
        def spa(path: str):
            candidate = (Path(dist) / path).resolve()
            if path and candidate.is_file() and Path(dist).resolve() in candidate.parents:
                return FileResponse(candidate)
            return FileResponse(Path(dist) / "index.html")

    return app


def app_factory() -> FastAPI:  # uvicorn --factory app.main:app_factory
    return create_app()
