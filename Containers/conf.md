# Guía de Contenedores y Servicios Docker — Bolivia Fitness

Esta guía detalla la arquitectura de contenedores, credenciales, puertos y los comandos necesarios para levantar, monitorear y detener todos los servicios del proyecto (`PostgreSQL HA`, `pgAdmin`, `Redis` y `MinIO`).

Todos se agrupan en el proyecto Compose `cont_bf_v1`. Compose requiere nombres de proyecto en minúsculas; por eso la `V` de `cont_bf_V1` se normaliza a `v`.

Los servicios usan la zona horaria de Bolivia (UTC−4). Los contenedores comparten el reloj del host Docker; para que el reloj absoluto esté sincronizado, el host debe tener NTP/ajuste automático de fecha y hora habilitado. PostgreSQL fija explícitamente `America/La_Paz` para las fechas SQL y reportes. MinIO usa `BOT4`, su equivalente POSIX, porque su imagen mínima no trae la base IANA de zonas horarias.

---

## 1. Tabla de Puertos y Credenciales

Todos los servicios corren en la red compartida `bolivia_fitness_network` con puertos de host a partir del rango `999n` para evitar colisiones:

| Servicio | Contenedor | Puerto Host | Puerto Interno | Usuario / Email | Contraseña | Base de Datos / Bucket |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **PostgreSQL Principal** | `mainserve` | `9991` | `5432` | `fitnes` | `password1234` | `BoliviaFitness` |
| **PostgreSQL Réplica** | `replicserve` | `9992` | `5432` | `fitnes` | `password1234` | `BoliviaFitness` |
| **pgAdmin 4 (Web)** | `bolivia_fitness_pgadmin` | `9993` | `80` | `fitnes@bol.com` | `password1234` | Conectado a ambos clusters |
| **Redis 7** | `bolivia_fitness_redis` | `9994` | `6379` | `fitnes` (y default) | `password1234` | DB `0` |
| **MinIO S3 API** | `bolivia_fitness_minio` | `9995` | `9000` | `fitnes` | `password1234` | Bucket: `usuarios` |
| **MinIO Web Console** | `bolivia_fitness_minio` | `9996` | `9001` | `fitnes` | `password1234` | Consola Web S3 |
| **Sincronizador Replicación**| `bolivia_fitness_pgsync`| N/A | N/A | `fitnes` | `password1234` | Replicación bidireccional |

---

## 2. Comandos para Levantar los Contenedores

> **Nota:** Ejecuta los siguientes comandos desde la carpeta raíz del proyecto (`Bolivia-Fitness/`) en PowerShell o CMD.

### Opción A: Levantar TODOS los servicios juntos (Recomendado)

```powershell
docker-compose -p cont_bf_v1 -f Containers/postgre.yml -f Containers/redis.yml -f Containers/minio.yml up -d
```

### Opción B: Levantar servicio por servicio individualmente

1. **PostgreSQL (mainserve, replicserve, pgsync y pgAdmin):**
   ```powershell
   docker-compose -p cont_bf_v1 -f Containers/postgre.yml up -d
   ```

2. **Redis (Caché y sesiones):**
   ```powershell
   docker-compose -p cont_bf_v1 -f Containers/redis.yml up -d
   ```

3. **MinIO (Almacenamiento S3 de fotos y comprobantes):**
   ```powershell
   docker-compose -p cont_bf_v1 -f Containers/minio.yml up -d
   ```

---

## 3. Comandos de Verificación y Estado

### Ver estado de los contenedores en ejecución
```powershell
docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
```

O usando docker-compose:
```powershell
docker-compose -p cont_bf_v1 -f Containers/postgre.yml -f Containers/redis.yml -f Containers/minio.yml ps
```

### Ver logs en tiempo real

- **Todos los servicios:**
  ```powershell
  docker-compose -p cont_bf_v1 -f Containers/postgre.yml -f Containers/redis.yml -f Containers/minio.yml logs -f
  ```

- **Logs del sincronizador de replicación PostgreSQL:**
  ```powershell
  docker logs -f bolivia_fitness_pgsync
  ```

- **Logs del servidor principal PostgreSQL:**
  ```powershell
  docker logs -f mainserve
  ```

- **Logs del servidor réplica PostgreSQL:**
  ```powershell
  docker logs -f replicserve
  ```

- **Logs de Redis:**
  ```powershell
  docker logs -f bolivia_fitness_redis
  ```

- **Logs de MinIO:**
  ```powershell
  docker logs -f bolivia_fitness_minio
  ```

---

## 4. Comandos para Detener y Reiniciar

### Pausar / Detener sin borrar datos
```powershell
docker-compose -p cont_bf_v1 -f Containers/postgre.yml -f Containers/redis.yml -f Containers/minio.yml stop
```

### Reanudar los contenedores detenidos
```powershell
docker-compose -p cont_bf_v1 -f Containers/postgre.yml -f Containers/redis.yml -f Containers/minio.yml start
```

### Bajar contenedores (conservando los volúmenes de datos)
```powershell
docker-compose -p cont_bf_v1 -f Containers/postgre.yml -f Containers/redis.yml -f Containers/minio.yml down
```

### Reiniciar todos los servicios
```powershell
docker-compose -p cont_bf_v1 -f Containers/postgre.yml -f Containers/redis.yml -f Containers/minio.yml restart
```

### Reinicio Completo desde Cero (¡CUIDADO: Borra datos de base de datos y archivos!)
Si deseas limpiar volúmenes y volver a ejecutar los scripts de inicialización SQL:
```powershell
docker-compose -p cont_bf_v1 -f Containers/postgre.yml -f Containers/redis.yml -f Containers/minio.yml down -v
docker-compose -p cont_bf_v1 -f Containers/postgre.yml -f Containers/redis.yml -f Containers/minio.yml up -d
```

---

## 5. Acceso a las Interfaces Web

- **pgAdmin 4 (Administrador de Base de Datos PostgreSQL):**
  - **URL:** [http://localhost:9993](http://localhost:9993)
  - **Email:** `fitnes@bol.com`
  - **Password:** `password1234`
  - *Nota:* Ya viene con los dos servidores agregados por defecto en el panel lateral: `Main Server (mainserve)` y `Replica Server (replicserve)`.

- **MinIO Web Console (Almacenamiento de Archivos S3):**
  - **URL:** [http://localhost:9996](http://localhost:9996)
  - **Usuario:** `fitnes`
  - **Password:** `password1234`

---

## 6. Prueba de Resiliencia y Alta Disponibilidad (HA)

El backend cuenta con un monitor en `API/config/db.py` que detecta caídas y conmuta automáticamente:

1. **Simular caída del servidor principal (`mainserve`):**
   ```powershell
   docker stop mainserve
   ```
   *El backend detectará la desconexión y redirigirá todas las consultas automáticamente a `replicserve` (puerto 9992).*

2. **Restablecer el servidor principal (`mainserve`):**
   ```powershell
   docker start mainserve
   ```
   *El backend detectará que `mainserve` volvió a estar en línea y regresará la conexión al servidor principal. Gracias a la replicación lógica bidireccional (`pgsync`), los datos insertados durante la caída se sincronizan automáticamente.*
