# Contributing

## Setup

```bash
git clone https://github.com/AadityaUniyal/Quorum-.git && cd Quorum-

# Backend: Python 3.11+, SQLite by default, no other services needed
cd backend
python -m venv .venv && . .venv/bin/activate        # Windows: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
cp .env.example .env                                 # optional: every setting has a working default
uvicorn app.main:app --reload                        # http://localhost:8000/docs

# Frontend: Node 20 (see .nvmrc)
cd ../frontend && npm ci
BACKEND_URL=http://127.0.0.1:8000 npm run dev        # http://localhost:3000
```

`docker compose up` starts the full stack instead (Postgres, Redis, RabbitMQ, MinIO, Ollama, backend, worker, frontend).

## Layout

```
backend/
  app/            FastAPI app: routes/, agents/ (verification agents), services/, models/, domain/
  alembic/        database migrations (the schema is owned by Alembic)
  evaluation/     SROIE evaluation and confidence-model training (see docs/EVALUATION.md)
  tests/          pytest suite
frontend/         Next.js 16 app (App Router), src/app pages, src/components
scripts/          sample generation, screenshots, live smoke test, browser end-to-end test
docs/             evaluation write-up, figures, screenshots, sample invoices
```

## Checks

Run what CI runs before opening a pull request:

```bash
cd backend && ruff check . && python -m pytest tests -q
cd backend && DATABASE_URL=sqlite:///./drift.db python -m alembic upgrade head && python -m alembic check
cd frontend && npm run typecheck && npm run lint && npm run build
```

A schema change needs a migration: `cd backend && alembic revision --autogenerate -m "what changed"`.

## Conventions

* Every bug fix comes with a test that fails without it.
* Numbers in the README come from [docs/EVALUATION.md](docs/EVALUATION.md); change both or neither.
* Commit messages: an imperative subject line, then the why in the body.
