/** Tamaños de página ofrecidos por el selector "Mostrar N por página". */
const PAGE_SIZE_OPTIONS = [20, 50, 100]

type PaginationProps = {
  /** Página actual (1-based). */
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
  onPageSizeChange: (size: number) => void
  label?: string
}

/**
 * Barra de paginación: muestra el rango visible, permite elegir cuántos registros
 * ver por página y navega con flechas ← → entre tandas (por defecto, de 20 en 20).
 */
export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  label = 'registros',
}: PaginationProps) {
  if (total === 0) return null

  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const current = Math.min(Math.max(page, 1), totalPages)
  const from = (current - 1) * pageSize + 1
  const to = Math.min(current * pageSize, total)

  return (
    <div className="pagination">
      <span className="pagination__info">Mostrando {from}–{to} de {total} {label}</span>

      <div className="pagination__controls">
        <label className="pagination__size">
          Mostrar
          <select value={pageSize} onChange={(e) => onPageSizeChange(Number(e.target.value))}>
            {PAGE_SIZE_OPTIONS.map((size) => (
              <option key={size} value={size}>{size}</option>
            ))}
          </select>
          por página
        </label>

        <button
          type="button"
          className="btn pagination__arrow"
          onClick={() => onPageChange(current - 1)}
          disabled={current <= 1}
          title="Ver los anteriores"
          aria-label="Página anterior"
        >
          <span className="material-icons" style={{ fontSize: 18 }}>chevron_left</span>
        </button>

        <span className="pagination__page">{current} / {totalPages}</span>

        <button
          type="button"
          className="btn pagination__arrow"
          onClick={() => onPageChange(current + 1)}
          disabled={current >= totalPages}
          title="Ver los siguientes"
          aria-label="Página siguiente"
        >
          <span className="material-icons" style={{ fontSize: 18 }}>chevron_right</span>
        </button>
      </div>
    </div>
  )
}
