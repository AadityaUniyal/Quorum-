# ============================================================================
# Quorum backend image, built from the repository root (used by Render).
# backend/Dockerfile is the same image built with backend/ as the context
# (docker-compose, CI).
# ============================================================================

# --------------------------------------------------------------------------
# Stage 1: Builder
# --------------------------------------------------------------------------
FROM python:3.11-slim AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /build

# Install system dependencies required for building Python packages
RUN apt-get update && apt-get install -y --no-install-recommends \
        build-essential \
        libpq-dev \
        curl \
    && rm -rf /var/lib/apt/lists/*

RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

COPY backend/requirements.txt ./
RUN pip install --no-cache-dir --upgrade pip setuptools wheel \
    && pip install --no-cache-dir -r requirements.txt

# --------------------------------------------------------------------------
# Stage 2: Runtime
# --------------------------------------------------------------------------
FROM python:3.11-slim AS runtime

LABEL maintainer="Aaditya Uniyal" \
      org.opencontainers.image.title="Quorum OS Backend" \
      org.opencontainers.image.description="FastAPI backend for Quorum OS"

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH"

# Install minimal runtime dependencies including Tesseract OCR
RUN apt-get update && apt-get install -y --no-install-recommends \
        libpq5 \
        curl \
        libmagic1 \
        tesseract-ocr \
    && rm -rf /var/lib/apt/lists/*

# Create non-root user
RUN groupadd --gid 1000 appuser \
    && useradd --uid 1000 --gid appuser --shell /bin/bash --create-home appuser

WORKDIR /app

# Copy the virtual environment from the builder stage
COPY --from=builder /opt/venv /opt/venv

# Copy the backend only (the frontend is deployed separately)
COPY --chown=appuser:appuser backend/ .

# Create uploads directory
RUN mkdir -p /app/uploads && chown -R appuser:appuser /app

USER appuser

EXPOSE 10000

# entrypoint.py runs migrations, then serves the API on $PORT
CMD ["python", "entrypoint.py"]
