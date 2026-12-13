"""Contratos Pydantic alineados uno a uno con tablas_sistema.sql."""
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, EmailStr, Field

# Valores permitidos para las variables categóricas del perfil de restricciones.
ObjetivoFisico = Literal[
    "hipertrofia", "deficit_calorico", "rendimiento_energia", "recuperacion_muscular_articular"
]
Somatotipo = Literal["ectomorfo", "mesomorfo", "endomorfo"]
NivelExperiencia = Literal["principiante", "intermedio", "avanzado"]

# Campos binarios 0/1 compartidos entre creación y actualización de clientes.
CLIENT_BINARY_FIELDS = (
    "hipertension",
    "sensibilidad_cafeina",
    "afeccion_renal",
    "afeccion_hepatica",
    "diabetes",
    "restriccion_azucar",
    "intolerancia_lactosa",
    "celiaquia",
    "vegano",
    "vegetariano",
)
CLIENT_PROFILE_FIELDS = CLIENT_BINARY_FIELDS + ("objetivo", "imc", "somatotipo", "nivel_experiencia")


class ORMModel(BaseModel):
    class Config:
        from_attributes = True


class RoleIn(ORMModel):
    nombre: str
    descripcion: str | None = None


class Role(RoleIn):
    id_rol: int
    creado_en: datetime | None = None


class PersonaIn(ORMModel):
    nombre: str
    apellido: str
    fecha_nacimiento: date | None = None


class Persona(PersonaIn):
    id_persona: int
    creado_en: datetime | None = None


class UsuarioIn(ORMModel):
    id_persona: int
    id_rol: int
    email: EmailStr
    password: str = Field(min_length=8)


class Usuario(ORMModel):
    id_usuario: int
    id_persona: int
    id_rol: int
    email: EmailStr
    estado: bool
    ultimo_login: datetime | None = None
    creado_en: datetime | None = None


class ContactoIn(ORMModel):
    id_persona: int
    telefono: str | None = None
    telefono_secundario: str | None = None
    direccion: str | None = None
    ciudad: str | None = None
    es_principal: bool = True


class Contacto(ContactoIn):
    id_contacto: int
    creado_en: datetime | None = None


class DocumentoIdentidadIn(ORMModel):
    id_persona: int
    tipo_documento: str
    numero_documento: str
    complemento: str | None = None


class DocumentoIdentidad(DocumentoIdentidadIn):
    id_documento: int


class ClienteIn(ORMModel):
    id_persona: int


class Cliente(ClienteIn):
    id_cliente: int
    puntos_fidelidad: int
    creado_en: datetime | None = None


class EmpleadoIn(ORMModel):
    id_persona: int
    cargo: str
    salario: Decimal = Field(ge=0)
    fecha_contratacion: date | None = None


class Empleado(EmpleadoIn):
    id_empleado: int


class ProveedorIn(ORMModel):
    razon_social: str
    nit_rut: str | None = None
    contacto_nombre: str | None = None
    telefono: str | None = None
    email: EmailStr | None = None


class Proveedor(ProveedorIn):
    id_proveedor: int
    creado_en: datetime | None = None


class CategoriaIn(ORMModel):
    nombre: str
    descripcion: str | None = None


class Categoria(CategoriaIn):
    id_categoria: int


class ProductoIn(ORMModel):
    id_categoria: int | None = None
    codigo_sku: str
    nombre: str
    descripcion: str | None = None
    precio_venta_base: Decimal = Field(ge=0)
    puntos_por_unidad: int = Field(5, ge=5, le=10)
    stock_total: int = Field(0, ge=0)
    url_imagen: str | None = None


class Producto(ProductoIn):
    id_producto: int
    creado_en: datetime | None = None


