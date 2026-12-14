# Arquitectura MLOps de Bolivia Fitness

## 1. Objetivo

Implementar una arquitectura MLOps para el modelo CART
de recomendacion de suplementos deportivos de Bolivia Fitness.

## 2. Componentes

Frontend: React

Backend comercial: FastAPI

Servicio de inferencia: FastAPI

Modelo: DecisionTreeClassifier

Seguimiento: MLflow Tracking

Versionado: MLflow Model Registry

Contenedores: Docker

Orquestacion: Kubernetes

Base de datos: PostgreSQL

Cache: Redis

Monitoreo: SciPy y Pytest

## 3. Entrenamiento

Algoritmo: CART

Semilla: 42

Division: 80/20

Metrica principal: F1 weighted

Experimentos: 5

## 4. Registro del modelo

Nombre: BoliviaFitness_CART

Alias: champion

Version: COMPLETAR

Run ID: COMPLETAR

## 5. Kubernetes

Namespace: bolivia-mlops

Deployment: bolivia-cart

Service: bolivia-cart-service

Replicas: 3

## 6. Data Drift

Pruebas estadisticas:

Kolmogorov-Smirnov

Chi-cuadrado

Fisher cuando corresponda

Nivel de significancia: 0.05

Correccion por comparaciones multiples: Bonferroni

## 7. Concept Drift

Metrica: F1 weighted

Umbral: caida relativa del 10 %

Persistencia: 3 lotes consecutivos

Accion: alerta de reentrenamiento

## 8. Retraso de etiquetas

Mientras las etiquetas reales no esten disponibles,
se monitorean las caracteristicas de entrada y
las distribuciones de predicciones.

Cuando llegan las etiquetas verificadas,
se calcula el rendimiento del modelo y
se evalua la necesidad de reentrenamiento.

## 9. Seguridad

El modelo CART no reemplaza las reglas clinicas
ni dieteticas de Bolivia Fitness.

Las restricciones y la validacion de stock
permanecen en el backend comercial.

## 10. Reproducibilidad

El proyecto utiliza Docker para ejecutar
entrenamiento, inferencia y monitoreo.

Kubernetes administra las replicas del servicio.

MLflow conserva experimentos, versiones
y artefactos del modelo.