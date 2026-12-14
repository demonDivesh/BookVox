#!/usr/bin/env bash
# Full-stack integration run: real backend + stub LLM + the frontend's real client/engine/pages over HTTP.
# Phase 1 exercises everything, the backend is then RESTARTED, and phase 2 verifies persistence.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"; BPORT=8765; LPORT=9100
PIDS=()
cleanup() { for p in "${PIDS[@]:-}"; do kill "$p" 2>/dev/null || true; done; wait 2>/dev/null || true; rm -rf "$WORK"; }
trap cleanup EXIT

PY="$ROOT/backend/.venv/bin/python"
"$PY" "$ROOT/scripts/make_fixtures.py" "$WORK/fixtures" >/dev/null
"$PY" "$ROOT/scripts/fake_llm.py" $LPORT & PIDS+=($!)

start_backend() {
  ( cd "$ROOT/backend" && \
    BOOKVOX_DATA_DIR="$WORK/data" BOOKVOX_LLM_API_KEY=test-key BOOKVOX_LLM_MODEL=fake-model \
    BOOKVOX_LLM_BASE_URL="http://127.0.0.1:$LPORT/v1" BOOKVOX_RATE_UPLOAD_PER_MIN=1000 BOOKVOX_RATE_AI_PER_MIN=1000 \
    BOOKVOX_LOG_LEVEL=WARNING "$ROOT/backend/.venv/bin/uvicorn" app.main:app_factory --factory --port $BPORT --log-level warning ) &
  BACKEND_PID=$!; PIDS+=($BACKEND_PID)
  for _ in $(seq 1 60); do curl -sf "http://127.0.0.1:$BPORT/api/health" >/dev/null && return 0; sleep 0.5; done
  echo "backend failed to start" >&2; exit 1
}

export INTEGRATION_API="http://127.0.0.1:$BPORT" INTEGRATION_LLM="http://127.0.0.1:$LPORT" VITE_API_BASE="http://127.0.0.1:$BPORT"
export FIXTURE_DIR="$WORK/fixtures" STATE_FILE="$WORK/state.json"
cd "$ROOT/frontend"

echo "=== PHASE 1: full journey against the live backend ==="
start_backend
INTEGRATION_PHASE=1 npx vitest run --config vitest.integration.config.ts

echo "=== restarting the backend (data dir kept) ==="
kill "$BACKEND_PID"; wait "$BACKEND_PID" 2>/dev/null || true
curl -s -X POST "http://127.0.0.1:$LPORT/_reset" >/dev/null
start_backend

echo "=== PHASE 2: persistence after restart ==="
INTEGRATION_PHASE=2 npx vitest run --config vitest.integration.config.ts
echo "=== integration OK ==="
