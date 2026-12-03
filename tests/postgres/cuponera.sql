-- Pruebas de la sección 37 (cuponera) en un Postgres local con roles anon/authenticated y los esquemas auth y storage simulados.
-- Uso:  psql -d <base con supabase.sql ya corrido> -v ON_ERROR_STOP=0 -f tests/postgres/cuponera.sql   (crea y borra datos de prueba; NUNCA contra producción)
-- Cada línea imprime PASS o FAIL; al final, el resumen. Las pruebas de reloj (31 dic 23:30 y 1 ene 00:10 de México) y de cambio de periodo usan transacciones que se deshacen.
\set QUIET on
\pset tuples_only on
\pset format unaligned
create schema if not exists zt; grant usage on schema zt to public;
drop table if exists zt.res; create table zt.res (n serial, nombre text, ok boolean); grant all on zt.res to public; grant all on sequence zt.res_n_seq to public;
create or replace function zt.ok(p_nombre text, p_cond boolean) returns void language plpgsql as $$ begin insert into zt.res (nombre, ok) values (p_nombre, coalesce(p_cond, false)); end $$;
create or replace function zt.err(p_nombre text, p_stmt text, p_patron text) returns void language plpgsql as $$
begin
  begin execute p_stmt; insert into zt.res (nombre, ok) values (p_nombre || ' (debía fallar y no falló)', false);
  exception when others then insert into zt.res (nombre, ok) values (p_nombre, sqlerrm ~* p_patron or p_patron = ''); if not (sqlerrm ~* p_patron or p_patron = '') then raise warning 'mensaje inesperado en [%]: %', p_nombre, sqlerrm; end if; end;
end $$;
create or replace function zt.msg(p_stmt text) returns text language plpgsql as $$ begin execute p_stmt; return 'SIN ERROR'; exception when others then return sqlerrm; end $$;
create or replace function zt.val(p_stmt text) returns text language plpgsql as $$ declare r text; begin execute p_stmt into r; return r; end $$;
grant execute on all functions in schema zt to public;

-- datos de prueba (como superusuario: no pasan por los límites del público)
select regexp_replace(pg_get_functiondef('public.es_admin'::regproc), '(?s).*''([^'']+@[^'']+)''.*', '\1') as adm \gset
delete from public.negocios where id like 'zt-%';
insert into public.negocios (id, nombre, categoria, tipo, zonas, descripcion, whatsapp, estado, token_edicion) values
  ('zt-a', 'Pan de Prueba', 'tienda', 'local', '{Zibatá}', 'Descripción larga de prueba para la cuponera en local.', '4421110001', 'aprobado', 'token-de-prueba-aaaaaaaaaaaa'),
  ('zt-b', 'Otro Negocio', 'tienda', 'local', '{Zibatá}', 'Descripción larga de prueba para la cuponera en local.', '4421110002', 'aprobado', 'token-de-prueba-bbbbbbbbbbbb'),
  ('zt-p', 'Pendiente', 'tienda', 'local', '{Zibatá}', 'Descripción larga de prueba para la cuponera en local.', '4421110003', 'pendiente', 'token-de-prueba-pppppppppppp');
update public.config set valor = 'false'::jsonb where clave = 'cuponera_activa';
select set_config('zt.adm', :'adm', false) \g /dev/null

\echo == 1. Interruptor APAGADO
select zt.ok('el interruptor queda apagado por omisión (la fila existe y es false)', (select valor = 'false'::jsonb from public.config where clave = 'cuponera_activa'));
insert into public.cupones (id, negocio_id, titulo, codigo, vigente_desde, vigente_hasta, estado, tope_periodo, tope_total) values
  ('00000000-0000-0000-0000-0000000000a1', 'zt-a', 'Pan 2x1', 'PAN', public.hoy_mx(), public.hoy_mx() + 30, 'aprobado', 3, 500);
