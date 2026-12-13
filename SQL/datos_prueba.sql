
DELETE FROM movimientos_inventario
 WHERE id_lote IN (SELECT id_lote FROM lotes
                    WHERE id_producto IN (SELECT id_producto FROM productos
                                           WHERE codigo_sku LIKE 'DEMO-%'));

DELETE FROM detalle_ventas
 WHERE id_lote IN (SELECT id_lote FROM lotes
                    WHERE id_producto IN (SELECT id_producto FROM productos
                                           WHERE codigo_sku LIKE 'DEMO-%'))
    OR id_venta IN (
        SELECT id_venta FROM ventas
         WHERE id_cliente IN (
                   SELECT c.id_cliente FROM clientes c
                     JOIN personas p  ON p.id_persona = c.id_persona
                     JOIN usuarios u  ON u.id_persona = p.id_persona
                    WHERE u.email LIKE '%@bolfitness.demo')
            OR id_empleado IN (
                   SELECT e.id_empleado FROM empleados e
                     JOIN personas p ON p.id_persona = e.id_persona
                     JOIN usuarios u ON u.id_persona = p.id_persona
                    WHERE u.email LIKE '%@bolfitness.demo'));

DELETE FROM historial_puntos
 WHERE id_cliente IN (
        SELECT c.id_cliente FROM clientes c
          JOIN personas p ON p.id_persona = c.id_persona
          JOIN usuarios u ON u.id_persona = p.id_persona
         WHERE u.email LIKE '%@bolfitness.demo');

DELETE FROM resenas_comentarios
 WHERE id_producto IN (SELECT id_producto FROM productos WHERE codigo_sku LIKE 'DEMO-%')
    OR id_cliente IN (
        SELECT c.id_cliente FROM clientes c
          JOIN personas p ON p.id_persona = c.id_persona
          JOIN usuarios u ON u.id_persona = p.id_persona
         WHERE u.email LIKE '%@bolfitness.demo');

DO $$
BEGIN
    IF to_regclass('public.reserva_items') IS NOT NULL THEN
        DELETE FROM reserva_items
         WHERE id_producto IN (SELECT id_producto FROM productos WHERE codigo_sku LIKE 'DEMO-%');
    END IF;
    IF to_regclass('public.reservas') IS NOT NULL THEN
        DELETE FROM reservas
         WHERE id_cliente IN (
                 SELECT c.id_cliente FROM clientes c
                   JOIN personas p ON p.id_persona = c.id_persona
                   JOIN usuarios u ON u.id_persona = p.id_persona
                  WHERE u.email LIKE '%@bolfitness.demo');
    END IF;
END $$;

DELETE FROM ventas
 WHERE id_cliente IN (
        SELECT c.id_cliente FROM clientes c
          JOIN personas p ON p.id_persona = c.id_persona
          JOIN usuarios u ON u.id_persona = p.id_persona
         WHERE u.email LIKE '%@bolfitness.demo')
    OR id_empleado IN (
        SELECT e.id_empleado FROM empleados e
          JOIN personas p ON p.id_persona = e.id_persona
          JOIN usuarios u ON u.id_persona = p.id_persona
         WHERE u.email LIKE '%@bolfitness.demo');

DELETE FROM lotes    WHERE id_producto IN (SELECT id_producto FROM productos WHERE codigo_sku LIKE 'DEMO-%');
DELETE FROM productos WHERE codigo_sku LIKE 'DEMO-%';
DELETE FROM compras   WHERE numero_factura LIKE 'FACT-DEMO-%'
                       OR id_proveedor IN (SELECT id_proveedor FROM proveedores WHERE nit_rut LIKE 'DEMO-%');
DELETE FROM proveedores WHERE nit_rut LIKE 'DEMO-%';

-- El ON DELETE CASCADE en personas limpia usuarios, clientes, empleados,
-- contactos y documentos_identidad correspondientes.
DELETE FROM personas
 WHERE id_persona IN (SELECT id_persona FROM usuarios WHERE email LIKE '%@bolfitness.demo');


