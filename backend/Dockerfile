FROM python:3.13-slim
COPY --from=ghcr.io/astral-sh/uv:0.8.11 /uv /bin/
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev
COPY app app
USER nobody
# An empty host listens on IPv4 and IPv6; Railway's private network can use either.
CMD ["sh", "-c", "exec .venv/bin/uvicorn app.main:app --host '' --port ${PORT:-8000}"]
