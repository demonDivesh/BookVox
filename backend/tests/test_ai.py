import asyncio

import httpx
import pytest

from app.core.config import Settings
from app.core.errors import AppError
from app.services.llm import (
    AnthropicLLM,
    LLMMessage,
    LLMNotConfigured,
    LLMProviderError,
    OpenAICompatibleLLM,
    build_llm,
    diagnose_llm,
)
from app.services.prompts import chat_system_prompt, system_prompt


def sysmsg(llm):
    return llm.calls[-1]["messages"][0].content


def usermsg(llm):
    return llm.calls[-1]["messages"][-1].content


def test_hinglish_vs_english_prompts():
    en, hi = system_prompt("en", "detailed", "explain"), system_prompt("hinglish", "detailed", "explain")
    assert "Roman script" in hi and "never Devanagari" in hi and "Roman script" not in en
    assert "clear, natural English" in en
    assert "**From the book**" in en and "Never invent" in en
    assert "Roman script" in chat_system_prompt("hinglish", "simple")


@pytest.mark.parametrize("mode,marker", [("simple", "SIMPLE"), ("detailed", "DETAILED"), ("deep", "DEEP LEARNING")])
def test_explain_modes_and_language_reach_the_llm(client, llm, book, mode, marker):
    r = client.post(f"/api/books/{book['id']}/explain",
                    json={"scope": "paragraph", "paragraph_idx": 1, "mode": mode, "language": "hinglish"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["language"] == "hinglish" and body["mode"] == mode and body["cached"] is False
    assert marker in sysmsg(llm) and "Roman script" in sysmsg(llm)
    assert "Photosynthesis converts" in usermsg(llm)
    assert llm.calls[-1]["max_tokens"] == {"simple": 700, "detailed": 1300, "deep": 2000}[mode]


def test_selection_explain_uses_selected_text_only(client, llm, book):
    r = client.post(f"/api/books/{book['id']}/explain",
                    json={"scope": "selection", "text": "the Calvin cycle", "page": 1, "action": "examples"})
    assert r.status_code == 200
    assert "the Calvin cycle" in usermsg(llm) and "examples" in sysmsg(llm)
    assert "Mitochondria" not in usermsg(llm)


def test_explanations_are_cached_and_refreshable(client, llm, book):
    req = {"scope": "paragraph", "paragraph_idx": 1}
    a = client.post(f"/api/books/{book['id']}/explain", json=req).json()
    b = client.post(f"/api/books/{book['id']}/explain", json=req).json()
    assert (a["cached"], b["cached"]) == (False, True) and len(llm.calls) == 1
    client.post(f"/api/books/{book['id']}/explain", json={**req, "language": "hinglish"})
    assert len(llm.calls) == 2  # language is part of the cache key
    client.post(f"/api/books/{book['id']}/explain", json={**req, "refresh": True})
    assert len(llm.calls) == 3


def test_chapter_explain_is_budgeted_not_whole_book(client, llm, book):
    chapters = client.get(f"/api/books/{book['id']}/chapters").json()
    r = client.post(f"/api/books/{book['id']}/explain", json={"scope": "chapter", "chapter_id": chapters[1]["id"]})
    assert r.status_code == 200
    u = usermsg(llm)
    assert "Cellular respiration" in u and "Genetics studies" not in u and "[p.2]" in u


def test_long_chapter_is_condensed_and_flagged(client, llm, tmp_path):
    from tests.conftest import build_pdf, upload
    big = [("Chapter 1: Big", [f"Paragraph number {i} discusses topic {i} in some depth. " * 4 for i in range(40)])]
    p = tmp_path / "big.pdf"
    build_pdf(p, big * 1 + [("Chapter 2: Small", ["Tiny chapter text here."])] + [("Chapter 3: End", ["The end of it."])])
    bid = upload(client, p).json()["book"]["id"]
    ch = client.get(f"/api/books/{bid}/chapters").json()
    r = client.post(f"/api/books/{bid}/explain", json={"scope": "chapter", "chapter_id": ch[0]["id"]}).json()
    assert r["condensed"] is True and len(usermsg(llm)) < 9500 and "condensed sample" in usermsg(llm)


def test_summarize_scopes(client, llm, book):
    bid = book["id"]
    chapters = client.get(f"/api/books/{bid}/chapters").json()
    assert client.post(f"/api/books/{bid}/summarize", json={"scope": "chapter", "chapter_id": chapters[0]["id"]}).status_code == 200
    r = client.post(f"/api/books/{bid}/summarize", json={"scope": "pages", "page_start": 1, "page_end": 2,
                                                          "style": "revision_notes", "language": "hinglish"})
    assert r.status_code == 200 and r.json()["action"] == "revision_notes" and "revision notes" in sysmsg(llm)
    assert client.post(f"/api/books/{bid}/summarize", json={"scope": "book"}).status_code == 200
    assert client.post(f"/api/books/{bid}/summarize", json={"scope": "pages", "page_start": 3, "page_end": 1}).status_code == 422
    assert client.post(f"/api/books/{bid}/summarize", json={"scope": "chapter"}).status_code == 422


@pytest.mark.parametrize("payload", [
    {"scope": "selection"}, {"scope": "selection", "text": "   "}, {"scope": "paragraph"}, {"scope": "page"},
    {"scope": "chapter"}, {"scope": "bogus", "text": "x"}, {"scope": "page", "page": 1, "language": "french"},
    {"scope": "page", "page": 1, "mode": "extreme"}])
def test_explain_validation(client, book, payload):
    assert client.post(f"/api/books/{book['id']}/explain", json=payload).status_code == 422


def test_explain_not_found_cases(client, book):
    bid = book["id"]
    assert client.post(f"/api/books/{bid}/explain", json={"scope": "paragraph", "paragraph_idx": 9999}).json()["error"]["code"] == "paragraph_not_found"
    assert client.post(f"/api/books/{bid}/explain", json={"scope": "chapter", "chapter_id": 9999}).json()["error"]["code"] == "chapter_not_found"
    assert client.post(f"/api/books/{bid}/explain", json={"scope": "page", "page": 40}).json()["error"]["code"] == "page_out_of_range"


def test_chat_is_grounded_with_sources_and_history(client, llm, book):
    bid = book["id"]
    r = client.post(f"/api/books/{bid}/chat", json={"question": "Where does respiration happen in mitochondria?"})
    assert r.status_code == 200
    body = r.json()
    assert body["grounded"] is True and body["sources"][0]["page"] == 2
    assert "[p.2]" in usermsg(llm) and "Mitochondria" in usermsg(llm)
    assert "Genetics studies" not in usermsg(llm)  # retrieval, not the whole book
    hist = client.get(f"/api/books/{bid}/chat/history").json()
    assert [m["role"] for m in hist] == ["user", "assistant"] and hist[1]["sources"][0]["page"] == 2
    client.post(f"/api/books/{bid}/chat", json={"question": "Give an example", "language": "hinglish"})
    msgs = llm.calls[-1]["messages"]
    assert any(m.role == "user" and "mitochondria" in m.content for m in msgs[1:-1])  # history is included, concise
    assert client.delete(f"/api/books/{bid}/chat/history").status_code == 204
    assert client.get(f"/api/books/{bid}/chat/history").json() == []


def test_chat_page_reference(client, llm, book):
    client.post(f"/api/books/{book['id']}/chat", json={"question": "Explain page 3"})
    assert "Genetics studies" in usermsg(llm)


def test_chat_outside_document_is_transparent(client, llm, book):
    r = client.post(f"/api/books/{book['id']}/chat", json={"question": "Who won the 1966 football world cup?"}).json()
    assert r["grounded"] is False and r["sources"] == []
    assert "no relevant excerpts were found" in usermsg(llm)
    assert "don't cover this" in sysmsg(llm)


def test_chat_history_is_bounded(client, llm, book):
    for i in range(10):
        client.post(f"/api/books/{book['id']}/chat", json={"question": f"What is photosynthesis? ({i})"})
    assert len(llm.calls[-1]["messages"]) <= 1 + 6 + 1


def test_llm_error_is_returned_structured(client, llm, book):
    llm.error = LLMProviderError("The AI provider timed out.", code="llm_timeout", status_code=504)
    r = client.post(f"/api/books/{book['id']}/chat", json={"question": "What is photosynthesis?"})
    assert r.status_code == 504 and r.json()["error"]["code"] == "llm_timeout"
    assert client.get(f"/api/books/{book['id']}/chat/history").json() == []  # failed turn not persisted


def test_app_runs_without_ai_key(make_client, pdf_path):
    from tests.conftest import upload
    c = make_client()
    assert c.get("/api/config").json()["llm"]["configured"] is False
    bid = upload(c, pdf_path).json()["book"]["id"]
    assert c.get(f"/api/books/{bid}/pages").status_code == 200  # reading works without AI
    r = c.post(f"/api/books/{bid}/explain", json={"scope": "page", "page": 1})
    assert r.status_code == 503 and r.json()["error"]["code"] == "llm_not_configured"
    assert "BOOKVOX_LLM_API_KEY" in r.json()["error"]["message"]


# ---- provider adapters against mocked HTTP -------------------------------------------------------
def cfg(**kw):
    return Settings(**{"llm_api_key": "sk-secret-123", "llm_model": "m1", **kw})


def factory(handler):
    return lambda **kw: httpx.AsyncClient(transport=httpx.MockTransport(handler), **kw)


MSGS = [LLMMessage("system", "sys"), LLMMessage("user", "hi")]


async def test_openai_compatible_success_and_request_shape():
    seen = {}

    def h(req):
        seen["auth"], seen["body"], seen["url"] = req.headers["authorization"], req.read(), str(req.url)
        return httpx.Response(200, json={"choices": [{"message": {"content": " hello "}}]})

    llm = OpenAICompatibleLLM(cfg(llm_base_url="http://x/v1"), factory(h))
    assert await llm.complete(MSGS, max_tokens=50) == "hello"
    assert seen["url"] == "http://x/v1/chat/completions" and seen["auth"] == "Bearer sk-secret-123"
    assert b'"max_tokens":50' in seen["body"].replace(b" ", b"")


@pytest.mark.parametrize("status,code,http", [(401, "llm_auth_failed", 502), (403, "llm_auth_failed", 502),
                                              (429, "llm_rate_limited", 429), (404, "llm_model_not_found", 502),
                                              (500, "llm_provider_error", 502)])
async def test_openai_error_statuses(status, code, http):
    llm = OpenAICompatibleLLM(cfg(), factory(lambda r: httpx.Response(status, json={"error": "sk-secret-123 leaked?"})))
    with pytest.raises(AppError) as e:
        await llm.complete(MSGS, max_tokens=10)
    assert e.value.code == code and e.value.status_code == http
    assert "sk-secret-123" not in e.value.message and "sk-secret-123" not in str(e.value.details)


@pytest.mark.parametrize("response,code", [
    (httpx.Response(200, text="<html>nope</html>"), "llm_bad_response"),
    (httpx.Response(200, json={"choices": []}), "llm_bad_response"),
    (httpx.Response(200, json={"choices": [{"message": {"content": "  "}}]}), "llm_empty_response")])
async def test_openai_malformed_responses(response, code):
    llm = OpenAICompatibleLLM(cfg(), factory(lambda r: response))
    with pytest.raises(LLMProviderError) as e:
        await llm.complete(MSGS, max_tokens=10)
    assert e.value.code == code


async def test_timeout_and_network_errors():
    def timeout(_): raise httpx.ReadTimeout("slow")
    def down(_): raise httpx.ConnectError("refused")
    with pytest.raises(LLMProviderError) as e:
        await OpenAICompatibleLLM(cfg(), factory(timeout)).complete(MSGS, max_tokens=10)
    assert e.value.code == "llm_timeout" and e.value.status_code == 504
    with pytest.raises(LLMProviderError) as e:
        await OpenAICompatibleLLM(cfg(), factory(down)).complete(MSGS, max_tokens=10)
    assert e.value.code == "llm_unreachable"


async def test_anthropic_adapter_shape_and_errors():
    seen = {}

    def h(req):
        seen["key"], seen["body"] = req.headers["x-api-key"], req.read()
        return httpx.Response(200, json={"content": [{"type": "text", "text": "Namaste"}]})

    llm = AnthropicLLM(cfg(llm_provider="anthropic"), factory(h))
    assert await llm.complete(MSGS, max_tokens=20) == "Namaste"
    assert seen["key"] == "sk-secret-123" and b'"system":"sys"' in seen["body"].replace(b" ", b"")
    bad = AnthropicLLM(cfg(llm_provider="anthropic"), factory(lambda r: httpx.Response(200, json={"oops": 1})))
    with pytest.raises(LLMProviderError):
        await bad.complete(MSGS, max_tokens=20)


async def test_unconfigured_llm_and_factory():
    assert build_llm(Settings()).name == "none"
    assert build_llm(Settings(llm_api_key="k", llm_model="m", llm_provider="nope")).name == "none"
    with pytest.raises(LLMNotConfigured):
        await build_llm(Settings()).complete(MSGS, max_tokens=5)
    assert build_llm(cfg()).name == "openai_compatible"


def test_config_endpoint_and_errors_never_expose_secrets(make_client, pdf_path, tmp_path):
    from tests.conftest import upload
    cfg = Settings(data_dir=tmp_path / "secrets", llm_api_key="sk-TOP-SECRET-xyz", llm_model="m1",
                   llm_base_url="http://127.0.0.1:9/v1",  # closed local port: never contacts a real vendor
                   tts_provider="openai_compatible", tts_api_key="tts-SECRET-abc", tts_model="t")
    c = make_client(settings=cfg)
    body = c.get("/api/config").text + c.get("/api/openapi.json").text
    assert "TOP-SECRET" not in body and "tts-SECRET" not in body
    assert c.get("/api/config").json()["llm"]["configured"] is True
    bid = upload(c, pdf_path).json()["book"]["id"]
    r = c.post(f"/api/books/{bid}/explain", json={"scope": "page", "page": 1})
    assert r.status_code == 502 and r.json()["error"]["code"] == "llm_unreachable"
    assert "TOP-SECRET" not in r.text


# ---- configuration diagnostics -------------------------------------------------------------------
def test_env_file_is_resolved_relative_to_backend_not_the_working_directory():
    from pathlib import Path

    from app.core.config import BACKEND_DIR
    env_file = Settings.model_config["env_file"]
    assert Path(env_file).is_absolute() and Path(env_file) == BACKEND_DIR / ".env"


def test_settings_load_from_an_env_file_and_report_what_is_missing(tmp_path):
    only_key = tmp_path / "a.env"
    only_key.write_text("BOOKVOX_LLM_API_KEY=k1\n")
    s = Settings(_env_file=only_key)
    assert s.llm_missing == ["BOOKVOX_LLM_MODEL"] and not s.llm_configured
    full = tmp_path / "b.env"
    full.write_text("BOOKVOX_LLM_API_KEY=k1  # inline comment\nBOOKVOX_LLM_MODEL=openai/gpt-4o-mini\n"
                    "BOOKVOX_LLM_BASE_URL=https://openrouter.ai/api/v1\n")
    s = Settings(_env_file=full)
    assert s.llm_configured and s.llm_missing == [] and s.llm_api_key.get_secret_value() == "k1"
    assert Settings(_env_file=tmp_path / "none.env", llm_model="m").llm_missing == ["BOOKVOX_LLM_API_KEY"]
    assert "BOOKVOX_LLM_PROVIDER" in Settings(llm_provider="none").llm_missing[0]


def test_unconfigured_error_names_exactly_what_is_missing(make_client, pdf_path, tmp_path):
    from tests.conftest import upload
    c = make_client(settings=Settings(data_dir=tmp_path / "d", llm_api_key="only-a-key"))
    assert c.get("/api/config").json()["llm"]["missing"] == ["BOOKVOX_LLM_MODEL"]
    bid = upload(c, pdf_path).json()["book"]["id"]
    err = c.post(f"/api/books/{bid}/explain", json={"scope": "page", "page": 1}).json()["error"]
    assert err["code"] == "llm_not_configured" and "BOOKVOX_LLM_MODEL" in err["message"]
    assert "BOOKVOX_LLM_API_KEY" not in err["message"] and err["details"] == {"missing": ["BOOKVOX_LLM_MODEL"]}


def test_openrouter_configuration_hits_the_right_url_with_the_right_headers():
    seen = {}

    def h(req):
        seen.update(url=str(req.url), auth=req.headers["authorization"], body=req.read())
        return httpx.Response(200, json={"choices": [{"message": {"content": "OK"}}]})

    s = cfg(llm_base_url="https://openrouter.ai/api/v1/", llm_model="openai/gpt-4o-mini")
    llm = build_llm(s, factory(h))
    out = asyncio.run(diagnose_llm(llm))
    assert out == {"provider": "openai_compatible", "model": "openai/gpt-4o-mini", "ok": True, "reply": "OK"}
    assert seen["url"] == "https://openrouter.ai/api/v1/chat/completions" and seen["auth"] == "Bearer sk-secret-123"
    assert b'"model":"openai/gpt-4o-mini"' in seen["body"].replace(b" ", b"")


@pytest.mark.parametrize("status,body,code,expect_in_message", [
    (402, {"error": {"message": "Insufficient credits"}}, "llm_payment_required", "credits"),
    (400, {"error": {"message": "nonsense/model is not a valid model ID", "code": 400}}, "llm_bad_request", "not a valid model ID"),
    (404, {"error": {"message": "No endpoints found"}}, "llm_model_not_found", "BOOKVOX_LLM_MODEL"),
    (401, {"error": {"message": "User not found."}}, "llm_auth_failed", "BOOKVOX_LLM_API_KEY"),
])
def test_provider_errors_are_actionable_and_redact_the_key(status, body, code, expect_in_message):
    body = {"error": {**body["error"], "message": body["error"]["message"] + " (key sk-secret-123)"}}
    out = asyncio.run(diagnose_llm(build_llm(cfg(), factory(lambda r: httpx.Response(status, json=body)))))
    assert out["ok"] is False and out["code"] == code and expect_in_message in out["message"]
    assert "sk-secret-123" not in str(out)


def test_llm_test_endpoint(make_client, llm):
    c = make_client(llm=llm)
    r = c.post("/api/llm/test")
    assert r.status_code == 200 and r.json() == {"provider": "fake", "model": "fake-model", "ok": True, "reply": llm.reply}
    llm.error = LLMProviderError("The AI provider rejected the API key.", code="llm_auth_failed")
    bad = c.post("/api/llm/test").json()
    assert bad["ok"] is False and bad["code"] == "llm_auth_failed"
    unconfigured = make_client().post("/api/llm/test").json()
    assert unconfigured["ok"] is False and unconfigured["code"] == "llm_not_configured"
    assert "BOOKVOX_LLM_API_KEY" in unconfigured["message"]
