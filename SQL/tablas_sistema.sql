-- ============================================================================
-- TABLAS DEL SISTEMA Y DATOS BASE — BOLIVIA FITNESS
-- ============================================================================
-- Este archivo consolida todo el esquema DDL del sistema (tablas, restricciones,
-- índices y triggers) junto con los datos base esenciales (roles del sistema,
-- categorías técnicas y reglas de negocio).
--
-- Motor: PostgreSQL 12+
-- Aplicar con:
--   psql -U <usuario> -d <base> -f SQL/tablas_sistema.sql
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. MÓDULO DE USUARIOS, ACCESO Y CONTACTO
-- ----------------------------------------------------------------------------

CREATE TABLE roles (
    id_rol SERIAL PRIMARY KEY,
    nombre VARCHAR(50) NOT NULL UNIQUE,
    descripcion TEXT,
    creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE personas (
    id_persona SERIAL PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    apellido VARCHAR(100) NOT NULL,
    fecha_nacimiento DATE,
    creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE usuarios (
    id_usuario SERIAL PRIMARY KEY,
    id_persona INT NOT NULL UNIQUE REFERENCES personas(id_persona) ON DELETE CASCADE,
    id_rol INT NOT NULL REFERENCES roles(id_rol) ON DELETE RESTRICT,
    email VARCHAR(150) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    estado BOOLEAN DEFAULT TRUE,
    ultimo_login TIMESTAMP,
    creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE contactos (
    id_contacto SERIAL PRIMARY KEY,
    id_persona INT NOT NULL REFERENCES personas(id_persona) ON DELETE CASCADE,
    telefono VARCHAR(20),
    telefono_secundario VARCHAR(20),
    direccion TEXT,
    ciudad VARCHAR(100),
    url_foto_perfil TEXT,
    es_principal BOOLEAN DEFAULT TRUE,
    creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE documentos_identidad (
    id_documento SERIAL PRIMARY KEY,
    id_persona INT NOT NULL REFERENCES personas(id_persona) ON DELETE CASCADE,
    tipo_documento VARCHAR(30) NOT NULL, -- ej. CI, NIT, PASAPORTE
    numero_documento VARCHAR(50) NOT NULL,
    complemento VARCHAR(10),
    UNIQUE(tipo_documento, numero_documento)
);

-- Perfiles especializados derivados de Persona
CREATE TABLE clientes (
    id_cliente SERIAL PRIMARY KEY,
    id_persona INT NOT NULL UNIQUE REFERENCES personas(id_persona) ON DELETE CASCADE,
    -- Puntos de fidelidad acumulados por compras. Tope 1000 (ver controllers/loyalty.py).
    puntos_fidelidad INT DEFAULT 0 CHECK (puntos_fidelidad >= 0 AND puntos_fidelidad <= 1000),
    -- Restricciones clínicas (0/1). Prioridad de seguridad: se filtran ANTES del modelo ML.
    hipertension SMALLINT NOT NULL DEFAULT 0 CHECK (hipertension IN (0, 1)),
    sensibilidad_cafeina SMALLINT NOT NULL DEFAULT 0 CHECK (sensibilidad_cafeina IN (0, 1)),
    afeccion_renal SMALLINT NOT NULL DEFAULT 0 CHECK (afeccion_renal IN (0, 1)),
    afeccion_hepatica SMALLINT NOT NULL DEFAULT 0 CHECK (afeccion_hepatica IN (0, 1)),
    diabetes SMALLINT NOT NULL DEFAULT 0 CHECK (diabetes IN (0, 1)),
    restriccion_azucar SMALLINT NOT NULL DEFAULT 0 CHECK (restriccion_azucar IN (0, 1)),
    -- Restricciones dietéticas (0/1)
    intolerancia_lactosa SMALLINT NOT NULL DEFAULT 0 CHECK (intolerancia_lactosa IN (0, 1)),
    celiaquia SMALLINT NOT NULL DEFAULT 0 CHECK (celiaquia IN (0, 1)),
    vegano SMALLINT NOT NULL DEFAULT 0 CHECK (vegano IN (0, 1)),
    vegetariano SMALLINT NOT NULL DEFAULT 0 CHECK (vegetariano IN (0, 1)),
    -- Objetivo físico y variables biométricas (edad NO se almacena: se deriva de personas.fecha_nacimiento)
    objetivo VARCHAR(40) CHECK (objetivo IS NULL OR objetivo IN ('hipertrofia', 'deficit_calorico', 'rendimiento_energia', 'recuperacion_muscular_articular')),
    imc NUMERIC(5, 2) CHECK (imc IS NULL OR (imc > 0 AND imc <= 100)),
    somatotipo VARCHAR(20) CHECK (somatotipo IS NULL OR somatotipo IN ('ectomorfo', 'mesomorfo', 'endomorfo')),
    nivel_experiencia VARCHAR(20) CHECK (nivel_experiencia IS NULL OR nivel_experiencia IN ('principiante', 'intermedio', 'avanzado')),
    creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE empleados (
    id_empleado SERIAL PRIMARY KEY,
    id_persona INT NOT NULL UNIQUE REFERENCES personas(id_persona) ON DELETE CASCADE,
    cargo VARCHAR(50) NOT NULL,
    salario NUMERIC(10, 2) NOT NULL CHECK (salario >= 0),
    fecha_contratacion DATE DEFAULT CURRENT_DATE
);


-- ----------------------------------------------------------------------------
-- 2. MÓDULO DE PRODUCTOS, COMPRAS Y LOTES (INVENTARIO FEFO/PEPS)
-- ----------------------------------------------------------------------------

CREATE TABLE proveedores (
    id_proveedor SERIAL PRIMARY KEY,
    razon_social VARCHAR(150) NOT NULL,
    nit_rut VARCHAR(50) UNIQUE,
    contacto_nombre VARCHAR(100),
    telefono VARCHAR(20),
    email VARCHAR(150),
    creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE categorias (
    id_categoria SERIAL PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL UNIQUE,
    descripcion TEXT
);

CREATE TABLE productos (
    id_producto SERIAL PRIMARY KEY,
    id_categoria INT REFERENCES categorias(id_categoria) ON DELETE SET NULL,
    codigo_sku VARCHAR(50) UNIQUE NOT NULL,
    nombre VARCHAR(150) NOT NULL,
    descripcion TEXT,
    precio_venta_base NUMERIC(10, 2) NOT NULL CHECK (precio_venta_base >= 0),
    -- Puntos de fidelidad que otorga cada unidad vendida (5-10). Ver controllers/loyalty.py.
    puntos_por_unidad SMALLINT NOT NULL DEFAULT 5 CHECK (puntos_por_unidad BETWEEN 5 AND 10),
    stock_total INT NOT NULL DEFAULT 0 CHECK (stock_total >= 0),
    url_imagen TEXT, -- Apunta a MinIO
    creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE compras (
    id_compra SERIAL PRIMARY KEY,
    id_proveedor INT REFERENCES proveedores(id_proveedor) ON DELETE RESTRICT,
    id_empleado INT REFERENCES empleados(id_empleado) ON DELETE SET NULL,
    numero_factura VARCHAR(100),
    fecha_compra TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    total NUMERIC(10, 2) NOT NULL CHECK (total >= 0)
);

CREATE TABLE lotes (
    id_lote SERIAL PRIMARY KEY,
    id_producto INT NOT NULL REFERENCES productos(id_producto) ON DELETE RESTRICT,
    id_compra INT REFERENCES compras(id_compra) ON DELETE SET NULL,
    codigo_lote VARCHAR(50) NOT NULL,
    fecha_ingreso TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    fecha_vencimiento DATE NOT NULL,
    cantidad_inicial INT NOT NULL CHECK (cantidad_inicial > 0),
    cantidad_actual INT NOT NULL CHECK (cantidad_actual >= 0),
    precio_costo_unitario NUMERIC(10, 2) NOT NULL CHECK (precio_costo_unitario >= 0),
    CONSTRAINT chk_stock_lote CHECK (cantidad_actual <= cantidad_inicial)
);

CREATE TABLE movimientos_inventario (
    id_movimiento SERIAL PRIMARY KEY,
    id_lote INT NOT NULL REFERENCES lotes(id_lote) ON DELETE RESTRICT,
    id_empleado INT REFERENCES empleados(id_empleado) ON DELETE SET NULL,
    tipo_movimiento VARCHAR(20) NOT NULL CHECK (tipo_movimiento IN ('ENTRADA', 'SALIDA_VENTA', 'AJUSTE_MERMA', 'AJUSTE_VENCIDO')),
    cantidad INT NOT NULL,
    motivo TEXT,
    fecha_movimiento TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


-- ----------------------------------------------------------------------------
-- 3. MÓDULO DE VENTAS Y PUNTOS DE FIDELIDAD
-- ----------------------------------------------------------------------------

CREATE TABLE reglas_puntos (
    id_regla SERIAL PRIMARY KEY,
    monto_por_punto NUMERIC(10, 2) NOT NULL CHECK (monto_por_punto > 0), -- Ej. Cada 10 Bs = 1 punto
    puntos_otorgados INT NOT NULL DEFAULT 1 CHECK (puntos_otorgados > 0),
    estado BOOLEAN DEFAULT TRUE,
    fecha_inicio DATE DEFAULT CURRENT_DATE,
    fecha_fin DATE
);

CREATE TABLE ventas (
    id_venta SERIAL PRIMARY KEY,
    id_cliente INT REFERENCES clientes(id_cliente) ON DELETE SET NULL,
    id_empleado INT REFERENCES empleados(id_empleado) ON DELETE SET NULL,
    fecha_venta TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    -- subtotal = suma de las líneas; total = subtotal - descuento_monto.
    subtotal NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
    -- Descuento por canje de puntos: tramos de 10% por cada 100 puntos, tope 30%.
    descuento_porcentaje SMALLINT NOT NULL DEFAULT 0 CHECK (descuento_porcentaje BETWEEN 0 AND 30),
    descuento_monto NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (descuento_monto >= 0),
    puntos_canjeados INT NOT NULL DEFAULT 0 CHECK (puntos_canjeados >= 0),
    total NUMERIC(10, 2) NOT NULL CHECK (total >= 0),
    metodo_pago VARCHAR(50) NOT NULL,
    puntos_ganados INT DEFAULT 0 CHECK (puntos_ganados >= 0),
    -- Efectivo recibido y cambio entregado: se registran al cobrar una venta o al
    -- retirar una reserva. Nulos cuando no aplica (pagos sin efectivo).
    monto_recibido NUMERIC(10, 2) CHECK (monto_recibido >= 0),
    cambio NUMERIC(10, 2) CHECK (cambio >= 0),
    -- Código único del comprobante (BOL-YYYYMMDD-XXX-id). Se calcula en el backend
    -- (controllers/sales.py) al registrar la venta y permite validar un comprobante.
    codigo_unico VARCHAR(40)
);

CREATE TABLE detalle_ventas (
    id_detalle SERIAL PRIMARY KEY,
    id_venta INT NOT NULL REFERENCES ventas(id_venta) ON DELETE CASCADE,
    id_lote INT NOT NULL REFERENCES lotes(id_lote) ON DELETE RESTRICT, -- Especifica de qué lote sale
    cantidad INT NOT NULL CHECK (cantidad > 0),
    precio_unitario NUMERIC(10, 2) NOT NULL CHECK (precio_unitario >= 0),
    subtotal NUMERIC(10, 2) GENERATED ALWAYS AS (cantidad * precio_unitario) STORED
);

CREATE TABLE historial_puntos (
    id_historial_punto SERIAL PRIMARY KEY,
    id_cliente INT NOT NULL REFERENCES clientes(id_cliente) ON DELETE CASCADE,
    id_venta INT REFERENCES ventas(id_venta) ON DELETE SET NULL,
    puntos INT NOT NULL, -- Positivo si gana, Negativo si canjea
    tipo_operacion VARCHAR(20) NOT NULL CHECK (tipo_operacion IN ('GANADO', 'CANJEADO', 'EXPIRADO', 'AJUSTE')),
    fecha_registro TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


-- ----------------------------------------------------------------------------
-- 4. RECOMENDACIONES, RESEÑAS Y AUDITORÍA
-- ----------------------------------------------------------------------------

CREATE TABLE resenas_comentarios (
    id_resena SERIAL PRIMARY KEY,
    id_cliente INT NOT NULL REFERENCES clientes(id_cliente) ON DELETE CASCADE,
    id_producto INT NOT NULL REFERENCES productos(id_producto) ON DELETE CASCADE,
    calificacion INT CHECK (calificacion BETWEEN 1 AND 5),
    comentario TEXT,
    fecha_creacion TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE logs_auditoria (
    id_log BIGSERIAL PRIMARY KEY,
    id_usuario INT REFERENCES usuarios(id_usuario) ON DELETE SET NULL,
    accion VARCHAR(20) NOT NULL, -- INSERT, UPDATE, DELETE
    tabla_afectada VARCHAR(50) NOT NULL,
    datos_anteriores JSONB,
    datos_nuevos JSONB,
    ip_origen VARCHAR(45),
    fecha_registro TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


-- ----------------------------------------------------------------------------
-- 5. RESERVAS POR CARRITO
-- ----------------------------------------------------------------------------

CREATE TABLE reservas (
    id_reserva SERIAL PRIMARY KEY,
    id_cliente INT NOT NULL REFERENCES clientes(id_cliente) ON DELETE CASCADE,
    id_empleado INT REFERENCES empleados(id_empleado) ON DELETE SET NULL,
    codigo_reserva VARCHAR(20) NOT NULL UNIQUE,
    estado VARCHAR(20) NOT NULL DEFAULT 'pendiente'
        CHECK (estado IN ('pendiente', 'aprobada', 'retirada', 'cancelada', 'vencida')),
    fecha_solicitud TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    fecha_aprobacion TIMESTAMP,
    fecha_expiracion TIMESTAMP
);

CREATE TABLE reserva_items (
    id_item SERIAL PRIMARY KEY,
    id_reserva INT NOT NULL REFERENCES reservas(id_reserva) ON DELETE CASCADE,
    id_producto INT NOT NULL REFERENCES productos(id_producto) ON DELETE RESTRICT,
    cantidad INT NOT NULL CHECK (cantidad > 0)
);


-- ----------------------------------------------------------------------------
-- 6. DATOS BASE DEL SISTEMA (CONFIGURACIÓN INICIAL OBLIGATORIA)
-- ----------------------------------------------------------------------------

-- Roles fijos de la aplicación. Los ids coinciden con las autorizaciones de la API.
INSERT INTO roles (id_rol, nombre, descripcion) VALUES
    (1, 'administrador', 'Acceso total'),
    (2, 'cajas', 'Ventas, clientes e historial'),
    (3, 'inventario', 'Productos, entradas y salidas'),
    (4, 'cliente', 'Visualización y recomendaciones')
ON CONFLICT (id_rol) DO UPDATE SET nombre = EXCLUDED.nombre, descripcion = EXCLUDED.descripcion;
SELECT setval(pg_get_serial_sequence('roles', 'id_rol'), GREATEST((SELECT MAX(id_rol) FROM roles), 1));

-- Categorías técnicas de suplementos (etiquetas H1..H4 del modelo CART).
-- El backend las reconoce por nombre normalizado (sin acentos, minúsculas) para
-- validar el stock después de la predicción. No son marcas comerciales.
INSERT INTO categorias (nombre, descripcion) VALUES
    ('Proteína aislada de suero',             'Proteína de suero de alta pureza (etiqueta H1)'),
    ('Proteína vegetal + BCAA',               'Proteína vegetal con aminoácidos ramificados (etiqueta H2)'),
    ('Quemador lipotrópico sin estimulantes', 'Apoyo a la oxidación de grasas sin estimulantes (etiqueta H3)'),
    ('Creatina monohidratada + carbohidrato', 'Creatina con carbohidrato para energía/rendimiento (etiqueta H4)')
ON CONFLICT (nombre) DO NOTHING;

-- Regla de puntos activa por defecto (Cada 10 Bs = 1 punto)
INSERT INTO reglas_puntos (monto_por_punto, puntos_otorgados, estado, fecha_inicio)
SELECT 10, 1, TRUE, CURRENT_DATE
WHERE NOT EXISTS (SELECT 1 FROM reglas_puntos);


-- ----------------------------------------------------------------------------
-- 7. ÍNDICES DE PRODUCCIÓN Y OPTIMIZACIÓN
-- ----------------------------------------------------------------------------

CREATE INDEX idx_usuarios_email ON usuarios(email);
CREATE INDEX idx_contactos_foto_perfil ON contactos(id_persona) WHERE url_foto_perfil IS NOT NULL;
CREATE INDEX idx_productos_sku ON productos(codigo_sku);
CREATE INDEX idx_productos_categoria ON productos(id_categoria);
CREATE INDEX idx_lotes_vencimiento ON lotes(fecha_vencimiento, cantidad_actual);
CREATE INDEX idx_lotes_producto ON lotes(id_producto);
-- Stock vendible (filtro de recomendaciones ML): sólo las filas que aún tienen unidades.
-- Índice parcial porque el predicado siempre incluye `cantidad_actual > 0`.
CREATE INDEX idx_lotes_stock_vendible ON lotes(id_producto, fecha_vencimiento) WHERE cantidad_actual > 0;
CREATE INDEX idx_ventas_cliente ON ventas(id_cliente);
CREATE INDEX idx_ventas_fecha ON ventas(fecha_venta);
-- El comprobante debe ser único; el índice parcial ignora ventas antiguas sin código.
CREATE UNIQUE INDEX idx_ventas_codigo_unico ON ventas(codigo_unico) WHERE codigo_unico IS NOT NULL;
CREATE INDEX idx_historial_puntos_cliente ON historial_puntos(id_cliente);
CREATE INDEX idx_logs_auditoria_tabla ON logs_auditoria(tabla_afectada, fecha_registro);
CREATE INDEX idx_reservas_cliente ON reservas(id_cliente, fecha_solicitud DESC);
CREATE INDEX idx_reservas_estado ON reservas(estado, fecha_expiracion);
CREATE INDEX idx_reserva_items_reserva ON reserva_items(id_reserva);
CREATE INDEX idx_reserva_items_producto ON reserva_items(id_producto);


-- ----------------------------------------------------------------------------
-- 8. TRIGGERS Y FUNCIONES AUTOMÁTICAS
-- ----------------------------------------------------------------------------

-- A) Descontar stock del Lote y Producto General en una Venta
CREATE OR REPLACE FUNCTION fn_procesar_salida_stock()
RETURNS TRIGGER AS $$
BEGIN
    -- Descontar del lote específico
    UPDATE lotes 
    SET cantidad_actual = cantidad_actual - NEW.cantidad 
    WHERE id_lote = NEW.id_lote;

    -- Descontar del stock global del producto
    UPDATE productos 
    SET stock_total = stock_total - NEW.cantidad 
    WHERE id_producto = (SELECT id_producto FROM lotes WHERE id_lote = NEW.id_lote);

    -- Registrar movimiento
    INSERT INTO movimientos_inventario(id_lote, tipo_movimiento, cantidad, motivo)
    VALUES (NEW.id_lote, 'SALIDA_VENTA', NEW.cantidad, CONCAT('Venta ID: ', NEW.id_venta));

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_procesar_salida_stock
AFTER INSERT ON detalle_ventas
FOR EACH ROW EXECUTE FUNCTION fn_procesar_salida_stock();

-- B) Puntos de fidelidad
-- Los puntos se calculan en el backend (controllers/sales.py + controllers/loyalty.py)
-- porque dependen de las unidades vendidas (detalle_ventas), del saldo actual del
-- cliente y del tope de 1000 puntos, datos que no están disponibles en un trigger
-- BEFORE INSERT sobre ventas. No requiere trigger en la base.

-- C) Disparador de Auditoría Automática
CREATE OR REPLACE FUNCTION fn_log_auditoria_generico()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO logs_auditoria (id_usuario, accion, tabla_afectada, datos_anteriores, datos_nuevos)
    VALUES (
        NULLIF(current_setting('app.current_user_id', true), '')::INT,
        TG_OP,
        TG_TABLE_NAME,
        CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN row_to_json(OLD)::jsonb ELSE NULL END,
        CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN row_to_json(NEW)::jsonb ELSE NULL END
    );
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Aplicación del Trigger de Auditoría a Tablas Críticas
CREATE TRIGGER trg_audit_ventas
AFTER INSERT OR UPDATE OR DELETE ON ventas
FOR EACH ROW EXECUTE FUNCTION fn_log_auditoria_generico();

CREATE TRIGGER trg_audit_lotes
AFTER INSERT OR UPDATE OR DELETE ON lotes
FOR EACH ROW EXECUTE FUNCTION fn_log_auditoria_generico();

CREATE TRIGGER trg_audit_productos
AFTER INSERT OR UPDATE OR DELETE ON productos
FOR EACH ROW EXECUTE FUNCTION fn_log_auditoria_generico();
