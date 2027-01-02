FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app

# build-time only: point at a nearby PyPI mirror via PIP_INDEX_URL in .env (compose passes it through)
ARG PIP_INDEX_URL=https://pypi.org/simple

# deps first for layer caching; dev extras bring ruff + pytest, which the verify gates run
COPY pyproject.toml ./
COPY shipcycle ./shipcycle
RUN pip install --index-url "$PIP_INDEX_URL" ".[dev]"

COPY alembic.ini ./
COPY migrations ./migrations

# shared/sample-repo is mounted read-only at /app/sample-repo by compose
EXPOSE 8000