class ProductoUpdatePayload(ORMModel):
    id_categoria: int | None = None
    codigo_sku: str | None = None
    nombre: str | None = None
    descripcion: str | None = None
    precio_venta_base: Decimal | None = Field(None, ge=0)
    puntos_por_unidad: int | None = Field(None, ge=5, le=10)
    stock_total: int | None = Field(None, ge=0)
    url_imagen: str | None = None


class CompraIn(ORMModel):
    id_proveedor: int | None = None
    id_empleado: int | None = None
    numero_factura: str | None = None
    total: Decimal = Field(ge=0)


class Compra(CompraIn):
    id_compra: int
    fecha_compra: datetime | None = None


class LoteIn(ORMModel):
    id_producto: int
    id_compra: int | None = None
    codigo_lote: str
    fecha_vencimiento: date
    cantidad_inicial: int = Field(gt=0)
    cantidad_actual: int = Field(ge=0)
    precio_costo_unitario: Decimal = Field(ge=0)


class Lote(LoteIn):
    id_lote: int
    fecha_ingreso: datetime | None = None


class MovimientoInventarioIn(ORMModel):
    id_lote: int
    id_empleado: int | None = None
    tipo_movimiento: str
    cantidad: int
    motivo: str | None = None


class MovimientoInventario(MovimientoInventarioIn):
    id_movimiento: int
    fecha_movimiento: datetime | None = None


class ReglaPuntosIn(ORMModel):
    monto_por_punto: Decimal = Field(gt=0)
    puntos_otorgados: int = Field(1, gt=0)
    estado: bool = True
    fecha_inicio: date | None = None
    fecha_fin: date | None = None


class ReglaPuntos(ReglaPuntosIn):
    id_regla: int


class VentaIn(ORMModel):
    id_cliente: int | None = None
    id_empleado: int | None = None
    total: Decimal = Field(ge=0)
    metodo_pago: str
    monto_recibido: Decimal | None = None
    cambio: Decimal | None = None


class Venta(VentaIn):
    id_venta: int
    subtotal: Decimal = Decimal("0")
    descuento_porcentaje: int = 0
    descuento_monto: Decimal = Decimal("0")
    puntos_canjeados: int = 0
    puntos_ganados: int = 0
    fecha_venta: datetime | None = None


class DetalleVentaIn(ORMModel):
    id_lote: int
    cantidad: int = Field(gt=0)
    precio_unitario: Decimal = Field(ge=0)


class DetalleVenta(DetalleVentaIn):
    id_detalle: int
    id_venta: int
    subtotal: Decimal | None = None


class HistorialPuntosIn(ORMModel):
    id_cliente: int
    id_venta: int | None = None
    puntos: int
    tipo_operacion: str


class HistorialPuntos(HistorialPuntosIn):
    id_historial_punto: int
    fecha_registro: datetime | None = None


class ResenaIn(ORMModel):
    id_cliente: int
    id_producto: int
    calificacion: int = Field(ge=1, le=5)
    comentario: str | None = None


class Resena(ResenaIn):
    id_resena: int
    fecha_creacion: datetime | None = None


class LogAuditoria(ORMModel):
    id_log: int
    id_usuario: int | None = None
    accion: str
    tabla_afectada: str
    datos_anteriores: dict[str, Any] | None = None
    datos_nuevos: dict[str, Any] | None = None
    ip_origen: str | None = None
    fecha_registro: datetime | None = None


class RegisterPayload(PersonaIn):
    email: EmailStr
    password: str | None = Field(None, min_length=8)
    id_rol: int = Field(4, ge=1, le=4)
    telefono: str | None = None
    cargo: str | None = None
    salario: Decimal | None = Field(None, ge=0)
    # Documento de identidad (opcional): se guarda en `documentos_identidad` junto al alta.
    tipo_documento: str | None = None
    numero_documento: str | None = None
    complemento: str | None = None


class ChangeFirstPasswordPayload(ORMModel):
    new_password: str = Field(min_length=8)


