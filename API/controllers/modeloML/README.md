# Modelo ML — Recomendaciones Inteligentes con Árbol CART

Este módulo implementa el pipeline completo de recomendación personalizada de productos y suplementos basado en árboles de decisión CART y filtros determinísticos de seguridad.

---

## 1. Flujo del Modelo

```
Perfil del cliente en PostgreSQL (formulario frontend)
        ↓
Nivel 1-2: Filtros determinísticos de seguridad (rules.py)   ← OBLIGATORIOS (clínica y dieta)
        ↓
Nivel 3-4: Modelo CART (cart.py + artefactos entrenados)     ← Predicción sobre etiquetas permitidas
        ↓
PostgreSQL: Validación de stock en tiempo real (categorías compatibles con stock_total > 0)
        ↓
Redis: Caché de recomendaciones por 15 min (invalida al editar cliente o con POST /recommendations/retrain)
```

> **Principio de Seguridad:** El sistema **no es un sistema médico**. Las restricciones clínicas y dietéticas se evalúan como reglas fijas **antes** del árbol de decisión. La predicción del modelo jamás puede sobreescribir una exclusión médica o dietética explícita. Si ninguna categoría es segura, se emite `sin_recomendacion` con advertencia.

---

## 2. Variables del Perfil del Cliente

| Grupo | Campo | Tipo | Valores / Rango |
|---|---|---|---|
| **Clínica** | `hipertension`, `sensibilidad_cafeina`, `afeccion_renal`, `afeccion_hepatica`, `diabetes`, `restriccion_azucar` | 0/1 | 1 = declarada, 0 = no |
| **Dietética** | `intolerancia_lactosa`, `celiaquia`, `vegano`, `vegetariano` | 0/1 | 1 = declarada, 0 = no |
| **Objetivo** | `objetivo` | enum | `hipertrofia`, `deficit_calorico`, `rendimiento_energia`, `recuperacion_muscular_articular` |
| **Biométrica** | `imc` | numérico | (0, 100] |
| **Biométrica** | `edad` | derivada | Calculada dinámicamente de `fecha_nacimiento` |
| **Biométrica** | `somatotipo` | enum | `ectomorfo`, `mesomorfo`, `endomorfo` |
| **Biométrica** | `nivel_experiencia` | enum | `principiante`, `intermedio`, `avanzado` |

---

## 3. Categorías Técnicas y Exclusiones de Seguridad

| Código | Categoría Técnica | Exclusiones Duras (Nivel 1-2) |
|---|---|---|
| **H1** | Proteína aislada de suero | Afección renal, diabetes/azúcar, intolerancia a lactosa, vegano |
| **H2** | Proteína vegetal + BCAA | Afección renal |
| **H3** | Quemador lipotrópico sin estimulantes | Hipertensión, sensibilidad a cafeína, afección hepática |
| **H4** | Creatina monohidratada + carbohidrato | Afección renal, diabetes, restricción de azúcar |

---

## 4. Pipeline de Entrenamiento y Preprocesamiento

Los scripts de preprocesamiento y entrenamiento forman parte de la API y son totalmente reproducibles.

### Comandos de ejecución (desde la raíz del repositorio):

```bash
# Preprocesamiento y entrenamiento con el dataset por defecto (API/initmodel/dataset.csv):
API\venv\Scripts\python API\controllers\modeloML\train_cart.py

# Entrenamiento con un dataset alternativo:
API\venv\Scripts\python API\controllers\modeloML\train_cart.py --dataset ruta/a/dataset.csv

# Sólo preprocesamiento y reporte de datos:
API\venv\Scripts\python API\controllers\modeloML\preprocess.py --dataset API\initmodel\dataset.csv
```

### Proceso de `train_cart.py`:
1. **Limpieza (`preprocess.py`):** Normaliza nombres de columnas, elimina duplicados exactos, valida etiquetas `H1..H4`, castea variables binarias a `0/1`, mapea enums y realiza imputación por medianas de `imc` y `edad`.
2. **Vectorización (`features.py`):** Utiliza exactamente la misma función `build_feature_vector()` compartida entre la inferencia en producción y el entrenamiento.
3. **División (`train_test_split`):** `test_size=0.2`, `random_state=42`, estratificado cuando la clase minoritaria tiene $\ge 2$ instancias.
4. **Optimización de hiperparámetros:** Búsqueda en grilla (`GridSearchCV`) sobre `criterion`, `max_depth`, `min_samples_split`, `min_samples_leaf` y `ccp_alpha`. Si hay desbalance severo (> 2x), se evalúa `class_weight="balanced"`.
5. **Guardado de artefactos:** Escribe `modelo_cart.pkl` y `metadata.json` en `API/controllers/modeloML/artifacts/`. La API recarga automáticamente el modelo si detecta actualización en disco.

---

## 5. Endpoints de Recomendación en la API

- `GET /recommendations/for-me`: Recomendación para el cliente autenticado (portal cliente, rol 4).
- `GET /recommendations/for-client/{id}`: Recomendación para un cliente específico (rol administrador 1 o propio cliente 4).
- `POST /recommendations/retrain`: Invalida la caché Redis de recomendaciones para forzar recálculo.

**Estructura de respuesta:**
- `categoria`: Código predicho/asignado (`H1`, `H2`, `H3`, `H4` o `null`).
- `categoria_nombre`: Nombre descriptivo de la categoría técnica.
- `fuente`: `modelo` | `fallback_objetivo` | `fallback_seguridad` | `sin_recomendacion`.
- `prediccion_modelo`: Categoría originalmente predicha por el árbol CART.
- `modelo`: Metadatos del modelo entrenado (fecha, versión, accuracy, parámetros).
- `restricciones_aplicadas`: Lista de restricciones clínicas/dietéticas detectadas.
- `advertencias`: Advertencias médicas/nutricionales asociadas.
- `productos`: Lista de productos disponibles en inventario compatibles con la recomendación (`stock_total > 0`).
