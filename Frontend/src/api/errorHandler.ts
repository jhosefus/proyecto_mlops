interface ApiValidationErrorItem {
  loc?: Array<string | number>
  msg?: string
  type?: string
}

interface AxiosErrorLike {
  message?: string
  code?: string
  response?: {
    status?: number
    data?: {
      detail?: string | ApiValidationErrorItem[] | Record<string, unknown>
      message?: string
    }
  }
}

const FIELD_LABELS: Record<string, string> = {
  email: 'correo electrónico',
  password: 'contraseña',
  nombre: 'nombre',
  apellido: 'apellido',
  id_rol: 'rol',
  code: 'código de verificación',
  telefono: 'teléfono',
  cargo: 'cargo',
  salario: 'salario',
}

export function getFriendlyErrorMessage(error: unknown, fallback = 'No fue posible completar la operación. Intenta nuevamente.'): string {
  if (!error) return fallback

  const err = error as AxiosErrorLike

  // 1. Error de conexión o red
  if (!err.response) {
    if (err.code === 'ECONNABORTED' || err.message?.toLowerCase().includes('timeout')) {
      return 'El servidor tardó demasiado en responder. Por favor verifica tu conexión e intenta de nuevo.'
    }
    return 'No se pudo conectar con el servidor. Revisa tu conexión a internet o intenta más tarde.'
  }

  const status = err.response.status
  const detail = err.response.data?.detail ?? err.response.data?.message

  // 2. Errores de validación Pydantic (HTTP 422 - Falta de campos / formatos inválidos)
  if (status === 422) {
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0]
      const rawField = String(first.loc?.[first.loc.length - 1] ?? '')
      const fieldLabel = FIELD_LABELS[rawField] || rawField

      if (first.type?.includes('missing')) {
        return `Por favor completa el campo obligatorio: ${fieldLabel || 'campo requerido'}.`
      }
      if (rawField === 'email') {
        return 'Por favor ingresa un correo electrónico válido (ejemplo: usuario@correo.com).'
      }
      if (rawField === 'password') {
        return 'La contraseña debe tener al menos 8 caracteres.'
      }
      if (rawField === 'code') {
        return 'El código de verificación debe contener 5 caracteres.'
      }
      if (first.msg) {
        return `Datos incompletos o inválidos en ${fieldLabel}.`
      }
    }
    return 'Por favor completa todos los campos requeridos con el formato correcto.'
  }

  // 3. Obtener el texto del error si es string
  const detailStr = typeof detail === 'string' ? detail.trim() : ''
  const lower = detailStr.toLowerCase()

  // 4. Errores de autenticación / Login / MFA (HTTP 401)
  if (status === 401) {
    if (lower.includes('código') || lower.includes('codigo') || lower.includes('mfa')) {
      return 'El código de verificación es incorrecto o ha expirado. Verifica el código e intenta nuevamente.'
    }
    if (lower.includes('token') || lower.includes('sesión') || lower.includes('sesion')) {
      return 'Tu sesión ha expirado o es inválida. Por favor inicia sesión nuevamente.'
    }
    return 'Correo o contraseña incorrectos. Por favor verifica tus credenciales.'
  }

  // 5. Bloqueo por intentos fallidos (HTTP 429)
  if (status === 429 || lower.includes('bloqueada') || lower.includes('15 minutos')) {
    return 'Demasiados intentos fallidos. Tu cuenta ha sido bloqueada temporalmente por 15 minutos por seguridad.'
  }

  // 6. Datos duplicados o conflictos (HTTP 409)
  if (status === 409 && (lower.includes('stock') || lower.includes('reserva'))) {
    return detailStr.charAt(0).toUpperCase() + detailStr.slice(1)
  }
  if (status === 409 || lower.includes('ya registrada') || lower.includes('ya existe') || lower.includes('duplicad')) {
    if (lower.includes('ya tiene usuarios')) {
      return 'El sistema ya cuenta con una cuenta de administrador registrada. Inicia sesión con tus credenciales.'
    }
    if (lower.includes('al menos un administrador')) {
      return 'No es posible realizar la acción: el sistema debe conservar al menos un administrador activo.'
    }
    if (lower.includes('desactivado')) {
      return 'No es posible modificar un usuario que ha sido desactivado.'
    }
    return 'Este correo electrónico o registro ya existe en el sistema. Por favor utiliza uno diferente.'
  }

  // 7. Permisos insuficientes (HTTP 403)
  if (status === 403) {
    return 'No tienes permisos suficientes para realizar esta operación.'
  }

  // 8. No encontrado (HTTP 404)
  if (status === 404) {
    // Un 404 sin cuerpo llega cuando la RUTA no existe en el servidor (API vieja sin
    // reiniciar, o ruta desactivada). Es un problema distinto a un recurso ausente y
    // decir "no se encontró el registro" manda a buscar en el sitio equivocado.
    if (!detailStr || /^(not found|no encontrado)$/i.test(detailStr.trim())) {
      return 'La API no tiene esta ruta. Suele pasar si el servidor está desactualizado: reinícialo.'
    }
    if (lower.includes('usuario')) {
      return 'El usuario solicitado no fue encontrado.'
    }
    return 'El registro solicitado no fue encontrado.'
  }

  // 9. Error del servidor (HTTP 500+)
  if (status && status >= 500) {
    if (detailStr && !/(traceback|asyncpg|sqlstate|exception|column|table)/i.test(detailStr)) {
      return detailStr.charAt(0).toUpperCase() + detailStr.slice(1)
    }
    return 'Ocurrió un problema temporal en el servidor. Por favor intenta de nuevo en unos minutos.'
  }

  // 10. Si el backend envió un mensaje seguro y legible, filtrando volcados técnicos
  if (detailStr) {
    // Si contiene rastros técnicos de python, base de datos o stacktrace, no mostrar al usuario
    const hasTechnicalTerms = /(traceback|bcrypt|attributeerror|syntaxerror|exception|asyncpg|sqlstate|psycopg|table|column)/i.test(detailStr)
    if (hasTechnicalTerms) {
      if (lower.includes('administrador inicial') || lower.includes('bootstrap')) {
        return 'No se pudo crear la cuenta inicial. Por favor verifica los datos e intenta nuevamente.'
      }
      return fallback
    }
    // Formatear la primera letra mayúscula
    return detailStr.charAt(0).toUpperCase() + detailStr.slice(1)
  }

  return fallback
}
