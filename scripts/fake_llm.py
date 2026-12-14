"""Deterministic OpenAI-compatible stub used ONLY by integration tests. Records what the backend sends it."""
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LOG: list[dict] = []


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):  # keep test output quiet
        pass

    def _send(self, code: int, body: dict | list):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/_requests":
            return self._send(200, LOG)
        self._send(404, {})

    def do_POST(self):
        n = int(self.headers.get("Content-Length", 0))
        body = json.loads(self.rfile.read(n) or b"{}")
        if self.path == "/_reset":
            LOG.clear()
            return self._send(200, {"ok": True})
        if self.path != "/v1/chat/completions":
            return self._send(404, {})
        msgs = body.get("messages", [])
        system = "\n".join(m["content"] for m in msgs if m["role"] == "system")
        user = msgs[-1]["content"] if msgs else ""
        LOG.append({"auth": self.headers.get("Authorization"), "model": body.get("model"), "max_tokens": body.get("max_tokens"),
                    "system": system, "user": user, "history": [m for m in msgs[1:-1]]})
        if "TRIGGER_401" in user:
            return self._send(401, {"error": "bad key"})
        if "TRIGGER_500" in user:
            return self._send(500, {"error": "boom"})
        lang = "hinglish" if "Roman script" in system else "english"
        depth = next((d for d in ("SIMPLE", "DETAILED", "DEEP LEARNING") if f"Depth: {d}" in system), "n/a")
        text = (f"**From the book**\nFake-LLM reply #{len(LOG)}. language={lang} depth={depth} [p.1]\n\n"
                f"**Additional explanation**\nThis is a stub answer.")
        self._send(200, {"choices": [{"message": {"content": text}}]})


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 9100
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
