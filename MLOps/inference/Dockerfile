FROM python:3.11-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV PYTHONPATH=/app

COPY API/requirements.txt /app/API-requirements.txt
COPY MLOps/inference/requirements.txt /app/inference-requirements.txt

RUN pip install --no-cache-dir \
    -r /app/API-requirements.txt \
    -r /app/inference-requirements.txt

COPY API /app/API
COPY MLOps /app/MLOps

EXPOSE 8000

CMD ["uvicorn", "MLOps.inference.main:app", "--host", "0.0.0.0", "--port", "8000"]