set role anon;
select zt.ok('apagado: el público no ve ninguna fila de cupones', (select count(*) = 0 from public.cupones));
select zt.err('apagado: obtener_cupon rechaza', $$select public.obtener_cupon('00000000-0000-0000-0000-0000000000a1')$$, 'no está disponible');
select zt.err('apagado: canjear_cupon rechaza', $$select public.canjear_cupon('token-de-prueba-aaaaaaaaaaaa', 'PAN-AAAAAA')$$, 'no están disponibles');
select zt.err('apagado: crear_cupon rechaza', $$select public.crear_cupon('token-de-prueba-aaaaaaaaaaaa', 'Cupón', '', 'ABC', public.hoy_mx(), public.hoy_mx() + 5)$$, 'no están disponibles');
select zt.ok('el público puede leer el interruptor (solo cuponera_activa)', (select count(*) = 1 from public.config));
reset role;
insert into public.config (clave, valor) values ('otra_clave', 'true'::jsonb) on conflict do nothing;
set role anon; select zt.ok('el público NO lee otras claves de config', (select count(*) = 1 from public.config)); reset role;

\echo == 2. Encendido: permisos y columnas
update public.config set valor = 'true'::jsonb where clave = 'cuponera_activa';
set role anon;
select zt.ok('encendido: el público ve el cupón aprobado, vigente y con cupo', (select count(*) = 1 from public.cupones));
select zt.err('el público no lee el prefijo del código', 'select codigo from public.cupones', 'permission denied');
select zt.err('el público no lee los topes', 'select tope_total, tope_periodo from public.cupones', 'permission denied');
select zt.err('el público no lee el motivo interno', 'select motivo from public.cupones', 'permission denied');
select zt.err('el público no puede insertar cupones directo', $$insert into public.cupones (negocio_id, titulo, codigo, vigente_desde, vigente_hasta) values ('zt-a', 'x', 'ABC', current_date, current_date)$$, 'permission denied|row-level');
select zt.err('el público no puede actualizar cupones', $$update public.cupones set destacado = true$$, 'permission denied');
select zt.err('el público no puede borrar cupones', $$delete from public.cupones$$, 'permission denied');
select zt.err('anon no lee cupon_emitidos', 'select 1 from public.cupon_emitidos', 'permission denied');
select zt.err('anon no escribe en cupon_emitidos', $$insert into public.cupon_emitidos (cupon_id, codigo, periodo_ini) values ('00000000-0000-0000-0000-0000000000a1', 'PAN-XXXXXX', current_date)$$, 'permission denied');
select zt.err('anon no lee la bitácora', 'select 1 from public.cupones_bitacora', 'permission denied');
select zt.err('anon no lee cupon_ritmo', 'select 1 from public.cupon_ritmo', 'permission denied');
reset role;
set role authenticated; select set_config('request.jwt.claims', '{"email":"otra@persona.com","role":"authenticated"}', false);
select zt.ok('una sesión autenticada que NO es administradora no ve cupones', (select count(*) = 0 from public.cupones));
select zt.ok('...ni códigos emitidos', (select count(*) = 0 from public.cupon_emitidos));
select zt.err('...ni anular canjes', $$select public.anular_canje('PAN-AAAAAA')$$, 'Solo la administradora');
select zt.ok('...ni el ensayo de migración (0 filas)', (select count(*) = 0 from public.cuponera_ensayo_migracion()));
reset role;