class ClientCreatePayload(ORMModel):
    nombre: str = Field(min_length=1, max_length=100)
    apellido: str = Field(min_length=1, max_length=100)
    email: EmailStr | None = None
    fecha_nacimiento: date | None = None
    telefono: str | None = None
    telefono_secundario: str | None = None
    direccion: str | None = None
    ciudad: str | None = None
    tipo_documento: str | None = None
    numero_documento: str | None = None
    complemento: str | None = None
    puntos_fidelidad: int = Field(0, ge=0, le=1000)
    # Restricciones clínicas/dietéticas: 0 = no declarada, 1 = declarada.
    hipertension: int = Field(0, ge=0, le=1)
    sensibilidad_cafeina: int = Field(0, ge=0, le=1)
    afeccion_renal: int = Field(0, ge=0, le=1)
    afeccion_hepatica: int = Field(0, ge=0, le=1)
    diabetes: int = Field(0, ge=0, le=1)
    restriccion_azucar: int = Field(0, ge=0, le=1)
    intolerancia_lactosa: int = Field(0, ge=0, le=1)
    celiaquia: int = Field(0, ge=0, le=1)
    vegano: int = Field(0, ge=0, le=1)
    vegetariano: int = Field(0, ge=0, le=1)
    objetivo: ObjetivoFisico | None = None
    imc: float | None = Field(None, gt=0, le=100)
    somatotipo: Somatotipo | None = None
    nivel_experiencia: NivelExperiencia | None = None


class ClientUpdatePayload(ORMModel):
    nombre: str | None = Field(None, min_length=1, max_length=100)
    apellido: str | None = Field(None, min_length=1, max_length=100)
    email: EmailStr | None = None
    fecha_nacimiento: date | None = None
    telefono: str | None = None
    telefono_secundario: str | None = None
    direccion: str | None = None
    ciudad: str | None = None
    tipo_documento: str | None = None
    numero_documento: str | None = None
    complemento: str | None = None
    puntos_fidelidad: int | None = Field(None, ge=0, le=1000)
    estado: bool | None = None
    # None significa "no enviado": el campo no se modifica (exclude_unset en la ruta).
    hipertension: int | None = Field(None, ge=0, le=1)
    sensibilidad_cafeina: int | None = Field(None, ge=0, le=1)
    afeccion_renal: int | None = Field(None, ge=0, le=1)
    afeccion_hepatica: int | None = Field(None, ge=0, le=1)
    diabetes: int | None = Field(None, ge=0, le=1)
    restriccion_azucar: int | None = Field(None, ge=0, le=1)
    intolerancia_lactosa: int | None = Field(None, ge=0, le=1)
    celiaquia: int | None = Field(None, ge=0, le=1)
    vegano: int | None = Field(None, ge=0, le=1)
    vegetariano: int | None = Field(None, ge=0, le=1)
    objetivo: ObjetivoFisico | None = None
    imc: float | None = Field(None, gt=0, le=100)
    somatotipo: Somatotipo | None = None
    nivel_experiencia: NivelExperiencia | None = None


class UserUpdatePayload(ORMModel):
    nombre: str | None = Field(None, min_length=1, max_length=100)
    apellido: str | None = Field(None, min_length=1, max_length=100)
    email: EmailStr | None = None
    password: str | None = Field(None, min_length=8)
    id_rol: int | None = Field(None, ge=1, le=4)
    telefono: str | None = None
    cargo: str | None = None
    salario: Decimal | None = Field(None, ge=0)
    # Documento de identidad (opcional): se guarda en `documentos_identidad` con el resto.
    tipo_documento: str | None = None
    numero_documento: str | None = None
    complemento: str | None = None


