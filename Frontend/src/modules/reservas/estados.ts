import type { ReservaEstado } from '../../api/api'

export const ESTADO_LABEL: Record<ReservaEstado, string> = {
  pendiente: 'Pendiente de aprobación',
  aprobada: 'Aprobada · 24 horas para retirar',
  retirada: 'Retirada',
  cancelada: 'Cancelada',
  vencida: 'Vencida',
}

export const ESTADO_COLOR: Record<ReservaEstado, { bg: string; text: string; dot: string }> = {
  pendiente: { bg: '#fef3c7', text: '#b45309', dot: '#f59e0b' },
  aprobada: { bg: '#dcfce7', text: '#15803d', dot: '#22c55e' },
  retirada: { bg: '#e0e7ff', text: '#3730a3', dot: '#6366f1' },
  cancelada: { bg: '#fee2e2', text: '#991b1b', dot: '#ef4444' },
  vencida: { bg: '#f3f4f6', text: '#374151', dot: '#9ca3af' },
}
