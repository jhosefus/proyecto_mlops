FROM python:3.11-slim

WORKDIR /app

RUN pip install --no-cache-dir \
    mlflow==2.22.0 \
    SQLAlchemy==2.0.38

RUN mkdir -p /mlflow-data/artifacts

EXPOSE 5000

CMD ["mlflow", "server", \
    "--host", "0.0.0.0", \
    "--port", "5000", \
    "--backend-store-uri", "sqlite:////mlflow-data/mlflow.db", \
    "--artifacts-destination", "/mlflow-data/artifacts", \
    "--serve-artifacts"]