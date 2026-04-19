# Cloud Studio Controller — small FastAPI service.
# Using the slim Python base keeps the image ~80 MB vs. 200 MB+ for full.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Install Python deps first so the layer is cached across source edits.
COPY requirements.txt ./
RUN pip install -r requirements.txt

# Copy app source. .env is intentionally NOT copied — credentials come
# from the container env (set by docker-compose / systemd).
COPY tencent_client.py cs_net_client.py main.py ./
COPY static ./static

# Non-root user for defense in depth. Uvicorn only needs network + code.
RUN useradd --system --uid 1001 --gid 0 --shell /usr/sbin/nologin app \
 && chown -R app:0 /app
USER app

EXPOSE 8000

# Single-process uvicorn is enough for this very low-QPS service and
# keeps memory usage tiny. Bump --workers if you ever front it with a
# busy UI.
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