class ProfileUpdatePayload(ORMModel):
    """Datos que un usuario puede editar de su propio perfil (todos los roles)."""
    nombre: str | None = Field(None, min_length=1, max_length=100)
    apellido: str | None = Field(None, min_length=1, max_length=100)
    email: EmailStr | None = None
    telefono: str | None = None
    telefono_secundario: str | None = None
    direccion: str | None = None
    ciudad: str | None = None
    fecha_nacimiento: date | None = None
    tipo_documento: str | None = None
    numero_documento: str | None = None
    complemento: str | None = None
    # Perfil de recomendaciones (sólo aplica si el usuario es cliente; el resto se ignora).
    hipertension: int | None = Field(None, ge=0, le=1)
    sensibilidad_cafeina: int | None = Field(None, ge=0, le=1)
    afeccion_renal: int | None = Field(None, ge=0, le=1)
    afeccion_hepatica: int | None = Field(None, ge=0, le=1)
    diabetes: int | None = Field(None, ge=0, le=1)
    restriccion_azucar: int | None = Field(None, ge=0, le=1)
    intolerancia_lactosa: int | None = Field(None, ge=0, le=1)
    celiaquia: int | None = Field(None, ge=0, le=1)
    vegano: int | None = Field(None, ge=0, le=1)
    vegetariano: int | None = Field(None, ge=0, le=1)
    objetivo: ObjetivoFisico | None = None
    imc: float | None = Field(None, gt=0, le=100)
    somatotipo: Somatotipo | None = None
    nivel_experiencia: NivelExperiencia | None = None


class ChangePasswordPayload(ORMModel):
    current_password: str = Field(min_length=1)
    new_password: str = Field(min_length=8)


class LoginPayload(ORMModel):
    email: EmailStr
    password: str


class MFAValidatePayload(ORMModel):
    email: EmailStr
    code: str = Field(min_length=5, max_length=5)


class SalePayload(VentaIn):
    items: list[DetalleVentaIn]
    # Puntos a canjear por descuento: 0, 100, 200 o 300 (10%, 20% o 30%).
    puntos_a_canjear: int = Field(0, ge=0)


class SaleUpdatePayload(ORMModel):
    """Edición de una venta existente (admin).

    No incluye `total`: el servidor recalcula subtotal, descuento y total a partir
    de las líneas y del canje de puntos, igual que al crear la venta.
    """

    id_cliente: int | None = None
    metodo_pago: str
    items: list[DetalleVentaIn]
    puntos_a_canjear: int = Field(0, ge=0)
    monto_recibido: Decimal | None = None
    cambio: Decimal | None = None


class ReservaIn(ORMModel):
    client_id: int
    product_id: int
    quantity: int = Field(gt=0)
    employee_id: int
    codigo_reserva: str | None = None
    fecha_reserva: date | None = None
    estado: str = Field(default="pendiente")


class ReservaCartItemIn(ORMModel):
    product_id: int = Field(gt=0)
    cantidad: int = Field(gt=0)


class ReservaCartPayload(ORMModel):
    """Carrito de reserva: una cabecera (un código) con uno o más productos."""

    items: list[ReservaCartItemIn] = Field(min_length=1)


class ReservaRetiroItemIn(ORMModel):
    """Cantidad efectivamente entregada de un producto de la reserva."""

    product_id: int = Field(gt=0)
    cantidad: int = Field(gt=0)


class ReservaRetiroPayload(ORMModel):
    """Datos que registra el empleado al retirar una reserva (cobro de la venta).

    `items` es opcional: si se omite se cobran todas las líneas reservadas; si se
    envía, permite entregar menos unidades de las reservadas.
    """

    codigo_reserva: str = Field(min_length=1)
    metodo_pago: str = Field(default="efectivo", min_length=1, max_length=50)
    monto_recibido: Decimal | None = Field(default=None, ge=0)
    cambio: Decimal | None = Field(default=None, ge=0)
    items: list[ReservaRetiroItemIn] | None = None


class KnowledgeItem(ORMModel):
    text: str = Field(min_length=1, max_length=10000)


class ProductOut(ORMModel):
    id_producto: int
    nombre: str
    avg_rating: float | None = None