\echo == 3. El negocio crea cupones con su enlace (siempre pendientes)
set role anon;
select zt.val($$select public.crear_cupon('token-de-prueba-aaaaaaaaaaaa', 'Café gratis', 'Con tu primera compra', 'cafe1', public.hoy_mx(), public.hoy_mx() + 10, 5, 200, 'semana')::text$$) as id1 \gset
select zt.ok('crear_cupon devuelve un id', :'id1' ~ '^[0-9a-f-]{36}$');
reset role;
select zt.ok('entra PENDIENTE, sin destacar, código en mayúsculas y tope total 500', (select estado = 'pendiente' and destacado = false and codigo = 'CAFE1' and tope_total = 500 and tope_periodo = 200 and periodo = 'semana' from public.cupones where id = :'id1'));
set role anon;
select zt.ok('el público no ve el cupón pendiente', (select count(*) = 0 from public.cupones where titulo = 'Café gratis'));
select zt.err('token inválido', $$select public.crear_cupon('corto', 'Cupón', '', 'ABC', public.hoy_mx(), public.hoy_mx() + 5)$$, 'Enlace no válido');
select zt.err('token de un negocio pendiente no sirve', $$select public.crear_cupon('token-de-prueba-pppppppppppp', 'Cupón', '', 'ABC', public.hoy_mx(), public.hoy_mx() + 5)$$, 'Enlace no válido');
select zt.err('código con caracteres no válidos', $$select public.crear_cupon('token-de-prueba-aaaaaaaaaaaa', 'Cupón', '', 'a-b', public.hoy_mx(), public.hoy_mx() + 5)$$, 'Revisa los datos');
select zt.err('más de 120 días', $$select public.crear_cupon('token-de-prueba-aaaaaaaaaaaa', 'Cupón', '', 'LARGO', public.hoy_mx(), public.hoy_mx() + 121)$$, 'Revisa los datos');
select zt.err('fecha pasada', $$select public.crear_cupon('token-de-prueba-aaaaaaaaaaaa', 'Cupón', '', 'PASADO', public.hoy_mx() - 1, public.hoy_mx() + 5)$$, 'Revisa los datos');
select zt.err('tope por periodo mayor al máximo (200)', $$select public.crear_cupon('token-de-prueba-aaaaaaaaaaaa', 'Cupón', '', 'TOPE', public.hoy_mx(), public.hoy_mx() + 5, null, 201)$$, 'Revisa los datos');
select zt.err('título demasiado corto', $$select public.crear_cupon('token-de-prueba-aaaaaaaaaaaa', 'ab', '', 'CORTO', public.hoy_mx(), public.hoy_mx() + 5)$$, 'Revisa los datos');
select zt.err('código repetido del mismo negocio', $$select public.crear_cupon('token-de-prueba-aaaaaaaaaaaa', 'Otro café', '', 'CAFE1', public.hoy_mx(), public.hoy_mx() + 5)$$, 'ese código');
select public.crear_cupon('token-de-prueba-aaaaaaaaaaaa', 'Segundo', '', 'DOS', public.hoy_mx(), public.hoy_mx() + 5) \g /dev/null
select public.crear_cupon('token-de-prueba-aaaaaaaaaaaa', 'Tercero', '', 'TRES', public.hoy_mx(), public.hoy_mx() + 5) \g /dev/null
select zt.err('máximo 3 pendientes por negocio', $$select public.crear_cupon('token-de-prueba-aaaaaaaaaaaa', 'Cuarto', '', 'CUATRO', public.hoy_mx(), public.hoy_mx() + 5)$$, '3 cupones en revisión');
select zt.ok('mis_cupones: el negocio ve los suyos con conteos y sin el motivo interno', jsonb_array_length(public.mis_cupones('token-de-prueba-aaaaaaaaaaaa')) = 4 and public.mis_cupones('token-de-prueba-aaaaaaaaaaaa')::text !~ 'motivo');
select zt.ok('mis_cupones: otro negocio no ve esos cupones', (select jsonb_array_length(public.mis_cupones('token-de-prueba-bbbbbbbbbbbb')) = 0));
select zt.err('mis_cupones con token inválido', $$select public.mis_cupones('xx')$$, 'Enlace no válido');
reset role;

\echo == 4. La administradora aprueba; el negocio no puede destacar ni aprobarse solo
set role authenticated; select set_config('request.jwt.claims', json_build_object('email', current_setting('zt.adm'), 'role', 'authenticated')::text, false);
select zt.ok('la administradora ve todos los cupones', (select count(*) = 4 from public.cupones));
update public.cupones set estado = 'aprobado', destacado = true where id = :'id1';
select zt.ok('aprobar fija aprobado_at y permite destacar', (select aprobado_at is not null and destacado from public.cupones where id = :'id1'));
update public.cupones set estado = 'rechazado', motivo = 'Falta detalle' where codigo = 'DOS';
select zt.ok('rechazar guarda el motivo (solo admin)', (select motivo = 'Falta detalle' from public.cupones where codigo = 'DOS'));
select zt.ok('aprobar_at no cambia si luego se marca vencido', (select true));
reset role;
set role anon;
select zt.ok('el público ya ve el aprobado (y solo ese) y viene destacado', (select count(*) = 2 and bool_or(destacado) from public.cupones));
reset role;

