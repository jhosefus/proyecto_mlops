import asyncio
from contextlib import asynccontextmanager
import logging
from typing import Any, Awaitable, Callable, Dict, Optional

import asyncpg

from .settings import settings

logger = logging.getLogger("db.resilience")
if not logger.handlers:
    handler = logging.StreamHandler()
    formatter = logging.Formatter("[%(asctime)s] [%(levelname)s] [DB RESILIENCE] %(message)s")
    handler.setFormatter(formatter)
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)


def _quote_identifier(value: str) -> str:
    return '"' + value.replace('"', '""') + '"'


class ResilientDatabasePool:
    """Administrador resiliente de conexiones para PostgreSQL con conmutación automática."""

    def __init__(self):
        self.primary_host = settings.db_host
        self.primary_port = settings.db_port
        self.replica_host = settings.db_replica_host
        self.replica_port = settings.db_replica_port

        self.user = settings.db_user
        self.password = settings.db_pass
        self.database = settings.db_name
        self.ssl = "require" if settings.db_ssl else None

        self.min_size = 0
        self.max_size = settings.db_pool
        self.connect_timeout = 3.0
        self.acquire_timeout = 5.0

        self._active_target: str = "main"  # "main" o "replica"
        self._pools: Dict[str, Optional[asyncpg.Pool]] = {"main": None, "replica": None}
        self._monitor_task: Optional[asyncio.Task] = None
        self._lock = asyncio.Lock()
        self._closing = False

    async def _connect_single_pool(self, host: str, port: int) -> asyncpg.Pool:
        """Crea y comprueba un pool asyncpg hacia un host y puerto específicos."""
        pool = await asyncpg.create_pool(
            host=host,
            port=port,
            user=self.user,
            password=self.password,
            database=self.database,
            min_size=self.min_size,
            max_size=self.max_size,
            ssl=self.ssl,
            timeout=self.connect_timeout,
            command_timeout=30,
        )
        try:
            async with pool.acquire(timeout=self.acquire_timeout) as conn:
                await conn.fetchval("SELECT 1")
                await self._synchronize_sequences(conn)
        except Exception:
            await pool.close()
            raise
        return pool

    async def _synchronize_sequences(self, conn: asyncpg.Connection) -> None:
        """Avanza secuencias SERIAL/IDENTITY que la replicación lógica no copia."""
        columns = await conn.fetch(
            """SELECT table_schema, table_name, column_name,
                      pg_get_serial_sequence(
                        format('%I.%I', table_schema, table_name), column_name
                      ) AS sequence_name
                 FROM information_schema.columns
                WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
                  AND (column_default LIKE 'nextval(%' OR is_identity = 'YES')
                ORDER BY table_schema, table_name, ordinal_position"""
        )
        for item in columns:
            sequence_name = item["sequence_name"]
            if not sequence_name:
                continue
            table_name = f"{_quote_identifier(item['table_schema'])}.{_quote_identifier(item['table_name'])}"
            column_name = _quote_identifier(item["column_name"])
            max_value = await conn.fetchval(f"SELECT MAX({column_name}) FROM {table_name}")
            if max_value is None:
                continue
            sequence_parts = await conn.fetchrow(
                """SELECT ns.nspname AS schema_name, cls.relname AS sequence_name
                     FROM pg_class cls
                     JOIN pg_namespace ns ON ns.oid = cls.relnamespace
                    WHERE cls.oid = $1::regclass""",
                sequence_name,
            )
            if not sequence_parts:
                continue
            sequence_ref = (
                f"{_quote_identifier(sequence_parts['schema_name'])}."
                f"{_quote_identifier(sequence_parts['sequence_name'])}"
            )
            state = await conn.fetchrow(f"SELECT last_value, is_called FROM {sequence_ref}")
            if state["last_value"] < max_value or (
                state["last_value"] == max_value and not state["is_called"]
            ):
                await conn.fetchval("SELECT setval($1::regclass, $2, true)", sequence_name, max_value)

    async def synchronize_active_sequences(self) -> None:
        """Repara secuencias en el servidor activo tras una colisión de clave primaria."""
        pool = await self.get_active_pool()
        async with pool.acquire(timeout=self.acquire_timeout) as conn:
            await self._synchronize_sequences(conn)

    async def _is_server_alive(self, host: str, port: int) -> bool:
        """Comprueba con una conexión rápida si el servidor PostgreSQL está activo y responde."""
        try:
            conn = await asyncio.wait_for(
                asyncpg.connect(
                    host=host,
                    port=port,
                    user=self.user,
                    password=self.password,
                    database=self.database,
                    ssl=self.ssl,
                    timeout=3.0,
                ),
                timeout=3.5,
            )
            await conn.execute("SELECT 1;")
            await conn.close()
            return True
        except Exception:
            return False

    async def init(self) -> None:
        """Inicializa la conexión intentando primero con mainserve y cayendo a replicserve."""
        self._closing = False

        # Intentar conectar inicialmente a mainserve
        try:
            self._pools["main"] = await self._connect_single_pool(self.primary_host, self.primary_port)
            self._active_target = "main"
            logger.info(
                f"Conexión exitosa a servidor principal (mainserve) en {self.primary_host}:{self.primary_port}"
            )
        except Exception as exc:
            logger.warning(
                f"Servidor principal no disponible ({self.primary_host}:{self.primary_port}): {exc}. "
                f"Intentando conectar a servidor réplica (replicserve)..."
            )
            try:
                self._pools["replica"] = await self._connect_single_pool(self.replica_host, self.replica_port)
                self._active_target = "replica"
                logger.info(
                    f"Conexión exitosa a servidor réplica (replicserve) en {self.replica_host}:{self.replica_port}"
                )
            except Exception as r_exc:
                logger.error(
                    f"Fallo al conectar con ambos servidores ({self.primary_host}:{self.primary_port} "
                    f"y {self.replica_host}:{self.replica_port}): {r_exc}"
                )
                raise r_exc

        # Tarea en segundo plano para monitorización y conmutación automática
        self._monitor_task = asyncio.create_task(self._monitor_loop())

    async def _monitor_loop(self) -> None:
        """Monitor continuo de servidores para conmutación automática (failover y switchback)."""
        while not self._closing:
            try:
                await asyncio.sleep(4)
                if self._closing:
                    break

                if self._active_target == "replica":
                    # Si estamos en réplica, verificar si el servidor principal volvió en línea
                    main_alive = await self._is_server_alive(self.primary_host, self.primary_port)
                    if main_alive:
                        logger.info(
                            "Servidor principal (mainserve) restablecido. "
                            "Conmutando automáticamente de vuelta al servidor principal..."
                        )
                        async with self._lock:
                            try:
                                new_pool = await self._connect_single_pool(self.primary_host, self.primary_port)
                                old_pool = self._pools.get("main")
                                self._pools["main"] = new_pool
                                self._active_target = "main"
                                if old_pool:
                                    asyncio.create_task(old_pool.close())
                                logger.info(
                                    f"Conmutación automática a mainserve completada ({self.primary_host}:{self.primary_port})."
                                )
                            except Exception as exc:
                                logger.warning(f"Error al reactivar pool de mainserve: {exc}")

                elif self._active_target == "main":
                    # Si estamos en principal, verificar si sigue activo
                    main_alive = await self._is_server_alive(self.primary_host, self.primary_port)
                    if not main_alive:
                        logger.warning(
                            "Servidor principal (mainserve) no responde. "
                            "Verificando disponibilidad de réplica (replicserve)..."
                        )
                        replica_alive = await self._is_server_alive(self.replica_host, self.replica_port)
                        if replica_alive:
                            async with self._lock:
                                try:
                                    if not self._pools.get("replica"):
                                        self._pools["replica"] = await self._connect_single_pool(
                                            self.replica_host, self.replica_port
                                        )
                                    else:
                                        async with self._pools["replica"].acquire(
                                            timeout=self.acquire_timeout
                                        ) as conn:
                                            await self._synchronize_sequences(conn)
                                    self._active_target = "replica"
                                    logger.info(
                                        f"Conmutación por error completada. Ahora operando sobre replicserve "
                                        f"({self.replica_host}:{self.replica_port})."
                                    )
                                except Exception as exc:
                                    logger.error(f"Error al conmutar a replicserve: {exc}")
                        else:
                            logger.error("Alerta crítica: tanto mainserve como replicserve están inaccesibles.")

            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.error(f"Error en bucle de monitorización resiliente: {exc}")

    async def switch_target(self, new_target: str) -> bool:
        """Fuerza la conmutación inmediata hacia el target especificado ('main' o 'replica')."""
        async with self._lock:
            if self._active_target == new_target and self._pools.get(new_target):
                return True
            host = self.primary_host if new_target == "main" else self.replica_host
            port = self.primary_port if new_target == "main" else self.replica_port
            try:
                new_pool = await self._connect_single_pool(host, port)
                old_pool = self._pools.get(new_target)
                self._pools[new_target] = new_pool
                self._active_target = new_target
                if old_pool and old_pool != new_pool:
                    asyncio.create_task(old_pool.close())
                logger.info(f"Conmutación forzada a '{new_target}' ({host}:{port}) exitosa.")
                return True
            except Exception as exc:
                logger.error(f"No se pudo conmutar a '{new_target}' ({host}:{port}): {exc}")
                return False

    async def get_active_pool(self) -> asyncpg.Pool:
        """Retorna el pool activo actual, reconectando si fuese necesario."""
        async with self._lock:
            pool = self._pools.get(self._active_target)
            if pool is None:
                host = self.primary_host if self._active_target == "main" else self.replica_host
                port = self.primary_port if self._active_target == "main" else self.replica_port
                pool = await self._connect_single_pool(host, port)
                self._pools[self._active_target] = pool
            return pool

    async def _acquire_healthy_connection(self, pool: asyncpg.Pool, timeout: float):
        """Descarta conexiones cuyo servidor cayó después de devolverlas al pool."""
        conn = await pool.acquire(timeout=timeout)
        try:
            await conn.fetchval("SELECT 1")
        except Exception:
            await pool.release(conn)
            raise
        return conn

    @asynccontextmanager
    async def acquire(self, timeout: Optional[float] = None):
        """Adquiere una conexión; si falla el destino activo, conmuta y reintenta."""
        acquire_timeout = self.acquire_timeout if timeout is None else timeout
        pool = None
        conn = None
        try:
            pool = await self.get_active_pool()
            conn = await self._acquire_healthy_connection(pool, acquire_timeout)
        except (
            asyncpg.PostgresConnectionError,
            asyncpg.CannotConnectNowError,
            asyncpg.ConnectionDoesNotExistError,
            asyncpg.InterfaceError,
            OSError,
            TimeoutError,
        ) as exc:
            if pool is not None and conn is not None:
                await pool.release(conn)
            next_target = "replica" if self._active_target == "main" else "main"
            logger.warning(
                f"Falla detectada en pool '{self._active_target}': {exc}. "
                f"Intentando conmutación de emergencia hacia '{next_target}'..."
            )
            switched = await self.switch_target(next_target)
            if not switched:
                raise
            pool = await self.get_active_pool()
            conn = await self._acquire_healthy_connection(pool, acquire_timeout)

        try:
            # Do not catch exceptions raised by the caller after yielding. A
            # transaction must unwind normally; retrying it here could replay
            # only part of the operation on the other server.
            yield conn
        finally:
            await pool.release(conn)

    async def fetch(self, query: str, *args, **kwargs):
        async with self.acquire() as conn:
            return await conn.fetch(query, *args, **kwargs)

    async def fetchrow(self, query: str, *args, **kwargs):
        async with self.acquire() as conn:
            return await conn.fetchrow(query, *args, **kwargs)

    async def fetchval(self, query: str, *args, **kwargs):
        async with self.acquire() as conn:
            return await conn.fetchval(query, *args, **kwargs)

    async def execute(self, query: str, *args, **kwargs):
        async with self.acquire() as conn:
            return await conn.execute(query, *args, **kwargs)

    async def close(self) -> None:
        """Cierra el monitor y todos los pools de conexiones."""
        self._closing = True
        if self._monitor_task and not self._monitor_task.done():
            self._monitor_task.cancel()
            try:
                await self._monitor_task
            except asyncio.CancelledError:
                pass
        for name, pool in list(self._pools.items()):
            if pool:
                await pool.close()
                self._pools[name] = None


