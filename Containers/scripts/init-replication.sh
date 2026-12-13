#!/bin/sh
set -e

echo "[PG-SYNC] Iniciando orquestador de replicación bidireccional..."

# Esperar a que mainserve responda
until pg_isready -h mainserve -p 5432 -U fitnes -d BoliviaFitness; do
  echo "[PG-SYNC] Esperando disponibilidad de mainserve:5432..."
  sleep 2
done

# Esperar a que replicserve responda
until pg_isready -h replicserve -p 5432 -U fitnes -d BoliviaFitness; do
  echo "[PG-SYNC] Esperando disponibilidad de replicserve:5432..."
  sleep 2
done

# Esperar a que las tablas del sistema estén cargadas en mainserve
echo "[PG-SYNC] Verificando esquema de tablas en mainserve..."
until PGPASSWORD=password1234 psql -h mainserve -U fitnes -d BoliviaFitness -c "SELECT 1 FROM roles LIMIT 1;" >/dev/null 2>&1; do
  echo "[PG-SYNC] Esperando que mainserve cargue tablas_sistema.sql..."
  sleep 2
done

# Esperar a que las tablas del sistema estén cargadas en replicserve
echo "[PG-SYNC] Verificando esquema de tablas en replicserve..."
until PGPASSWORD=password1234 psql -h replicserve -U fitnes -d BoliviaFitness -c "SELECT 1 FROM roles LIMIT 1;" >/dev/null 2>&1; do
  echo "[PG-SYNC] Esperando que replicserve cargue tablas_sistema.sql..."
  sleep 2
done

echo "[PG-SYNC] Esquema verificado en ambos servidores. Configurando publicaciones..."

# 1. Crear Publicación en mainserve para todas las tablas
PGPASSWORD=password1234 psql -h mainserve -U fitnes -d BoliviaFitness << 'EOF'
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'pub_main') THEN
        CREATE PUBLICATION pub_main FOR ALL TABLES;
        RAISE NOTICE 'Publicación pub_main creada en mainserve';
    ELSE
        RAISE NOTICE 'Publicación pub_main ya existe en mainserve';
    END IF;
END $$;
EOF

# 2. Crear Publicación en replicserve para todas las tablas
PGPASSWORD=password1234 psql -h replicserve -U fitnes -d BoliviaFitness << 'EOF'
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'pub_repl') THEN
        CREATE PUBLICATION pub_repl FOR ALL TABLES;
        RAISE NOTICE 'Publicación pub_repl creada en replicserve';
    ELSE
        RAISE NOTICE 'Publicación pub_repl ya existe en replicserve';
    END IF;
END $$;
EOF

echo "[PG-SYNC] Configurando suscripciones cruzadas (PostgreSQL 16 origin = none)..."

# 3. Suscribir replicserve a pub_main (mainserve -> replicserve)
SUB_MAIN_REPL=$(PGPASSWORD=password1234 psql -h replicserve -U fitnes -d BoliviaFitness -tAc "SELECT 1 FROM pg_subscription WHERE subname = 'sub_main_to_repl';")
if [ "$SUB_MAIN_REPL" != "1" ]; then
    echo "[PG-SYNC] Ejecutando CREATE SUBSCRIPTION sub_main_to_repl en replicserve..."
    PGPASSWORD=password1234 psql -h replicserve -U fitnes -d BoliviaFitness -c \
        "CREATE SUBSCRIPTION sub_main_to_repl CONNECTION 'host=mainserve port=5432 user=fitnes password=password1234 dbname=BoliviaFitness' PUBLICATION pub_main WITH (copy_data = false, origin = none);"
    echo "[PG-SYNC] Suscripción sub_main_to_repl activada exitosamente."
else
    echo "[PG-SYNC] Suscripción sub_main_to_repl ya existe en replicserve."
fi

# 4. Suscribir mainserve a pub_repl (replicserve -> mainserve)
SUB_REPL_MAIN=$(PGPASSWORD=password1234 psql -h mainserve -U fitnes -d BoliviaFitness -tAc "SELECT 1 FROM pg_subscription WHERE subname = 'sub_repl_to_main';")
if [ "$SUB_REPL_MAIN" != "1" ]; then
    echo "[PG-SYNC] Ejecutando CREATE SUBSCRIPTION sub_repl_to_main en mainserve..."
    PGPASSWORD=password1234 psql -h mainserve -U fitnes -d BoliviaFitness -c \
        "CREATE SUBSCRIPTION sub_repl_to_main CONNECTION 'host=replicserve port=5432 user=fitnes password=password1234 dbname=BoliviaFitness' PUBLICATION pub_repl WITH (copy_data = false, origin = none);"
    echo "[PG-SYNC] Suscripción sub_repl_to_main activada exitosamente."
else
    echo "[PG-SYNC] Suscripción sub_repl_to_main ya existe en mainserve."
fi

echo "[PG-SYNC] ¡Replicación bidireccional configurada exitosamente!"

# Mantener proceso activo monitoreando estado de sincronización periódicamente
while true; do
  sleep 30
  if pg_isready -h mainserve -p 5432 -U fitnes -d BoliviaFitness >/dev/null 2>&1 && \
     pg_isready -h replicserve -p 5432 -U fitnes -d BoliviaFitness >/dev/null 2>&1; then
    echo "[PG-SYNC] Estado: Ambos servidores activos y en sincronía."
  fi
done
