.PHONY: setup backend frontend test lint build integration check docker
setup:
	cd backend && python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements-dev.txt
	cd frontend && npm ci
backend:
	cd backend && . .venv/bin/activate && uvicorn app.main:app_factory --factory --reload --port 8000
frontend:
	cd frontend && npm run dev
test:
	cd backend && . .venv/bin/activate && pytest -q
	cd frontend && npm test
lint:
	cd backend && . .venv/bin/activate && ruff check .
	cd frontend && npm run typecheck && npm run lint
build:
	cd frontend && npm run build
integration:
	./scripts/run-integration.sh
check: lint test build integration
docker:
	docker compose up --build
