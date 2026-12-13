"""Stock vendible: la única definición de "hay stock disponible" para el módulo ML.

`productos.stock_total` es un contador desnormalizado que sólo el trigger de venta
(`fn_procesar_salida_stock`) decrementa. No dice nada sobre la vigencia real de las
unidades: un producto puede tener `stock_total > 0` y ser **invendible** si todo su
stock restante vive en lotes ya vencidos. La verdad por unidad está en `lotes`.

Regla autoritativa: un producto es vendible si tiene al menos un lote con
`cantidad_actual > 0` y `fecha_vencimiento >= CURRENT_DATE`. Un lote que vence HOY
sigue siendo vendible (se consume durante el día); vencido ayer, no.

Igual que `labels.py` centraliza las etiquetas y `rules.py` las restricciones clínicas,
este módulo centraliza el predicado de stock: el SQL y las pruebas no pueden divergir.
No reescribir el predicado inline en las consultas, importar `LOTE_VENDIBLE_SQL`.
"""
from __future__ import annotations

from datetime import date, datetime
from typing import Any, Iterable, Optional

# Predicado SQL canónico, con alias de tabla `l`. Insertar tal cual en consultas que
# ya tengan FROM lotes l. Es la definición ejecutable de "stock vendible".
LOTE_VENDIBLE_SQL = "l.cantidad_actual > 0 AND l.fecha_vencimiento >= CURRENT_DATE"


def _as_date(value: Any) -> Optional[date]:
    """Normaliza date/datetime/ISO-string a date; None si no es interpretable."""
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        try:
            return date.fromisoformat(value.strip()[:10])
        except ValueError:
            return None
    return None


def lote_vendible(cantidad_actual: Any, fecha_vencimiento: Any, hoy: Optional[date] = None) -> bool:
    """Espejo en Python de `LOTE_VENDIBLE_SQL`.

    Sirve de especificación ejecutable del fragmento SQL: los tests comprueban aquí la
    frontera de vencimiento (hoy / ayer / inválido) sin necesidad de una base de datos,
    y `LOTE_VENDIBLE_SQL` debe seguir significando exactamente lo mismo.
    """
    try:
        unidades = int(cantidad_actual or 0)
    except (TypeError, ValueError):
        return False
    if unidades <= 0:
        return False
    vencimiento = _as_date(fecha_vencimiento)
    if vencimiento is None:
        return False
    return vencimiento >= (hoy or date.today())


def unidades_vendibles(lotes: Iterable[dict], hoy: Optional[date] = None) -> int:
    """Suma de unidades realmente vendibles de filas de `lotes` (ignora las vencidas)."""
    total = 0
    for row in lotes or ():
        if lote_vendible(row.get("cantidad_actual"), row.get("fecha_vencimiento"), hoy):
            total += int(row["cantidad_actual"])
    return total


def tiene_stock_vendible(unidades_por_producto: dict[int, int], id_producto: int) -> bool:
    """¿El producto tiene unidades vendibles según el mapa de unidades ya calculado?"""
    return unidades_por_producto.get(id_producto, 0) > 0
