/** Formas de venta soportadas y su etiqueta legible (compartido por los paneles de ventas). */
export const PAGOS = [
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'tarjeta', label: 'Tarjeta' },
  { value: 'transferencia', label: 'Transferencia' },
  { value: 'qr', label: 'QR' },
] as const

/** Etiqueta legible de una forma de pago (admite valores no listados). */
export function etiquetaPago(valor?: string | null): string {
  if (!valor) return '—'
  const conocido = PAGOS.find((p) => p.value === valor.toLowerCase())
  return conocido ? conocido.label : valor
}
