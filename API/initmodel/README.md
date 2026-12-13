# initmodel: dataset de entrenamiento del árbol CART

Aquí vive el CSV de entrenamiento. El entrenamiento lo consume **una sola vez**:

- **Desarrollo:** cambia el dataset con `--dataset` para probar distintos CSV.
- **Producción:** pon el dataset oficial como `dataset.csv` y entrena una vez
  (la base de datos puede empezar vacía: el modelo no depende del tráfico).

## El CSV no está en git

`API/initmodel/*.csv` está en `.gitignore`, junto con los artefactos del modelo. Ambos
son **regenerables** con código que sí se versiona:

| Archivo | Se regenera con |
|---|---|
| `dataset.csv` (10.000 filas) | `generar_dataset.py` — determinista |
| `artifacts/modelo_cart.pkl` + `metadata.json` | `controllers/modeloML/train_cart.py` |

Versionar 850 KB de datos sintéticos y un binario de modelo sólo añade conflictos en
cada reentrenamiento. Lo que se versiona es el código que los produce.

**Clon recién bajado:** no hay dataset. Genera uno antes de entrenar:

```bash
# desde la raíz del repositorio
API\venv\Scripts\python API\initmodel\generar_dataset.py --nuevas 10000
API\venv\Scripts\python API\controllers\modeloML\train_cart.py
```

Los tests de `API/tests/test_ml_dataset_invariantes.py` no necesitan el CSV: comprueban
el contrato contra el generador. Las pruebas de formato del archivo se saltan solas si
no existe, e indican el comando para generarlo.

## Generar el dataset

```bash
# desde la raíz del repositorio
API\venv\Scripts\python API\initmodel\generar_dataset.py --nuevas 10000
```

Las filas son **sintéticas**: no son pacientes reales, son perfiles con distribuciones
realistas derivadas de rangos antropométricos publicados y de las tablas de seguridad del
propio módulo ML. Las restricciones se correlacionan como en la población real
(hipertensión y diabetes concentran más edad y vienen con restricción de azúcar).

El generador **respeta `rules.py`**: ninguna fila asigna una etiqueta que las reglas de
seguridad excluyan para su perfil, y aborta si alguna lo hiciera. Esto importa: un dataset
que enseñara "afección renal → H1 (proteína alta)" haría que el modelo aprendiera justo
lo contrario de lo que garantiza el sistema.

| Flag | Efecto |
|---|---|
| `--nuevas N` | Filas a generar (por defecto 5000) |
| `--seed N` | Semilla. Misma semilla = mismo archivo byte a byte |
| `--salida RUTA` | Escribe en otro sitio (útil para comparar) |
| `--conservar-original` | Añade al CSV existente (lo normaliza antes) en vez de reemplazarlo |

El archivo se escribe siempre en **UTF-8 sin BOM**, con saltos **LF**, 16 columnas y sin
comillas (ningún valor contiene comas). Es determinista en Windows y en Linux.

## Columnas requeridas

| Grupo | Columnas |
|---|---|
| Clínicas (0/1) | `hipertension`, `sensibilidad_cafeina`, `afeccion_renal`, `afeccion_hepatica`, `diabetes`, `restriccion_azucar` |
| Dietéticas (0/1) | `intolerancia_lactosa`, `celiaquia`, `vegano`, `vegetariano` |
| Objetivo | `objetivo` (`hipertrofia`, `deficit_calorico`, `rendimiento_energia`, `recuperacion_muscular_articular`) |
| Biométricas | `imc`, `edad`, `somatotipo` (`ectomorfo`/`mesomorfo`/`endomorfo`), `nivel_experiencia` (`principiante`/`intermedio`/`avanzado`) |
| Etiqueta y | `categoria` (`H1`..`H4`: categorías técnicas, nunca marcas) |

`API/controllers/modeloML/preprocess.py` tolera alias de columnas, binarias como `si/no`, categorías con
acentos/mayúsculas, nulos, duplicados y rangos inválidos (ver `API/controllers/modeloML/README.md`).

## Entrenar

```bash
# desde la raíz del repositorio, con el venv de la API
API\venv\Scripts\python API\controllers\modeloML\train_cart.py --dataset API\initmodel\dataset.csv
```

Los artefactos se escriben en `API/controllers/modeloML/artifacts/` (ignorados por git) y
la API los carga en la siguiente predicción sin reiniciar uvicorn: la recarga se dispara
cuando cambia la fecha del archivo.
