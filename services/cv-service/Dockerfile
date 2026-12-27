FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    YOLO_CONFIG_DIR=/tmp/Ultralytics \
    TORCH_HOME=/tmp/torch \
    HF_HOME=/tmp/hf \
    MPLCONFIGDIR=/tmp/matplotlib

WORKDIR /app

# OpenCV runtime dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --upgrade pip && \
    pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu && \
    pip install -r requirements.txt

COPY app ./app
COPY weights ./weights

# Ensure /tmp cache dirs are writable even when run as non-root UID 1000 (Hugging Face Spaces)
RUN mkdir -p /tmp/Ultralytics /tmp/torch /tmp/hf /tmp/matplotlib && chmod -R 777 /tmp

ENV PORT=8001
EXPOSE 8001 7860

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8001}"]
