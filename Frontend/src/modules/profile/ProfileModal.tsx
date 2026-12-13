import { useEffect, useState, type FormEvent } from 'react'
import {
  profileApi,
  resolveImageUrl,
  type MyProfile,
  type NivelExperiencia,
  type ObjetivoFisico,
  type Somatotipo,
} from '../../api/api'
import { getFriendlyErrorMessage } from '../../api/errorHandler'
import { useAuth } from '../auth/AuthContext'
import { Alert, Modal, ModalHeader } from '../common/Modal'
import { PhotoPicker } from '../common/PhotoPicker'

type BinaryKey =
  | 'hipertension'
  | 'sensibilidad_cafeina'
  | 'afeccion_renal'
  | 'afeccion_hepatica'
  | 'diabetes'
  | 'restriccion_azucar'
  | 'intolerancia_lactosa'
  | 'celiaquia'
  | 'vegano'
  | 'vegetariano'

const CLINICAL_FIELDS: { key: BinaryKey; label: string }[] = [
  { key: 'hipertension', label: 'Hipertensión' },
  { key: 'sensibilidad_cafeina', label: 'Sensibilidad a la cafeína' },
  { key: 'afeccion_renal', label: 'Afección renal' },
  { key: 'afeccion_hepatica', label: 'Afección hepática' },
  { key: 'diabetes', label: 'Diabetes' },
  { key: 'restriccion_azucar', label: 'Restricción de azúcar' },
]

const DIET_FIELDS: { key: BinaryKey; label: string }[] = [
  { key: 'intolerancia_lactosa', label: 'Intolerancia a la lactosa' },
  { key: 'celiaquia', label: 'Condición celíaca' },
  { key: 'vegano', label: 'Vegano' },
  { key: 'vegetariano', label: 'Vegetariano' },
]

const ALL_FLAGS = [...CLINICAL_FIELDS, ...DIET_FIELDS]

const OBJETIVO_OPTIONS: { value: ObjetivoFisico | ''; label: string }[] = [
  { value: 'hipertrofia', label: 'Hipertrofia' },
  { value: 'deficit_calorico', label: 'Déficit calórico' },
  { value: 'rendimiento_energia', label: 'Rendimiento / Energía' },
  { value: 'recuperacion_muscular_articular', label: 'Recuperación muscular y articular' },
]

const SOMATOTIPO_OPTIONS: { value: Somatotipo | ''; label: string }[] = [
  { value: 'ectomorfo', label: 'Ectomorfo' },
  { value: 'mesomorfo', label: 'Mesomorfo' },
  { value: 'endomorfo', label: 'Endomorfo' },
]

const EXPERIENCIA_OPTIONS: { value: NivelExperiencia | ''; label: string }[] = [
  { value: 'principiante', label: 'Principiante' },
  { value: 'intermedio', label: 'Intermedio' },
  { value: 'avanzado', label: 'Avanzado' },
]

