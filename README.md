# Bolivia-Fitness — Documentación Técnica Integral del Sistema

> **Plataforma Web Full-Stack de Gestión Comercial, Inventario FEFO, Fidelización, Reservas en Tiempo Real y Recomendación Inteligente de Suplementos Deportivos basada en Árboles de Decisión CART con Filtros de Seguridad Clínica.**

---

## Tabla de Contenidos

1. [Resumen Ejecutivo y Métricas Globales](#1-resumen-ejecutivo-y-métricas-globales)
2. [Arquitectura General del Sistema](#2-arquitectura-general-del-sistema)
3. [Stack Tecnológico y Dependencias](#3-stack-tecnológico-y-dependencias)
4. [Estructura del Repositorio y Módulos](#4-estructura-del-repositorio-y-módulos)
5. [Infraestructura Docker y Alta Disponibilidad (HA)](#5-infraestructura-docker-y-alta-disponibilidad-ha)
6. [Modelo de Base de Datos Relacional (PostgreSQL 16)](#6-modelo-de-base-de-datos-relacional-postgresql-16)
7. [Seguridad, Autenticación MFA y Control de Acceso (RBAC)](#7-seguridad-autenticación-mfa-y-control-de-acceso-rbac)
8. [Módulos Funcionales y Reglas de Negocio](#8-módulos-funcionales-y-reglas-de-negocio)
9. [Motor de Inteligencia Artificial — Modelo CART y Seguridad Clínica](#9-motor-de-inteligencia-artificial--modelo-cart-y-seguridad-clínica)
10. [Arquitectura de Caché y Estructuras en Redis](#10-arquitectura-de-caché-y-estructuras-en-redis)
11. [Almacenamiento de Objetos en MinIO (S3)](#11-almacenamiento-de-objetos-en-minio-s3)
12. [Notificaciones en Tiempo Real (WebSocket EventHub)](#12-notificaciones-en-tiempo-real-websocket-eventhub)
13. [Catálogo Completo de Endpoints de la API](#13-catálogo-completo-de-endpoints-de-la-api)
14. [Arquitectura del Frontend (React 19 + TypeScript)](#14-arquitectura-del-frontend-react-19--typescript)
15. [Instalación, Despliegue y Verificación](#15-instalación-despliegue-y-verificación)
16. [Guía de Defensa del Proyecto (Preguntas Clave)](#16-guía-de-defensa-del-proyecto-preguntas-clave)

---

## 1. Resumen Ejecutivo y Métricas Globales

**Bolivia-Fitness** es un sistema empresarial diseñado para la comercialización y administración de suplementos nutricionales y deportivos. Integra en una arquitectura desacoplada (Backend FastAPI asíncrono + Frontend React/TypeScript) el control de inventario por lotes con trazabilidad de vencimiento (**FEFO**), punto de venta transaccional con comprobantes verificables, programa de fidelización por puntos, reservas por carrito con notificaciones en vivo por **WebSocket**, almacenamiento de medios optimizado en **WebP** sobre **MinIO**, alta disponibilidad de base de datos mediante **replicación lógica bidireccional en PostgreSQL 16**, y un motor de **Machine Learning (CART)** protegido por una capa determinística de **seguridad clínica y dietética**.

### Métricas Cuantitativas del Sistema

| Dimensión | Métrica | Valor Real en el Código |
| :--- | :--- | :--- |
| **Backend (Python / FastAPI)** | Archivos fuente (`.py`) / Líneas de código | `41` archivos / `9,616` LOC |
| **Frontend (React / TypeScript)** | Archivos fuente (`.ts`/`.tsx`) / Líneas de código | `42` archivos / `11,757` LOC |
| **Superficie de API** | Endpoints totales expuestos | `86` (`85` HTTP REST + `1` WebSocket) |
| **Base de Datos (PostgreSQL 16)** | Tablas / Índices / Triggers automáticos | `21` tablas / `16` índices (`3` parciales) / `4` triggers |
| **Infraestructura Contenerizada** | Servicios Docker (`cont_bf_v1`) | `6` contenedores (`mainserve`, `replicserve`, `pgsync`, `pgAdmin`, `Redis 7`, `MinIO`) |
| **Alta Disponibilidad (HA)** | Intervalo de monitoreo y conmutación DB | `4 s` (failover automático + switchback + sync secuencias) |
| **Seguridad** | Capas de protección de acceso | `bcrypt` + Lockout (`5` intentos / `15 min`) + MFA Brevo (`10 min`) + JWT `HS256` (`8 h`) + RBAC (`4` roles) |
| **Modelo ML (CART)** | Dataset entrenado / Features / Clases | `10,027` filas / `25` features (tras one-hot) / `4` categorías técnicas (`H1`–`H4`) |
| **Desempeño ML (Test 20%)** | Accuracy / F1-Weighted / Precision-Weighted | `78.61%` / `79.47%` / `81.86%` (`CV F1: 79.38%`) |

---

## 2. Arquitectura General del Sistema

El sistema sigue una **arquitectura cliente-servidor en capas** con separación estricta entre la presentación (SPA en Vite/React), la lógica de negocio y persistencia (FastAPI asíncrono sin ORM, usando `asyncpg` parametrizado), servicios de infraestructura contenerizados y un motor ML embebido en proceso con recarga en caliente.

```mermaid
flowchart TD
    subgraph Client["Capa de Presentación (Frontend SPA - Puerto 5173)"]
        UI["React 19 + TypeScript + Tailwind 4"]
        API_CLIENT["Cliente HTTP Axios (api.ts)\nBearer JWT + Interceptores"]
        WS_CLIENT["Hook useNotifications\nWebSocket + Backoff Exponencial"]
    end

    subgraph Backend["Capa de Aplicación (FastAPI + Uvicorn - Puerto 8000)"]
        MW["Middleware CORS + JWT Auth\n(API/app.py)"]
        ROUTES["Routers Centralizados (API/routes/)\n/system | /reservas | /recommendations | /ws"]
        CTRL["Controladores de Negocio\nauth, sales, loyalty, reservas, inventory, dashboard, notifications"]
        ML["Motor ML CART en Proceso (modeloML/)\n1. Reglas Clínicas/Dietéticas (rules.py)\n2. Árbol CART (cart.py + .pkl)\n3. Stock Vendible (stock.py)"]
        HUB["EventHub en Memoria\n(API/config/events.py)"]
        POOL["ResilientDatabasePool\nFailover/Switchback cada 4s\n(API/config/db.py)"]
    end

    subgraph Infra["Capa de Infraestructura (Docker: cont_bf_v1 / bolivia_fitness_network)"]
        PG1[("PostgreSQL 16 Principal\nmainserve :9991")]
        PG2[("PostgreSQL 16 Réplica\nreplicserve :9992")]
        PGSYNC["Orquestador Replicación\nbolivia_fitness_pgsync\n(Logical Bidirectional)"]
        REDIS[("Redis 7 (AOF)\n:9994\nMFA, Lockout, Caché ML,\nFeedback, Observabilidad")]
        MINIO[("MinIO S3\nAPI :9995 | Console :9996\nImágenes WebP, Docs, Backups")]
        PGADMIN["pgAdmin 4\n:9993"]
    end

    subgraph External["Servicios Externos"]
        BREVO["Brevo SMTP API v3\nCódigos MFA, Passwords Temp,\nComprobantes de Compra"]
    end

    UI --> API_CLIENT
    UI --> WS_CLIENT
    API_CLIENT -->|HTTP/REST JSON| MW
    WS_CLIENT -->|WS ?token=JWT| ROUTES
    MW --> ROUTES
    ROUTES --> CTRL
    ROUTES --> ML
    ROUTES --> HUB
    CTRL --> POOL
    ML --> POOL
    CTRL --> REDIS
    ML --> REDIS
    CTRL --> MINIO
    CTRL --> HUB
    CTRL -->|HTTPS httpx| BREVO

    POOL -->|Activo / Switchback| PG1
    POOL -.->|Failover Automático| PG2
    PG1 <-->|pub_main / pub_repl\norigin = none| PG2
    PGSYNC -.->|Monitorea 30s| PG1
    PGSYNC -.->|Monitorea 30s| PG2
    PGADMIN --> PG1
    PGADMIN --> PG2
```

### Decisiones Arquitectónicas Clave

- **Doble modo de importación en `API/app.py`**: soporta ejecutarse desde `API/` (`uvicorn app:app --reload`) o importarse como paquete `API.app` desde la raíz del repositorio (usado por scripts ML y pruebas) mediante verificación de `__package__`.
- **Ciclo de vida centralizado en `API/routes/__init__.py`**: la función `register_routes(app)` registra los 4 routers (`/recommendations`, `/system`, `/reservas`, `/ws`) y define el `lifespan` asíncrono que inicializa y cierra en orden PostgreSQL, Redis, MinIO y `EventHub`.
- **Sin ORM (SQL Raw con `asyncpg`)**: permite control total sobre transacciones, bloqueos pesimistas (`FOR UPDATE OF`), `pg_advisory_xact_lock`, consultas agregadas con `json_agg` (evitando el problema N+1), y ejecución paralela mediante `asyncio.gather`.
- **CORS externo al middleware HTTP**: `CORSMiddleware` se registra fuera de `jwt_auth_middleware` para garantizar que incluso respuestas `500` controladas incluyan cabeceras CORS y el navegador pueda mostrar alertas de error.

---

## 3. Stack Tecnológico y Dependencias

### Backend (`API/requirements.txt`)

| Categoría | Tecnología / Librería | Propósito en el Sistema |
| :--- | :--- | :--- |
| **Framework Web** | `FastAPI` + `Uvicorn` | API REST asíncrona, WebSockets, inyección de dependencias y OpenAPI |
| **Validación y Config** | `Pydantic` + `pydantic-settings` + `email-validator` | Contratos tipados alineados al DDL SQL y carga tipada de `.env` |
| **Base de Datos** | `asyncpg` | Driver nativo asíncrono de alto rendimiento para PostgreSQL 16 |
| **Caché y Estado** | `redis` (`redis.asyncio`) | MFA, bloqueo por intentos fallidos, caché ML, observabilidad y feedback |
| **Seguridad** | `bcrypt` + `PyJWT >= 2.8.0` | Hashing de contraseñas con sal y tokens JWT firmados (`HS256`) |
| **Almacenamiento** | `minio` + `Pillow` + `python-multipart` | Almacenamiento S3, validación de formatos y compresión automática a WebP |
| **Cliente HTTP** | `httpx` | Envío asíncrono de correos transaccionales a través de la API v3 de Brevo |
| **Machine Learning** | `scikit-learn >= 1.6` + `pandas >= 2.2` | Preprocesamiento, `DecisionTreeClassifier` (CART), `GridSearchCV` y métricas |

### Frontend (`Frontend/package.json`)

| Categoría | Tecnología / Librería | Versión | Propósito en el Sistema |
| :--- | :--- | :--- | :--- |
| **Core UI** | `React` + `React DOM` | `19.2.7` | Interfaz reactiva por componentes y contextos globales |
| **Lenguaje** | `TypeScript` | `~6.0.2` | Tipado estricto de modelos de API, payloads y estados |
| **Build Tool** | `Vite` + `@vitejs/plugin-react` | `8.1.1` | Bundler rápido, HMR y eliminación de rutas `DEV` en producción |
| **Estilos** | `Tailwind CSS` (`@tailwindcss/vite`) | `4.3.3` | Sistema de diseño responsivo y utilitario |
| **HTTP / Estado** | `axios` + `@tanstack/react-query` | `1.18.1` / `5.101.2` | Cliente HTTP con interceptor JWT y gestión de caché de peticiones |
| **Linting** | `oxlint` | `1.71.0` | Análisis estático ultrarrápido de código TypeScript/React |

---

## 4. Estructura del Repositorio y Módulos

```text
Bolivia-Fitness/
├── README.md                          # Documentación técnica integral (este archivo)
├── AGENTS.md                          # Guía operativa y convenciones del repositorio
├── SQL/
│   ├── tablas_sistema.sql             # Esquema DDL completo (21 tablas, 16 índices, 4 triggers, seeds)
│   └── datos_prueba.sql               # Dataset SQL opcional de prueba
├── Containers/
│   ├── postgre.yml                    # PostgreSQL 16 HA (mainserve, replicserve, pgsync, pgAdmin)
│   ├── redis.yml                      # Redis 7 con persistencia AOF y ACLs
│   ├── minio.yml                      # MinIO S3 (API :9995 + Consola :9996)
│   ├── conf.md                        # Guía detallada de operación Docker
│   ├── pgadmin/servers.json           # Servidores precargados en pgAdmin 4
│   └── scripts/init-replication.sh    # Orquestador automático de replicación bidireccional
├── API/
│   ├── app.py                         # Entrypoint FastAPI, middleware JWT, CORS y /health
│   ├── requirements.txt               # Dependencias Python
│   ├── .env.example                   # Plantilla de variables de entorno
│   ├── config/
│   │   ├── settings.py                # Configuración tipada con pydantic-settings
│   │   ├── db.py                      # ResilientDatabasePool (HA, failover, switchback, sync secuencias)
│   │   ├── cache.py                   # Cliente Redis, invalidación SCAN, observabilidad y feedback ML
│   │   ├── storage.py                 # Cliente MinIO, conversión WebP y streaming
│   │   ├── security.py                # bcrypt, generador/validador de passwords y JWT HS256
│   │   ├── email.py                   # Integración Brevo API (MFA, temp password, facturas)
│   │   └── events.py                  # EventHub WebSocket en memoria por usuario y rol
│   ├── models/
│   │   └── schemas.py                 # Contratos Pydantic alineados a tablas_sistema.sql
│   ├── routes/
│   │   ├── __init__.py                # register_routes() y lifespan de infraestructura
│   │   ├── system.py                  # Rutas /system/* (auth, usuarios, clientes, ventas, inventario, etc.)
│   │   ├── reservas.py                # Rutas /reservas/* (carrito, aprobación, retiro)
│   │   ├── recommendations.py         # Rutas /recommendations/* (inferencia, feedback y panel dev)
│   │   └── ws.py                      # Túnel WebSocket /ws/notifications
│   ├── controllers/
│   │   ├── auth.py                    # Registro, onboarding en compra, login, MFA, cambio password
│   │   ├── users.py                   # Gestión de usuarios internos y bootstrap del primer admin
│   │   ├── employees.py               # Gestión de empleados, documentos de identidad y fotos
│   │   ├── clients.py                 # CRUD de clientes con perfil clínico/dietético e invalidación ML
│   │   ├── profile.py                 # Autogestión de perfil (/system/me) para todos los roles
│   │   ├── categories.py              # Categorías técnicas y comerciales
│   │   ├── products.py                # Catálogo de productos
│   │   ├── inventory.py               # Alta de lotes con actualización atómica y movimientos
│   │   ├── sales.py                   # Ventas directas/identificadas/edición/retiro + comprobantes
│   │   ├── loyalty.py                 # Fuente única de verdad de reglas de puntos y descuentos
│   │   ├── reservas.py                # Ciclo de vida de reservas por carrito y vencimiento automático
│   │   ├── dashboard.py               # 9 consultas KPI en paralelo, 8 gráficos y sugerencias
│   │   ├── notifications.py           # Alertas de bajo stock, vencimientos y estado de reservas
│   │   └── modeloML/
│   │       ├── labels.py              # Etiquetas técnicas H1..H4 y normalización
│   │       ├── rules.py               # Filtros determinísticos Niveles 1-3 (seguridad clínica/dieta)
│   │       ├── features.py            # Vectorización compartida entrenamiento/inferencia (25 features)
│   │       ├── stock.py               # Predicado autoritativo LOTE_VENDIBLE_SQL
│   │       ├── preprocess.py          # Limpieza, normalización, imputación y reporte de CSV
│   │       ├── train_cart.py          # Entrenamiento reproducible con GridSearchCV + StratifiedKFold
│   │       ├── cart.py                # Carga hot-reload por mtime, predicción y filtrado de stock
│   │       ├── main.py                # Orquestador completo + caché Redis + observabilidad + feedback
│   │       ├── dev.py                 # Panel de introspección, preview de datasets y reentrenamiento async
│   │       └── artifacts/             # modelo_cart.pkl y metadata.json (gitignored)
│   └── initmodel/
│       ├── generar_dataset.py         # Generador determinista de dataset sintético respetando rules.py
│       └── dataset.csv                # Dataset de entrenamiento base
└── Frontend/
    ├── package.json
    ├── vite.config.ts
    └── src/
        ├── App.tsx                    # Enrutamiento SPA con guardias estrictas por rol
        ├── api/api.ts                 # Cliente Axios centralizado y tipos TypeScript
        └── modules/                   # auth, cart, client-portal, clients, common, dashboard, dev,
                                       # employees, layout, notifications, products, profile, reservas,
                                       # users, ventas
```

---

## 5. Infraestructura Docker y Alta Disponibilidad (HA)

Todos los servicios se agrupan bajo el proyecto Docker Compose **`cont_bf_v1`** en la red privada `bolivia_fitness_network` y sincronizados a la zona horaria de Bolivia (**UTC-4**: `America/La_Paz` en PostgreSQL/Redis/pgAdmin y `BOT4` POSIX en MinIO).

### Servicios, Puertos y Credenciales Locales

| Servicio | Contenedor | Imagen | Puerto Host → Interno | Credenciales Locales | Función Principal |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **PostgreSQL Principal** | `mainserve` | `postgres:16-alpine` | `9991 → 5432` | `fitnes` / `password1234` (DB: `BoliviaFitness`) | Nodo primario de lectura/escritura (`wal_level=logical`) |
| **PostgreSQL Réplica** | `replicserve` | `postgres:16-alpine` | `9992 → 5432` | `fitnes` / `password1234` (DB: `BoliviaFitness`) | Nodo réplica activo-escribible (`default_transaction_read_only=off`) |
| **Orquestador Sync** | `bolivia_fitness_pgsync` | `postgres:16-alpine` | N/A | `fitnes` / `password1234` | Configura publicaciones/suscripciones bidireccionales y monitorea cada 30s |
| **pgAdmin 4** | `bolivia_fitness_pgadmin` | `dpage/pgadmin4:latest` | `9993 → 80` | `fitnes@bol.com` / `password1234` | Administración web precargada con ambos nodos |
| **Redis 7** | `bolivia_fitness_redis` | `redis:7-alpine` | `9994 → 6379` | `fitnes` / `password1234` (DB `0`) | Caché ML, MFA, lockouts, observabilidad y persistencia `--appendonly yes` |
| **MinIO S3** | `bolivia_fitness_minio` | `cgr.dev/chainguard/minio` | `9995 → 9000` (API)<br>`9996 → 9001` (Web) | `fitnes` / `password1234` (Bucket: `usuarios`) | Almacenamiento de imágenes WebP, documentos y backups |

### Replicación Lógica Bidireccional (PostgreSQL 16)

A diferencia de una réplica física de solo lectura, Bolivia-Fitness utiliza **replicación lógica bidireccional nativa de PostgreSQL 16** (`Containers/scripts/init-replication.sh`):
1. Ambos nodos arrancan con `wal_level=logical`, `max_wal_senders=10`, `max_replication_slots=10` y ejecutan `SQL/tablas_sistema.sql`.
2. Se crean publicaciones para todas las tablas: `pub_main` en `mainserve` y `pub_repl` en `replicserve`.
3. Se crean suscripciones cruzadas con **`WITH (copy_data = false, origin = none)`**:
   - `sub_main_to_repl` (en `replicserve` ← `mainserve`)
   - `sub_repl_to_main` (en `mainserve` ← `replicserve`)
4. La cláusula `origin = none` (característica de PostgreSQL 16) evita bucles infinitos de replicación: cada nodo solo reenvía cambios originados localmente, permitiendo que las escrituras realizadas en `replicserve` durante una caída de `mainserve` se sincronicen automáticamente hacia `mainserve` al recuperarse.

### `ResilientDatabasePool` (`API/config/db.py`): Failover, Switchback y Secuencias

El backend implementa un administrador de pools resiliente con tres mecanismos críticos:
- **Monitoreo continuo (`_monitor_loop` cada 4 s)**: verifica el nodo activo con `SELECT 1;` (timeout `3.5 s`). Si `mainserve` cae, conmuta automáticamente a `replicserve`. Cuando `mainserve` vuelve a responder, ejecuta **switchback automático** al nodo primario cerrando el pool obsoleto en segundo plano.
- **Conmutación de emergencia en `acquire()`**: antes de entregar una conexión al controlador, `_acquire_healthy_connection()` ejecuta `SELECT 1`. Si detecta `PostgresConnectionError`, `CannotConnectNowError`, `ConnectionDoesNotExistError`, `InterfaceError`, `OSError` o `TimeoutError`, conmuta inmediatamente al nodo alterno y reintenta la adquisición (sin reintentar transacciones ya iniciadas a mitad de ejecución para evitar duplicidad parcial).
- **Sincronización automática de secuencias (`_synchronize_sequences`)**: dado que la replicación lógica de PostgreSQL no replica el estado interno de secuencias `SERIAL`/`IDENTITY`, el pool inspecciona `information_schema.columns` y ejecuta `setval()` al `MAX(pk)` al conectar o conmutar. Adicionalmente, `run_in_transaction()` intercepta `UniqueViolationError` en claves primarias (`*_pkey`), resincroniza secuencias y reintenta la transacción de forma transparente.

```mermaid
sequenceDiagram
    participant App as Controlador FastAPI
    participant Pool as ResilientDatabasePool (API/config/db.py)
    participant Main as mainserve (:9991)
    participant Repl as replicserve (:9992)

    Note over Pool: Estado inicial: _active_target = "main"
    App->>Pool: acquire() / run_in_transaction()
    Pool->>Main: SELECT 1 (Health check)
    Main--xPool: Error de conexión / Timeout
    Pool->>Pool: switch_target("replica")
    Pool->>Repl: create_pool() + _synchronize_sequences()
    Repl-->>Pool: Pool listo y secuencias alineadas
    Pool-->>App: Conexión válida hacia replicserve
    App->>Repl: Transacción SQL (COMMIT)
    Note over Main,Repl: Main cae → replicserve absorbe lecturas y escrituras

    loop Monitor cada 4 segundos (_monitor_loop)
        Pool->>Main: _is_server_alive() (SELECT 1)
        Main-->>Pool: OK (mainserve recuperado)
        Note over Main,Repl: Replicación lógica bidireccional sincroniza datos
        Pool->>Main: create_pool() + _synchronize_sequences()
        Pool->>Pool: _active_target = "main" (Switchback)
    end
```

---

## 6. Modelo de Base de Datos Relacional (PostgreSQL 16)

El esquema está definido en [`SQL/tablas_sistema.sql`](SQL/tablas_sistema.sql) con **21 tablas** normalizadas en 5 módulos funcionales, **16 índices** (3 parciales) y **4 triggers** automáticos.

### Diagrama Entidad-Relación (ER)

```mermaid
erDiagram
    roles ||--o{ usuarios : "asigna"
    personas ||--|| usuarios : "posee cuenta"
    personas ||--o{ contactos : "tiene"
    personas ||--o{ documentos_identidad : "identifica"
    personas ||--o| clientes : "perfil cliente"
    personas ||--o| empleados : "perfil empleado"

    categorias ||--o{ productos : "clasifica"
    proveedores ||--o{ compras : "abastece"
    empleados ||--o{ compras : "registra"
    productos ||--o{ lotes : "ingresa en"
    compras ||--o{ lotes : "origina"
    lotes ||--o{ movimientos_inventario : "audita"
    empleados ||--o{ movimientos_inventario : "ejecuta"

    clientes ||--o{ ventas : "compra"
    empleados ||--o{ ventas : "atiende"
    ventas ||--o{ detalle_ventas : "contiene"
    lotes ||--o{ detalle_ventas : "descuenta"
    clientes ||--o{ historial_puntos : "acumula/canjea"
    ventas ||--o{ historial_puntos : "genera"

    clientes ||--o{ reservas : "solicita"
    empleados ||--o{ reservas : "aprueba/entrega"
    reservas ||--o{ reserva_items : "detalla"
    productos ||--o{ reserva_items : "reserva"

    clientes ||--o{ resenas_comentarios : "escribe"
    productos ||--o{ resenas_comentarios : "recibe"
    usuarios ||--o{ logs_auditoria : "registra"
```

### Catálogo de las 21 Tablas

| Módulo | Tabla | Propósito y Restricciones Clave |
| :--- | :--- | :--- |
| **1. Acceso y Personas** | `roles` | 4 roles fijos (`1: administrador`, `2: cajas`, `3: inventario`, `4: cliente`) |
| | `personas` | Datos base (`nombre`, `apellido`, `fecha_nacimiento` — de aquí se deriva la edad para ML) |
| | `usuarios` | Credenciales (`email` único, `password_hash` bcrypt, `estado`, `ultimo_login`) |
| | `contactos` | Teléfonos, dirección, ciudad, `url_foto_perfil` (MinIO) y bandera `es_principal` |
| | `documentos_identidad` | CI, NIT, Pasaporte con restricción `UNIQUE(tipo_documento, numero_documento)` |
| | `clientes` | `puntos_fidelidad` (`0..1000`), 6 flags clínicos (`0/1`), 4 flags dietéticos (`0/1`), `objetivo`, `imc` (`0..100`), `somatotipo`, `nivel_experiencia` |
| | `empleados` | `cargo`, `salario >= 0`, `fecha_contratacion` |
| **2. Inventario FEFO** | `proveedores` | Razón social, `nit_rut` único y datos de contacto |
| | `categorias` | Incluye las 4 categorías técnicas (`H1..H4`) reconocidas por nombre normalizado |
| | `productos` | `codigo_sku` único, `precio_venta_base`, `puntos_por_unidad` (`5..10`), `stock_total`, `url_imagen` |
| | `compras` | Facturas de abastecimiento ligadas a proveedor y empleado |
| | `lotes` | `codigo_lote`, `fecha_vencimiento`, `cantidad_inicial`, `cantidad_actual <= cantidad_inicial`, `precio_costo_unitario` |
| | `movimientos_inventario` | Kardex de lotes: `ENTRADA`, `SALIDA_VENTA`, `AJUSTE_MERMA`, `AJUSTE_VENCIDO` |
| **3. Ventas y Fidelidad** | `reglas_puntos` | Parámetros base de fidelidad (seed inicial: 10 Bs = 1 pt; reglas vigentes calculadas en `loyalty.py`) |
| | `ventas` | `subtotal`, `descuento_porcentaje` (`0..30`), `descuento_monto`, `puntos_canjeados`, `total`, `metodo_pago`, `puntos_ganados`, `monto_recibido`, `cambio`, `codigo_unico` |
| | `detalle_ventas` | Enlaza venta con `id_lote` específico; columna `subtotal` `GENERATED ALWAYS AS (cantidad * precio_unitario) STORED` |
| | `historial_puntos` | Movimientos de puntos (`GANADO`, `CANJEADO`, `EXPIRADO`, `AJUSTE`) |
| **4. Reseñas y Auditoría** | `resenas_comentarios` | Calificaciones `1..5` y comentarios de clientes por producto |
| | `logs_auditoria` | Auditoría automática con `datos_anteriores` y `datos_nuevos` en formato `JSONB` |
| **5. Reservas** | `reservas` | Cabecera de reserva por carrito: `codigo_reserva` único (`RSV-XXXXXX`), `estado` (`pendiente`, `aprobada`, `retirada`, `cancelada`, `vencida`), `fecha_solicitud`, `fecha_aprobacion`, `fecha_expiracion` |
| | `reserva_items` | Productos y cantidades dentro de una misma reserva |

### Índices de Optimización (16 Índices, 3 Parciales)

Se destacan los **3 índices parciales** diseñados para consultas críticas de producción:
- `idx_lotes_stock_vendible ON lotes(id_producto, fecha_vencimiento) WHERE cantidad_actual > 0`: acelera el motor ML y la asignación FEFO ignorando lotes agotados.
- `idx_ventas_codigo_unico UNIQUE ON ventas(codigo_unico) WHERE codigo_unico IS NOT NULL`: garantiza unicidad de comprobantes tolerando registros históricos sin código.
- `idx_contactos_foto_perfil ON contactos(id_persona) WHERE url_foto_perfil IS NOT NULL`: acelera la resolución de avatares.

Los otros 13 índices cubren `usuarios(email)`, `productos(codigo_sku, id_categoria)`, `lotes(fecha_vencimiento/cantidad_actual, id_producto)`, `ventas(id_cliente, fecha_venta)`, `historial_puntos(id_cliente)`, `logs_auditoria(tabla_afectada, fecha_registro)`, `reservas(id_cliente/fecha_solicitud DESC, estado/fecha_expiracion)` y `reserva_items(id_reserva, id_producto)`.

### Triggers y Funciones PL/pgSQL

1. **`trg_procesar_salida_stock` (`AFTER INSERT ON detalle_ventas`)**: ejecuta `fn_procesar_salida_stock()`, que descuenta automáticamente `NEW.cantidad` de `lotes.cantidad_actual` y de `productos.stock_total`, e inserta el movimiento `SALIDA_VENTA` en `movimientos_inventario`.
2. **`trg_audit_ventas`, `trg_audit_lotes`, `trg_audit_productos` (`AFTER INSERT OR UPDATE OR DELETE`)**: ejecutan `fn_log_auditoria_generico()`, serializando `OLD` y `NEW` a `JSONB` en `logs_auditoria` junto al `id_usuario` obtenido de `current_setting('app.current_user_id', true)`.

---

## 7. Seguridad, Autenticación MFA y Control de Acceso (RBAC)

El sistema implementa una autenticación robusta de **dos factores (MFA por correo electrónico)** combinada con protección contra fuerza bruta, cambio obligatorio de contraseñas temporales y autorización basada en roles (RBAC).

### Flujo de Autenticación, MFA y Onboarding

```mermaid
sequenceDiagram
    actor User as Usuario
    participant FE as Frontend SPA
    participant API as FastAPI (auth.py)
    participant Redis as Redis 7
    participant DB as PostgreSQL
    participant Brevo as Brevo SMTP API

    User->>FE: Ingresa email + contraseña
    FE->>API: POST /system/auth/login
    API->>Redis: EXISTS auth:lock:{email}
    alt Cuenta bloqueada (5 fallos previos)
        API-->>FE: HTTP 429 (Espere 15 minutos)
    else Cuenta activa
        API->>DB: SELECT usuario + password_hash
        API->>API: verify_password() (bcrypt)
        alt Credenciales inválidas
            API->>Redis: INCR auth:attempts:{email} (TTL 900s)
            Note right of Redis: Si attempts >= 5 → SET auth:lock:{email} (900s)
            API-->>FE: HTTP 401 Credenciales inválidas
        else Credenciales válidas
            API->>Redis: DEL auth:attempts:{email}
            API->>API: Genera código MFA (5 chars A-Z0-9 con secrets)
            API->>Redis: SET auth:mfa:{email} "{id}:{code}" EX 600
            API->>Brevo: POST /v3/smtp/email (código MFA)
            API-->>FE: 200 OK (expires_in: 600)
        end
    end

    User->>FE: Ingresa código MFA de 5 caracteres
    FE->>API: POST /system/auth/mfa/validate
    API->>Redis: GET auth:mfa:{email}
    API->>API: secrets.compare_digest()
    API->>Redis: DEL auth:mfa:{email} (uso único)
    API->>DB: UPDATE usuarios SET ultimo_login = NOW()
    API->>Redis: Consulta must_change_pass y must_complete_profile
    API->>API: Firma JWT HS256 (exp = 8h)
    API-->>FE: 200 OK { access_token, user, must_change_password, must_complete_profile }

    opt Primer inicio de sesión (onboarding)
        FE->>User: Muestra ForcePasswordModal
        User->>FE: Define contraseña fuerte (≥8 chars, Mayús, Minús, Núm, Símbolo)
        FE->>API: POST /system/auth/change-first-password
        API->>Redis: Verifica que != temp_pass y limpia flags
        API->>DB: UPDATE usuarios SET password_hash = bcrypt(new)
    end
```

### Parámetros de Seguridad Implementados (`API/config/security.py` y `API/controllers/auth.py`)

| Mecanismo | Configuración / Regla |
| :--- | :--- |
| **Hashing de contraseñas** | `bcrypt` con sal aleatoria (`bcrypt.gensalt()`) y truncado UTF-8 seguro a 72 bytes |
| **Contraseña temporal** | 12 caracteres criptográficamente seguros (`secrets.choice`), mínimo 1 mayúscula, 1 minúscula, 1 dígito y 1 símbolo (`@#$%&*!?`) |
| **Política de complejidad** | Mínimo 8 caracteres, al menos 1 mayúscula, 1 minúscula, 1 número y 1 carácter especial (`@#$%&*!?_.-`) |
| **Bloqueo por fuerza bruta** | 5 intentos fallidos consecutivos en una ventana de 15 min → bloqueo automático de 15 min (`HTTP 429`) |
| **MFA (2FA)** | Código de 5 caracteres (`A-Z`, `0-9`), vigencia de 10 minutos (`600 s`), uso único, comparación en tiempo constante (`secrets.compare_digest`) |
| **Token de sesión** | JWT firmado con `HS256`, vigencia configurable (`JWT_EXPIRES_IN=8h` / `28800 s`), enviado en `Authorization: Bearer <token>` |
| **Protección de auto-registro** | `POST /system/auth/register` rechaza cualquier rol distinto a `4` (cliente) con `HTTP 403`. El primer administrador se crea mediante `POST /system/auth/bootstrap-admin` solo cuando no existen usuarios |

### Matriz de Control de Acceso por Roles (RBAC)

| Capacidad / Módulo | `1` Administrador | `2` Cajas | `3` Inventario | `4` Cliente |
| :--- | :---: | :---: | :---: | :---: |
| **Dashboard KPIs y Gráficos** (`/dashboard`) | ✅ | ✅ | ✅ | ❌ |
| **Reportes Mensuales PDF** (`/admin/reportes/*`) | ✅ | ❌ | ❌ | ❌ |
| **Gestión de Usuarios y Empleados** (`/usuarios`, `/empleados`) | ✅ | ❌ | ❌ | ❌ |
| **Gestión de Clientes y Perfil Clínico** (`/clientes`) | ✅ | ✅ | ❌ | Propio (`/me`) |
| **Catálogo de Productos y Categorías** (`/productos`) | ✅ (CRUD) | ✅ (CRUD) | ✅ (CRUD) | Solo lectura |
| **Alta de Lotes y Alertas de Stock** (`/inventory/lots`, `/alerts/*`) | ✅ | Solo consulta | ✅ | ❌ |
| **Registrar Ventas y Validar Comprobantes** (`/ventas`) | ✅ | ✅ | ❌ | ❌ |
| **Editar Ventas Existentes** (`PUT /system/sales/{id}`) | ✅ | ❌ | ❌ | ❌ |
| **Ver Todas las Ventas / Mis Ventas** | Todas | Propias | ❌ | Mis Compras |
| **Gestión de Reservas (Aprobar / Retirar)** (`/reservas`) | ✅ | ✅ | ❌ | Crear / Ver propias |
| **Recomendaciones CART Personalizadas** (`/fidelidad`) | Cualquier cliente | ❌ | ❌ | Propias (`/for-me`) |
| **Feedback de Recomendaciones** (`POST /recommendations/feedback`) | ❌ | ❌ | ❌ | ✅ |
| **Panel ML Dev / Fine-Tuning** (`/dev/inittest`, solo `APP_ENV=development`) | ✅ | ❌ | ❌ | ❌ |

---

## 8. Módulos Funcionales y Reglas de Negocio

### 8.1 Inventario por Lotes (FEFO) y Concepto de "Stock Vendible"

Una decisión crítica de ingeniería en Bolivia-Fitness es que **`productos.stock_total` nunca se usa como única verdad para vender o recomendar**, ya que un producto puede tener unidades físicas en lotes ya vencidos.

- **Predicado autoritativo (`API/controllers/modeloML/stock.py`)**:
  ```sql
  l.cantidad_actual > 0 AND l.fecha_vencimiento >= CURRENT_DATE
  ```
  Un lote que vence *hoy* sigue siendo vendible durante el día; vencido ayer, queda excluido tanto de ventas, reservas y recomendaciones ML.
- **Orden FEFO (First Expired, First Out)**: al listar lotes disponibles (`GET /system/inventory/lots-available`) o descontar reservas al retirar (`registrar_venta_reserva`), los lotes se ordenan por `fecha_vencimiento ASC, id_lote ASC`.
- **Alertas de inventario (`API/controllers/notifications.py`)**:
  - Umbral de stock bajo: `LOW_STOCK_THRESHOLD = 10` unidades.
  - Umbral de vencimiento próximo: `EXPIRY_WARNING_DAYS = 30` días.
  - Severidad `critica`: si `stock_actual == 0` o faltan `<= 7` días para vencer; en otro caso `advertencia`.

### 8.2 Motor de Ventas y Comprobantes Verificables (`API/controllers/sales.py`)

El sistema soporta **4 flujos de venta** completamente transaccionales (`run_in_transaction`):

1. **Venta estándar a cliente registrado (`POST /system/sales`)**:
   - Bloqueo pesimista `FOR UPDATE OF c` (cliente) y `FOR UPDATE OF l` (lotes) en una sola consulta `ANY($1::int[])` para evitar condiciones de carrera y consultas N+1.
   - Valida stock y vigencia por lote, aplica canje de puntos y calcula totales con precisión `Decimal` (2 decimales, `ROUND_HALF_UP`).
   - Inserta `detalle_ventas` (disparando el trigger de descuento de stock y movimiento de inventario).
   - Genera y persiste el código único de comprobante: `BOL-YYYYMMDD-<3_LETRAS_APELLIDO>-<ID_VENTA>` (verificable en `GET /system/sales/validate/{codigo}`).
   - **Fuera de la transacción**: invalida caché `ml:recommendations:*` y envía correo de confirmación vía Brevo para no retener bloqueos SQL durante los hasta 10 segundos de latencia SMTP.
2. **Venta con registro rápido de cliente (`POST /system/sales/with-client-registration`)**: crea `persona`, `usuario` (rol 4), `contacto` y `cliente` con contraseña temporal + flags `must_change_pass` y `must_complete_profile` en Redis, y registra la venta acreditando puntos de inmediato.
3. **Venta directa / cliente casual (`POST /system/sales/direct`)**: no crea cuenta ni otorga puntos; permite enviar factura virtual si se proporciona correo.
4. **Edición transaccional de venta por Admin (`PUT /system/sales/{id}`)**: dentro de una sola transacción revierte stock de las líneas previas (registrando `ENTRADA` en `movimientos_inventario`), revierte puntos ganados/canjeados en `clientes` y `historial_puntos`, valida y aplica la nueva versión y regenera el comprobante.

### 8.3 Programa de Fidelización (`API/controllers/loyalty.py`)

Centralizado en un módulo puro sin dependencia de BD (fuente única de verdad):

| Regla de Fidelidad | Parámetro / Comportamiento |
| :--- | :--- |
| **Acumulación por unidad** | Cada producto otorga entre `5` y `10` puntos por unidad vendida (`productos.puntos_por_unidad`), independiente del precio |
| **Tope máximo de saldo** | `MAX_PUNTOS = 1000` puntos por cliente; cualquier excedente se recorta automáticamente (`puntos_a_acreditar`) |
| **Tramos de canje exactos** | `100 pts → 10%` \| `200 pts → 20%` \| `300 pts → 30%` (tope máximo `30%` por venta) |
| **Orden de operación en venta** | Primero se descuenta el canje del saldo actual, luego se acreditan los puntos ganados de la nueva compra (respetando el tope de 1000) |
| **Trazabilidad** | Cada ganancia (`GANADO`) y canje (`CANJEADO` en negativo) queda registrada en `historial_puntos` vinculada a `id_venta` |

### 8.4 Ciclo de Vida de Reservas por Carrito (`API/controllers/reservas.py`)

Permite al cliente reservar un carrito completo bajo un único código `RSV-XXXXXX` sin descontar stock definitivo hasta el retiro físico en tienda, pero **comprometiendo virtualmente el inventario** mediante `pg_advisory_xact_lock(product_id)` para evitar sobreventa concurrente.

```mermaid
stateDiagram-v2
    [*] --> pendiente: Cliente confirma carrito\n(POST /reservas/carrito)\nCódigo RSV-XXXXXX\nVentana 12h + WS a Admin/Cajas
    pendiente --> aprobada: Empleado aprueba\n(POST /reservas/confirm)\nVentana 24h + WS a Cliente
    pendiente --> vencida: Expiran 12h sin aprobación\n(cancel_expired_reservations)\nWS advertencia a Cliente
    aprobada --> retirada: Cliente retira en caja\n(POST /reservas/retirada)\nGenera Venta FEFO + Puntos + Email + WS
    aprobada --> vencida: Expiran 24h sin retiro\nLibera stock comprometido + WS a Cliente
    pendiente --> cancelada: Cancelación
    aprobada --> cancelada: Cancelación
    retirada --> [*]
    vencida --> [*]
    cancelada --> [*]
```

- **Reglas de control**: máximo `1` reserva activa por cliente (`MAX_ACTIVE_PER_CLIENT = 1`) y máximo `10` unidades totales por reserva (`MAX_UNITS_PER_RESERVATION = 10`).
- **Entrega parcial en retiro**: al retirar (`POST /reservas/retirada`), el empleado puede ajustar cantidades hacia abajo, elegir método de pago, registrar efectivo recibido y cambio; la venta FEFO, el descuento de stock, la acreditación de puntos y el cambio de estado a `retirada` ocurren en una **única transacción atómica**.

### 8.5 Dashboard Analítico y Reportes Mensuales (`API/controllers/dashboard.py`)

- **`GET /system/dashboard`**: ejecuta **9 consultas SQL independientes en paralelo** (`asyncio.gather`) reduciendo la latencia de ~9 round-trips a 1 lote concurrente: productos más vendidos (30d), empleados destacados (30d), clientes fieles (30d), rentabilidad y margen de reabastecimiento (90d), alertas de inventario, ventas del mes, valor de inventario (costo vs. venta), productos por categoría y reservas pendientes. Genera además **sugerencias accionables** (`critico`, `bajo`, `vencimiento`, `margen`, `cliente`).
- **`GET /system/dashboard/charts`**: ejecuta **8 consultas en paralelo** para gráficos de tendencias (7d y 30d), top 5 productos, métodos de pago, stock vendible por categoría, ingresos por categoría, reservas por estado y top 5 empleados.
- **`GET /system/admin/reportes/mensuales`**: agrega ventas e ingresos mensuales y top 10 productos en rangos de hasta **60 meses** para exportación de reportes en el frontend.

---

## 9. Motor de Inteligencia Artificial — Modelo CART y Seguridad Clínica

El motor de recomendaciones (`API/controllers/modeloML/`) combina un **clasificador de Árbol de Decisión CART** (`sklearn.tree.DecisionTreeClassifier`) con una **arquitectura de 4 niveles** donde la seguridad clínica y dietética es determinística e inviolable.

> **Principio Rector de Seguridad:** El sistema **no reemplaza criterio médico**. Las exclusiones clínicas y dietéticas (Niveles 1 y 2) se evalúan **antes** de resolver la predicción del árbol CART. Ninguna predicción del modelo puede jamás sobreescribir una exclusión médica o dietética explícita. Si todas las categorías quedan excluidas, se devuelve `sin_recomendacion` con advertencia clínica obligatoria.

### Flujo de Inferencia en 4 Niveles

```mermaid
flowchart LR
    P["Perfil del Cliente\n(PostgreSQL: clientes + personas)"] --> N12["Niveles 1 y 2: Filtros Duros\n(rules.py)\nClínica + Dieta → Conjunto allowed"]
    P --> VEC["Vectorización Compartida\n(features.py)\n25 features numéricas"]
    VEC --> CART["Nivel 3-4: Árbol CART\n(cart.py + modelo_cart.pkl)\nPredicción + Confianza hoja"]
    N12 --> RES{"resolve_category()\n¿Predicción ∈ allowed?"}
    CART --> RES
    RES -->|Sí| M["fuente: modelo"]
    RES -->|No, allowed ≠ ∅| FB["Fallback por Objetivo\no Fallback de Seguridad"]
    RES -->|allowed = ∅| NONE["sin_recomendacion\n+ Advertencia crítica"]
    M --> STK["Validación Stock Vendible\n(PostgreSQL + LOTE_VENDIBLE_SQL)\nOrden: rating DESC, stock DESC, precio ASC"]
    FB --> STK
    STK --> DIS["Filtrar descartados\n(Redis dismissals)"]
    DIS --> OUT["Respuesta JSON + Caché Redis 15 min\n+ Observación anónima HMAC (24h)"]
```

### Categorías Técnicas (`H1`–`H4`) y Matriz de Exclusiones Duras (`rules.py`)

El modelo predice **categorías técnicas** (nunca marcas comerciales), mapeadas a la tabla `categorias` por nombre normalizado sin acentos:

| Código | Categoría Técnica | Exclusiones Clínicas (Nivel 1) | Exclusiones Dietéticas (Nivel 2) | Justificación Técnica |
| :---: | :--- | :--- | :--- | :--- |
| **H1** | Proteína aislada de suero | `afeccion_renal` | `intolerancia_lactosa`, `vegano` | Alto aporte proteico (renal), derivado lácteo y origen animal |
| **H2** | Proteína vegetal + BCAA | `afeccion_renal` | *(Ninguna — apta vegana y sin lactosa)* | Alto aporte proteico no indicado en afección renal |
| **H3** | Quemador lipotrópico sin estimulantes | `hipertension`, `sensibilidad_cafeina`, `afeccion_hepatica` | *(Ninguna)* | Posible efecto presor, trazas estimulantes y metabolización hepática |
| **H4** | Creatina monohidratada + carbohidrato | `afeccion_renal`, `diabetes`, `restriccion_azucar` | *(Ninguna)* | Creatina (renal) y mezcla con carbohidrato eleva carga glucémica |

*Nota:* `celiaquia` y `vegetariano` no excluyen categorías técnicas completas a nivel de etiqueta; se registran en el perfil y se informan como preferencia/validación a nivel de producto.

### Variables de Entrada (15 Campos → 25 Features)

La función `build_feature_vector()` en [`API/controllers/modeloML/features.py`](API/controllers/modeloML/features.py) es compartida estrictamente entre entrenamiento e inferencia. Si `feature_names` del modelo en disco difiere del código actual, `cart.py` rechaza la predicción para evitar inferencias corruptas.

| Grupo | Campos | Codificación | Dimensión |
| :--- | :--- | :--- | :---: |
| **Clínicas** | `hipertension`, `sensibilidad_cafeina`, `afeccion_renal`, `afeccion_hepatica`, `diabetes`, `restriccion_azucar` | Binarias `0` / `1` | `6` |
| **Dietéticas** | `intolerancia_lactosa`, `celiaquia`, `vegano`, `vegetariano` | Binarias `0` / `1` | `4` |
| **Biométricas continuas** | `imc` (`0..100`), `edad` (derivada de `fecha_nacimiento`) | Numéricas (imputación por mediana del dataset: `imc=24.9`, `edad=36.0`) | `2` |
| **Objetivo físico** | `hipertrofia`, `deficit_calorico`, `rendimiento_energia`, `recuperacion_muscular_articular`, `no_definido` | One-Hot Encoding | `5` |
| **Somatotipo** | `ectomorfo`, `mesomorfo`, `endomorfo`, `no_definido` | One-Hot Encoding | `4` |
| **Nivel de experiencia** | `principiante`, `intermedio`, `avanzado`, `no_definido` | One-Hot Encoding | `4` |
| **Total** | | | **`25` features** |

### Pipeline de Entrenamiento Reproducible (`train_cart.py` + `preprocess.py`)

1. **Generación de datos (`API/initmodel/generar_dataset.py`)**: genera perfiles sintéticos deterministas con correlaciones poblacionales realistas (e.g., hipertensión/diabetes correlacionadas con edad y restricción de azúcar) y **verifica invariantes contra `rules.py`** (aborta si alguna fila viola una exclusión clínica).
2. **Preprocesamiento (`preprocess.py`)**: tolera alias de columnas y acentos, elimina duplicados exactos, descarta etiquetas fuera de `H1..H4`, castea binarias (`si/no/true/false/1/0`) y corrige rangos inválidos imputando medianas.
3. **División y Búsqueda de Hiperparámetros (`train_cart.py`)**:
   - Split `80%` entrenamiento / `20%` prueba (`random_state=42`, estratificado).
   - `GridSearchCV` con `StratifiedKFold(n_splits=3)` optimizando **`f1_weighted`** sobre:
     - `criterion`: `["gini", "entropy"]`
     - `max_depth`: `[2, 3, 4, 5, None]`
     - `min_samples_split`: `[2, 5, 10]`
     - `min_samples_leaf`: `[1, 2, 5]`
     - `ccp_alpha`: `[0.0, 0.001, 0.01]` (poda por complejidad de costo)
     - `class_weight`: añade `"balanced"` automáticamente si `imbalance_ratio > 2.0`.
4. **Hot-Reload sin reinicio**: guarda `modelo_cart.pkl` y `metadata.json` en `API/controllers/modeloML/artifacts/`. `cart.py` compara los `st_mtime_ns` en disco y recarga el modelo automáticamente en la siguiente petición sin reiniciar `uvicorn`.

### Métricas Reales de Funcionamiento del Modelo Entrenado

Datos reales extraídos de [`API/controllers/modeloML/artifacts/metadata.json`](API/controllers/modeloML/artifacts/metadata.json) (versión `20261121014449`):

- **Dataset**: `10,027` registros limpios (`8,021` entrenamiento / `2,006` prueba estratificada), ratio de desbalance `1.85x`.
- **Hiperparámetros óptimos seleccionados por GridSearchCV**: `criterion = "gini"`, `ccp_alpha = 0.001`, `max_depth = None`, `min_samples_split = 2`, `min_samples_leaf = 1`, `class_weight = None`.

#### Métricas Globales (Conjunto de Prueba: 2,006 muestras)

| Métrica | Valor | Interpretación para la Defensa |
| :--- | :---: | :--- |
| **Accuracy** | **`78.61%`** | Proporción global de clasificaciones exactas sobre perfiles nunca vistos |
| **Precision (Weighted)** | **`81.86%`** | Alta precisión ponderada, reduciendo falsos positivos al recomendar categorías |
| **Recall (Weighted)** | **`78.61%`** | Cobertura global consistente con el accuracy en evaluación multiclase |
| **F1-Score (Weighted)** | **`79.47%`** | Balance óptimo precisión-exhaustividad (métrica objetivo de `GridSearchCV`) |
| **F1-Score (Macro)** | **`78.32%`** | Rendimiento equilibrado entre las 4 clases sin sesgo hacia la mayoritaria |
| **CV F1-Weighted (3-fold)** | **`79.38%`** | Brecha mínima (`0.09%`) entre CV y Test → **ausencia de sobreajuste (overfitting)** |

#### Métricas Detalladas por Clase Técnica

| Clase | Categoría Técnica | Registros Totales | Soporte (Test) | Precision | Recall | F1-Score |
| :---: | :--- | :---: | :---: | :---: | :---: | :---: |
| **H1** | Proteína aislada de suero | `3,193` (31.8%) | `639` | **`99.81%`** | `80.75%` | **`89.27%`** |
| **H2** | Proteína vegetal + BCAA | `2,945` (29.4%) | `589` | `60.39%` | `79.46%` | `68.62%` |
| **H3** | Quemador lipotrópico sin estimulantes | `2,163` (21.6%) | `433` | **`100.00%`** | **`90.30%`** | **`94.90%`** |
| **H4** | Creatina monohidratada + carbohidrato | `1,726` (17.2%) | `345` | `62.54%` | `58.55%` | `60.48%` |

```mermaid
xychart-beta
    title "Desempeño del Modelo CART por Categoría Técnica (%)"
    x-axis ["H1 (Suero)", "H2 (Vegetal)", "H3 (Quemador)", "H4 (Creatina)"]
    y-axis "Porcentaje (%)" 0 --> 100
    bar [99.81, 60.39, 100.00, 62.54]
    line [89.27, 68.62, 94.90, 60.48]
```
*(Barras: Precision % · Línea: F1-Score %)*

#### Matriz de Confusión (Test = 2,006 muestras)

| Real \ Predicho | **H1** | **H2** | **H3** | **H4** | Total Real |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **H1 (Proteína suero)** | **516** | 123 | 0 | 0 | 639 |
| **H2 (Proteína vegetal)** | 0 | **468** | 0 | 121 | 589 |
| **H3 (Quemador)** | 1 | 41 | **391** | 0 | 433 |
| **H4 (Creatina + carb)** | 0 | 143 | 0 | **202** | 345 |

*Análisis clave para defensa:* **H3** alcanza `100%` de precisión y **H1** `99.81%`; prácticamente toda la confusión ocurre entre **H2** (categoría segura universal sin afección renal) y **H1/H4**, lo cual refleja el diseño conservador y seguro del dominio.

### Observabilidad, Feedback Loop y Panel de Desarrollo (`/dev/inittest`)

- **Monitor en vivo con privacidad**: cada inferencia guarda en Redis (`ml:runtime:observations`, TTL 24h, máx. 200 eventos) un registro anónimo con `cliente_ref` generado mediante **HMAC-SHA256**, `duracion_ms`, `confianza_hoja`, `calidad_entrada` (`completa`/`parcial`) y `utilidad_tecnica`.
- **Feedback del cliente (`POST /recommendations/feedback`)**:
  - Voto positivo (`util: true`): convierte el perfil del cliente y la categoría técnica recomendada en una muestra etiquetada lista para futuro reentrenamiento (`ml:recommendations:feedback`, límite 500).
  - Voto negativo (`util: false`): agrega el par `(cliente, producto)` anonimizado a `ml:recommendations:dismissals` para ocultarlo en futuras recomendaciones.
- **Panel de Introspección y Reentrenamiento (`/dev/inittest`)**: doble bloqueo de seguridad (solo existe si `APP_ENV=development` en Backend **y** `import.meta.env.DEV` en Frontend, exclusivo para Rol `1`). Permite inspeccionar artefactos, detectar deriva del CSV en disco vía **SHA-256**, subir nuevos CSV (hasta 10 MB), **previsualizar** métricas candidato vs. modelo actual (`delta_f1_weighted`) antes de entrenar y lanzar reentrenamientos asíncronos con seguimiento de progreso por fases.

---

## 10. Arquitectura de Caché y Estructuras en Redis

Redis 7 opera con persistencia AOF (`--appendonly yes`) y limpieza no bloqueante mediante `SCAN` (`invalidate_pattern` en `API/config/cache.py`, nunca `KEYS`, degradando con gracia sin provocar errores 500).

| Patrón de Clave Redis | Tipo | TTL | Uso y Evento de Invalidación |
| :--- | :--- | :---: | :--- |
| `auth:attempts:{email}` | String (Int) | `900 s` (15m) | Contador de contraseñas fallidas; se borra al autenticar |
| `auth:lock:{email}` | String | `900 s` (15m) | Bloqueo temporal tras 5 intentos fallidos (`HTTP 429`) |
| `auth:mfa:{email}` | String | `600 s` (10m) | Par `{id_usuario}:{codigo_5_chars}`; se elimina al primer uso |
| `auth:temp_pass:{email}` | String | Persistente | Contraseña temporal para impedir reusarla en el primer cambio |
| `auth:must_change_pass:{email}` | String | Persistente | Flag `require_new_pass` que activa `ForcePasswordModal` |
| `auth:must_complete_profile:{email}` | String | Persistente | Flag `true` para clientes creados durante una compra en caja |
| `ml:recommendations:client:{id}:{limit}` | String (JSON) | `900 s` (15m) | Caché de recomendaciones CART; se invalida al editar cliente, mover lotes, vender, reservar o llamar a `/recommendations/retrain` |
| `ml:recommendations:top:{limit}` | String (JSON) | `900 s` (15m) | Top productos por demanda y rating con stock vendible |
| `ml:product:counts` | String (JSON) | `3600 s` (1h) | Conteo de unidades vendibles por categoría técnica `H1..H4` |
| `ml:runtime:observations` | List (JSON) | `86400 s` (24h) | Últimas 200 inferencias CART anonimizadas con HMAC-SHA256 |
| `ml:recommendations:feedback` | Hash (JSON) | Persistente | Muestras positivas (máx. 500) para enriquecer reentrenamiento |
| `ml:recommendations:dismissals` | Set | Persistente | Productos descartados por cada cliente (HMAC `client:product`) |
| `ml:finetuning:knowledge` | List (String) | Persistente | Cola de conocimiento y actualizaciones de catálogo para fine-tuning |

---

## 11. Almacenamiento de Objetos en MinIO (S3)

Gestionado por [`API/config/storage.py`](API/config/storage.py) sobre el bucket `usuarios` (creado automáticamente en el `lifespan`):

- **Optimización automática de imágenes**: todas las imágenes subidas (`PNG`, `JPG`, `JPEG`, `WEBP`) se decodifican con **Pillow**, se convierten a espacio `RGB` y se recomprimen a **WebP (`optimize=True, quality=82`)** antes de almacenarse.
- **Taxonomía determinista de rutas (slugified ASCII)**:
  - Empleados: `images/employee/{nombre}_{rol}_{DD-MM-YYYY}_{archivo}.webp`
  - Clientes: `images/clients/{nombre}_{rol}_{DD-MM-YYYY}_{archivo}.webp`
  - Productos: `images/productos/{tipo}/{nombre}_{DD-MM-YYYY}_{archivo}.webp`
  - Documentos / Fine-tuning / Backups (formato original): `documents/{owner_type}/...`, `aditional/finetuning/...`, `PG_backup/{mes}_bk/...`
- **Entrega por streaming**: `GET /system/storage/{object_name:path}` entrega los objetos mediante `StreamingResponse` en bloques de **32 KB**, evitando cargar archivos grandes completos en memoria RAM.

---

## 12. Notificaciones en Tiempo Real (WebSocket EventHub)

Implementado en [`API/config/events.py`](API/config/events.py), [`API/routes/ws.py`](API/routes/ws.py) y [`Frontend/src/modules/notifications/useNotifications.ts`](Frontend/src/modules/notifications/useNotifications.ts):

- **Autenticación segura en WebSocket**: el navegador no admite cabeceras `Authorization` en el handshake WS, por lo que el JWT viaja en `?token=<JWT>` y se valida con `decode_access_token()` (cierre `1008 Policy Violation` si es inválido o expirado).
- **Enrutamiento selectivo en memoria**: `EventHub` indexa cada socket por `id_usuario` y `role_id` permitiendo empujar eventos a:
  - Roles específicos (`send_to_roles((1, 2), ...)` cuando entra una nueva reserva).
  - Un cliente específico (`send_to_client(client_id, ...)` al aprobar, retirar o vencer su reserva).
- **Resiliencia en el cliente**:
  1. Reconciliación inicial mediante `GET /system/notifications` al montar la sesión (evita perder avisos previos a la conexión WS) con deduplicación por `(titulo, mensaje)` y tope de 40 avisos.
  2. Heartbeat periódico (`ping` cada **25 s**).
  3. Reconexión automática con **backoff exponencial acotado** (`1s → 2s → 4s → 8s → máx. 15s`).

---

## 13. Catálogo Completo de Endpoints de la API

La API expone **86 endpoints** (`1` salud, `60` en `/system`, `8` en `/reservas`, `16` en `/recommendations` y `1` WebSocket en `/ws/notifications`):

### Salud y WebSocket

| Método | Ruta | Roles | Descripción |
| :---: | :--- | :---: | :--- |
| `GET` | `/health` | Público | Verificación de salud del servicio (`{"status": "ok"}`) |
| `WS` | `/ws/notifications?token=JWT` | `1, 2, 3, 4` | Canal en tiempo real de notificaciones push |

### Autenticación, Onboarding y Perfil (`/system/auth/*`, `/system/me*`)

| Método | Ruta | Roles | Descripción |
| :---: | :--- | :---: | :--- |
| `GET` | `/system/auth/setup-status` | Público | Verifica si ya existen usuarios para habilitar bootstrap |
| `POST` | `/system/auth/bootstrap-admin` | Público (1ª vez) | Crea el primer administrador del sistema |
| `POST` | `/system/auth/register` | Público | Auto-registro (restringido estrictamente a rol `4` cliente) |
| `POST` | `/system/auth/login` | Público | Paso 1: valida contraseña, controla bloqueo y envía código MFA |
| `POST` | `/system/auth/mfa/validate` | Público | Paso 2: valida código MFA (5 chars) y emite JWT Bearer |
| `POST` | `/system/auth/change-first-password` | `1, 2, 3, 4` | Cambio obligatorio de contraseña temporal en primer login |
| `POST` | `/system/auth/complete-profile` | `4` | Completa dirección y perfil clínico/ML en primer login |
| `GET` | `/system/me` | `1, 2, 3, 4` | Obtiene ficha completa del usuario autenticado |
| `PATCH` | `/system/me` | `1, 2, 3, 4` | Edita datos propios (incluye restricciones ML si es cliente) |
| `POST` | `/system/me/password` | `1, 2, 3, 4` | Cambia contraseña verificando la actual |
| `POST` | `/system/me/profile-photo` | `1, 2, 3, 4` | Sube foto de perfil propia (conversión WebP en MinIO) |

### Usuarios, Empleados y Clientes (`/system/users*`, `/system/employees*`, `/system/clients*`)

| Método | Ruta | Roles | Descripción |
| :---: | :--- | :---: | :--- |
| `GET` / `POST` | `/system/users` | `1` | Listar usuarios (activos/inactivos) y crear usuarios internos |
| `PATCH` / `DELETE` | `/system/users/{user_id}` | `1` | Actualizar o desactivar usuario |
| `GET` / `POST` | `/system/employees` | `1` | Listar empleados y crear empleado (roles `1, 2, 3`) |
| `POST` | `/system/employees/with-document` | `1` | Crea empleado y sube documento de identidad (WebP) |
| `GET` / `POST` | `/system/employees/{id}/document` | `1` | Consultar o subir documento de identidad de empleado |
| `GET` / `POST` | `/system/employees/{id}/profile-photo` | `1` | Consultar o subir foto de perfil de empleado |
| `GET` / `POST` | `/system/clients` | `1, 2` | Buscar/listar clientes y registrar cliente con perfil ML |
| `GET` / `PATCH` / `DELETE` | `/system/clients/{client_id}` | `1, 2` | Detalle, edición (invalida caché ML) y baja lógica de cliente |
| `POST` | `/system/clients/{client_id}/profile-photo` | `1, 2` | Subir foto de perfil del cliente a MinIO |

### Catálogo, Inventario FEFO y Almacenamiento (`/system/categories`, `/system/products`, `/system/inventory`, `/system/storage`)

| Método | Ruta | Roles | Descripción |
| :---: | :--- | :---: | :--- |
| `GET` / `POST` | `/system/categories` | `1,2,3,4` / `1,2,3` | Listar y crear categorías |
| `GET` / `POST` | `/system/products` | `1,2,3,4` / `1,2,3` | Listar catálogo y crear producto |
| `GET` / `PATCH` / `DELETE` | `/system/products/{product_id}` | `1,2,3,4` / `1,2,3` | Ver, editar y eliminar producto |
| `POST` | `/system/inventory/lots` | `1, 3` | Alta de lote (suma `stock_total`, registra `ENTRADA`, invalida ML) |
| `GET` | `/system/inventory/lots-available` | `1, 2` | Lotes vigentes (`cantidad_actual > 0`, no vencidos) en orden FEFO |
| `GET` | `/system/notifications` | `1, 2, 3, 4` | Bandeja inicial de notificaciones según rol |
| `GET` | `/system/alerts/low-stock` | `1, 3` | Alertas de stock bajo (`<10`) y vencimiento próximo (`<=30d`) |
| `GET` | `/system/alerts/product/{product_id}` | `1, 2, 3` | Desglose de stock vendible por lotes activos |
| `POST` | `/system/storage/images/{owner_type}` | `1, 2, 3` | Sube imagen y la convierte a WebP en MinIO |
| `POST` | `/system/storage/files/{owner_type}` | `1` | Sube archivos/datasets/backups en formato original |
| `GET` | `/system/storage/{object_name:path}` | Público | Streaming (32 KB) de objetos almacenados en MinIO |

### Ventas, Fidelidad, Dashboard y Reportes (`/system/sales*`, `/system/cliente/*`, `/system/dashboard*`)

| Método | Ruta | Roles | Descripción |
| :---: | :--- | :---: | :--- |
| `GET` / `POST` | `/system/sales` | `1` / `1, 2` | Listar ventas (admin) y registrar venta estándar con puntos |
| `POST` | `/system/sales/with-client-registration` | `1, 2` | Venta + creación express de cliente con onboarding |
| `POST` | `/system/sales/direct` | `1, 2` | Venta directa sin cuenta ni puntos (factura por email opcional) |
| `PUT` | `/system/sales/{venta_id}` | `1` | Edita venta revirtiendo y reaplicando stock y puntos atómicamente |
| `GET` | `/system/sales/validate/{codigo}` | `1, 2` | Valida autenticidad de un comprobante `BOL-YYYYMMDD-XXX-id` |
| `GET` | `/system/empleado/ventas` | `1, 2` | Historial de ventas registradas por el empleado autenticado |
| `GET` | `/system/admin/ventas-generales` | `1` | Consolidado general de ventas (hasta 500 recientes) |
| `GET` | `/system/cliente/compras` | `4` | Historial de compras y comprobantes del cliente |
| `GET` | `/system/cliente/puntos` | `4` | Saldo de fidelidad, tramos disponibles y siguiente tramo |
| `GET` | `/system/dashboard` | `1, 2, 3` | 9 consultas KPI en paralelo + sugerencias accionables |
| `GET` | `/system/dashboard/charts` | `1, 2, 3` | 8 series estadísticas en paralelo para gráficos |
| `GET` | `/system/admin/reportes/periodos` | `1` | Meses y años disponibles con ventas |
| `GET` | `/system/admin/reportes/mensuales` | `1` | Reporte mensual agregado (`desde`, `hasta`, máx. 60 meses) |

### Reservas por Carrito (`/reservas/*` y alias en `/system/*`)

| Método | Ruta | Roles | Descripción |
| :---: | :--- | :---: | :--- |
| `POST` | `/reservas` | `4` | Crea reserva rápida de 1 producto (atajo del catálogo) |
| `POST` | `/reservas/carrito` | `4` | Reserva un carrito completo bajo un único código `RSV-XXXXXX` |
| `GET` | `/reservas/cliente/reservas` | `4` | Lista reservas del cliente (vence expiradas automáticamente) |
| `GET` | `/reservas/empleado/reservas-pendientes` | `1, 2` | Solicitudes pendientes de aprobación |
| `GET` | `/reservas/empleado/reservas` | `1, 2` | Todas las reservas para gestión en caja |
| `GET` | `/reservas/admin/reservas-totales` | `1` | Consolidado total de reservas |
| `POST` | `/reservas/confirm` | `1, 2` | Aprueba reserva pendiente (abre ventana de 24h + push WS) |
| `POST` | `/reservas/retirada` | `1, 2` | Marca retirada, cobra y genera venta FEFO + puntos + email |

*(Rutas de compatibilidad adicionales en `/system/sales/reservation`, `/system/sales/confirm-reservation`, `/system/empleado/reservas-pendientes`, `/system/cliente/reservas`, `/system/admin/reservas-totales`.)*

### Recomendaciones CART y Panel Dev (`/recommendations/*`)

| Método | Ruta | Roles | Entorno | Descripción |
| :---: | :--- | :---: | :---: | :--- |
| `GET` | `/recommendations/top` | `1, 4` | Todos | Top productos por demanda y calificación con stock vendible |
| `GET` | `/recommendations/for-me` | `4` | Todos | Recomendación CART personalizada del cliente autenticado |
| `GET` | `/recommendations/for-client/{id}` | `1, 4` | Todos | Recomendación CART por `id_cliente` (rol 4 solo propio) |
| `POST` | `/recommendations/feedback` | `4` | Todos | Voto útil/no útil (alimenta feedback o descarta producto) |
| `POST` | `/recommendations/retrain` | `1` | Todos | Invalida caché `ml:recommendations:*` y actualiza `ml:product:counts` |
| `POST` / `GET` | `/recommendations/knowledge` (`/sample`) | `1` | Todos | Encola o consulta muestras de conocimiento en Redis |
| `GET` | `/recommendations/model-status` | `1` | `development` | Estado de artefactos, métricas, matriz de confusión y deriva SHA-256 |
| `GET` | `/recommendations/model-runtime` | `1` | `development` | Últimas inferencias anónimas en vivo (latencia, confianza, utilidad) |
| `GET` | `/recommendations/entrenamientos` | `1` | `development` | Historial y progreso de trabajos de reentrenamiento |
| `POST` | `/recommendations/finetuning/dataset` | `1` | `development` | Sube y valida un nuevo CSV (máx. 10 MB) |
| `POST` | `/recommendations/finetuning/conocimiento` | `1` | `development` | Encola texto en la cola de fine-tuning |
| `POST` | `/recommendations/finetuning/previsualizar` | `1` | `development` | Evalúa temporalmente un CSV candidato y compara `delta_f1_weighted` |
| `POST` | `/recommendations/finetuning/reentrenar` | `1` | `development` | Lanza reentrenamiento CART asíncrono en segundo plano |

---

## 14. Arquitectura del Frontend (React 19 + TypeScript)

El Frontend (`Frontend/src/`) está organizado por **módulos de dominio** sobre un enrutador SPA ligero basado en `window.history.pushState` + evento `app:navigate` (`modules/navigation.ts`), con protección de rutas por rol en `App.tsx`:

| Módulo | Archivos Clave | Responsabilidad |
| :--- | :--- | :--- |
| **HTTP Centralizado** | `api/api.ts` | Instancia Axios (`VITE_API_URL` o `http://localhost:8000`, timeout `8s`), inyección automática de `Bearer` desde `localStorage.bolfitness_token`, resolución de imágenes MinIO (`resolveImageUrl`) y tipado completo |
| **Autenticación** | `auth/AuthContext.tsx`, `LoginPage.tsx`, `MfaPage.tsx`, `ForcePasswordModal.tsx` | Sesión JWT, flujo de 2 pasos MFA y cambio forzado de contraseña temporal |
| **Portal Cliente (Rol 4)** | `client-portal/FidelidadPage.tsx`, `ClientDashboard.tsx`, `ReservasPage.tsx`, `RecommendationDetailModal.tsx` | Puntos y tramos de descuento, recomendaciones CART con explicación de beneficios y feedback, catálogo, carrito de reservas e historial de compras |
| **Carrito** | `cart/CartContext.tsx`, `CartDrawer.tsx` | Gestión del carrito de reserva (límite 10 unidades) y confirmación en bloque |
| **Gestión Interna** | `dashboard/DashboardPage.tsx`, `ventas/*`, `products/ProductsPage.tsx`, `clients/ClientsPage.tsx`, `reservas/ReservasEmpleadoPage.tsx`, `employees/EmployeesPage.tsx`, `users/UsersPage.tsx` | Panel KPI/gráficos/reportes PDF, POS de ventas con validación de comprobantes y registro rápido de clientes, CRUD de productos/lotes, gestión de perfiles clínicos, aprobación/retiro de reservas y administración de personal |
| **Notificaciones** | `notifications/useNotifications.ts`, `NotificationBell.tsx` | WebSocket en vivo con heartbeat 25s, reconexión exponencial y campana con contador de no leídos |
| **Panel ML Dev** | `dev/DevModelPage.tsx` | Introspección CART, métricas, matriz de confusión, monitor en vivo y reentrenamiento (eliminado del bundle de producción por Vite cuando `import.meta.env.DEV === false`) |
| **Comunes y Layout** | `layout/AppLayout.tsx`, `profile/ProfileModal.tsx`, `common/Modal.tsx`, `Pagination.tsx`, `PhotoPicker.tsx`, `QuantityStepper.tsx`, `QueuedImage.tsx` | Shell responsivo con navegación por rol, autogestión de perfil y componentes reutilizables |

---

## 15. Instalación, Despliegue y Verificación

### 1. Levantar Infraestructura (Docker Compose)

Desde la raíz del repositorio (`Bolivia-Fitness/`):

```bash
docker-compose -p cont_bf_v1 -f Containers/postgre.yml -f Containers/redis.yml -f Containers/minio.yml up -d
```

*(PostgreSQL aplica automáticamente `SQL/tablas_sistema.sql` al iniciar un volumen limpio. Opcionalmente, carga datos de prueba con `psql -h localhost -p 9991 -U fitnes -d BoliviaFitness -f SQL/datos_prueba.sql`.)*

### 2. Configurar y Ejecutar el Backend (FastAPI)

```bash
# 1. Crear entorno virtual e instalar dependencias
python -m venv API/venv
source API/venv/bin/activate          # En Windows: API\venv\Scripts\activate
pip install -r API/requirements.txt

# 2. Configurar variables de entorno
cp API/.env.example API/.env
# Editar API/.env (para habilitar /dev/inittest establecer APP_ENV=development)

# 3. Generar dataset sintético (si no existe) y entrenar modelo CART (desde la raíz del repo)
python API/initmodel/generar_dataset.py --nuevas 10000
python API/controllers/modeloML/train_cart.py --dataset API/initmodel/dataset.csv

# 4. Iniciar la API (ejecutar desde la carpeta API/)
cd API
uvicorn app:app --reload --host 0.0.0.0 --port 8000
```

### 3. Configurar y Ejecutar el Frontend (Vite + React)

```bash
cd Frontend
npm install
npm run dev                           # Servidor de desarrollo en http://localhost:5173
```

### 4. Comandos de Verificación y Calidad

```bash
# Verificación Frontend (linting oxlint + chequeo de tipos tsc -b + build de producción)
cd Frontend && npm run lint && npm run build

# Smoke check de la API
curl http://localhost:8000/health

# Refrescar caché de recomendaciones y conteos tras reentrenar (requiere token admin)
curl -X POST http://localhost:8000/recommendations/retrain -H "Authorization: Bearer <TOKEN>"

# Prueba de Alta Disponibilidad (HA) en vivo durante la defensa
docker stop mainserve     # El backend conmuta a replicserve (:9992) en <= 4s sin caer
docker start mainserve    # Switchback automático a mainserve (:9991) + sync bidireccional
```

---

## 16. Guía de Defensa del Proyecto (Preguntas Clave)

| Posible Pregunta del Tribunal | Respuesta Técnica Basada en la Implementación |
| :--- | :--- |
| **¿Cómo garantizan que el modelo de IA no recomiende un suplemento peligroso a un cliente hipertenso, diabético o con afección renal?** | Mediante una arquitectura híbrida en 4 niveles (`API/controllers/modeloML/rules.py`). Los **Niveles 1 y 2 son reglas determinísticas obligatorias** que filtran categorías incompatibles *antes* de aceptar la predicción del árbol CART. Además, el generador de dataset valida las mismas invariantes y si ninguna categoría es segura el sistema responde `sin_recomendacion` con advertencia clínica. |
| **¿Por qué eligieron un Árbol de Decisión CART y no una red neuronal?** | Porque en el dominio nutricional/comercial la **explicabilidad** es crítica (se puede inspeccionar la ruta de decisión, la importancia de features y la confianza de hoja), el entrenamiento es rápido y reproducible en CPU (`GridSearchCV` + `StratifiedKFold`), y permite recarga en caliente (`modelo_cart.pkl`) sin infraestructura GPU. Además, la brecha entre CV (`79.38%`) y Test (`79.47%`) demuestra buena generalización sin overfitting. |
| **¿Qué ocurre si el servidor principal de base de datos falla durante una venta?** | `ResilientDatabasePool` (`API/config/db.py`) detecta el fallo en `acquire()` o en su monitor de 4 segundos, conmuta automáticamente a `replicserve` (`:9992`), sincroniza las secuencias `SERIAL/IDENTITY` y continúa operando sin downtime. Al volver `mainserve`, la replicación lógica bidireccional de PostgreSQL 16 (`origin = none`) sincroniza los registros creados durante la caída y el backend hace switchback automático. |
| **¿Cómo evitan vender productos vencidos o sobrevender stock en compras/reservas simultáneas?** | Toda consulta de disponibilidad usa el predicado centralizado `LOTE_VENDIBLE_SQL` (`cantidad_actual > 0 AND fecha_vencimiento >= CURRENT_DATE`) en orden **FEFO**. En concurrencia, las ventas usan bloqueo pesimista `FOR UPDATE OF l` / `FOR UPDATE OF c`, y las reservas usan `pg_advisory_xact_lock(product_id)` dentro de transacciones atómicas. |
| **¿Cómo protegen la aplicación contra accesos no autorizados y ataques de fuerza bruta?** | Se combinan 5 capas: hashing `bcrypt`, bloqueo automático en Redis tras 5 fallos (15 min), segundo factor MFA de 5 caracteres vía Brevo (10 min, uso único, `compare_digest`), JWT firmado `HS256` con validación RBAC en cada endpoint, y eliminación total de las rutas de introspección ML (`/dev/inittest`) en producción (`APP_ENV=production` y `import.meta.env.DEV`). |
| **¿Cómo mantienen el rendimiento con múltiples consultas analíticas y recomendaciones ML?** | El Dashboard paraleliza sus 9 consultas SQL (y 8 de gráficos) con `asyncio.gather` y usa `json_agg` para evitar N+1. Las recomendaciones CART se cachean en Redis 15 min y se invalidan selectivamente con `SCAN` al cambiar perfil o stock. Las imágenes se comprimen a **WebP (calidad 82)** y se sirven por streaming de 32 KB desde MinIO. |
