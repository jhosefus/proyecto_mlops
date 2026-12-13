import { useRef, type ReactNode } from 'react'

type PhotoPickerProps = {
  preview: string | null
  initials?: string
  label?: string
  hint?: string
  busy?: boolean
  onSelect: (file: File | undefined) => void
  extra?: ReactNode
}

/** Selector de foto de perfil reutilizable (clientes, empleados y perfil). */
export function PhotoPicker({
  preview,
  initials = '?',
  label = 'Foto de perfil',
  hint = 'Formatos: JPG, PNG o WebP.',
  busy = false,
  onSelect,
  extra,
}: PhotoPickerProps) {
  const inputRef = useRef<HTMLInputElement>(null)

  return (
    <div className="photo-picker">
      <div className="photo-picker__avatar">
        {preview ? (
          <img src={preview} alt={label} />
        ) : (
          <span className="photo-picker__initials">{initials}</span>
        )}
        <button
          type="button"
          className="photo-picker__edit"
          title="Elegir foto"
          aria-label="Elegir foto"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          <span className="material-icons" style={{ fontSize: 15 }}>
            {busy ? 'hourglass_empty' : 'photo_camera'}
          </span>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={(event) => {
            onSelect(event.target.files?.[0])
            event.target.value = ''
          }}
        />
      </div>
      <div className="photo-picker__info">
        <b>{label}</b>
        <small>{hint}</small>
        {extra}
      </div>
    </div>
  )
}