export function ProfileModal({
  close,
  onUpdated,
}: {
  close: () => void
  onUpdated?: (profile: MyProfile) => void
}) {
  const { updateUser } = useAuth()
  const [profile, setProfile] = useState<MyProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [showPasswordModal, setShowPasswordModal] = useState(false)

  const [nombre, setNombre] = useState('')
  const [apellido, setApellido] = useState('')
  const [email, setEmail] = useState('')
  const [telefono, setTelefono] = useState('')
  const [telefonoSecundario, setTelefonoSecundario] = useState('')
  const [fechaNacimiento, setFechaNacimiento] = useState('')
  const [direccion, setDireccion] = useState('')
  const [ciudad, setCiudad] = useState('')
  const [tipoDocumento, setTipoDocumento] = useState('CI')
  const [numeroDocumento, setNumeroDocumento] = useState('')
  const [complemento, setComplemento] = useState('')
  const [flags, setFlags] = useState<Record<BinaryKey, boolean>>(
    () => Object.fromEntries(ALL_FLAGS.map((f) => [f.key, false])) as Record<BinaryKey, boolean>,
  )
  const [objetivo, setObjetivo] = useState<ObjetivoFisico | ''>('')
  const [imc, setImc] = useState('')
  const [somatotipo, setSomatotipo] = useState<Somatotipo | ''>('')
  const [experiencia, setExperiencia] = useState<NivelExperiencia | ''>('')

  const applyProfile = (p: MyProfile) => {
    setProfile(p)
    setNombre(p.nombre ?? '')
    setApellido(p.apellido ?? '')
    setEmail(p.email ?? '')
    setTelefono(p.telefono ?? '')
    setTelefonoSecundario(p.telefono_secundario ?? '')
    setFechaNacimiento(p.fecha_nacimiento ? p.fecha_nacimiento.slice(0, 10) : '')
    setDireccion(p.direccion ?? '')
    setCiudad(p.ciudad ?? '')
    setTipoDocumento(p.tipo_documento ?? 'CI')
    setNumeroDocumento(p.numero_documento ?? '')
    setComplemento(p.complemento ?? '')
    setFlags(
      Object.fromEntries(ALL_FLAGS.map((f) => [f.key, Boolean(p[f.key])])) as Record<BinaryKey, boolean>,
    )
    setObjetivo((p.objetivo as ObjetivoFisico | null) ?? '')
    setImc(p.imc != null ? String(p.imc) : '')
    setSomatotipo((p.somatotipo as Somatotipo | null) ?? '')
    setExperiencia((p.nivel_experiencia as NivelExperiencia | null) ?? '')
  }

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await profileApi.get()
      applyProfile(res.data)
    } catch (err) {
      setError(getFriendlyErrorMessage(err, 'No fue posible cargar tu perfil.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const isClient = profile?.id_rol === 4

  const photoUrl = resolveImageUrl(profile?.foto_perfil)

  const handlePhotoChange = async (file: File | undefined) => {
    if (!file) return
    setUploadingPhoto(true)
    setError('')
    setNotice('')
    try {
      await profileApi.uploadPhoto(file)
      const res = await profileApi.get()
      applyProfile(res.data)
      updateUser({ foto_perfil: res.data.foto_perfil ?? null })
      setNotice('Foto de perfil actualizada correctamente.')
    } catch (err) {
      setError(getFriendlyErrorMessage(err, 'No se pudo subir la foto de perfil.'))
    } finally {
      setUploadingPhoto(false)
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setNotice('')

    const cleanNombre = nombre.trim()
    const cleanApellido = apellido.trim()
    const cleanEmail = email.trim()
    if (!cleanNombre || !cleanApellido) {
      setError('El nombre y apellido son obligatorios.')
      return
    }
    if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setError('Ingresa un correo electrónico válido.')
      return
    }

    let imcValue: number | null = null
    if (imc.trim() !== '') {
      imcValue = Number(imc)
      if (!Number.isFinite(imcValue) || imcValue <= 0 || imcValue > 100) {
        setError('El IMC debe ser un número mayor que 0 y hasta 100.')
        return
      }
    }

    const payload: Record<string, unknown> = {
      nombre: cleanNombre,
      apellido: cleanApellido,
      email: cleanEmail,
      telefono: telefono.trim() || null,
      telefono_secundario: telefonoSecundario.trim() || null,
      fecha_nacimiento: fechaNacimiento || null,
      direccion: direccion.trim() || null,
      ciudad: ciudad.trim() || null,
      tipo_documento: tipoDocumento || null,
      numero_documento: numeroDocumento.trim() || null,
      complemento: complemento.trim() || null,
    }
    if (isClient) {
      Object.assign(payload, {
        ...Object.fromEntries(Object.entries(flags).map(([k, v]) => [k, v ? 1 : 0])),
        objetivo: objetivo || null,
        imc: imcValue,
        somatotipo: somatotipo || null,
        nivel_experiencia: experiencia || null,
      })
    }

    setBusy(true)
    try {
      const res = await profileApi.update(payload)
      applyProfile(res.data)
      updateUser({
        nombre: res.data.nombre,
        apellido: res.data.apellido,
        email: res.data.email,
        foto_perfil: res.data.foto_perfil ?? null,
      })
      onUpdated?.(res.data)
      setNotice('Perfil actualizado correctamente.')
    } catch (err) {
      setError(getFriendlyErrorMessage(err, 'No se pudo guardar tu perfil.'))
    } finally {
      setBusy(false)
    }
  }

  const initials =
    (nombre || apellido)
      ? `${nombre[0] || ''}${apellido[0] || ''}`.toUpperCase()
      : (profile?.email || '??').slice(0, 2).toUpperCase()

  return (
    <>
      <Modal onClose={close} maxWidth={720} ariaLabel="Mi perfil">
        <ModalHeader
          icon="account_circle"
          title="Mi Perfil"
          subtitle="Consulta y edita tus datos personales."
        />

        {error && <Alert>{error}</Alert>}
        {notice && <Alert kind="success">{notice}</Alert>}

        {loading ? (
          <p className="modal-loading">Cargando perfil…</p>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            <PhotoPicker
              preview={photoUrl}
              initials={initials}
              label={`${nombre} ${apellido}`.trim() || 'Foto de perfil'}
              hint="Formatos: JPG, PNG o WebP."
              busy={uploadingPhoto}
              onSelect={(file) => void handlePhotoChange(file)}
              extra={(
                <>
                  <small style={{ textTransform: 'capitalize' }}>
                    {profile?.rol || 'Usuario'}{profile?.cargo ? ` · ${profile.cargo}` : ''}
                  </small>
                  {isClient && (
                    <p style={{ margin: '4px 0 0', color: '#ff6255', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>
                      <span className="material-icons" style={{ fontSize: 14 }}>stars</span> {profile?.puntos_fidelidad ?? 0} pts de fidelidad
                    </p>
                  )}
                  <button
                    type="button"
                    className="btn"
                    style={{ marginTop: 8 }}
                    onClick={() => setShowPasswordModal(true)}
                  >
                    <span className="material-icons" style={{ fontSize: 16, verticalAlign: 'middle', marginRight: 4 }}>lock</span>
                    Cambiar contraseña
                  </button>
                </>
              )}
            />

            <div className="form-grid">
              <label>
                NOMBRE *
                <input value={nombre} onChange={(e) => setNombre(e.target.value)} required disabled={busy} />
              </label>
              <label>
                APELLIDO *
                <input value={apellido} onChange={(e) => setApellido(e.target.value)} required disabled={busy} />
              </label>
              <label>
                CORREO ELECTRÓNICO *
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required disabled={busy} />
              </label>
              <label>
                FECHA DE NACIMIENTO
                <input type="date" value={fechaNacimiento} onChange={(e) => setFechaNacimiento(e.target.value)} disabled={busy} />
              </label>
              <label>
                TELÉFONO
                <input value={telefono} onChange={(e) => setTelefono(e.target.value)} disabled={busy} />
              </label>
              <label>
                TELÉFONO SECUNDARIO
                <input value={telefonoSecundario} onChange={(e) => setTelefonoSecundario(e.target.value)} disabled={busy} />
              </label>
              <label>
                TIPO DOCUMENTO
                <select value={tipoDocumento} onChange={(e) => setTipoDocumento(e.target.value)} disabled={busy}>
                  <option value="CI">Cédula de Identidad (CI)</option>
                  <option value="NIT">NIT</option>
                  <option value="PASAPORTE">Pasaporte</option>
                </select>
              </label>
              <label>
                NÚMERO DE DOCUMENTO
                <input value={numeroDocumento} onChange={(e) => setNumeroDocumento(e.target.value)} disabled={busy} />
              </label>
              <label>
                COMPLEMENTO
                <input value={complemento} onChange={(e) => setComplemento(e.target.value)} disabled={busy} />
              </label>
              <label>
                DIRECCIÓN
                <input value={direccion} onChange={(e) => setDireccion(e.target.value)} disabled={busy} />
              </label>
              <label>
                CIUDAD
                <input value={ciudad} onChange={(e) => setCiudad(e.target.value)} disabled={busy} />
              </label>
            </div>

            {isClient && (
              <div style={{ marginTop: 18, padding: '12px 14px', background: '#fdfcf9', border: '1px solid #f0eee8', borderRadius: 8 }}>
                <b style={{ fontSize: 12, color: '#171614', display: 'block', marginBottom: 8 }}>
                  Preferencias para tus recomendaciones
                </b>
                <b style={{ fontSize: 11, color: '#888', display: 'block', letterSpacing: 0.5, marginBottom: 6 }}>RESTRICCIONES CLÍNICAS</b>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '6px 14px', marginBottom: 12 }}>
                  {CLINICAL_FIELDS.map((f) => (
                    <label key={f.key} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={flags[f.key]}
                        disabled={busy}
                        onChange={(e) => setFlags((prev) => ({ ...prev, [f.key]: e.target.checked }))}
                      />
                      {f.label}
                    </label>
                  ))}
                </div>
                <b style={{ fontSize: 11, color: '#888', display: 'block', letterSpacing: 0.5, marginBottom: 6 }}>RESTRICCIONES DIETÉTICAS</b>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '6px 14px', marginBottom: 12 }}>
                  {DIET_FIELDS.map((f) => (
                    <label key={f.key} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={flags[f.key]}
                        disabled={busy}
                        onChange={(e) => setFlags((prev) => ({ ...prev, [f.key]: e.target.checked }))}
                      />
                      {f.label}
                    </label>
                  ))}
                </div>
                <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
                  <label>
                    OBJETIVO PRINCIPAL
                    <select value={objetivo} onChange={(e) => setObjetivo(e.target.value as ObjetivoFisico | '')} disabled={busy}>
                      <option value="">Sin definir</option>
                      {OBJETIVO_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </label>
                  <label>
                    IMC
                    <input type="number" step="0.1" min={0.1} max={100} value={imc} onChange={(e) => setImc(e.target.value)} disabled={busy} />
                  </label>
                  <label>
                    SOMATOTIPO
                    <select value={somatotipo} onChange={(e) => setSomatotipo(e.target.value as Somatotipo | '')} disabled={busy}>
                      <option value="">Sin definir</option>
                      {SOMATOTIPO_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </label>
                  <label>
                    NIVEL DE EXPERIENCIA
                    <select value={experiencia} onChange={(e) => setExperiencia(e.target.value as NivelExperiencia | '')} disabled={busy}>
                      <option value="">Sin definir</option>
                      {EXPERIENCIA_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </label>
                </div>
              </div>
            )}

            <div className="button-row" style={{ marginTop: 22 }}>
              <button type="button" className="btn" onClick={close} disabled={busy}>Cerrar</button>
              <button type="submit" className="btn primary" disabled={busy}>
                {busy ? 'Guardando...' : 'Guardar cambios'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {showPasswordModal && <ChangePasswordModal close={() => setShowPasswordModal(false)} />}
    </>
  )
}

function EyeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

function EyeOffIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
      <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
      <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
      <line x1="2" x2="22" y1="2" y2="22" />
    </svg>
  )
}

/** Mismas reglas que API/config/security.py → validate_password_strength */
function checkRules(p: string, c: string) {
  return {
    length: p.length >= 8,
    upper: /[A-Z]/.test(p),
    lower: /[a-z]/.test(p),
    digit: /[0-9]/.test(p),
    special: /[@#$%&*!?_.-]/.test(p),
    match: p.length > 0 && p === c,
  }
}

function ChangePasswordModal({ close }: { close: () => void }) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  const rules = checkRules(newPassword, confirmPassword)
  const allMet = Object.values(rules).every(Boolean)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setNotice('')
    if (!currentPassword) {
      setError('Ingresa tu contraseña actual.')
      return
    }
    if (!allMet) {
      setError('La nueva contraseña no cumple con todos los requisitos de seguridad.')
      return
    }
    setBusy(true)
    try {
      await profileApi.changePassword(currentPassword, newPassword)
      setNotice('Contraseña actualizada correctamente.')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    } catch (err) {
      setError(getFriendlyErrorMessage(err, 'No se pudo cambiar la contraseña.'))
    } finally {
      setBusy(false)
    }
  }

  const Req = ({ met, label }: { met: boolean; label: string }) => (
    <span className={met ? 'req-met' : 'req-pending'}>
      <span className="material-icons" style={{ fontSize: 13, verticalAlign: 'middle' }}>
        {met ? 'check_circle' : 'radio_button_unchecked'}
      </span>{' '}
      {label}
    </span>
  )

  return (
    <Modal
      as="form"
      onSubmit={submit}
      onClose={close}
      maxWidth={460}
      ariaLabel="Cambiar contraseña"
    >
      <ModalHeader
        icon="lock_reset"
        title="Cambiar contraseña"
        subtitle="Ingresa tu contraseña actual y define una nueva."
      />

      {error && <Alert>{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}

        <label className="force-label">
          CONTRASEÑA ACTUAL
          <div className="password-field-wrapper">
            <input
              type={show ? 'text' : 'password'}
              value={currentPassword}
              onChange={(e) => { setCurrentPassword(e.target.value); if (error) setError('') }}
              placeholder="Tu contraseña actual"
              disabled={busy}
              required
              autoFocus
            />
            <button type="button" className="password-toggle-btn" onClick={() => setShow(!show)} tabIndex={-1} title={show ? 'Ocultar' : 'Ver'}>
              {show ? <EyeOffIcon /> : <EyeIcon />}
            </button>
          </div>
        </label>

        <label className="force-label" style={{ marginTop: 14 }}>
          NUEVA CONTRASEÑA
          <div className="password-field-wrapper">
            <input
              type={show ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => { setNewPassword(e.target.value); if (error) setError('') }}
              placeholder="Mínimo 8 caracteres"
              disabled={busy}
              minLength={8}
              required
            />
          </div>
        </label>

        <label className="force-label" style={{ marginTop: 14 }}>
          CONFIRMAR NUEVA CONTRASEÑA
          <div className="password-field-wrapper">
            <input
              type={show ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => { setConfirmPassword(e.target.value); if (error) setError('') }}
              placeholder="Repite la nueva contraseña"
              disabled={busy}
              minLength={8}
              required
            />
          </div>
        </label>

        <div className="password-requirements">
          <Req met={rules.length} label="Al menos 8 caracteres" />
          <Req met={rules.upper} label="Al menos una mayúscula (A-Z)" />
          <Req met={rules.lower} label="Al menos una minúscula (a-z)" />
          <Req met={rules.digit} label="Al menos un número (0-9)" />
          <Req met={rules.special} label="Al menos un símbolo (@#$%&*!?_.−)" />
          <Req met={rules.match} label="Las contraseñas coinciden" />
        </div>

        <div className="button-row" style={{ marginTop: 22 }}>
          <button type="button" className="btn" onClick={close} disabled={busy}>Cancelar</button>
          <button type="submit" className="btn primary" disabled={busy || !allMet}>
            {busy ? 'Guardando...' : 'Cambiar contraseña'}
          </button>
        </div>
    </Modal>
  )
}
