import type { RecommendedProduct } from '../../api/api'

export type ProductBenefit = { icon: string; title: string; text: string }

type Rule = { test: RegExp; benefits: ProductBenefit[] }

const RULES: Rule[] = [
  {
    test: /prote|whey|casein|albumina|suero|isolad/i,
    benefits: [
      { icon: 'fitness_center', title: 'Músculo', text: 'Aporta proteína para conservar y construir masa muscular.' },
      { icon: 'restaurant', title: 'Nutrición diaria', text: 'Ayuda a completar tu consumo de proteína del día.' },
      { icon: 'bolt', title: 'Recuperación', text: 'Buena opción después de entrenar.' },
    ],
  },
  {
    test: /creatin/i,
    benefits: [
      { icon: 'trending_up', title: 'Fuerza', text: 'Favorece la potencia en series cortas e intensas.' },
      { icon: 'fitness_center', title: 'Rendimiento', text: 'Apoya el trabajo de fuerza y volumen.' },
      { icon: 'science', title: 'Fácil de usar', text: 'Se toma a diario, sin preparaciones complicadas.' },
    ],
  },
  {
    test: /pre.?entren|energ|estimul|cafein|beta.?alanin/i,
    benefits: [
      { icon: 'bolt', title: 'Energía', text: 'Te ayuda a rendir en sesiones exigentes.' },
      { icon: 'psychology', title: 'Concentración', text: 'Favorece el enfoque antes de entrenar.' },
      { icon: 'schedule', title: 'Antes del gym', text: 'Tómalo unos minutos antes de la sesión.' },
    ],
  },
  {
    test: /amino|bcaa|glutamina|eaa/i,
    benefits: [
      { icon: 'healing', title: 'Recuperación', text: 'Apoya la reparación muscular después del esfuerzo.' },
      { icon: 'water_drop', title: 'Hidratación', text: 'Se disuelve fácil en agua o bebida deportiva.' },
      { icon: 'fitness_center', title: 'Constancia', text: 'Ideal para mantener tu rutina de entrenamiento.' },
    ],
  },
  {
    test: /vitamin|multivit|omega|colagen|articul|calcio|magnesio|zinc|hierro/i,
    benefits: [
      { icon: 'health_and_safety', title: 'Bienestar', text: 'Complementa nutrientes que tu cuerpo necesita.' },
      { icon: 'favorite', title: 'Articulaciones', text: 'Apoya el cuidado de huesos y articulaciones.' },
      { icon: 'verified', title: 'Uso diario', text: 'Pensado para acompañar tu alimentación.' },
    ],
  },
  {
    test: /electrolit|hidrat|isoton|sales|suero/i,
    benefits: [
      { icon: 'water_drop', title: 'Hidratación', text: 'Repone líquidos y sales durante el ejercicio.' },
      { icon: 'local_drink', title: 'Sabor agradable', text: 'Fácil de tomar antes, durante o después.' },
      { icon: 'bolt', title: 'Resistencia', text: 'Ayuda a sostener sesiones largas o con calor.' },
    ],
  },
  {
    test: /carbo|ganador|mass|dextrosa|maltodextrina/i,
    benefits: [
      { icon: 'local_fire_department', title: 'Energía', text: 'Aporta calorías para entrenamientos intensos.' },
      { icon: 'trending_up', title: 'Volumen', text: 'Útil si buscas aumentar tu peso corporal.' },
      { icon: 'battery_charging_full', title: 'Reserva', text: 'Recarga glucógeno antes o después de entrenar.' },
    ],
  },
  {
    test: /quemador|termogen|fat|l.?carnitin/i,
    benefits: [
      { icon: 'local_fire_department', title: 'Definición', text: 'Acompaña una etapa de pérdida de grasa.' },
      { icon: 'bolt', title: 'Energía', text: 'Te ayuda a mantener el ritmo de entrenamiento.' },
      { icon: 'info', title: 'En contexto', text: 'Funciona mejor junto a dieta y ejercicio.' },
    ],
  },
]

const DEFAULT_BENEFITS: ProductBenefit[] = [
  { icon: 'verified', title: 'A tu medida', text: 'Coincide con tu perfil y tus preferencias.' },
  { icon: 'inventory_2', title: 'Disponible', text: 'Hay stock para que puedas reservarlo hoy.' },
  { icon: 'workspace_premium', title: 'Suma puntos', text: 'Cada unidad acerca tu próximo descuento.' },
]

/** Resumen corto de beneficios según la categoría del producto recomendado. */
export function productBenefits(product: RecommendedProduct): ProductBenefit[] {
  const key = `${product.categoria_tecnica ?? ''} ${product.categoria ?? ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
  const rule = RULES.find((entry) => entry.test.test(key))
  return rule ? rule.benefits : DEFAULT_BENEFITS
}