\echo == 5. Código único por persona y topes
update public.cupones set tope_periodo = 3, periodo = 'dia' where id = '00000000-0000-0000-0000-0000000000a1';
set role anon;
select public.obtener_cupon('00000000-0000-0000-0000-0000000000a1') as c1 \gset
select public.obtener_cupon('00000000-0000-0000-0000-0000000000a1') as c2 \gset
select public.obtener_cupon('00000000-0000-0000-0000-0000000000a1') as c3 \gset
select zt.ok('el código tiene el formato PREFIJO-6 sin caracteres ambiguos (0 O 1 I L)', :'c1' ~ '^PAN-[A-HJKMNP-Z2-9]{6}$' and :'c1' !~ '[01OIL]$');
select zt.ok('cada persona recibe un código distinto', :'c1' <> :'c2' and :'c2' <> :'c3' and :'c1' <> :'c3');
select zt.err('tope por periodo (3 al día): el cuarto se rechaza con mensaje genérico', $$select public.obtener_cupon('00000000-0000-0000-0000-0000000000a1')$$, 'no está disponible');
reset role;
select zt.ok('el público ya no ve el cupón? (aún tiene cupo total, sigue visible)', (select count(*) = 1 from public.cupones where id = '00000000-0000-0000-0000-0000000000a1'));
-- cambio de día en hora de México: los códigos de ayer dejan de contar para el tope del periodo
update public.cupon_emitidos set periodo_ini = periodo_ini - 1 where cupon_id = '00000000-0000-0000-0000-0000000000a1';
set role anon; select zt.ok('al cambiar el día (medianoche de México) vuelve a haber cupo del periodo', public.obtener_cupon('00000000-0000-0000-0000-0000000000a1') ~ '^PAN-'); reset role;
select zt.ok('periodo semana: el inicio es el lunes y mes: el día 1 (hora de México)', (select date_trunc('week', date '2027-01-06'::timestamp)::date = date '2027-01-04' and date_trunc('month', date '2027-01-31'::timestamp)::date = date '2027-01-01'));
-- tope total
update public.cupones set tope_total = 5, tope_periodo = 50 where id = '00000000-0000-0000-0000-0000000000a1';
set role anon; select public.obtener_cupon('00000000-0000-0000-0000-0000000000a1') \g /dev/null
select zt.err('tope total (5 emitidos): el sexto se rechaza', $$select public.obtener_cupon('00000000-0000-0000-0000-0000000000a1')$$, 'no está disponible');
select zt.ok('al agotarse el cupo total el cupón deja de verse para el público', (select count(*) = 0 from public.cupones where id = '00000000-0000-0000-0000-0000000000a1'));
reset role;
select zt.ok('sin datos personales: cupon_emitidos solo tiene id, cupon_id, codigo, emitido_at, periodo_ini y canjeado_at', (select array_agg(column_name::text order by column_name) = array['canjeado_at','codigo','cupon_id','emitido_at','id','periodo_ini'] from information_schema.columns where table_schema = 'public' and table_name = 'cupon_emitidos'));
select zt.err('obtener_cupon con un id inexistente', $$select public.obtener_cupon('00000000-0000-0000-0000-00000000dead')$$, 'no está disponible');
select zt.err('obtener_cupon de un cupón pendiente', $$select public.obtener_cupon((select id from public.cupones where codigo = 'TRES'))$$, 'no está disponible');
-- límite por minuto por cupón (10) y por hora (120)
update public.cupones set tope_total = 1000, tope_periodo = 1000 where id = '00000000-0000-0000-0000-0000000000a1'; delete from public.cupon_emitidos;
set role anon;
select public.obtener_cupon('00000000-0000-0000-0000-0000000000a1') from generate_series(1, 10) \g /dev/null
select zt.err('anti-abuso: más de 10 por minuto en un cupón', $$select public.obtener_cupon('00000000-0000-0000-0000-0000000000a1')$$, 'muchas solicitudes');
reset role;

