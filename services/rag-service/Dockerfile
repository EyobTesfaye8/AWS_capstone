FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HF_HOME=/models/hf_cache \
    TOKENIZERS_PARALLELISM=false \
    OMP_NUM_THREADS=2 \
    MKL_NUM_THREADS=2

WORKDIR /app

# System libraries for PyMuPDF/Pillow/PyTorch CPU runtime + Tesseract OCR
RUN apt-get update && apt-get install -y --no-install-recommends \
    tesseract-ocr \
    tesseract-ocr-eng \
    libgl1 \
    libglib2.0-0 \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# Build context MUST be services/rag-service/
COPY requirements.txt requirements-ml.txt ./

ARG INSTALL_ML=false
ARG INSTALL_CHROMA=false
ARG TORCH_INDEX_URL=https://download.pytorch.org/whl/cpu

# Install core dependencies + optional CPU-only PyTorch & ML stack.
# Installing CPU-only torch first prevents pulling multi-GB CUDA wheels on CPU-only EC2.
# ChromaDB is skipped by default when Pinecone is used (set INSTALL_CHROMA=true to include).
RUN pip install --no-cache-dir -r requirements.txt && \
    if [ "$INSTALL_ML" = "true" ]; then \
        pip install --no-cache-dir --index-url "$TORCH_INDEX_URL" "torch>=2.4.0" && \
        grep -vE '^\s*(#|torch|chromadb|$)' requirements-ml.txt > /tmp/reqs-ml-filtered.txt && \
        pip install --no-cache-dir -r /tmp/reqs-ml-filtered.txt "sentencepiece>=0.2.0" "protobuf>=4.25.0" "safetensors>=0.4.5" && \
        if [ "$INSTALL_CHROMA" = "true" ]; then pip install --no-cache-dir "chromadb>=0.5.20"; fi && \
        rm -f /tmp/reqs-ml-filtered.txt; \
    else \
        pip install --no-cache-dir "pytesseract>=0.3.13"; \
    fi

# Copy application code only (storage/, chroma_db/, .env excluded by .dockerignore)
COPY app ./app
COPY scripts ./scripts

# Run as non-root user with writable app storage and model cache dirs
RUN useradd --create-home --uid 1000 --shell /usr/sbin/nologin appuser && \
    mkdir -p /app/storage/original_pdfs \
             /app/storage/extracted_images \
             /app/storage/rendered_pages \
             /app/storage/extracted_tables \
             /app/storage/query_uploads \
             /app/chroma_db \
             /models/hf_cache && \
    chown -R appuser:appuser /app /models

USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=10s --start-period=120s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=8).read()" || exit 1

# Single worker avoids duplicating ~1.6 GB ML model weights per process on 8 GB EC2 instances
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
