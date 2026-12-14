FROM python:3.11-slim

WORKDIR /app

ENV PYTHONPATH=/app
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

COPY API/requirements.txt /app/API-requirements.txt
COPY MLOps/monitoring/requirements.txt /app/monitoring-requirements.txt

RUN pip install --no-cache-dir \
    -r /app/API-requirements.txt \
    -r /app/monitoring-requirements.txt

COPY API /app/API

COPY MLOps /app/MLOps

CMD ["pytest", "-v", "MLOps/tests"]