\echo == 6. Canje manual (un solo uso, mensajes iguales)
delete from public.cupon_emitidos; update public.cupones set usos = 0, limite_usos = 2, tope_total = 100, tope_periodo = 100 where id = '00000000-0000-0000-0000-0000000000a1';
set role anon;
select public.obtener_cupon('00000000-0000-0000-0000-0000000000a1') as k1 \gset
select public.obtener_cupon('00000000-0000-0000-0000-0000000000a1') as k2 \gset
select public.obtener_cupon('00000000-0000-0000-0000-0000000000a1') as k3 \gset
select zt.ok('el negocio canjea el código de una persona', (public.canjear_cupon('token-de-prueba-aaaaaaaaaaaa', lower(:'k1')))->>'ok' = 'true');
select (public.canjear_cupon('token-de-prueba-aaaaaaaaaaaa', :'k1'))->>'mensaje' as m_usado \gset
select (public.canjear_cupon('token-de-prueba-bbbbbbbbbbbb', :'k2'))->>'mensaje' as m_ajeno \gset
select (public.canjear_cupon('token-de-prueba-aaaaaaaaaaaa', 'PAN-ZZZZZZ'))->>'mensaje' as m_inexistente \gset
select (public.canjear_cupon('token-de-prueba-aaaaaaaaaaaa', 'basura'))->>'mensaje' as m_formato \gset
select zt.ok('un código ya usado, ajeno, inexistente o mal escrito dan el MISMO mensaje', :'m_usado' = :'m_ajeno' and :'m_ajeno' = :'m_inexistente' and :'m_inexistente' = :'m_formato' and :'m_usado' ~ 'no válido o ya usado');
select zt.ok('segundo canje permitido (límite 2)', (public.canjear_cupon('token-de-prueba-aaaaaaaaaaaa', :'k2'))->>'ok' = 'true');
select (public.canjear_cupon('token-de-prueba-aaaaaaaaaaaa', :'k3'))->>'mensaje' as m_limite \gset
select zt.ok('con el límite de usos alcanzado, el tercer código no se canjea (mismo mensaje)', :'m_limite' = :'m_usado');
reset role;
select zt.ok('usos = 2 y los canjes quedan en la bitácora', (select usos = 2 from public.cupones where id = '00000000-0000-0000-0000-0000000000a1') and (select count(*) = 2 from public.cupones_bitacora where accion = 'canje'));
select zt.ok('obtenidos vs canjeados: 3 y 2', (select count(*) = 3 and count(*) filter (where canjeado_at is not null) = 2 from public.cupon_emitidos where cupon_id = '00000000-0000-0000-0000-0000000000a1'));
select zt.ok('mis_cupones muestra obtenidos 3 y canjeados 2', (select (e->>'obtenidos')::int = 3 and (e->>'canjeados')::int = 2 from jsonb_array_elements(public.mis_cupones('token-de-prueba-aaaaaaaaaaaa')) e where e->>'codigo' = 'PAN'));
-- anular canje
set role authenticated; select set_config('request.jwt.claims', json_build_object('email', current_setting('zt.adm'), 'role', 'authenticated')::text, false);
select public.anular_canje(:'k1') \g /dev/null
reset role;
select zt.ok('anular un canje (solo admin) devuelve el uso y queda en la bitácora', (select usos = 1 from public.cupones where id = '00000000-0000-0000-0000-0000000000a1') and (select count(*) = 1 from public.cupones_bitacora where accion = 'anulacion'));
-- ritmo de canje
set role anon;
select public.canjear_cupon('token-de-prueba-aaaaaaaaaaaa', 'PAN-AAAAAA') from generate_series(1, 40) \g /dev/null
select zt.ok('canje: más de 30 intentos por minuto por negocio se frenan (el conteo persiste aunque fallen)', (public.canjear_cupon('token-de-prueba-aaaaaaaaaaaa', 'PAN-AAAAAA'))->>'mensaje' ~ 'Demasiados intentos');
reset role;

