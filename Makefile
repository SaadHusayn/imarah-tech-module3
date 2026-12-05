.PHONY: setup db api web sim sim-backfill test lint ip

# First-time setup: env files, Python + Node deps, database schema.
setup:
	test -f backend/.env || cp backend/.env.example backend/.env
	test -f frontend/.env.local || cp frontend/.env.example frontend/.env.local
	cd backend && uv sync
	cd frontend && npm install
	docker compose up -d --wait
	cd backend && uv run alembic upgrade head

# Postgres in Docker (port 5433).
db:
	docker compose up -d --wait

# FastAPI on all interfaces so the ESP32 on the hotspot can reach it.
# Graceful-shutdown timeout: open live-stream connections would otherwise block reloads.
api: db
	cd backend && uv run alembic upgrade head && uv run uvicorn app.main:app --host 0.0.0.0 --port 8003 --reload --timeout-graceful-shutdown 2

# Next.js dashboard on http://localhost:3003
web:
	cd frontend && npm run dev

# Fake sensor node (no ESP32 needed). EVENT=tilt|shake|wet for a demo event.
sim:
	cd backend && uv run python scripts/simulate_device.py $(if $(EVENT),--event $(EVENT))

# Fill the database with 48 h of fake history for the charts.
sim-backfill:
	cd backend && uv run python scripts/simulate_device.py --backfill-hours 48 --backfill-step 30

test:
	cd backend && uv run pytest -q

lint:
	cd backend && uv run ruff check . && uv run ruff format --check .
	cd frontend && npm run lint && npm run typecheck

# The laptop's current IP (only needed for the ESP32's "server <ip>" fallback command)
ip:
	@hostname -I | awk '{print $$1}'