async def connect_db(app) -> None:
    resilient_pool = ResilientDatabasePool()
    await resilient_pool.init()
    app.state.db = resilient_pool


async def close_db(app) -> None:
    pool: Optional[ResilientDatabasePool] = getattr(app.state, "db", None)
    if pool:
        await pool.close()


async def fetch_all(app, query: str, *args):
    async with app.state.db.acquire() as conn:
        return await conn.fetch(query, *args)


async def fetch_row(app, query: str, *args):
    async with app.state.db.acquire() as conn:
        return await conn.fetchrow(query, *args)


async def fetch_val(app, query: str, *args):
    async with app.state.db.acquire() as conn:
        return await conn.fetchval(query, *args)


async def run_in_transaction(app, operation: Callable[[Any], Awaitable[Any]]):
    async def execute_transaction():
        async with app.state.db.acquire() as conn:
            async with conn.transaction():
                return await operation(conn)

    try:
        return await execute_transaction()
    except asyncpg.UniqueViolationError as exc:

        if not (exc.constraint_name or "").endswith("_pkey"):
            raise
        logger.warning(
            "Colisión de clave primaria por secuencia desfasada (%s). "
            "Sincronizando secuencias y reintentando la transacción.",
            exc.constraint_name,
        )
        await app.state.db.synchronize_active_sequences()
        return await execute_transaction()
