# Modelo CART de Bolivia Fitness

## Registro

Nombre del modelo: BoliviaFitness_CART

Alias de producción: champion

Métrica principal: F1 weighted

## Selección

Se entrenaron cinco configuraciones del algoritmo CART.

Los modelos fueron evaluados utilizando una división 80/20 con random_state=42.

Se seleccionó el modelo con mayor F1 weighted.

## Trazabilidad

Versión registrada: 1.

Run ID: 8c452bb3b6f6410eb10f7b67651f0dec

F1 weighted: 0.7894898996317308

## Despliegue

El servicio de inferencia consumirá el modelo mediante MLflow Model Registry.

models:/BoliviaFitness_CART@champion