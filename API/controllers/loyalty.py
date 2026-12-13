"""Reglas de fidelidad: acumulación por unidad y canje de puntos por descuentos.

Fuente única de verdad de las reglas de puntos, reutilizable sin base de datos
(los tests las ejercitan directamente). El antiguo trigger SQL de puntos se retiró
(ver `SQL/tablas_sistema.sql`)
porque el cálculo depende de las unidades vendidas, del saldo actual del cliente y
del tope de 1000 puntos, datos que un trigger BEFORE INSERT sobre `ventas` no tiene.

Reglas vigentes:
    * Cada unidad vendida otorga entre 5 y 10 puntos (`productos.puntos_por_unidad`).
    * El saldo del cliente nunca supera `MAX_PUNTOS` (1000); el excedente no se acredita.
    * Cada 100 puntos canjeados dan 10% de descuento, con tope de 30% (300 puntos).
    * El canje consume los puntos (se registra como CANJEADO en `historial_puntos`).
"""
from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal
from typing import Iterable

MAX_PUNTOS = 1000
PUNTOS_POR_UNIDAD_MIN = 5
PUNTOS_POR_UNIDAD_MAX = 10
PUNTOS_POR_TRAMO = 100
DESCUENTO_POR_TRAMO = 10
DESCUENTO_MAXIMO = 30
PUNTOS_CANJE_MAXIMO = (DESCUENTO_MAXIMO // DESCUENTO_POR_TRAMO) * PUNTOS_POR_TRAMO  # 300


def calcular_puntos_ganados(items: Iterable[tuple[int, int]]) -> int:
    """Puntos que otorga una venta: suma de (unidades × puntos por unidad)."""
    return sum(int(cantidad) * int(puntos) for cantidad, puntos in items)


def puntos_a_acreditar(saldo_actual: int, puntos_ganados: int) -> int:
    """Puntos realmente acreditados respetando el tope `MAX_PUNTOS`.

    Devuelve el excedente recortado: si el saldo ya es 1000, devuelve 0.
    """
    if puntos_ganados <= 0:
        return 0
    disponible = max(0, MAX_PUNTOS - int(saldo_actual))
    return min(int(puntos_ganados), disponible)


def descuento_para_puntos(puntos: int) -> int:
    """Porcentaje de descuento (0/10/20/30) que otorgan los puntos canjeados."""
    if puntos <= 0:
        return 0
    tramos = int(puntos) // PUNTOS_POR_TRAMO
    return min(tramos * DESCUENTO_POR_TRAMO, DESCUENTO_MAXIMO)


def canje_valido(puntos: int) -> bool:
    """El canje debe ser un tramo exacto: 0, 100, 200 o 300 (tope 30%)."""
    return int(puntos) in (
        0,
        PUNTOS_POR_TRAMO,
        2 * PUNTOS_POR_TRAMO,
        PUNTOS_CANJE_MAXIMO,
    )


def calcular_descuento_monto(subtotal, porcentaje: int) -> Decimal:
    """Monto descontado como Decimal (moneda NUMERIC(10,2), redondeo a 2 decimales).

    Se usa Decimal (no float) para que la aritmética con `ventas.subtotal` y la
    inserción en la columna NUMERIC vía asyncpg sean exactas.
    """
    monto = Decimal(str(subtotal)) * Decimal(int(porcentaje)) / Decimal(100)
    return monto.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def tramos_descuento(saldo: int) -> list[dict]:
    """Tramos de canje alcanzables con el saldo actual."""
    return [
        {"puntos": puntos, "porcentaje": descuento_para_puntos(puntos)}
        for puntos in range(PUNTOS_POR_TRAMO, PUNTOS_CANJE_MAXIMO + 1, PUNTOS_POR_TRAMO)
        if puntos <= int(saldo)
    ]


def siguiente_tramo(saldo: int) -> dict | None:
    """Próximo tramo por alcanzar, con los puntos que faltan. None si ya es 30%."""
    saldo = int(saldo)
    for puntos in range(PUNTOS_POR_TRAMO, PUNTOS_CANJE_MAXIMO + 1, PUNTOS_POR_TRAMO):
        if puntos > saldo:
            return {
                "puntos": puntos,
                "porcentaje": descuento_para_puntos(puntos),
                "puntos_faltantes": puntos - saldo,
            }
    return None


def resumen_puntos(saldo: int) -> dict:
    """Estado de fidelidad del cliente para mostrar en el portal."""
    saldo = max(0, min(int(saldo), MAX_PUNTOS))
    return {
        "puntos_fidelidad": saldo,
        "max_puntos": MAX_PUNTOS,
        "descuento_disponible": descuento_para_puntos(saldo),
        "tramos_disponibles": tramos_descuento(saldo),
        "siguiente_tramo": siguiente_tramo(saldo),
    }