-- ----------------------------------------------------------------------------
-- 2. GENERACIÓN AUTOMÁTICA DE DATOS
-- ----------------------------------------------------------------------------

DO $$
DECLARE
    -- Hash bcrypt de la contraseña común 'Demo1234!' (compatible con API)
    v_hash constant text := '$2b$12$hhkJ04GhK/O6I9kdwpbkTe.YFcYFvUaNviShvJX/lXZ0xglkPkBSa';

    -- Categorías técnicas (H1..H4)
    v_cat int[];
    v_c1 int; v_c2 int; v_c3 int; v_c4 int;

    -- Nombres de muestra
    v_emp_nombres   text[] := ARRAY['María', 'Jorge', 'Lucía', 'Andrés', 'Carla'];
    v_emp_apellidos text[] := ARRAY['Quispe', 'Mamani', 'Rojas', 'Vargas', 'Flores'];
    v_cli_nombres   text[] := ARRAY['Juan', 'Ana', 'Luis', 'Sofía', 'Diego',
                                    'Valeria', 'Pedro', 'Camila', 'Ricardo', 'Elena'];
    v_cli_apellidos text[] := ARRAY['García', 'Fernández', 'Choque', 'Condori', 'Ramos',
                                    'Mendoza', 'Silva', 'Rojas', 'Torrez', 'Limachi'];
    v_ciudades      text[] := ARRAY['La Paz', 'Santa Cruz', 'Cochabamba', 'El Alto', 'Sucre',
                                    'Oruro', 'Tarija', 'Potosí', 'Trinidad', 'Montero'];
    v_anios         int[]  := ARRAY[1990, 1975, 2000, 1988, 2004, 1982, 1995, 1968, 1993, 2007];

    -- Perfil de cada cliente para prueba del recomendador ML
    v_obj   text[]    := ARRAY['hipertrofia', 'deficit_calorico', 'rendimiento_energia',
                               'recuperacion_muscular_articular', 'hipertrofia', 'deficit_calorico',
                               'rendimiento_energia', 'recuperacion_muscular_articular',
                               'hipertrofia', 'rendimiento_energia'];
    v_imc   numeric[] := ARRAY[22.4, 31.2, 24.1, 21.0, 28.3, 26.5, 20.2, 23.6, 27.1, NULL];
    v_som   text[]    := ARRAY['ectomorfo', 'endomorfo', 'mesomorfo', 'ectomorfo', 'endomorfo',
                               'mesomorfo', 'ectomorfo', 'mesomorfo', 'endomorfo', 'mesomorfo'];
    v_niv   text[]    := ARRAY['avanzado', 'principiante', 'intermedio', 'intermedio', 'principiante',
                               'avanzado', 'avanzado', 'principiante', 'intermedio', 'avanzado'];
    v_hiper int[]     := ARRAY[0, 1, 0, 0, 0, 0, 0, 0, 0, 0];
    v_cafe  int[]     := ARRAY[0, 0, 1, 0, 0, 0, 0, 0, 0, 0];
    v_renal int[]     := ARRAY[0, 0, 0, 0, 0, 0, 1, 0, 0, 0];
    v_hep   int[]     := ARRAY[0, 0, 0, 0, 0, 0, 0, 1, 0, 0];
    v_diab  int[]     := ARRAY[0, 0, 0, 0, 0, 1, 0, 0, 0, 0];
    v_azuc  int[]     := ARRAY[0, 0, 0, 0, 0, 1, 0, 0, 1, 0];
    v_lact  int[]     := ARRAY[0, 0, 0, 1, 0, 0, 0, 0, 0, 0];
    v_celi  int[]     := ARRAY[0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    v_vega  int[]     := ARRAY[0, 0, 0, 0, 1, 0, 0, 0, 0, 0];
    v_vege  int[]     := ARRAY[0, 0, 0, 0, 0, 0, 0, 0, 0, 1];

    -- Catálogo
    v_sabores        text[] := ARRAY['chocolate', 'vainilla', 'fresa', 'cookies and cream', 'neutro', 'coco'];
    v_tamanios       text[] := ARRAY['500 g', '1 kg', '2 kg'];
    v_presentaciones text[] := ARRAY['cápsulas 60', 'cápsulas 90', 'cápsulas 120', 'polvo 300 g'];

    -- Identificadores generados
    v_emp_ids  int[] := '{}';
    v_cli_ids  int[] := '{}';
    v_prov_ids int[] := '{}';
    v_compras  int[] := '{}';
    v_pid      int[];
    v_lid      int[];
    v_precio   numeric[];
    v_puntos   int[];
    v_vendido  int[];

    -- Variables escalares auxiliares
    v_persona   int;
    v_usuario   int;
    v_empleado  int;
    v_cliente   int;
    v_producto  int;
    v_lote      int;
    v_compra    int;
    v_prov      int;
    v_venta_id  int;
    v_rol       int;
    v_cargo     text;
    v_cat_idx   int;
    v_sku       text;
    v_nombre    text;
    v_sabor     text;
    v_tamanio   text;
    v_present   text;
    v_precio_base numeric;
    v_puntos_i  int;
    v_stock_i   int;
    v_cant_ini  int;
    v_compra_id int;
    v_cod_lote  text;
    v_n_compras int;

    -- Ventas
    v_cli       int;
    v_emp       int;
    v_fecha     timestamp;
    v_r         double precision;
    v_dp        smallint;
    v_metodo    text;
    v_n         int;
    v_idx       int;
    v_cant      int;
    v_usados    int[] := '{}';

    -- Totales y puntos
    v_subtotal  numeric;
    v_desc      numeric;
    v_total     numeric;
    v_pct       smallint;
    v_canje     int;
    v_saldo     int;
    v_saldo_tr  int;
    v_ganados   int;
    v_ganados_c int;
    v_nuevo     int;
    v_apellido  text;
    v_estado    text;
    v_reserva   int;

    r_vta record;
    r_det record;
    r_agg record;
BEGIN
    PERFORM setseed(0.4242::float8);  -- Reproducibilidad

    -- 2.1. Categorías técnicas
    INSERT INTO categorias (nombre, descripcion) VALUES
        ('Proteína aislada de suero',             'Proteína de suero de alta pureza (etiqueta H1)'),
        ('Proteína vegetal + BCAA',               'Proteína vegetal con aminoácidos ramificados (etiqueta H2)'),
        ('Quemador lipotrópico sin estimulantes', 'Apoyo a la oxidación de grasas sin estimulantes (etiqueta H3)'),
        ('Creatina monohidratada + carbohidrato', 'Creatina con carbohidrato para energía/rendimiento (etiqueta H4)')
    ON CONFLICT (nombre) DO NOTHING;

    SELECT id_categoria INTO v_c1 FROM categorias WHERE nombre = 'Proteína aislada de suero';
    SELECT id_categoria INTO v_c2 FROM categorias WHERE nombre = 'Proteína vegetal + BCAA';
    SELECT id_categoria INTO v_c3 FROM categorias WHERE nombre = 'Quemador lipotrópico sin estimulantes';
    SELECT id_categoria INTO v_c4 FROM categorias WHERE nombre = 'Creatina monohidratada + carbohidrato';
    v_cat := ARRAY[v_c1, v_c2, v_c3, v_c4];

    -- 2.2. Proveedores
    FOR i IN 1..4 LOOP
        INSERT INTO proveedores (razon_social, nit_rut, contacto_nombre, telefono, email)
        VALUES (format('Proveedor Demo %s S.R.L.', i),
                format('DEMO-%s', i),
                format('Contacto %s', i),
                '2' || lpad((3000000 + i * 211)::text, 7, '0'),
                format('proveedor%s@bolfitness.demo', i))
        RETURNING id_proveedor INTO v_prov;
        v_prov_ids := array_append(v_prov_ids, v_prov);
    END LOOP;

    -- 2.3. Empleados (3 cajas + 2 inventario)
    FOR i IN 1..5 LOOP
        v_rol   := CASE WHEN i <= 3 THEN 2 ELSE 3 END;
        v_cargo := CASE WHEN i <= 3 THEN 'Cajero/a' ELSE 'Encargado de inventario' END;

        INSERT INTO personas (nombre, apellido, fecha_nacimiento)
        VALUES (v_emp_nombres[i], v_emp_apellidos[i],
                make_date(1980 + (i * 3) % 20, 1 + (i * 2) % 12, 1 + (i * 5) % 27))
        RETURNING id_persona INTO v_persona;

        INSERT INTO usuarios (id_persona, id_rol, email, password_hash, estado)
        VALUES (v_persona, v_rol, format('empleado%s@bolfitness.demo', i), v_hash, TRUE)
        RETURNING id_usuario INTO v_usuario;

        INSERT INTO contactos (id_persona, telefono, direccion, ciudad, es_principal)
        VALUES (v_persona, '7' || lpad((1000000 + i * 111)::text, 7, '0'),
                format('Av. Demo %s', 100 + i), 'La Paz', TRUE);

        INSERT INTO documentos_identidad (id_persona, tipo_documento, numero_documento)
        VALUES (v_persona, 'CI', format('EMP-%s', lpad(i::text, 4, '0')));

        INSERT INTO empleados (id_persona, cargo, salario, fecha_contratacion)
        VALUES (v_persona, v_cargo, (2500 + i * 350)::numeric, CURRENT_DATE - (200 + i * 30))
        RETURNING id_empleado INTO v_empleado;

        v_emp_ids := array_append(v_emp_ids, v_empleado);
    END LOOP;

    -- 2.4. Compras iniciales
    FOR i IN 1..10 LOOP
        INSERT INTO compras (id_proveedor, id_empleado, numero_factura, fecha_compra, total)
        VALUES (v_prov_ids[((i - 1) % 4) + 1],
                v_emp_ids[4 + (i % 2)],
                format('FACT-DEMO-%s', lpad(i::text, 3, '0')),
                CURRENT_TIMESTAMP - ((450 + i * 20) * INTERVAL '1 day'),
                0)
        RETURNING id_compra INTO v_compra;
        v_compras := array_append(v_compras, v_compra);
    END LOOP;
    v_n_compras := array_length(v_compras, 1);

    -- 2.5. Clientes con perfiles para modelo ML
    FOR i IN 1..10 LOOP
        INSERT INTO personas (nombre, apellido, fecha_nacimiento)
        VALUES (v_cli_nombres[i], v_cli_apellidos[i],
                make_date(v_anios[i], 1 + (i * 3) % 12, 1 + (i * 7) % 27))
        RETURNING id_persona INTO v_persona;

        INSERT INTO usuarios (id_persona, id_rol, email, password_hash, estado)
        VALUES (v_persona, 4, format('cliente%s@bolfitness.demo', i), v_hash, TRUE)
        RETURNING id_usuario INTO v_usuario;

        INSERT INTO contactos (id_persona, telefono, direccion, ciudad, es_principal)
        VALUES (v_persona, '6' || lpad((2000000 + i * 137)::text, 7, '0'),
                format('Calle %s #%s', i, i * 23), v_ciudades[i], TRUE);

        INSERT INTO documentos_identidad (id_persona, tipo_documento, numero_documento)
        VALUES (v_persona, 'CI', format('CLI-%s', lpad(i::text, 4, '0')));

        INSERT INTO clientes (
            id_persona, puntos_fidelidad,
            hipertension, sensibilidad_cafeina, afeccion_renal, afeccion_hepatica,
            diabetes, restriccion_azucar, intolerancia_lactosa, celiaquia, vegano, vegetariano,
            objetivo, imc, somatotipo, nivel_experiencia)
        VALUES (
            v_persona, 0,
            v_hiper[i], v_cafe[i], v_renal[i], v_hep[i],
            v_diab[i], v_azuc[i], v_lact[i], v_celi[i], v_vega[i], v_vege[i],
            v_obj[i], v_imc[i], v_som[i], v_niv[i])
        RETURNING id_cliente INTO v_cliente;

        v_cli_ids := array_append(v_cli_ids, v_cliente);
    END LOOP;

    -- 2.6. Plan temporal de ventas
    DROP TABLE IF EXISTS _demo_vta;
    DROP TABLE IF EXISTS _demo_det;
    CREATE TEMP TABLE _demo_vta (
        id_tmp      int PRIMARY KEY,
        id_cliente  int,
        id_empleado int,
        fecha       timestamp,
        desc_pct    smallint,
        metodo      text
    ) ON COMMIT DROP;
    CREATE TEMP TABLE _demo_det (
        id_tmp       int,
        idx_producto int,
        cantidad     int
    ) ON COMMIT DROP;

    FOR i IN 1..140 LOOP
        v_cli := CASE WHEN random() < 0.85
                      THEN v_cli_ids[1 + floor(random() * 10)::int]
                      ELSE NULL END;
        v_emp   := v_emp_ids[1 + floor(random() * 5)::int];
        v_fecha := CURRENT_TIMESTAMP - (random() * 165) * INTERVAL '1 day';

        v_r  := random();
        v_dp := CASE WHEN v_r < 0.70 THEN 0
                     WHEN v_r < 0.80 THEN 10
                     WHEN v_r < 0.90 THEN 20
                     ELSE 30 END;
        v_metodo := (ARRAY['efectivo', 'tarjeta', 'QR', 'transferencia'])[1 + floor(random() * 4)::int];

        INSERT INTO _demo_vta (id_tmp, id_cliente, id_empleado, fecha, desc_pct, metodo)
        VALUES (i, v_cli, v_emp, v_fecha, v_dp, v_metodo);

        v_n := 1 + floor(random() * 4)::int;
        v_usados := '{}';
        FOR j IN 1..v_n LOOP
            LOOP
                v_idx := 1 + floor(random() * 200)::int;
                EXIT WHEN NOT (v_idx = ANY (v_usados));
            END LOOP;
            v_usados := array_append(v_usados, v_idx);
            INSERT INTO _demo_det (id_tmp, idx_producto, cantidad)
            VALUES (i, v_idx, 1 + floor(random() * 3)::int);
        END LOOP;
    END LOOP;

    -- Unidades vendidas por producto
    v_vendido := array_fill(0, ARRAY[200]);
    FOR r_agg IN SELECT idx_producto, sum(cantidad)::int AS total
                   FROM _demo_det GROUP BY idx_producto LOOP
        v_vendido[r_agg.idx_producto] := r_agg.total;
    END LOOP;

    -- 2.7. Catálogo de 200 productos + 200 lotes
    v_pid    := array_fill(0, ARRAY[200]);
    v_lid    := array_fill(0, ARRAY[200]);
    v_precio := array_fill(0::numeric, ARRAY[200]);
    v_puntos := array_fill(0, ARRAY[200]);

    FOR i IN 1..200 LOOP
        v_cat_idx := ((i - 1) % 4) + 1;
        v_sabor   := v_sabores[1 + ((i * 3) % 6)];
        v_tamanio := v_tamanios[1 + ((i * 5) % 3)];
        v_present := v_presentaciones[1 + ((i * 7) % 4)];

        IF v_cat_idx = 1 THEN
            v_nombre      := format('Proteína aislada de suero %s %s', v_sabor, v_tamanio);
            v_precio_base := (200 + (i % 120))::numeric;
        ELSIF v_cat_idx = 2 THEN
            v_nombre      := format('Proteína vegetal + BCAA %s %s', v_sabor, v_tamanio);
            v_precio_base := (170 + (i % 110))::numeric;
        ELSIF v_cat_idx = 3 THEN
            v_nombre      := format('Quemador lipotrópico sin estimulantes %s', v_present);
            v_precio_base := (90 + (i % 90))::numeric;
        ELSE
            v_nombre      := format('Creatina monohidratada + carbohidrato %s %s', v_sabor, v_tamanio);
            v_precio_base := (120 + (i % 100))::numeric;
        END IF;

        v_sku      := 'DEMO-P' || lpad(i::text, 3, '0');
        v_puntos_i := 5 + (i % 6);          -- 5..10
        v_stock_i  := 10 + ((i * 7) % 41);  -- Stock final deseado (10..50)
        v_cant_ini := v_stock_i + v_vendido[i];

        INSERT INTO productos (id_categoria, codigo_sku, nombre, descripcion,
                               precio_venta_base, puntos_por_unidad, stock_total)
        VALUES (v_cat[v_cat_idx], v_sku, v_nombre,
                format('Producto de prueba para recomendaciones ML (%s).', v_sku),
                v_precio_base, v_puntos_i, v_cant_ini)
        RETURNING id_producto INTO v_producto;

        v_pid[i]    := v_producto;
        v_precio[i] := v_precio_base;
        v_puntos[i] := v_puntos_i;

        v_compra_id := v_compras[((i - 1) % v_n_compras) + 1];
        v_cod_lote  := 'LOTE-DEMO-' || lpad(i::text, 3, '0');

        INSERT INTO lotes (id_producto, id_compra, codigo_lote, fecha_ingreso,
                           fecha_vencimiento, cantidad_inicial, cantidad_actual,
                           precio_costo_unitario)
        VALUES (v_producto, v_compra_id, v_cod_lote,
                CURRENT_TIMESTAMP - ((400 + (i % 200)) * INTERVAL '1 day'),
                CURRENT_DATE + (150 + ((i * 13) % 500)),
                v_cant_ini, v_cant_ini, round(v_precio_base * 0.6, 2))
        RETURNING id_lote INTO v_lote;
        v_lid[i] := v_lote;

        INSERT INTO movimientos_inventario (id_lote, id_empleado, tipo_movimiento, cantidad, motivo)
        VALUES (v_lote, v_emp_ids[4 + (i % 2)], 'ENTRADA', v_cant_ini,
                format('Entrada inicial lote %s (demo)', v_cod_lote));
    END LOOP;

    -- 2.8. Ejecución cronológica de ventas y descuento de inventario
    FOR r_vta IN
        SELECT id_tmp, id_cliente, id_empleado, fecha, desc_pct, metodo
          FROM _demo_vta ORDER BY fecha, id_tmp
    LOOP
        v_subtotal := 0;
        v_ganados  := 0;
        FOR r_det IN SELECT idx_producto, cantidad FROM _demo_det WHERE id_tmp = r_vta.id_tmp LOOP
            v_subtotal := v_subtotal + r_det.cantidad * v_precio[r_det.idx_producto];
            v_ganados  := v_ganados + r_det.cantidad * v_puntos[r_det.idx_producto];
        END LOOP;

        v_saldo := 0;
        IF r_vta.id_cliente IS NOT NULL THEN
            SELECT puntos_fidelidad INTO v_saldo FROM clientes WHERE id_cliente = r_vta.id_cliente;
        END IF;

        v_pct := r_vta.desc_pct;
        IF v_pct > 0 AND v_saldo < v_pct * 10 THEN
            v_pct := 0;
        END IF;
        v_canje := v_pct * 10;
        v_desc  := round(v_subtotal * v_pct / 100.0, 2);
        v_total := v_subtotal - v_desc;

        v_saldo_tr  := GREATEST(0, v_saldo - v_canje);
        v_ganados_c := LEAST(v_ganados, GREATEST(0, 1000 - v_saldo_tr));
        v_nuevo     := v_saldo_tr + v_ganados_c;

        INSERT INTO ventas (id_cliente, id_empleado, fecha_venta, subtotal, descuento_porcentaje,
                            descuento_monto, puntos_canjeados, total, metodo_pago, puntos_ganados)
        VALUES (r_vta.id_cliente, r_vta.id_empleado, r_vta.fecha, v_subtotal, v_pct, v_desc,
                v_canje, v_total, r_vta.metodo, v_ganados_c)
        RETURNING id_venta INTO v_venta_id;

        v_apellido := 'CLI';
        IF r_vta.id_cliente IS NOT NULL THEN
            SELECT p.apellido INTO v_apellido
              FROM clientes c JOIN personas p ON p.id_persona = c.id_persona
             WHERE c.id_cliente = r_vta.id_cliente;
        END IF;
        UPDATE ventas
           SET codigo_unico = format('BOL-%s-%s-%s',
                                     to_char(r_vta.fecha, 'YYYYMMDD'),
                                     upper(left(coalesce(v_apellido, 'CLI'), 3)),
                                     v_venta_id)
         WHERE id_venta = v_venta_id;

        -- Detalle de venta (dispara el trigger de inventario)
        FOR r_det IN SELECT idx_producto, cantidad
                       FROM _demo_det WHERE id_tmp = r_vta.id_tmp ORDER BY idx_producto LOOP
            INSERT INTO detalle_ventas (id_venta, id_lote, cantidad, precio_unitario)
            VALUES (v_venta_id, v_lid[r_det.idx_producto], r_det.cantidad, v_precio[r_det.idx_producto]);
        END LOOP;

        -- Historial de puntos
        IF r_vta.id_cliente IS NOT NULL THEN
            IF v_canje > 0 THEN
                INSERT INTO historial_puntos (id_cliente, id_venta, puntos, tipo_operacion, fecha_registro)
                VALUES (r_vta.id_cliente, v_venta_id, -v_canje, 'CANJEADO', r_vta.fecha);
            END IF;
            IF v_ganados_c > 0 THEN
                INSERT INTO historial_puntos (id_cliente, id_venta, puntos, tipo_operacion, fecha_registro)
                VALUES (r_vta.id_cliente, v_venta_id, v_ganados_c, 'GANADO', r_vta.fecha);
            END IF;
            UPDATE clientes SET puntos_fidelidad = v_nuevo WHERE id_cliente = r_vta.id_cliente;
        END IF;
    END LOOP;

    -- 2.9. Recalcular total real de compras
    UPDATE compras c
       SET total = sub.total
      FROM (SELECT id_compra, sum(precio_costo_unitario * cantidad_inicial)::numeric(10,2) AS total
              FROM lotes
             WHERE codigo_lote LIKE 'LOTE-DEMO-%'
             GROUP BY id_compra) sub
     WHERE c.id_compra = sub.id_compra;

    -- 2.10. Reseñas y calificaciones
    FOR i IN 1..220 LOOP
        v_idx := 1 + floor(random() * 200)::int;
        v_cli := v_cli_ids[1 + floor(random() * 10)::int];
        INSERT INTO resenas_comentarios (id_cliente, id_producto, calificacion, comentario, fecha_creacion)
        VALUES (v_cli, v_pid[v_idx],
                1 + floor(random() * 5)::int,
                (ARRAY['Excelente producto', 'Muy bueno', 'Cumple lo esperado',
                       'Regular', 'Podría mejorar'])[1 + floor(random() * 5)::int],
                CURRENT_TIMESTAMP - (random() * 150) * INTERVAL '1 day');
    END LOOP;

    -- 2.11. Reservas por carrito
    IF to_regclass('public.reservas') IS NOT NULL THEN
        FOR i IN 1..15 LOOP
            v_cli    := v_cli_ids[1 + floor(random() * 10)::int];
            v_estado := (ARRAY['pendiente', 'aprobada', 'retirada', 'cancelada', 'vencida'])[1 + floor(random() * 5)::int];

            INSERT INTO reservas (id_cliente, id_empleado, codigo_reserva, estado,
                                  fecha_solicitud, fecha_aprobacion, fecha_expiracion)
            VALUES (
                v_cli,
                CASE WHEN v_estado = 'pendiente' THEN NULL
                     ELSE v_emp_ids[1 + floor(random() * 5)::int] END,
                format('RES-DEMO-%s', lpad(i::text, 3, '0')),
                v_estado,
                CURRENT_TIMESTAMP - (random() * 30) * INTERVAL '1 day',
                CASE WHEN v_estado IN ('aprobada', 'retirada')
                     THEN CURRENT_TIMESTAMP - (random() * 10) * INTERVAL '1 day' ELSE NULL END,
                CASE WHEN v_estado = 'aprobada' THEN CURRENT_TIMESTAMP + INTERVAL '3 days'
                     WHEN v_estado = 'retirada' THEN CURRENT_TIMESTAMP - INTERVAL '1 day'
                     ELSE NULL END
            )
            RETURNING id_reserva INTO v_reserva;

            FOR j IN 1..(1 + floor(random() * 3)::int) LOOP
                v_idx := 1 + floor(random() * 200)::int;
                INSERT INTO reserva_items (id_reserva, id_producto, cantidad)
                SELECT v_reserva, v_pid[v_idx], 1 + floor(random() * 3)::int
                 WHERE NOT EXISTS (
                    SELECT 1 FROM reserva_items
                     WHERE id_reserva = v_reserva AND id_producto = v_pid[v_idx]);
            END LOOP;
        END LOOP;
    END IF;

    RAISE NOTICE 'Datos de prueba generados exitosamente: 5 empleados, 10 clientes, 200 productos, 140 ventas.';
END $$;


-- ----------------------------------------------------------------------------
-- 3. VERIFICACIÓN Y RESUMEN DE DATOS GENERADOS
-- ----------------------------------------------------------------------------

SELECT
    (SELECT count(*) FROM productos WHERE codigo_sku LIKE 'DEMO-%')            AS productos,
    (SELECT count(*) FROM lotes     WHERE codigo_lote LIKE 'LOTE-DEMO-%')      AS lotes,
    (SELECT count(*) FROM usuarios  WHERE email LIKE 'empleado%@bolfitness.demo') AS empleados,
    (SELECT count(*) FROM usuarios  WHERE email LIKE 'cliente%@bolfitness.demo')  AS clientes,
    (SELECT count(*) FROM ventas v
       JOIN empleados e ON e.id_empleado = v.id_empleado
       JOIN personas p  ON p.id_persona = e.id_persona
       JOIN usuarios u  ON u.id_persona = p.id_persona
      WHERE u.email LIKE 'empleado%@bolfitness.demo')                          AS ventas,
    (SELECT count(*) FROM detalle_ventas d
       JOIN lotes l ON l.id_lote = d.id_lote
      WHERE l.codigo_lote LIKE 'LOTE-DEMO-%')                                  AS detalle_ventas,
    (SELECT count(*) FROM movimientos_inventario m
       JOIN lotes l ON l.id_lote = m.id_lote
      WHERE l.codigo_lote LIKE 'LOTE-DEMO-%')                                  AS movimientos,
    (SELECT count(*) FROM resenas_comentarios r
       JOIN productos pr ON pr.id_producto = r.id_producto
      WHERE pr.codigo_sku LIKE 'DEMO-%')                                       AS resenas;

-- Resumen de stock final
SELECT min(stock_total) AS stock_min,
       max(stock_total) AS stock_max,
       round(avg(stock_total), 1) AS stock_promedio,
       count(*) AS productos
  FROM productos WHERE codigo_sku LIKE 'DEMO-%';

-- Capacidad de recomendación por categoría técnica
SELECT c.nombre AS categoria_tecnica,
       count(DISTINCT p.id_producto) AS productos,
       COALESCE(sum(l.cantidad_actual) FILTER (
           WHERE l.cantidad_actual > 0 AND l.fecha_vencimiento >= CURRENT_DATE), 0) AS unidades_vendibles
  FROM categorias c
  LEFT JOIN productos p ON p.id_categoria = c.id_categoria AND p.codigo_sku LIKE 'DEMO-%'
  LEFT JOIN lotes l     ON l.id_producto = p.id_producto
 WHERE c.nombre IN ('Proteína aislada de suero',
                    'Proteína vegetal + BCAA',
                    'Quemador lipotrópico sin estimulantes',
                    'Creatina monohidratada + carbohidrato')
 GROUP BY c.nombre
 ORDER BY c.nombre;
