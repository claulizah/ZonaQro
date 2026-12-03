-- ZonaQro: ¿qué secciones de supabase.sql están REALMENTE aplicadas en esta base?  (solo lee; no cambia nada; se puede correr en producción)
-- Pégalo completo en Supabase > SQL Editor > Run. Devuelve una fila por sección con true/false y una última fila TODAS.
-- Cada fila mira objetos reales (tablas, columnas, restricciones, funciones, triggers, políticas y permisos), no lo que "se recuerda" haber corrido.
-- Es parte del checklist go/no-go y de cada despliegue (README, runbook). Si agregas una sección nueva a supabase.sql, agrega aquí su fila
-- (tests/sql.js lo exige). Un false en una sección que debía estar corrida = correrla (con ensayo) y volver a ejecutar esta consulta.
-- Nota: la 36 y las partes 29a, 29c y 29e pueden salir false mientras no las corras (ver el README).
with
  tab  as (select c.relname t, c.relrowsecurity rls from pg_class c join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public' where c.relkind in ('r', 'p')),
  col  as (select table_name::text t, column_name::text c from information_schema.columns where table_schema = 'public'),
  cons as (select r.relname t, c.conname n, pg_get_constraintdef(c.oid) d from pg_constraint c join pg_class r on r.oid = c.conrelid join pg_namespace n on n.oid = r.relnamespace and n.nspname = 'public'),
  fn   as (select p.proname n, pg_get_functiondef(p.oid) d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'),
  pol  as (select tablename t, policyname n, with_check w from pg_policies),
  trg  as (select r.relname t, g.tgname n from pg_trigger g join pg_class r on r.oid = g.tgrelid join pg_namespace n on n.oid = r.relnamespace and n.nspname = 'public' where not g.tgisinternal),
  acl  as (select c.relname t, g.rolname rol, a.privilege_type p from pg_class c join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
             cross join lateral aclexplode(c.relacl) a join pg_roles g on g.oid = a.grantee where c.relkind in ('r', 'p', 'v')),
  cacl as (select c.relname t, at.attname c, g.rolname rol from pg_attribute at join pg_class c on c.oid = at.attrelid join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
             cross join lateral aclexplode(at.attacl) a join pg_roles g on g.oid = a.grantee where a.privilege_type = 'SELECT'),
  lee  as (select t, c from col where exists (select 1 from acl where acl.t = col.t and acl.rol = 'anon' and acl.p = 'SELECT')
           union select t, c::text from cacl where rol = 'anon'),      -- columnas que el público (anon) puede leer
  r as (
    select 1 ord, '1' sec, 'es_admin()' que, exists (select 1 from fn where n = 'es_admin') ok
    union all select 2, '2', 'negocios con origen, verificado, horarios, fotos, tiene_web y sitio_web', (select count(*) from col where t = 'negocios' and c in ('origen', 'verificado', 'horarios', 'fotos', 'tiene_web', 'sitio_web')) = 6
    union all select 3, '3', 'tabla eventos', exists (select 1 from tab where t = 'eventos')
    union all select 4, '4', 'RLS y 6 políticas de negocios y eventos', (select count(*) from pol where (t, n) in (('negocios', 'publico lee negocios aprobados'), ('negocios', 'publico envia negocio'), ('negocios', 'admin negocios'), ('eventos', 'publico lee eventos aprobados'), ('eventos', 'publico envia evento'), ('eventos', 'admin eventos'))) = 6
                                       and (select count(*) from tab where t in ('negocios', 'eventos') and rls) = 2
    union all select 5, '5', 'registrar_clic()', exists (select 1 from fn where n = 'registrar_clic')
    union all select 6, '6', 'opiniones: tabla con RLS, políticas y reportar_resena()', exists (select 1 from tab where t = 'resenas' and rls) and exists (select 1 from fn where n = 'reportar_resena')
                                       and (select count(*) from pol where t = 'resenas') >= 3
    union all select 7, '7', 'privacidad: anon NO lee correo ni contacto; sí lee nombre', not exists (select 1 from lee where (t, c) in (('negocios', 'email'), ('resenas', 'contacto'))) and exists (select 1 from lee where (t, c) = ('negocios', 'nombre'))
    union all select 8, '8', 'bucket de fotos y política de subida', exists (select 1 from storage.buckets where id = 'fotos') and exists (select 1 from pol where t = 'objects' and n = 'publico sube fotos')
    union all select 9, '9', 'eventos.fuente', exists (select 1 from col where t = 'eventos' and c = 'fuente')
    union all select 10, '10', 'metricas con RLS, política de admin y registrar_evento()', exists (select 1 from tab where t = 'metricas' and rls) and exists (select 1 from pol where (t, n) = ('metricas', 'admin lee metricas')) and exists (select 1 from fn where n = 'registrar_evento')
    union all select 11, '11', 'lugares de referencia (negocios.referencia, legible)', exists (select 1 from lee where (t, c) = ('negocios', 'referencia'))
    union all select 12, '12', 'eventos en Ciudad de Querétaro y Tequisquiapan', exists (select 1 from cons where t = 'eventos' and n = 'eventos_zona_check' and d like '%Tequisquiapan%')
    union all select 13, '13', 'categoría Fiestas y eventos', exists (select 1 from cons where t = 'negocios' and n = 'negocios_categoria_check' and d like '%fiestas%')
    union all select 14, '14', 'métricas de formularios', exists (select 1 from cons where t = 'metricas' and n = 'metricas_tipo_check' and d like '%registro_vista%')
    union all select 15, '15', 'categoría Servicios profesionales', exists (select 1 from cons where t = 'negocios' and n = 'negocios_categoria_check' and d like '%profesional%')
    union all select 16, '16', 'seguimiento (ultimo_contacto, ultimo_reporte, notas, seguimiento) y anon no lo lee', (select count(*) from col where t = 'negocios' and c in ('ultimo_contacto', 'ultimo_reporte', 'notas', 'seguimiento')) = 4
                                       and not exists (select 1 from lee where t = 'negocios' and c in ('notas', 'seguimiento', 'ultimo_contacto', 'ultimo_reporte'))
    union all select 17, '17', 'categorías nuevas (tecnología a foto)', exists (select 1 from cons where t = 'negocios' and n = 'negocios_categoria_check' and d like '%tecnologia%' and d like '%foto%')
    union all select 18, '18', 'negocios.pedidos_ficha', exists (select 1 from col where t = 'negocios' and c = 'pedidos_ficha')
    union all select 19, '19', 'enlace personal: token_edicion (anon no lo lee), ediciones y sus 3 funciones', exists (select 1 from col where t = 'negocios' and c = 'token_edicion') and not exists (select 1 from lee where (t, c) = ('negocios', 'token_edicion'))
                                       and exists (select 1 from tab where t = 'ediciones' and rls) and (select count(*) from fn where n in ('ficha_por_token', 'editar_ficha', 'responder_resena')) = 3
    union all select 20, '20', 'aperturas y enlace_abierto', (select count(*) from col where t = 'negocios' and c in ('aperturas', 'enlace_abierto')) = 2 and exists (select 1 from fn where n = 'ficha_por_token' and d like '%aperturas%')
    union all select 21, '21', 'zonas La Pradera y La Vista', exists (select 1 from cons where t = 'negocios' and n = 'negocios_zonas_check' and d like '%La Pradera%' and d like '%La Vista%') and exists (select 1 from cons where t = 'eventos' and n = 'eventos_zona_check' and d like '%La Vista%')
    union all select 22, '22', 'métrica registro_error', exists (select 1 from cons where t = 'metricas' and n = 'metricas_tipo_check' and d like '%registro_error%')
    union all select 23, '23', 'eventos.fecha_fin, tipos nuevos y fecha_fin legible', exists (select 1 from col where t = 'eventos' and c = 'fecha_fin') and exists (select 1 from cons where t = 'eventos' and n = 'eventos_tipo_check' and d like '%comunidad%') and exists (select 1 from lee where (t, c) = ('eventos', 'fecha_fin'))
    union all select 24, '24', 'macrozonas (Centro Histórico, Candiles…)', exists (select 1 from cons where t = 'negocios' and n = 'negocios_zonas_check' and d like '%Centro Hist%' and d like '%Candiles%')
    union all select 25, '25', 'Cimatario y Todo Querétaro', exists (select 1 from cons where t = 'negocios' and n = 'negocios_zonas_check' and d like '%Cimatario%' and d like '%Todo Quer%')
    union all select 26, '26', 'campañas UTM (métricas utm_*)', exists (select 1 from cons where t = 'metricas' and n = 'metricas_tipo_check' and d like '%utm%') and exists (select 1 from fn where n = 'registrar_evento' and d like '%utm%')
    union all select 27, '27', 'respaldo_ids_27 existe y el público no la lee', exists (select 1 from tab where t = 'respaldo_ids_27') and not exists (select 1 from acl where t = 'respaldo_ids_27' and rol in ('anon', 'authenticated'))
    union all select 28, '28', 'estados de seguimiento (enlace_enviado)', exists (select 1 from cons where t = 'negocios' and n = 'negocios_seguimiento_check' and d like '%enlace_enviado%')
    union all select 29.1, '29a', 'límites de envío: 3 triggers, limitar_envios() y regla de id', (select count(*) from trg where n in ('limitar_envios_negocios', 'limitar_envios_eventos', 'limitar_envios_resenas')) = 3 and exists (select 1 from fn where n = 'limitar_envios') and exists (select 1 from cons where n = 'negocios_id_largo')
    union all select 29.2, '29b', 'métricas: tope de 300 y tipos envio_descartado / tope_envios', exists (select 1 from fn where n = 'registrar_evento' and d like '%>= 300%' and d like '%envio_descartado%' and d like '%tope_envios%')
    union all select 29.3, '29c', 'clics: tabla clics_ritmo y registrar_clic() con límite', exists (select 1 from tab where t = 'clics_ritmo') and exists (select 1 from fn where n = 'registrar_clic' and d like '%clics_ritmo%')
    union all select 29.4, '29d', 'anon sin UPDATE, DELETE ni TRUNCATE', not exists (select 1 from acl where rol = 'anon' and p in ('UPDATE', 'DELETE', 'TRUNCATE'))
    union all select 29.5, '29e', 'fotos: política con ruta y 2 funciones de cuenta', exists (select 1 from pol where t = 'objects' and n = 'publico sube fotos' and w like '%jpg%') and (select count(*) from fn where n in ('fotos_en_carpeta', 'fotos_ultima_hora')) = 2
    union all select 30, '30', 'búsquedas sin resultado (busqueda_vacia)', exists (select 1 from cons where t = 'metricas' and n = 'metricas_tipo_check' and d like '%busqueda_vacia%') and exists (select 1 from fn where n = 'registrar_evento' and d like '%busqueda_vacia%')
    union all select 31, '31', 'negocios.interes, su regla y anon no lo lee', exists (select 1 from col where t = 'negocios' and c = 'interes') and exists (select 1 from cons where n = 'negocios_interes_check') and not exists (select 1 from lee where (t, c) = ('negocios', 'interes'))
    union all select 32, '32', 'gastos_campana: RLS, política de admin y anon sin acceso', exists (select 1 from tab where t = 'gastos_campana' and rls) and exists (select 1 from pol where (t, n) = ('gastos_campana', 'admin gastos')) and not exists (select 1 from acl where t = 'gastos_campana' and rol = 'anon')
    union all select 33, '33', 'prospectos: RLS, política de admin y anon sin acceso', exists (select 1 from tab where t = 'prospectos' and rls) and exists (select 1 from pol where (t, n) = ('prospectos', 'admin prospectos')) and not exists (select 1 from acl where t = 'prospectos' and rol = 'anon')
    union all select 34, '34', 'reclamos: RLS, 2 políticas, trigger de límite y anon sin lectura', exists (select 1 from tab where t = 'reclamos' and rls) and (select count(*) from pol where (t, n) in (('reclamos', 'publico reclama ficha'), ('reclamos', 'admin reclamos'))) = 2
                                       and exists (select 1 from trg where (t, n) = ('reclamos', 'limitar_reclamos_t')) and not exists (select 1 from acl where t = 'reclamos' and rol = 'anon' and p = 'SELECT')
    union all select 35, '35', 'correos: RLS, política de admin, registrar_correo() y anon sin acceso', exists (select 1 from tab where t = 'correos' and rls) and exists (select 1 from pol where (t, n) = ('correos', 'admin correos')) and exists (select 1 from fn where n = 'registrar_correo') and not exists (select 1 from acl where t = 'correos' and rol = 'anon')
    union all select 36, '36', 'sin TRUNCATE, REFERENCES ni TRIGGER para anon y authenticated, y respaldo_grants_36', exists (select 1 from tab where t = 'respaldo_grants_36')
                                       and not exists (select 1 from acl where rol in ('anon', 'authenticated') and t <> 'respaldo_grants_36' and p in ('TRUNCATE', 'REFERENCES', 'TRIGGER'))
    union all select 37, '37', 'cuponera: config con interruptor, cupones/emitidos/bitácora con RLS, funciones y anon sin acceso a emitidos', exists (select 1 from tab where t = 'config' and rls) and exists (select 1 from tab where t = 'cupones' and rls) and exists (select 1 from tab where t = 'cupon_emitidos' and rls)
                                       and exists (select 1 from tab where t = 'cupones_bitacora' and rls) and exists (select 1 from tab where t = 'cupon_ritmo' and rls)
                                       and (select count(*) from fn where n in ('hoy_mx', 'cuponera_activa', 'cupon_con_cupo', 'crear_cupon', 'obtener_cupon', 'canjear_cupon', 'anular_canje', 'mis_cupones', 'cuponera_ensayo_migracion', 'cuponera_limpiar_emitidos')) >= 10
                                       and not exists (select 1 from acl where rol = 'anon' and t in ('cupon_emitidos', 'cupones_bitacora', 'cupon_ritmo'))
                                       and not exists (select 1 from acl where rol in ('anon', 'authenticated') and t in ('cupones', 'config', 'cupon_emitidos', 'cupones_bitacora', 'cupon_ritmo') and p in ('TRUNCATE', 'REFERENCES', 'TRIGGER', 'INSERT', 'UPDATE', 'DELETE') and rol = 'anon')
  )
select sec as seccion, que as comprobacion, ok as aplicada from (
  select ord, sec, que, ok from r
  union all select 999, 'TODAS', 'todas las secciones anteriores', coalesce(bool_and(ok), false) from r
) x order by ord;