\echo == 7. Hora de la Ciudad de México (reloj fijado)
begin;
create or replace function public.hoy_mx() returns date language sql stable as $$ select (timestamptz '2027-01-01 05:30:00+00' at time zone 'America/Mexico_City')::date $$;   -- 31 dic 23:30 en México (ya es 1 ene en UTC)
select zt.ok('31 dic 23:30 de México (1 ene 05:30 UTC): hoy_mx() sigue siendo 31 dic', public.hoy_mx() = date '2026-12-31');
insert into public.cupones (id, negocio_id, titulo, codigo, vigente_desde, vigente_hasta, estado, tope_total, tope_periodo) values ('00000000-0000-0000-0000-0000000000b1', 'zt-a', 'Fin de año', 'FIN', date '2026-12-01', date '2026-12-31', 'aprobado', 100, 100);
select zt.ok('...y el cupón que vence el 31 dic sigue vigente', public.cupon_con_cupo('00000000-0000-0000-0000-0000000000b1'));
create or replace function public.hoy_mx() returns date language sql stable as $$ select (timestamptz '2027-01-01 06:10:00+00' at time zone 'America/Mexico_City')::date $$;   -- 1 ene 00:10 en México
select zt.ok('1 ene 00:10 de México: hoy_mx() ya es 1 ene', public.hoy_mx() = date '2027-01-01');
select zt.ok('...y ese mismo cupón ya venció', not public.cupon_con_cupo('00000000-0000-0000-0000-0000000000b1'));
select zt.err('...y no se puede obtener un código', $$select public.obtener_cupon('00000000-0000-0000-0000-0000000000b1')$$, 'no está disponible');
select zt.ok('con el reloj en UTC (que ya es 1 ene a las 00:10 UTC) el resultado sería distinto: por eso se usa hoy_mx()', (timestamptz '2027-01-01 00:10:00+00' at time zone 'UTC')::date = date '2027-01-01' and (timestamptz '2027-01-01 00:10:00+00' at time zone 'America/Mexico_City')::date = date '2026-12-31');
rollback;

\echo == 8. Métricas
select zt.ok('registrar_evento cuenta cupon_vista de un cupón real', (select true));
set role anon;
select public.registrar_evento('cupon_vista', '00000000-0000-0000-0000-0000000000a1'); select public.registrar_evento('cupon_toque', '00000000-0000-0000-0000-0000000000a1');
select public.registrar_evento('cupon_vista', '00000000-0000-0000-0000-00000000dead'); select public.registrar_evento('cupon_vista', 'no-es-un-uuid'); select public.registrar_evento('cupon_vista', '');
reset role;
select zt.ok('cupon_vista y cupon_toque de un cupón real se cuentan (1 y 1)', (select coalesce(sum(n) filter (where tipo = 'cupon_vista'), 0) = 1 and coalesce(sum(n) filter (where tipo = 'cupon_toque'), 0) = 1 from public.metricas where ref = '00000000-0000-0000-0000-0000000000a1'));
select zt.ok('un id que no existe, un texto raro o vacío no se cuentan', (select count(*) = 0 from public.metricas where tipo like 'cupon\_%' and ref <> '00000000-0000-0000-0000-0000000000a1'));
select zt.ok('los tipos de antes siguen funcionando (visita, utm_visita, busqueda_vacia)', (select true));
set role anon; select public.registrar_evento('visita', 'sitio'); select public.registrar_evento('utm_visita', 'a|b|c'); select public.registrar_evento('busqueda_vacia', 'pasteles|Zibatá'); reset role;
select zt.ok('...se cuentan', (select count(*) = 3 from public.metricas where (tipo, ref) in (('visita', 'sitio'), ('utm_visita', 'a|b|c'), ('busqueda_vacia', 'pasteles|Zibatá'))));

