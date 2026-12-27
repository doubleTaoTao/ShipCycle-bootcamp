.PHONY: up down logs test lint

up:
	docker compose up -d --build

down:
	docker compose down

logs:
	docker compose logs -f api worker

lint:
	ruff check shipcycle tests

# unit + acceptance tests, offline: sqlite + inline mode + fake provider + fake embeddings
test:
	PROVIDER=fake RUN_MODE=inline EMBEDDING_PROVIDER=fake DATABASE_URL=sqlite:///./.test.db pytest -q
