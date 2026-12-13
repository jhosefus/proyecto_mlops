type QuantityStepperProps = {
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
  disabled?: boolean
  ariaLabel?: string
  size?: 'sm' | 'md'
}

/** Ajusta un valor entero dentro de un rango seguro (nunca deja negativos). */
function clampQuantity(value: number, min: number, max: number): number {
  const safeMin = Math.max(0, Math.trunc(min))
  const safeMax = Math.max(safeMin, Math.trunc(max))
  if (!Number.isFinite(value)) return safeMin
  return Math.max(safeMin, Math.min(safeMax, Math.trunc(value)))
}

/**
 * Selector de cantidad con botones y entrada numérica. Se usa en ventas,
 * carrito y retiro de reservas para que la cantidad nunca baje del mínimo.
 */
export function QuantityStepper({
  value,
  onChange,
  min = 1,
  max,
  disabled = false,
  ariaLabel = 'Cantidad',
  size = 'md',
}: QuantityStepperProps) {
  const safeMin = Math.max(0, Math.trunc(min))
  const safeMax = Math.max(safeMin, Math.trunc(max ?? Number.MAX_SAFE_INTEGER))
  const shown = clampQuantity(value, safeMin, safeMax)
  const update = (next: number) => onChange(clampQuantity(next, safeMin, safeMax))

  return (
    <div className={`qty-stepper qty-stepper--${size}`}>
      <button
        type="button"
        className="qty-stepper__btn"
        onClick={() => update(shown - 1)}
        disabled={disabled || shown <= safeMin}
        aria-label="Disminuir cantidad"
      >
        <span className="material-icons" style={{ fontSize: 16 }}>remove</span>
      </button>
      <input
        aria-label={ariaLabel}
        type="number"
        min={safeMin}
        max={safeMax}
        step={1}
        value={shown}
        disabled={disabled}
        onChange={(event) => update(Number(event.target.value))}
        onBlur={() => update(shown)}
      />
      <button
        type="button"
        className="qty-stepper__btn"
        onClick={() => update(shown + 1)}
        disabled={disabled || shown >= safeMax}
        aria-label="Aumentar cantidad"
      >
        <span className="material-icons" style={{ fontSize: 16 }}>add</span>
      </button>
    </div>
  )
}