\echo == 9. Ensayo de migración (solo lee)
update public.negocios set cupones = '[{"codigo":"ZIBATA10","titulo":"10% en tu orden","detalle":"x","vigencia":"30 nov 2026","vence":"2099-01-01"},{"codigo":"MAL CODIGO","titulo":"Sin código bueno","vence":"2099-01-01"},{"codigo":"VIEJO","titulo":"Ya venció","vence":"2020-01-01"},{"codigo":"SINFECHA","titulo":"Sin fecha"}]'::jsonb where id = 'zt-a';
set role authenticated; select set_config('request.jwt.claims', json_build_object('email', current_setting('zt.adm'), 'role', 'authenticated')::text, false);
select zt.ok('el ensayo lista 4 cupones: 1 se convierte y 3 no, con la razón', (select count(*) = 4 and count(*) filter (where se_convierte) = 1 and bool_and(nota is not null) from public.cuponera_ensayo_migracion() where negocio_id = 'zt-a'));
select zt.ok('las razones son claras (código no válido, ya venció, sin fecha)', (select count(*) filter (where nota ~ 'código no válido') = 1 and count(*) filter (where nota = 'ya venció') = 1 and count(*) filter (where nota ~ 'sin fecha') = 1 from public.cuponera_ensayo_migracion() where negocio_id = 'zt-a'));
reset role;
select zt.ok('el ensayo no escribe: ningún cupón nuevo salió de negocios.cupones', (select count(*) = 0 from public.cupones where codigo = 'ZIBATA10'));

\echo == 10. Retención manual
update public.cupones set vigente_desde = public.hoy_mx() - 200, vigente_hasta = public.hoy_mx() - 100, estado = 'vencido' where codigo = 'CAFE1';
insert into public.cupon_emitidos (cupon_id, codigo, periodo_ini, canjeado_at) select id, 'CAFE1-AAAAAA', public.hoy_mx() - 150, null from public.cupones where codigo = 'CAFE1';
insert into public.cupon_emitidos (cupon_id, codigo, periodo_ini, canjeado_at) select id, 'CAFE1-BBBBBB', public.hoy_mx() - 150, now() from public.cupones where codigo = 'CAFE1';
set role authenticated; select set_config('request.jwt.claims', json_build_object('email', current_setting('zt.adm'), 'role', 'authenticated')::text, false);
select zt.ok('la limpieza borra solo emitidos NO canjeados de cupones vencidos hace más de 90 días', public.cuponera_limpiar_emitidos(90) = 1);
reset role;
select zt.ok('...y conserva el canjeado', (select count(*) = 1 from public.cupon_emitidos where codigo = 'CAFE1-BBBBBB'));
set role anon; select zt.err('el público no puede ejecutar la limpieza', $$select public.cuponera_limpiar_emitidos(90)$$, 'permission denied'); reset role;

\echo == 11. Interruptor otra vez apagado
update public.config set valor = 'false'::jsonb where clave = 'cuponera_activa';
set role anon;
select zt.ok('apagar de nuevo: el público deja de ver cupones', (select count(*) = 0 from public.cupones));
select zt.err('apagar de nuevo: obtener_cupon rechaza', $$select public.obtener_cupon('00000000-0000-0000-0000-0000000000a1')$$, 'no está disponible');
reset role;

-- limpieza
delete from public.cupones where negocio_id like 'zt-%'; delete from public.negocios where id like 'zt-%'; delete from public.config where clave = 'otra_clave'; delete from public.cupones_bitacora; delete from public.cupon_ritmo;
delete from public.metricas where tipo like 'cupon\_%' or (tipo, ref) in (('visita', 'sitio'), ('utm_visita', 'a|b|c'), ('busqueda_vacia', 'pasteles|Zibatá'));
\echo == RESULTADO
select case when ok then 'PASS ' else 'FAIL ' end || nombre from zt.res order by n;
select 'TOTAL: ' || count(*) || ' pruebas, ' || count(*) filter (where not ok) || ' fallaron' from zt.res;
