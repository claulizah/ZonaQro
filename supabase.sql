-- ZonaQro: base de datos en Supabase
-- Pégalo completo en Supabase > SQL Editor > New query > Run. Se puede correr más de una vez.

-- 1) Quién es administradora (cambia el correo si usas otro)
create or replace function public.es_admin()
returns boolean
language sql stable
as $$ select coalesce(auth.jwt() ->> 'email', '') = 'claudia.achd@gmail.com' $$;

-- 2) Negocios
create table if not exists public.negocios (
  id            text primary key,
  nombre        text not null check (char_length(nombre) between 2 and 80),
  categoria     text not null check (categoria in ('gastronomia','hogar','salud','belleza','mascotas','educacion','autos','tienda')),
  tipo          text not null check (tipo in ('local','domicilio','emprendimiento')),
  zonas         text[] not null check (cardinality(zonas) between 1 and 4 and zonas <@ array['Zibatá','Zakia','Juriquilla','El Refugio']),
  descripcion   text not null default '' check (char_length(descripcion) <= 300),
  whatsapp      text not null check (whatsapp ~ '^[0-9]{10}$'),
  direccion     text not null default '' check (char_length(direccion) <= 160),
  horario       text not null default '' check (char_length(horario) <= 160),
  entrega       text not null default '' check (char_length(entrega) <= 200),
  redes         text not null default '' check (char_length(redes) <= 80),
  envio         text not null default '' check (char_length(envio) <= 60),
  promocionado  boolean not null default false,
  clics         integer not null default 0,
  cupones       jsonb not null default '[]'::jsonb,
  catalogo      jsonb not null default '[]'::jsonb,
  estado        text not null default 'pendiente' check (estado in ('pendiente','aprobado','rechazado','oculto')),
  alta          date,
  created_at    timestamptz not null default now()
);

-- 2b) Columnas nuevas de negocios: horarios, fotos, página web, correo y motivo de rechazo
alter table public.negocios add column if not exists horarios jsonb not null default '{}'::jsonb check (jsonb_typeof(horarios) = 'object');
alter table public.negocios add column if not exists fotos jsonb not null default '[]'::jsonb check (jsonb_typeof(fotos) = 'array' and jsonb_array_length(fotos) <= 3);
alter table public.negocios add column if not exists tiene_web text not null default '' check (tiene_web in ('', 'no', 'redes', 'si'));
alter table public.negocios add column if not exists sitio_web text not null default '' check (char_length(sitio_web) <= 160 and sitio_web ~* '^(https?://[^[:space:]]+)?$');
alter table public.negocios add column if not exists interes_mimx boolean not null default false;
alter table public.negocios add column if not exists email text not null default '' check (char_length(email) <= 120);
alter table public.negocios add column if not exists motivo_rechazo text not null default '' check (char_length(motivo_rechazo) <= 200);
alter table public.negocios add column if not exists origen text not null default 'registro' check (origen in ('registro', 'zonaqro'));
alter table public.negocios add column if not exists verificado boolean not null default false;

-- 3) Eventos
create table if not exists public.eventos (
  id            text primary key,
  titulo        text not null check (char_length(titulo) between 2 and 100),
  tipo          text not null check (tipo in ('concierto','bazar','feria','clase','comunidad')),
  zona          text not null check (zona in ('Zibatá','Zakia','Juriquilla','El Refugio')),
  lugar         text not null check (char_length(lugar) between 2 and 160),
  fecha         date not null,
  hora          text not null check (char_length(hora) <= 40),
  precio        text not null default 'Por confirmar' check (char_length(precio) <= 60),
  organizador   text not null default '' check (char_length(organizador) <= 80),
  whatsapp      text not null check (whatsapp ~ '^[0-9]{10}$'),
  descripcion   text not null default '' check (char_length(descripcion) <= 300),
  destacado     boolean not null default false,
  mimx          boolean not null default false,
  estado        text not null default 'pendiente' check (estado in ('pendiente','aprobado','rechazado','oculto')),
  created_at    timestamptz not null default now()
);

-- 4) Seguridad: el público solo lee lo aprobado y solo puede mandar solicitudes pendientes
alter table public.negocios enable row level security;
alter table public.eventos  enable row level security;

drop policy if exists "publico lee negocios aprobados" on public.negocios;
create policy "publico lee negocios aprobados" on public.negocios
  for select using (estado = 'aprobado');

drop policy if exists "publico envia negocio" on public.negocios;
create policy "publico envia negocio" on public.negocios
  for insert with check (estado = 'pendiente' and promocionado = false and clics = 0
                         and cupones = '[]'::jsonb and catalogo = '[]'::jsonb and motivo_rechazo = ''
                         and origen = 'registro' and verificado = false);

drop policy if exists "admin negocios" on public.negocios;
create policy "admin negocios" on public.negocios
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop policy if exists "publico lee eventos aprobados" on public.eventos;
create policy "publico lee eventos aprobados" on public.eventos
  for select using (estado = 'aprobado');

drop policy if exists "publico envia evento" on public.eventos;
create policy "publico envia evento" on public.eventos
  for insert with check (estado = 'pendiente' and destacado = false);

drop policy if exists "admin eventos" on public.eventos;
create policy "admin eventos" on public.eventos
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

-- 5) Contador de clics a WhatsApp (el público solo puede sumar 1 a negocios aprobados)
create or replace function public.registrar_clic(nid text)
returns void
language sql
security definer
set search_path = public
as $$ update public.negocios set clics = clics + 1 where id = nid and estado = 'aprobado' $$;

grant execute on function public.registrar_clic(text) to anon, authenticated;

-- 6) Opiniones de vecinos (se publican solo después de que las apruebas)
create table if not exists public.resenas (
  id          uuid primary key default gen_random_uuid(),
  negocio_id  text not null references public.negocios(id) on delete cascade,
  nombre      text not null check (char_length(nombre) between 2 and 40),
  estrellas   integer not null check (estrellas between 1 and 5),
  texto       text not null check (char_length(texto) between 10 and 300),
  contacto    text not null check (contacto ~ '^[0-9]{10}$'),
  respuesta   text not null default '' check (char_length(respuesta) <= 300),
  reportada   boolean not null default false,
  estado      text not null default 'pendiente' check (estado in ('pendiente','aprobado','rechazado','oculto')),
  created_at  timestamptz not null default now()
);
-- una sola opinión por número de WhatsApp y negocio
create unique index if not exists resenas_uno_por_numero on public.resenas (negocio_id, contacto);

alter table public.resenas enable row level security;

drop policy if exists "publico lee opiniones aprobadas" on public.resenas;
create policy "publico lee opiniones aprobadas" on public.resenas
  for select using (estado = 'aprobado');

drop policy if exists "publico envia opinion" on public.resenas;
create policy "publico envia opinion" on public.resenas
  for insert with check (estado = 'pendiente' and respuesta = '' and reportada = false
    and exists (select 1 from public.negocios n where n.id = negocio_id and n.estado = 'aprobado'));

drop policy if exists "admin opiniones" on public.resenas;
create policy "admin opiniones" on public.resenas
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

create or replace function public.reportar_resena(rid uuid)
returns void
language sql
security definer
set search_path = public
as $$ update public.resenas set reportada = true where id = rid and estado = 'aprobado' $$;
grant execute on function public.reportar_resena(uuid) to anon, authenticated;

-- 7) Privacidad: el público NO puede leer correo, WhatsApp de quien opina, interés en mimx, etc.
--    Solo estas columnas son públicas. Si agregas una columna pública nueva, agrégala aquí.
revoke select on public.negocios from anon;
grant select (id, nombre, categoria, tipo, zonas, descripcion, whatsapp, direccion, horario, horarios,
              entrega, redes, envio, promocionado, alta, clics, cupones, catalogo, fotos, sitio_web, origen, verificado, estado)
  on public.negocios to anon;
revoke select on public.resenas from anon;
grant select (id, negocio_id, nombre, estrellas, texto, respuesta, estado, created_at)
  on public.resenas to anon;

-- 8) Fotos de los negocios (bucket público, solo JPEG de hasta 600 KB)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', true, 600000, array['image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = 600000, allowed_mime_types = array['image/jpeg'];

drop policy if exists "publico sube fotos" on storage.objects;
create policy "publico sube fotos" on storage.objects
  for insert to anon, authenticated with check (bucket_id = 'fotos');

drop policy if exists "admin gestiona fotos" on storage.objects;
create policy "admin gestiona fotos" on storage.objects
  for all to authenticated using (bucket_id = 'fotos' and public.es_admin()) with check (bucket_id = 'fotos' and public.es_admin());

-- 9) Eventos: enlace a la fuente (para eventos sugeridos y aprobados desde el admin)
alter table public.eventos add column if not exists fuente text not null default ''
  check (char_length(fuente) <= 200 and fuente ~* '^(https?://[^[:space:]]+)?$');

-- 10) Métricas propias: conteos anónimos por día (sin IP ni datos personales)
create table if not exists public.metricas (
  dia  date not null default current_date,
  tipo text not null check (tipo in ('visita','vista','wa','web','cupon','evento_wa','evento_link','zona','cat','compartir')),
  ref  text not null default '' check (char_length(ref) <= 60),
  n    integer not null default 0,
  primary key (dia, tipo, ref)
);
alter table public.metricas enable row level security;
drop policy if exists "admin lee metricas" on public.metricas;
create policy "admin lee metricas" on public.metricas for select to authenticated using (public.es_admin());
create or replace function public.registrar_evento(p_tipo text, p_ref text default '')
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_tipo not in ('visita','vista','wa','web','cupon','evento_wa','evento_link','zona','cat','compartir') then return; end if;
  insert into public.metricas (dia, tipo, ref, n) values (current_date, p_tipo, left(coalesce(p_ref, ''), 60), 1)
  on conflict (dia, tipo, ref) do update set n = public.metricas.n + 1;
end $$;
revoke all on function public.registrar_evento(text, text) from public;
grant execute on function public.registrar_evento(text, text) to anon, authenticated;

-- 11) Lugares de referencia: fichas sin WhatsApp, solo para que el directorio se vea poblado al inicio
alter table public.negocios add column if not exists referencia boolean not null default false;
do $$ declare r record; begin
  for r in select conname from pg_constraint
           where conrelid = 'public.negocios'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%whatsapp%~%'
  loop execute format('alter table public.negocios drop constraint %I', r.conname); end loop;
end $$;
alter table public.negocios add constraint negocios_whatsapp_ok
  check (whatsapp ~ '^[0-9]{10}$' or (referencia and whatsapp = ''));
grant select (referencia) on public.negocios to anon;
drop policy if exists "publico envia negocio" on public.negocios;
create policy "publico envia negocio" on public.negocios
  for insert with check (estado = 'pendiente' and promocionado = false and clics = 0
                         and cupones = '[]'::jsonb and catalogo = '[]'::jsonb and motivo_rechazo = ''
                         and origen = 'registro' and verificado = false and referencia = false);

-- 12) Eventos también en la Ciudad de Querétaro y Tequisquiapan
do $$ declare r record; begin
  for r in select conname from pg_constraint
           where conrelid = 'public.eventos'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%zona%'
  loop execute format('alter table public.eventos drop constraint %I', r.conname); end loop;
end $$;
alter table public.eventos add constraint eventos_zona_check
  check (zona in ('Zibatá','Zakia','Juriquilla','El Refugio','Ciudad de Querétaro','Tequisquiapan'));

-- 13) Nueva categoría: Fiestas y eventos (mesas de dulces, mobiliario, DJ, fotografía)
do $$ declare r record; begin
  for r in select conname from pg_constraint
           where conrelid = 'public.negocios'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%gastronomia%'
  loop execute format('alter table public.negocios drop constraint %I', r.conname); end loop;
end $$;
alter table public.negocios add constraint negocios_categoria_check
  check (categoria in ('gastronomia','hogar','salud','belleza','mascotas','educacion','autos','tienda','fiestas'));

-- 14) Métricas de formularios: cuántos abren, empiezan y envían el registro de negocio y de evento
do $$ declare r record; begin
  for r in select conname from pg_constraint
           where conrelid = 'public.metricas'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%compartir%'
  loop execute format('alter table public.metricas drop constraint %I', r.conname); end loop;
end $$;
alter table public.metricas add constraint metricas_tipo_check
  check (tipo in ('visita','vista','wa','web','cupon','evento_wa','evento_link','zona','cat','compartir','registro_vista','registro_inicio','registro_envio','evento_vista','evento_inicio','evento_envio','otro_envio'));
create or replace function public.registrar_evento(p_tipo text, p_ref text default '')
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_tipo not in ('visita','vista','wa','web','cupon','evento_wa','evento_link','zona','cat','compartir','registro_vista','registro_inicio','registro_envio','evento_vista','evento_inicio','evento_envio','otro_envio') then return; end if;
  insert into public.metricas (dia, tipo, ref, n) values (current_date, p_tipo, left(coalesce(p_ref, ''), 60), 1)
  on conflict (dia, tipo, ref) do update set n = public.metricas.n + 1;
end $$;
revoke all on function public.registrar_evento(text, text) from public;
grant execute on function public.registrar_evento(text, text) to anon, authenticated;

-- 15) Nueva categoría: Servicios profesionales (marketing, diseño, contabilidad, consultoría)
do $$ declare r record; begin
  for r in select conname from pg_constraint
           where conrelid = 'public.negocios'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%gastronomia%'
  loop execute format('alter table public.negocios drop constraint %I', r.conname); end loop;
end $$;
alter table public.negocios add constraint negocios_categoria_check
  check (categoria in ('gastronomia','hogar','salud','belleza','mascotas','educacion','autos','tienda','fiestas','profesional'));

-- Reasignar a quien ya se registró en otra categoría (ajusta el nombre si hace falta):
-- update public.negocios set categoria = 'profesional' where nombre ilike '%caffeine%';


-- 16) Seguimiento de negocios (solo lo ve la administradora; el público no puede leer estas columnas)
alter table public.negocios add column if not exists ultimo_contacto date;
alter table public.negocios add column if not exists ultimo_reporte date;
alter table public.negocios add column if not exists notas text not null default '' check (char_length(notas) <= 500);


-- 17) Nuevas categorías: tecnología, deporte, transporte, cuidado, construcción y foto/video
do $$ declare r record; begin
  for r in select conname from pg_constraint
           where conrelid = 'public.negocios'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%gastronomia%'
  loop execute format('alter table public.negocios drop constraint %I', r.conname); end loop;
end $$;
alter table public.negocios add constraint negocios_categoria_check
  check (categoria in ('gastronomia','hogar','salud','belleza','mascotas','educacion','autos','tienda','fiestas','profesional',
                       'tecnologia','deporte','transporte','cuidado','construccion','foto'));


-- 18) Cuántas veces se le ha pedido a un negocio que complete su ficha (para el recordatorio, una sola vez)
alter table public.negocios add column if not exists pedidos_ficha smallint not null default 0;

-- 19) Enlace personal para que cada negocio edite su propia ficha (sin contraseña)
--     La llave vive en negocios.token_edicion. El público NO puede leer esa columna (no está en el grant de la sección 7).
alter table public.negocios add column if not exists token_edicion text unique
  default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''));

-- Historial de cambios hechos por los negocios (para revisarlos o revertirlos desde el admin)
create table if not exists public.ediciones (
  id          uuid primary key default gen_random_uuid(),
  negocio_id  text not null references public.negocios(id) on delete cascade,
  antes       jsonb not null default '{}'::jsonb,
  despues     jsonb not null default '{}'::jsonb,
  revisada    boolean not null default false,
  revertida   boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists ediciones_negocio_idx on public.ediciones (negocio_id, created_at desc);
alter table public.ediciones enable row level security;
drop policy if exists "admin ediciones" on public.ediciones;
create policy "admin ediciones" on public.ediciones for all to authenticated using (public.es_admin()) with check (public.es_admin());

-- Lo que ve el negocio al abrir su enlace
create or replace function public.ficha_por_token(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n public.negocios;
begin
  if p_token is null or char_length(p_token) < 20 then return null; end if;
  select * into n from public.negocios where token_edicion = p_token and estado <> 'rechazado';
  if not found then return null; end if;
  return jsonb_build_object(
    'id', n.id, 'nombre', n.nombre, 'tipo', n.tipo, 'categoria', n.categoria, 'estado', n.estado,
    'descripcion', n.descripcion, 'direccion', n.direccion, 'horario', n.horario, 'horarios', n.horarios,
    'redes', n.redes, 'entrega', n.entrega, 'sitio_web', n.sitio_web, 'fotos', n.fotos,
    'resenas', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'nombre', r.nombre, 'estrellas', r.estrellas,
                  'texto', r.texto, 'respuesta', r.respuesta, 'fecha', r.created_at) order by r.created_at desc), '[]'::jsonb)
                from public.resenas r where r.negocio_id = n.id and r.estado = 'aprobado'));
end $$;

-- Guardar cambios: solo estos campos, solo en la ficha dueña de la llave, con historial y límite por hora
create or replace function public.editar_ficha(p_token text, p_cambios jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n public.negocios; k text; antes jsonb := '{}'::jsonb;
        permitidas text[] := array['descripcion','direccion','horario','horarios','redes','entrega','sitio_web','fotos'];
begin
  if p_token is null or char_length(p_token) < 20 or p_cambios is null or jsonb_typeof(p_cambios) <> 'object' then raise exception 'Enlace no válido'; end if;
  select * into n from public.negocios where token_edicion = p_token and estado <> 'rechazado';
  if not found then raise exception 'Enlace no válido'; end if;
  if (select count(*) from public.ediciones where negocio_id = n.id and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Demasiados cambios seguidos, intenta en un rato'; end if;
  for k in select jsonb_object_keys(p_cambios) loop
    if not (k = any(permitidas)) then raise exception 'Campo no permitido: %', k; end if;
    antes := antes || jsonb_build_object(k, to_jsonb(n) -> k);
  end loop;
  if p_cambios ? 'fotos' then
    if jsonb_typeof(p_cambios->'fotos') <> 'array' or exists (select 1 from jsonb_array_elements(p_cambios->'fotos') e where jsonb_typeof(e) <> 'string' or (e #>> '{}') not like '%/storage/v1/object/public/fotos/%') then
      raise exception 'Fotos no válidas'; end if;
  end if;
  update public.negocios set
    descripcion = case when p_cambios ? 'descripcion' then left(btrim(p_cambios->>'descripcion'), 300) else descripcion end,
    direccion   = case when p_cambios ? 'direccion'   then left(btrim(p_cambios->>'direccion'), 160)   else direccion end,
    horario     = case when p_cambios ? 'horario'     then left(btrim(p_cambios->>'horario'), 160)     else horario end,
    horarios    = case when p_cambios ? 'horarios'    then p_cambios->'horarios'                       else horarios end,
    redes       = case when p_cambios ? 'redes'       then left(btrim(p_cambios->>'redes'), 80)        else redes end,
    entrega     = case when p_cambios ? 'entrega'     then left(btrim(p_cambios->>'entrega'), 200)     else entrega end,
    sitio_web   = case when p_cambios ? 'sitio_web'   then btrim(p_cambios->>'sitio_web')              else sitio_web end,
    fotos       = case when p_cambios ? 'fotos'       then p_cambios->'fotos'                          else fotos end
  where id = n.id;
  insert into public.ediciones (negocio_id, antes, despues) values (n.id, antes, p_cambios);
  return public.ficha_por_token(p_token);
end $$;

-- Responder una opinión publicada de su propio negocio
create or replace function public.responder_resena(p_token text, p_resena uuid, p_texto text)
returns boolean language plpgsql security definer set search_path = public as $$
declare n public.negocios; c integer;
begin
  select * into n from public.negocios where token_edicion = p_token and estado <> 'rechazado';
  if not found then raise exception 'Enlace no válido'; end if;
  update public.resenas set respuesta = left(btrim(coalesce(p_texto, '')), 300)
   where id = p_resena and negocio_id = n.id and estado = 'aprobado';
  get diagnostics c = row_count;
  return c = 1;
end $$;

revoke all on function public.ficha_por_token(text) from public;
revoke all on function public.editar_ficha(text, jsonb) from public;
revoke all on function public.responder_resena(text, uuid, text) from public;
grant execute on function public.ficha_por_token(text) to anon, authenticated;
grant execute on function public.editar_ficha(text, jsonb) to anon, authenticated;
grant execute on function public.responder_resena(text, uuid, text) to anon, authenticated;

-- ===== 20. Saber si el negocio abrió su enlace personal =====
alter table public.negocios add column if not exists aperturas integer not null default 0;
alter table public.negocios add column if not exists enlace_abierto timestamptz;

create or replace function public.ficha_por_token(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n public.negocios;
begin
  if p_token is null or char_length(p_token) < 20 then return null; end if;
  select * into n from public.negocios where token_edicion = p_token and estado <> 'rechazado';
  if not found then return null; end if;
  update public.negocios set aperturas = aperturas + 1, enlace_abierto = now() where id = n.id;
  return jsonb_build_object(
    'id', n.id, 'nombre', n.nombre, 'tipo', n.tipo, 'categoria', n.categoria, 'estado', n.estado,
    'descripcion', n.descripcion, 'direccion', n.direccion, 'horario', n.horario, 'horarios', n.horarios,
    'redes', n.redes, 'entrega', n.entrega, 'sitio_web', n.sitio_web, 'fotos', n.fotos,
    'resenas', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'nombre', r.nombre, 'estrellas', r.estrellas,
                  'texto', r.texto, 'respuesta', r.respuesta, 'fecha', r.created_at) order by r.created_at desc), '[]'::jsonb)
                from public.resenas r where r.negocio_id = n.id and r.estado = 'aprobado'));
end $$;
revoke all on function public.ficha_por_token(text) from public;
grant execute on function public.ficha_por_token(text) to anon, authenticated;

-- ===== 21. Nuevas zonas: La Pradera y La Vista =====
do $$ declare r record; begin
  for r in select conname from pg_constraint
           where conrelid = 'public.negocios'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%zonas%'
  loop execute format('alter table public.negocios drop constraint %I', r.conname); end loop;
  for r in select conname from pg_constraint
           where conrelid = 'public.eventos'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%zona%'
  loop execute format('alter table public.eventos drop constraint %I', r.conname); end loop;
end $$;
alter table public.negocios add constraint negocios_zonas_check
  check (cardinality(zonas) between 1 and 6 and zonas <@ array['Zibatá','Zakia','Juriquilla','El Refugio','La Pradera','La Vista']);
alter table public.eventos add constraint eventos_zona_check
  check (zona in ('Zibatá','Zakia','Juriquilla','El Refugio','La Pradera','La Vista','Ciudad de Querétaro','Tequisquiapan'));

-- ===== 22. Contar los registros que fallan al enviar =====
alter table public.metricas drop constraint if exists metricas_tipo_check;
alter table public.metricas add constraint metricas_tipo_check
  check (tipo in ('visita','vista','wa','web','cupon','evento_wa','evento_link','zona','cat','compartir','registro_vista','registro_inicio','registro_envio','registro_error','evento_vista','evento_inicio','evento_envio','otro_envio'));
create or replace function public.registrar_evento(p_tipo text, p_ref text default '')
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_tipo not in ('visita','vista','wa','web','cupon','evento_wa','evento_link','zona','cat','compartir','registro_vista','registro_inicio','registro_envio','registro_error','evento_vista','evento_inicio','evento_envio','otro_envio') then return; end if;
  insert into public.metricas (dia, tipo, ref, n) values (current_date, p_tipo, left(coalesce(p_ref, ''), 60), 1)
  on conflict (dia, tipo, ref) do update set n = public.metricas.n + 1;
end $$;
revoke all on function public.registrar_evento(text, text) from public;
grant execute on function public.registrar_evento(text, text) to anon, authenticated;

-- ===== 23. Agenda: fecha de fin para eventos de varios días y nuevos tipos =====
alter table public.eventos add column if not exists fecha_fin date;
grant select (fecha_fin) on public.eventos to anon, authenticated;
do $$ declare r record; begin
  for r in select conname from pg_constraint
           where conrelid = 'public.eventos'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%concierto%'
  loop execute format('alter table public.eventos drop constraint %I', r.conname); end loop;
end $$;
alter table public.eventos add constraint eventos_tipo_check
  check (tipo in ('concierto','teatro','familia','deporte','bazar','feria','clase','comunidad'));

-- ===== 24. Todo Querétaro: zonas nuevas para negocios (macrozonas Centro, Sur y Corregidora, Jurica y El Campanario) =====
do $$ declare r record; begin
  for r in select conname from pg_constraint
           where conrelid = 'public.negocios'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%zonas%'
  loop execute format('alter table public.negocios drop constraint %I', r.conname); end loop;
end $$;
alter table public.negocios add constraint negocios_zonas_check
  check (cardinality(zonas) between 1 and 6 and zonas <@ array[
    'Zibatá','Zakia','Juriquilla','El Refugio','La Pradera','La Vista',
    'Centro Histórico','Milenio III','Carretas',
    'Centro Sur','El Pueblito','Candiles',
    'Jurica','El Campanario',
    'Otra zona de Querétaro']);

-- ===== 25. Macrozonas: Jurica pasa a Norte; Cimatario; "Todo Querétaro" para servicios a domicilio o con entrega =====
do $$ declare r record; begin
  for r in select conname from pg_constraint
           where conrelid = 'public.negocios'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%zonas%'
  loop execute format('alter table public.negocios drop constraint %I', r.conname); end loop;
end $$;
alter table public.negocios add constraint negocios_zonas_check
  check (cardinality(zonas) between 1 and 6 and zonas <@ array[
    'Zibatá','Zakia','Juriquilla','Jurica','El Refugio','La Pradera','La Vista',
    'Centro Histórico','Cimatario','Milenio III','Carretas',
    'Centro Sur','El Pueblito','Candiles',
    'El Campanario','Otra zona de Querétaro','Todo Querétaro']);

-- ===== 26. Campañas (UTM): contar visitas, clics a WhatsApp y registros por fuente =====
-- No agrega columnas: usa la tabla metricas con 3 tipos nuevos (ref = fuente|medio|campaña).
alter table public.metricas drop constraint if exists metricas_tipo_check;
alter table public.metricas add constraint metricas_tipo_check
  check (tipo in ('visita','vista','wa','web','cupon','evento_wa','evento_link','zona','cat','compartir','registro_vista','registro_inicio','registro_envio','registro_error','evento_vista','evento_inicio','evento_envio','otro_envio','utm_visita','utm_wa','utm_registro'));
create or replace function public.registrar_evento(p_tipo text, p_ref text default '')
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_tipo not in ('visita','vista','wa','web','cupon','evento_wa','evento_link','zona','cat','compartir','registro_vista','registro_inicio','registro_envio','registro_error','evento_vista','evento_inicio','evento_envio','otro_envio','utm_visita','utm_wa','utm_registro') then return; end if;
  insert into public.metricas (dia, tipo, ref, n) values (current_date, p_tipo, left(coalesce(p_ref, ''), 60), 1)
  on conflict (dia, tipo, ref) do update set n = public.metricas.n + 1;
end $$;
revoke all on function public.registrar_evento(text, text) from public;
grant execute on function public.registrar_evento(text, text) to anon, authenticated;

-- ===== 27. Quitar correos de las ligas de los negocios (renombrar ids) =====
-- QUÉ HACE: a los negocios cuyo id contiene un correo (gmail, hotmail, outlook, yahoo, icloud o "@") les pone un id nuevo
--   neutro ("n-" + 10 caracteres). Reseñas, ediciones y métricas se mueven con ellos.
-- MODO ENSAYO: el script trae  ensayo constant boolean := true.  Así no guarda NADA: hace todo dentro de una sola
--   transacción, cuenta cuántas filas tocaría y termina con un aviso rojo "ENSAYO - no se guardó nada: ..." (ese error es lo
--   esperado: deshace todo). Para ejecutarlo de verdad, cambia  true  por  false  y córrelo otra vez.
-- RESPALDO: antes de cambiar nada guarda cada fila completa (negocio, reseñas, ediciones y métricas) en
--   public.respaldo_ids_27. Esa tabla queda cerrada al público (RLS sin políticas); solo la ves tú en el SQL Editor.
-- IDEMPOTENTE: si lo corres otra vez, no vuelve a tocar lo ya renombrado.
-- ORDEN: 28, merge del PR, y luego este (27). Córrelo ANTES de corregir los nombres a mano. No cambia nombres ni descripciones.
-- LIGAS VIEJAS: el sitio traduce los ids viejos a los nuevos (#n-<id viejo> sigue abriendo la ficha).
-- DESHACER: al final hay un bloque comentado.
do $$
declare
  ensayo constant boolean := true;   -- true = ensayo (no guarda nada) | false = ejecutar de verdad
  r record; nuevo text; k integer;
  n_neg integer := 0; n_res integer := 0; n_edi integer := 0; n_met integer := 0;
begin
  create table if not exists public.respaldo_ids_27 (
    id_anterior text primary key,
    id_nuevo    text not null,
    negocio     jsonb not null,
    resenas     jsonb not null default '[]'::jsonb,
    ediciones   jsonb not null default '[]'::jsonb,
    metricas    jsonb not null default '[]'::jsonb,
    creado      timestamptz not null default now()
  );
  alter table public.respaldo_ids_27 enable row level security;
  revoke all on public.respaldo_ids_27 from public, anon, authenticated;

  -- Las llaves foráneas hacia negocios(id) no seguían cambios de id: se recrean con "on update cascade".
  for r in select c.conrelid::regclass::text as tabla, c.conname from pg_constraint c
           where c.contype = 'f' and c.confrelid = 'public.negocios'::regclass and c.confupdtype <> 'c' loop
    execute format('alter table %s drop constraint %I', r.tabla, r.conname);
    execute format('alter table %s add constraint %I foreign key (negocio_id) references public.negocios(id) on update cascade on delete cascade', r.tabla, r.conname);
  end loop;

  for r in select id from public.negocios
           where id ~* '(^|-)(gmail|hotmail|outlook|yahoo|icloud)(-|$)' or id like '%@%' loop
    if exists (select 1 from public.respaldo_ids_27 where id_anterior = r.id) then continue; end if;
    nuevo := 'n-' || substr(md5(r.id), 1, 10);
    n_neg := n_neg + 1;
    select count(*) into k from public.resenas where negocio_id = r.id;   n_res := n_res + k;
    select count(*) into k from public.ediciones where negocio_id = r.id; n_edi := n_edi + k;
    insert into public.respaldo_ids_27 (id_anterior, id_nuevo, negocio, resenas, ediciones, metricas)
    select r.id, nuevo,
      (select to_jsonb(n) from public.negocios n where n.id = r.id),
      coalesce((select jsonb_agg(to_jsonb(x)) from public.resenas x where x.negocio_id = r.id), '[]'::jsonb),
      coalesce((select jsonb_agg(to_jsonb(x)) from public.ediciones x where x.negocio_id = r.id), '[]'::jsonb),
      coalesce((select jsonb_agg(to_jsonb(m)) from public.metricas m
                where (m.tipo in ('vista','wa','web','cupon') and m.ref = r.id) or (m.tipo = 'compartir' and m.ref like '%:' || r.id)), '[]'::jsonb);
    update public.negocios set id = nuevo where id = r.id;
    update public.metricas set ref = nuevo where tipo in ('vista','wa','web','cupon') and ref = r.id;
    get diagnostics k = row_count; n_met := n_met + k;
    update public.metricas set ref = split_part(ref, ':', 1) || ':' || nuevo where tipo = 'compartir' and ref like '%:' || r.id;
    get diagnostics k = row_count; n_met := n_met + k;
  end loop;

  if ensayo and n_neg > 0 then   -- sin nada que renombrar no hay error: así se puede volver a correr todo el archivo
    raise exception 'ENSAYO - no se guardó nada. Negocios que se renombrarían: %. Reseñas que se moverían con ellos: %. Ediciones: %. Filas de métricas: %. Para ejecutar de verdad, cambia "ensayo constant boolean := true" por false.', n_neg, n_res, n_edi, n_met;
  end if;
  raise notice 'Listo. Negocios renombrados: %, reseñas: %, ediciones: %, filas de métricas: %.', n_neg, n_res, n_edi, n_met;
end $$;

-- Para revisar el resultado (después de ejecutarlo de verdad):  select id_nuevo, creado from public.respaldo_ids_27;

-- DESHACER (quita los comentarios y córrelo; regresa los ids originales con sus reseñas, ediciones y métricas):
-- do $$ declare r record; begin
--   for r in select id_anterior, id_nuevo from public.respaldo_ids_27 loop
--     update public.negocios set id = r.id_anterior where id = r.id_nuevo;
--     update public.metricas set ref = r.id_anterior where tipo in ('vista','wa','web','cupon') and ref = r.id_nuevo;
--     update public.metricas set ref = split_part(ref, ':', 1) || ':' || r.id_anterior where tipo = 'compartir' and ref like '%:' || r.id_nuevo;
--   end loop;
-- end $$;
-- (la tabla respaldo_ids_27 se queda como constancia; bórrala solo cuando estés segura: drop table public.respaldo_ids_27;)

-- ===== 28. Estado de seguimiento de cada negocio (solo lo ve la administradora) =====
-- Estados: sin_contactar, contactado, respondio, ficha_completa, enlace_enviado.
-- La columna NO se agrega a la lista pública (sección 7): el público no puede leerla.
alter table public.negocios add column if not exists seguimiento text not null default 'sin_contactar';
alter table public.negocios drop constraint if exists negocios_seguimiento_check;
alter table public.negocios add constraint negocios_seguimiento_check
  check (seguimiento in ('sin_contactar','contactado','respondio','ficha_completa','enlace_enviado'));
-- A los negocios a los que ya les mandaste el enlace (tienen "último contacto") se les marca "enlace_enviado" una sola vez.
update public.negocios set seguimiento = 'enlace_enviado' where seguimiento = 'sin_contactar' and ultimo_contacto is not null;


-- ===== 29. Seguridad: límite de envíos, campos internos, métricas y clics, fotos, permisos =====
-- Cada parte (29a a 29e) es independiente e idempotente: puedes correr solo las que apruebes.
-- Nada de esto cambia lo que ve o hace una persona normal; solo frena abusos. Todo lo que hace la administradora queda igual.

-- 29a. Límite de envíos (sin captcha) y campos de uso interno.
--   Negocios y eventos: máximo 5 envíos por WhatsApp en 24 horas y 40 por hora en total. Opiniones: 60 por hora en total.
--   (El tope por hora en total puede frenar a personas reales si alguien satura: se vería "intenta en un rato".)
--   En negocios, los campos internos se ponen siempre en su valor inicial, mande lo que mande el formulario público
--   (seguimiento, notas, token_edicion, último contacto/reporte, pedidos, aperturas). La fecha de creación la pone el servidor.
create or replace function public.limitar_envios()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Solo aplica a visitantes y sesiones de la app (anon / authenticated). Lo que insertas desde el SQL Editor no se toca.
  if coalesce(current_setting('role', true), 'none') not in ('anon', 'authenticated') then return new; end if;
  if public.es_admin() then return new; end if;
  new.created_at := now();
  if tg_table_name = 'negocios' then
    new.token_edicion := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    new.seguimiento := 'sin_contactar'; new.notas := ''; new.ultimo_contacto := null; new.ultimo_reporte := null;
    new.pedidos_ficha := 0; new.aperturas := 0; new.enlace_abierto := null;
    if (select count(*) from public.negocios where whatsapp = new.whatsapp and created_at > now() - interval '1 day') >= 5 then
      raise exception 'Demasiados envíos con este WhatsApp. Escríbenos por WhatsApp y te ayudamos.'; end if;
    if (select count(*) from public.negocios where origen = 'registro' and created_at > now() - interval '1 hour') >= 40 then
      raise exception 'Hay muchos envíos en este momento. Intenta de nuevo en un rato.'; end if;
  elsif tg_table_name = 'eventos' then
    if (select count(*) from public.eventos where whatsapp = new.whatsapp and created_at > now() - interval '1 day') >= 5 then
      raise exception 'Demasiados envíos con este WhatsApp. Escríbenos por WhatsApp y te ayudamos.'; end if;
    if (select count(*) from public.eventos where created_at > now() - interval '1 hour') >= 40 then
      raise exception 'Hay muchos envíos en este momento. Intenta de nuevo en un rato.'; end if;
  elsif tg_table_name = 'resenas' then
    if (select count(*) from public.resenas where created_at > now() - interval '1 hour') >= 60 then
      raise exception 'Hay muchos envíos en este momento. Intenta de nuevo en un rato.'; end if;
  end if;
  return new;
end $$;
revoke all on function public.limitar_envios() from public, anon, authenticated;
drop trigger if exists limitar_envios_negocios on public.negocios;
create trigger limitar_envios_negocios before insert on public.negocios for each row execute function public.limitar_envios();
drop trigger if exists limitar_envios_eventos on public.eventos;
create trigger limitar_envios_eventos before insert on public.eventos for each row execute function public.limitar_envios();
drop trigger if exists limitar_envios_resenas on public.resenas;
create trigger limitar_envios_resenas before insert on public.resenas for each row execute function public.limitar_envios();
-- Los ids de negocio no pueden ser enormes (NOT VALID: no revisa los existentes, solo los nuevos).
alter table public.negocios drop constraint if exists negocios_id_largo;
alter table public.negocios add constraint negocios_id_largo check (char_length(id) between 2 and 80) not valid;

-- 29b. Métricas: solo se cuentan referencias que existen y con el formato esperado; y un tope de referencias nuevas por tipo y día.
--   Tipos nuevos: envio_descartado (campo escondido o envío demasiado rápido) y tope_envios (se activó el límite de la 29a), para verlos en el admin.
alter table public.metricas drop constraint if exists metricas_tipo_check;
alter table public.metricas add constraint metricas_tipo_check
  check (tipo in ('visita','vista','wa','web','cupon','evento_wa','evento_link','zona','cat','compartir','registro_vista','registro_inicio','registro_envio','registro_error','evento_vista','evento_inicio','evento_envio','otro_envio','utm_visita','utm_wa','utm_registro','envio_descartado','tope_envios'));
create or replace function public.registrar_evento(p_tipo text, p_ref text default '')
returns void language plpgsql security definer set search_path = public as $$
declare v_ref text := left(coalesce(p_ref, ''), 60);
begin
  if p_tipo not in ('visita','vista','wa','web','cupon','evento_wa','evento_link','zona','cat','compartir','registro_vista','registro_inicio','registro_envio','registro_error','evento_vista','evento_inicio','evento_envio','otro_envio','utm_visita','utm_wa','utm_registro','envio_descartado','tope_envios') then return; end if;
  if p_tipo = 'envio_descartado' and v_ref !~ '^(registro|evento):(trampa|rapido)$' then return; end if;
  if p_tipo = 'tope_envios' and v_ref !~ '^(negocios|eventos):(hora|whatsapp)$' then return; end if;
  if p_tipo in ('vista','wa','web','cupon') and not exists (select 1 from public.negocios where id = v_ref) then return; end if;
  if p_tipo in ('evento_wa','evento_link') and not exists (select 1 from public.eventos where id = v_ref) then return; end if;
  if p_tipo = 'compartir' and v_ref !~ '^[nep]:[A-Za-z0-9_-]{1,50}$' then return; end if;
  if p_tipo like 'utm\_%' and v_ref !~ '^[a-z0-9_-]{0,20}\|[a-z0-9_-]{0,12}\|[a-z0-9_-]{0,24}$' then return; end if;
  if not exists (select 1 from public.metricas m where m.dia = current_date and m.tipo = p_tipo and m.ref = v_ref)
     and (select count(*) from public.metricas m where m.dia = current_date and m.tipo = p_tipo) >= 300 then return; end if;
  insert into public.metricas (dia, tipo, ref, n) values (current_date, p_tipo, v_ref, 1)
  on conflict (dia, tipo, ref) do update set n = public.metricas.n + 1;
end $$;
revoke all on function public.registrar_evento(text, text) from public;
grant execute on function public.registrar_evento(text, text) to anon, authenticated;

-- 29c. Clics a WhatsApp: máximo 30 por minuto por negocio (una persona normal nunca llega a eso).
create table if not exists public.clics_ritmo (
  negocio_id text not null,
  minuto     timestamptz not null,
  n          integer not null default 0,
  primary key (negocio_id, minuto)
);
alter table public.clics_ritmo enable row level security;
revoke all on public.clics_ritmo from public, anon, authenticated;
create or replace function public.registrar_clic(nid text)
returns void language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  if not exists (select 1 from public.negocios where id = nid and estado = 'aprobado') then return; end if;
  insert into public.clics_ritmo (negocio_id, minuto, n) values (nid, date_trunc('minute', now()), 1)
  on conflict (negocio_id, minuto) do update set n = public.clics_ritmo.n + 1 returning n into v;
  if v > 30 then return; end if;
  update public.negocios set clics = clics + 1 where id = nid and estado = 'aprobado';
  if random() < 0.01 then delete from public.clics_ritmo where minuto < now() - interval '1 day'; end if;
end $$;
revoke all on function public.registrar_clic(text) from public;
grant execute on function public.registrar_clic(text) to anon, authenticated;

-- 29d. Permisos: el público no necesita actualizar ni borrar nada directamente (lo hacen las funciones). Defensa extra además de RLS.
revoke update, delete, truncate on all tables in schema public from anon;

-- 29e. Fotos: solo rutas con la forma <id>/<número>-<letras>.jpg (la que usa el sitio), máximo 12 por carpeta y 150 por hora en total.
--   La administradora sigue pudiendo subir y borrar lo que sea. Si algún día cambia la forma de las rutas, esta política hay que ajustarla.
create or replace function public.fotos_en_carpeta(carpeta text)
returns integer language sql security definer stable set search_path = public, storage as $$
  select count(*)::int from storage.objects where bucket_id = 'fotos' and split_part(name, '/', 1) = carpeta $$;
create or replace function public.fotos_ultima_hora()
returns integer language sql security definer stable set search_path = public, storage as $$
  select count(*)::int from storage.objects where bucket_id = 'fotos' and created_at > now() - interval '1 hour' $$;
revoke all on function public.fotos_en_carpeta(text), public.fotos_ultima_hora() from public;
grant execute on function public.fotos_en_carpeta(text), public.fotos_ultima_hora() to anon, authenticated;
drop policy if exists "publico sube fotos" on storage.objects;
create policy "publico sube fotos" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'fotos'
    and name ~ '^[A-Za-z0-9_-]{2,80}/[0-9]{1,2}-[a-z0-9]{1,8}\.jpg$'
    and public.fotos_en_carpeta(split_part(name, '/', 1)) < 12
    and public.fotos_ultima_hora() < 150);

-- Para comprobar que quedó (cada fila debe decir true):
--   select (select count(*) from pg_trigger where tgname like 'limitar_envios_%') = 3 as triggers_ok,
--          (select pg_get_functiondef('public.registrar_clic(text)'::regprocedure) like '%clics_ritmo%') as clics_ok,
--          (select count(*) from pg_policies where policyname = 'publico sube fotos' and with_check like '%jpg%') = 1 as fotos_ok;
-- Para quitar los límites de envío si estorban:  drop trigger limitar_envios_negocios on public.negocios;  (igual con _eventos y _resenas)

-- DESHACER 29 (quita los comentarios de lo que quieras revertir):
--   29a límites de envío:   drop trigger limitar_envios_negocios on public.negocios; drop trigger limitar_envios_eventos on public.eventos; drop trigger limitar_envios_resenas on public.resenas;
--   29d permisos:           grant update, delete on all tables in schema public to anon;   -- (RLS sigue protegiendo)
--   29e fotos (política original, sin restricciones de ruta):
--     drop policy if exists "publico sube fotos" on storage.objects;
--     create policy "publico sube fotos" on storage.objects for insert to anon, authenticated with check (bucket_id = 'fotos');
--   29c clics (versión original):
--     create or replace function public.registrar_clic(nid text) returns void language sql security definer set search_path = public
--       as $f$ update public.negocios set clics = clics + 1 where id = nid and estado = 'aprobado' $f$;
--   29b métricas: vuelve a correr la sección 26 de este archivo (deja registrar_evento y el filtro de tipos como antes; los tipos nuevos dejarán de contarse).

-- ===== 30. Búsquedas sin resultado (para saber qué buscan y no encuentran) =====
-- Tipo nuevo de métrica: busqueda_vacia, con referencia "texto|zona" (texto en minúsculas y sin acentos, máx. 30 letras).
-- La función rechaza lo que parezca teléfono (4 o más dígitos seguidos), correo o enlace, y respeta el tope de 300 referencias nuevas por día.
-- Si no la corres, el sitio sigue igual: la métrica simplemente se ignora. Se ve en Admin > Métricas.
alter table public.metricas drop constraint if exists metricas_tipo_check;
alter table public.metricas add constraint metricas_tipo_check
  check (tipo in ('visita','vista','wa','web','cupon','evento_wa','evento_link','zona','cat','compartir','registro_vista','registro_inicio','registro_envio','registro_error','evento_vista','evento_inicio','evento_envio','otro_envio','utm_visita','utm_wa','utm_registro','envio_descartado','tope_envios','busqueda_vacia'));
create or replace function public.registrar_evento(p_tipo text, p_ref text default '')
returns void language plpgsql security definer set search_path = public as $$
declare v_ref text := left(coalesce(p_ref, ''), 60);
begin
  if p_tipo not in ('visita','vista','wa','web','cupon','evento_wa','evento_link','zona','cat','compartir','registro_vista','registro_inicio','registro_envio','registro_error','evento_vista','evento_inicio','evento_envio','otro_envio','utm_visita','utm_wa','utm_registro','envio_descartado','tope_envios','busqueda_vacia') then return; end if;
  if p_tipo = 'envio_descartado' and v_ref !~ '^(registro|evento):(trampa|rapido)$' then return; end if;
  if p_tipo = 'tope_envios' and v_ref !~ '^(negocios|eventos):(hora|whatsapp)$' then return; end if;
  if p_tipo = 'busqueda_vacia' and (v_ref !~ '^[a-z0-9ñ ]{3,30}\|[A-Za-zÁÉÍÓÚÜáéíóúüñÑ: -]{1,28}$' or v_ref ~ '[0-9]{4,}' or v_ref ~* '(@|http|www)') then return; end if;
  if p_tipo in ('vista','wa','web','cupon') and not exists (select 1 from public.negocios where id = v_ref) then return; end if;
  if p_tipo in ('evento_wa','evento_link') and not exists (select 1 from public.eventos where id = v_ref) then return; end if;
  if p_tipo = 'compartir' and v_ref !~ '^[nep]:[A-Za-z0-9_-]{1,50}$' then return; end if;
  if p_tipo like 'utm\_%' and v_ref !~ '^[a-z0-9_-]{0,20}\|[a-z0-9_-]{0,12}\|[a-z0-9_-]{0,24}$' then return; end if;
  if not exists (select 1 from public.metricas m where m.dia = current_date and m.tipo = p_tipo and m.ref = v_ref)
     and (select count(*) from public.metricas m where m.dia = current_date and m.tipo = p_tipo) >= 300 then return; end if;
  insert into public.metricas (dia, tipo, ref, n) values (current_date, p_tipo, v_ref, 1)
  on conflict (dia, tipo, ref) do update set n = public.metricas.n + 1;
end $$;
revoke all on function public.registrar_evento(text, text) from public;
grant execute on function public.registrar_evento(text, text) to anon, authenticated;
-- Para revisar:  select tipo, ref, sum(n) from public.metricas where tipo = 'busqueda_vacia' group by 1, 2 order by 3 desc;
-- DESHACER: vuelve a correr la sección 29b (deja la función como antes; la métrica deja de contarse).

-- ===== 31. Interés declarado en el registro: "¿Qué te serviría más?" (solo lo ve la administradora) =====
-- Valores: sitio_web, whatsapp_business, nada (se puede marcar más de uno, salvo "nada" que va solo). Es opcional.
-- La columna NO está en la lista pública (sección 7): el público no puede leerla. El sitio sigue registrando aunque no hayas corrido esto
-- (si la columna no existe, reintenta sin ese campo).
alter table public.negocios add column if not exists interes text[] not null default '{}';
alter table public.negocios drop constraint if exists negocios_interes_check;
alter table public.negocios add constraint negocios_interes_check
  check (interes <@ array['sitio_web','whatsapp_business','nada']::text[] and cardinality(interes) <= 3);
-- DESHACER:  alter table public.negocios drop column interes;   (borra las respuestas)

-- ===== 32. Gasto de campañas (captura manual; solo la administradora) =====
-- Una fila por captura: campaña (el utm_campaign del enlace), fecha de inicio, fecha de fin y monto en pesos. Puede haber varias por campaña.
-- Los registros y clics para calcular el costo salen de las métricas del sitio (utm_registro, utm_wa), no de Meta.
-- El público no puede ver ni escribir nada aquí (RLS solo para la administradora).
create table if not exists public.gastos_campana (
  id         uuid primary key default gen_random_uuid(),
  campana    text not null check (campana ~ '^[a-z0-9_-]{1,24}$'),
  desde      date not null,
  hasta      date not null,
  monto      numeric(12,2) not null check (monto > 0 and monto <= 1000000),
  created_at timestamptz not null default now(),
  check (hasta >= desde and hasta - desde <= 366)
);
create index if not exists gastos_campana_idx on public.gastos_campana (campana, desde);
alter table public.gastos_campana enable row level security;
revoke all on public.gastos_campana from public, anon;
drop policy if exists "admin gastos" on public.gastos_campana;
create policy "admin gastos" on public.gastos_campana
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
-- DESHACER:  drop table public.gastos_campana;   (borra las capturas)

-- ===== 33. Reclutamiento: prospectos (negocios que todavía no se registran; solo la administradora) =====
-- Una fila por negocio que quieres invitar: nombre, WhatsApp (10 dígitos, único), zona, campaña (la "ola" del utm_campaign), estado
-- (nuevo, contactado, respondio, registrado, no_interesa), fecha del último contacto, cuántos mensajes se le han mandado y una nota.
-- Quien dice "no_interesa" se queda en la tabla para no volver a escribirle; el botón Borrar del admin lo quita (retención: por confirmar con revisión legal).
-- Son datos de terceros: el público no puede ver ni escribir nada aquí (RLS solo para la administradora).
-- Si no corres esta sección, la pestaña Reclutamiento del admin avisa que falta; el resto del sitio no cambia.
create table if not exists public.prospectos (
  id              uuid primary key default gen_random_uuid(),
  nombre          text not null check (char_length(nombre) between 2 and 80),
  whatsapp        text not null check (whatsapp ~ '^[0-9]{10}$'),
  zona            text not null check (char_length(zona) between 2 and 40),
  campana         text not null default '' check (campana ~ '^[a-z0-9_-]{0,24}$'),
  estado          text not null default 'nuevo' check (estado in ('nuevo','contactado','respondio','registrado','no_interesa')),
  ultimo_contacto date,
  intentos        smallint not null default 0 check (intentos between 0 and 5),
  nota            text not null default '' check (char_length(nota) <= 200),
  created_at      timestamptz not null default now()
);
create unique index if not exists prospectos_whatsapp_uq on public.prospectos (whatsapp);
create index if not exists prospectos_estado_idx on public.prospectos (estado, ultimo_contacto);
alter table public.prospectos enable row level security;
revoke all on public.prospectos from public, anon;
drop policy if exists "admin prospectos" on public.prospectos;
create policy "admin prospectos" on public.prospectos
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
-- DESHACER:  drop table public.prospectos;   (borra la lista, incluidos los que dijeron que no les interesa)

-- ===== 34. Reclamar ficha: dueños de negocios agregados por ZonaQro piden verificar la suya =====
-- El dueño deja su WhatsApp en la ficha pública; solo la administradora ve los reclamos. Ella confirma a mano por WhatsApp y, al aprobar,
-- el admin marca el negocio como verificado (columna que ya existe). Mientras tanto no cambia nada de la ficha.
-- Quién puede reclamar: visitantes, solo sobre negocios aprobados, agregados por ZonaQro, no de referencia y aún sin verificar.
-- Límites: un reclamo pendiente por negocio y WhatsApp; máximo 3 por WhatsApp al día y 20 por hora en total.
-- Si no corres esta sección, la ficha ofrece reclamar por WhatsApp y el admin avisa que falta; el resto del sitio no cambia.
create table if not exists public.reclamos (
  id          uuid primary key default gen_random_uuid(),
  negocio_id  text not null references public.negocios(id) on delete cascade on update cascade,
  whatsapp    text not null check (whatsapp ~ '^[0-9]{10}$'),
  nombre      text not null default '' check (char_length(nombre) <= 60),
  estado      text not null default 'pendiente' check (estado in ('pendiente','aprobado','rechazado')),
  nota        text not null default '' check (char_length(nota) <= 200),
  created_at  timestamptz not null default now(),
  resuelto_at timestamptz
);
create unique index if not exists reclamos_pendiente_uq on public.reclamos (negocio_id, whatsapp) where estado = 'pendiente';
create index if not exists reclamos_estado_idx on public.reclamos (estado, created_at desc);
alter table public.reclamos enable row level security;
revoke all on public.reclamos from public, anon;
grant insert (negocio_id, whatsapp, nombre) on public.reclamos to anon;
drop policy if exists "publico reclama ficha" on public.reclamos;
create policy "publico reclama ficha" on public.reclamos
  for insert to anon
  with check (estado = 'pendiente' and nota = '' and resuelto_at is null
    and exists (select 1 from public.negocios n where n.id = negocio_id and n.estado = 'aprobado' and n.origen = 'zonaqro' and n.verificado = false and n.referencia = false));
drop policy if exists "admin reclamos" on public.reclamos;
create policy "admin reclamos" on public.reclamos
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
create or replace function public.limitar_reclamos()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('role', true), 'none') not in ('anon', 'authenticated') then return new; end if;
  if public.es_admin() then return new; end if;
  new.created_at := now();
  if (select count(*) from public.reclamos where whatsapp = new.whatsapp and created_at > now() - interval '1 day') >= 3 then
    raise exception 'Demasiados envíos con este WhatsApp. Escríbenos por WhatsApp y te ayudamos.'; end if;
  if (select count(*) from public.reclamos where created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Hay muchos envíos en este momento. Intenta de nuevo en un rato.'; end if;
  return new;
end $$;
revoke all on function public.limitar_reclamos() from public, anon, authenticated;
drop trigger if exists limitar_reclamos_t on public.reclamos;
create trigger limitar_reclamos_t before insert on public.reclamos for each row execute function public.limitar_reclamos();
-- DESHACER:  drop table public.reclamos;   (borra los reclamos; las fichas ya verificadas se quedan verificadas)
--            drop function public.limitar_reclamos();

-- ===== 35. Correo con consentimiento (opcional; solo lo ve la administradora) =====
-- El registro y "Reclamar ficha" ofrecen un correo OPCIONAL y una casilla (desmarcada) para recibir novedades y resultados.
-- El correo NO vive en negocios ni en reclamos: va en su propia tabla, con RLS solo para la administradora. Así no sale en ninguna consulta
-- pública, ni en select=*, ni en las páginas /n/*, ni en el sitemap. El público solo puede llamar a registrar_correo() y no lee nada.
-- Cómo se protege: formato válido, un correo guardado solo si hay un envío reciente (10 min) con ese WhatsApp en negocios o reclamos,
-- y límites: 3 por WhatsApp al día, 5 por correo al día y 60 por hora en total. La fecha de consentimiento la pone el servidor.
-- Si no corres esta sección, el sitio NO muestra el campo de correo (lo comprueba al cargar) y el admin avisa que falta.
-- ENSAYO (no deja nada): ejecuta  BEGIN;  esta sección completa  y al final  ROLLBACK;
-- RESPALDO: no cambia nada existente (solo agrega una tabla y una función); no hace falta respaldo previo.
create table if not exists public.correos (
  id                 uuid primary key default gen_random_uuid(),
  correo             text not null check (char_length(correo) between 6 and 120 and correo = lower(correo) and correo ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  whatsapp           text not null check (whatsapp ~ '^[0-9]{10}$'),
  origen             text not null check (origen in ('registro','reclamo')),
  ref                text not null default '' check (char_length(ref) <= 80),
  consentimiento     boolean not null default false,
  consentimiento_at  timestamptz,
  baja_at            timestamptz,
  created_at         timestamptz not null default now(),
  unique (correo, whatsapp),
  check (consentimiento = (consentimiento_at is not null))
);
create index if not exists correos_consent_idx on public.correos (consentimiento, created_at desc);
alter table public.correos enable row level security;
revoke all on public.correos from public, anon;
drop policy if exists "admin correos" on public.correos;
create policy "admin correos" on public.correos
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
-- Sonda: con correo vacío no guarda nada y responde (así el sitio sabe que esta sección ya se corrió).
create or replace function public.registrar_correo(p_origen text, p_whatsapp text, p_correo text, p_consiente boolean, p_ref text default '')
returns void language plpgsql security definer set search_path = public as $$
declare v_c text := lower(btrim(coalesce(p_correo, ''))); v_ok boolean := coalesce(p_consiente, false);
begin
  if v_c = '' then return; end if;
  if p_origen not in ('registro','reclamo') or coalesce(p_whatsapp, '') !~ '^[0-9]{10}$'
     or char_length(v_c) not between 6 and 120 or v_c !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Correo no válido'; end if;
  if not exists (select 1 from (select whatsapp, created_at from public.negocios where p_origen = 'registro'
                                union all select whatsapp, created_at from public.reclamos where p_origen = 'reclamo') e
                 where e.whatsapp = p_whatsapp and e.created_at > now() - interval '10 minutes') then
    return; end if;   -- sin un envío reciente con ese WhatsApp no se guarda (y no se avisa, para no revelar nada)
  if (select count(*) from public.correos where whatsapp = p_whatsapp and created_at > now() - interval '1 day') >= 3
     or (select count(*) from public.correos where correo = v_c and created_at > now() - interval '1 day') >= 5 then
    raise exception 'Demasiados envíos con este correo o WhatsApp.'; end if;
  if (select count(*) from public.correos where created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Hay muchos envíos en este momento. Intenta de nuevo en un rato.'; end if;
  insert into public.correos (correo, whatsapp, origen, ref, consentimiento, consentimiento_at)
  values (v_c, p_whatsapp, p_origen, left(coalesce(p_ref, ''), 80), v_ok, case when v_ok then now() end)
  on conflict (correo, whatsapp) do update
    set consentimiento = excluded.consentimiento, consentimiento_at = excluded.consentimiento_at,
        baja_at = case when excluded.consentimiento then null else public.correos.baja_at end;  -- volver a aceptar quita la baja; no aceptar la conserva
end $$;
revoke all on function public.registrar_correo(text, text, text, boolean, text) from public;
grant execute on function public.registrar_correo(text, text, text, boolean, text) to anon, authenticated;
-- DESHACER:  drop function public.registrar_correo(text, text, text, boolean, text);  drop table public.correos;   (borra los correos guardados: expórtalos antes)

-- ===== 36. Permisos de tabla: quitar TRUNCATE, REFERENCES y TRIGGER a anon y authenticated, y UPDATE y DELETE a anon =====
-- Supabase da por defecto a anon y authenticated todos los permisos de tabla (incluidos TRUNCATE, REFERENCES y TRIGGER). El sitio no usa ninguno:
-- la API solo hace SELECT, INSERT, UPDATE y DELETE, y eso lo siguen controlando las políticas de RLS (que NO frenan a TRUNCATE: con este permiso,
-- cualquier sesión autenticada podría vaciar una tabla si tuviera acceso directo a la base). Las funciones del sitio son security definer (corren como el
-- dueño) y el admin trabaja con SELECT/INSERT/UPDATE/DELETE, así que nada de eso cambia. Los triggers y las llaves foráneas existentes siguen funcionando:
-- TRIGGER y REFERENCES solo se piden al CREARLOS, no al ejecutarlos.
-- A anon también se le quitan UPDATE y DELETE (la 29d ya lo pedía, pero en producción siguen: ediciones, eventos, metricas, negocios y resenas). El sitio nunca
-- actualiza ni borra sin sesión (todo PATCH/DELETE lo hace la administradora o el propietario autenticado, o una función security definer) y no existe
-- ninguna política de UPDATE/DELETE para anon: hoy solo RLS los frena; así quedan sin permiso además de sin política.
-- No toca SELECT ni INSERT, ni UPDATE/DELETE de authenticated (el admin los usa), ni los permisos por columna, ni service_role, ni las tablas de los esquemas auth o storage.
-- ENSAYO 1 (solo lee; ejecútalo ANTES de la sección): lista lo que se quitaría
--   select grantee, table_name, privilege_type from information_schema.role_table_grants
--    where table_schema = 'public' and ((grantee in ('anon','authenticated') and privilege_type in ('TRUNCATE','REFERENCES','TRIGGER')) or (grantee = 'anon' and privilege_type in ('UPDATE','DELETE'))) order by 1, 2, 3;
-- ENSAYO 2 (no deja nada): ejecuta  BEGIN;  esta sección completa  y al final  ROLLBACK;
-- RESPALDO: la sección guarda lo que existía en public.respaldo_grants_36 (solo la administradora la ve) antes de quitarlo.
-- DESHACER: está al final de la sección.
create table if not exists public.respaldo_grants_36 (
  grantee        text not null,
  tabla          text not null,
  privilege_type text not null,
  respaldado_at  timestamptz not null default now(),
  primary key (grantee, tabla, privilege_type)
);
alter table public.respaldo_grants_36 enable row level security;
revoke all on public.respaldo_grants_36 from public, anon, authenticated;

-- Primero se respalda lo que hay hoy (si se corre otra vez no pisa el respaldo original: on conflict do nothing).
insert into public.respaldo_grants_36 (grantee, tabla, privilege_type)
select g.grantee, g.table_name, g.privilege_type
  from information_schema.role_table_grants g
 where g.table_schema = 'public' and g.table_name <> 'respaldo_grants_36'
   and ((g.grantee in ('anon', 'authenticated') and g.privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER'))
        or (g.grantee = 'anon' and g.privilege_type in ('UPDATE', 'DELETE')))
on conflict do nothing;

-- Después se quitan, tabla por tabla (tablas y vistas de public). Idempotente: quitar un permiso que ya no está no hace nada.
do $$
declare t record;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind in ('r', 'p', 'v') and c.relname <> 'respaldo_grants_36' loop
    execute format('revoke truncate, references, trigger on public.%I from anon, authenticated', t.relname);
    execute format('revoke update, delete on public.%I from anon', t.relname);
  end loop;
end $$;

-- Las tablas que se creen después tampoco los traerán (para el rol que corre este script; en el editor de Supabase es postgres).
alter default privileges in schema public revoke truncate, references, trigger on tables from anon, authenticated;
alter default privileges in schema public revoke update, delete on tables from anon;

-- Autocomprobación: si quedó algún permiso de los que se quitan, la sección FALLA con la lista (y, en el editor de Supabase, se deshace todo). Esto cubre el caso
-- en que REVOKE no surte efecto: REVOKE solo quita lo que otorgó el propio rol que lo ejecuta o su dueño; si otro rol (por ejemplo supabase_admin) otorgó el
-- permiso, o la tabla es de otro dueño, Postgres solo avisa ("no privileges could be revoked") y el editor lo oculta. Se lee de pg_class.relacl, que ve todo.
do $$
declare r text;
begin
  select string_agg(format('%s a %s en %s (otorgado por %s, dueño %s)', a.privilege_type, g.rolname, c.relname, o.rolname, w.rolname), '; ' order by c.relname, g.rolname, a.privilege_type) into r
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
    join pg_roles w on w.oid = c.relowner
    cross join lateral aclexplode(c.relacl) a
    join pg_roles g on g.oid = a.grantee
    join pg_roles o on o.oid = a.grantor
   where c.relkind in ('r', 'p', 'v') and c.relname <> 'respaldo_grants_36' and g.rolname in ('anon', 'authenticated')
     and ((a.privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER')) or (g.rolname = 'anon' and a.privilege_type in ('UPDATE', 'DELETE')));
  if r is not null then raise exception 'La sección 36 no pudo quitar: %', r; end if;
end $$;

-- Comprobación (debe devolver 0 filas):
--   select grantee, table_name, privilege_type from information_schema.role_table_grants
--    where table_schema = 'public' and ((grantee in ('anon','authenticated') and privilege_type in ('TRUNCATE','REFERENCES','TRIGGER')) or (grantee = 'anon' and privilege_type in ('UPDATE','DELETE')));
-- DESHACER (vuelve a poner exactamente lo respaldado; el respaldo se conserva):
--   do $$ declare r record; begin
--     for r in select grantee, tabla, privilege_type from public.respaldo_grants_36 loop
--       execute format('grant %s on public.%I to %I', r.privilege_type, r.tabla, r.grantee); end loop; end $$;
--   alter default privileges in schema public grant truncate, references, trigger on tables to anon, authenticated;
--   alter default privileges in schema public grant update, delete on tables to anon;
--   (y si ya no lo necesitas:  drop table public.respaldo_grants_36;)


-- ===== 37. Cuponera v1 (interruptor APAGADO; para ejecutar a mano, NO antes del 12 de dic) =====
-- Cupones con estados, topes y código único por persona de un solo uso. Detalle y decisiones: docs/cuponera-propuesta.md (versión 2, aprobada).
-- Con el interruptor apagado (config.cuponera_activa = false, que es como queda): el público no ve ninguna fila de la tabla cupones, obtener_cupon() y
-- canjear_cupon() rechazan, y el sitio sigue mostrando los cupones de siempre (negocios.cupones). Encender o apagar = una fila (ver al final); apagar no borra nada.
-- Todas las fechas de vigencia y los periodos de los topes se calculan en la hora de la Ciudad de México (America/Mexico_City, semana desde el lunes).
-- No guarda datos personales: ni IP, ni navegador, ni teléfono, ni correo de quien obtiene un cupón.
-- ENSAYO (no deja nada): ejecuta  BEGIN;  esta sección completa  y al final  ROLLBACK;
-- RESPALDO: no toca datos existentes (solo agrega tablas y funciones y amplía los tipos de métrica). La migración de negocios.cupones es un bloque aparte, comentado,
--   que guarda copia en respaldo_cupones_37 y NO se corre sin tu OK; para ver qué convertiría, usa  select * from public.cuponera_ensayo_migracion();  (solo lee).
-- DESHACER: está al final de la sección.

-- 37a. Interruptor y hora de la Ciudad de México
create table if not exists public.config (
  clave      text primary key check (clave ~ '^[a-z_]{3,40}$'),
  valor      jsonb not null default 'false'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.config enable row level security;
revoke all on public.config from public, anon, authenticated;
grant select (clave, valor) on public.config to anon;
grant select, insert, update, delete on public.config to authenticated;
drop policy if exists "publico lee interruptores" on public.config;
create policy "publico lee interruptores" on public.config for select to anon using (clave in ('cuponera_activa'));
drop policy if exists "admin config" on public.config;
create policy "admin config" on public.config for all to authenticated using (public.es_admin()) with check (public.es_admin());
insert into public.config (clave, valor) values ('cuponera_activa', 'false'::jsonb) on conflict (clave) do nothing;   -- nunca pisa el valor que ya tengas

create or replace function public.hoy_mx() returns date language sql stable as $$ select (now() at time zone 'America/Mexico_City')::date $$;
revoke all on function public.hoy_mx() from public;
grant execute on function public.hoy_mx() to anon, authenticated;
create or replace function public.cuponera_activa() returns boolean language sql stable security definer set search_path = public as
  $$ select coalesce((select valor = 'true'::jsonb from public.config where clave = 'cuponera_activa'), false) $$;
revoke all on function public.cuponera_activa() from public;
grant execute on function public.cuponera_activa() to anon, authenticated;

-- 37b. Cupones
create table if not exists public.cupones (
  id            uuid primary key default gen_random_uuid(),
  negocio_id    text not null references public.negocios(id) on update cascade on delete cascade,
  titulo        text not null check (char_length(titulo) between 3 and 80),
  detalle       text not null default '' check (char_length(detalle) <= 200),
  codigo        text not null check (codigo ~ '^[A-Z0-9]{3,8}$'),
  vigente_desde date not null,
  vigente_hasta date not null,
  limite_usos   integer check (limite_usos is null or limite_usos > 0),
  usos          integer not null default 0 check (usos >= 0),
  tope_total    integer check (tope_total is null or tope_total > 0),
  tope_periodo  integer check (tope_periodo is null or tope_periodo > 0),
  periodo       text not null default 'dia' check (periodo in ('dia', 'semana', 'mes')),
  estado        text not null default 'pendiente' check (estado in ('pendiente', 'aprobado', 'vencido', 'rechazado')),
  destacado     boolean not null default false,
  motivo        text not null default '' check (char_length(motivo) <= 200),
  created_at    timestamptz not null default now(),
  aprobado_at   timestamptz,
  unique (negocio_id, codigo),
  check (vigente_hasta >= vigente_desde and vigente_hasta - vigente_desde <= 120),
  check (limite_usos is null or usos <= limite_usos)
);
create index if not exists cupones_negocio_idx on public.cupones (negocio_id, estado);
alter table public.cupones enable row level security;
revoke all on public.cupones from public, anon, authenticated;
grant select, insert, update, delete on public.cupones to authenticated;     -- solo la administradora pasa la política; el resto de sesiones no ve nada

-- 37c. Códigos emitidos (uno por persona, de un solo uso) y bitácora de canjes. Nada de esto es legible ni escribible por el público.
create table if not exists public.cupon_emitidos (
  id          uuid primary key default gen_random_uuid(),
  cupon_id    uuid not null references public.cupones(id) on delete cascade,
  codigo      text not null unique,
  emitido_at  timestamptz not null default now(),
  periodo_ini date not null,
  canjeado_at timestamptz
);
create index if not exists cupon_emitidos_cupon_idx on public.cupon_emitidos (cupon_id, emitido_at);
create index if not exists cupon_emitidos_periodo_idx on public.cupon_emitidos (cupon_id, periodo_ini);
alter table public.cupon_emitidos enable row level security;
revoke all on public.cupon_emitidos from public, anon, authenticated;
grant select, update on public.cupon_emitidos to authenticated;
create table if not exists public.cupones_bitacora (
  id         bigserial primary key,
  cupon_id   uuid,
  emitido_id uuid,
  accion     text not null check (accion in ('canje', 'anulacion')),
  at         timestamptz not null default now()
);
alter table public.cupones_bitacora enable row level security;
revoke all on public.cupones_bitacora from public, anon, authenticated;
grant select on public.cupones_bitacora to authenticated;
create table if not exists public.cupon_ritmo (            -- intentos de canje por negocio y minuto (mismo patrón que clics_ritmo)
  negocio_id text not null, minuto timestamptz not null, n integer not null default 0, primary key (negocio_id, minuto)
);
alter table public.cupon_ritmo enable row level security;
revoke all on public.cupon_ritmo from public, anon, authenticated;

-- ¿Tiene cupo y vigencia un cupón? (security definer: la política pública no puede mirar cupon_emitidos directamente)
create or replace function public.cupon_con_cupo(p_id uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.cupones c join public.negocios n on n.id = c.negocio_id
                  where c.id = p_id and c.estado = 'aprobado' and n.estado = 'aprobado'
                    and public.hoy_mx() between c.vigente_desde and c.vigente_hasta
                    and (c.limite_usos is null or c.usos < c.limite_usos)
                    and (c.tope_total is null or (select count(*) from public.cupon_emitidos e where e.cupon_id = c.id) < c.tope_total)) $$;
revoke all on function public.cupon_con_cupo(uuid) from public;
grant execute on function public.cupon_con_cupo(uuid) to anon, authenticated;

-- Políticas. El público (anon) solo lee cupones aprobados, vigentes, con cupo, de negocios aprobados y con el interruptor encendido, y solo estas columnas.
grant select (id, negocio_id, titulo, detalle, vigente_hasta, destacado) on public.cupones to anon;
drop policy if exists "publico lee cupones" on public.cupones;
create policy "publico lee cupones" on public.cupones for select to anon using (public.cuponera_activa() and public.cupon_con_cupo(id));
drop policy if exists "admin cupones" on public.cupones;
create policy "admin cupones" on public.cupones for all to authenticated using (public.es_admin()) with check (public.es_admin());
drop policy if exists "admin emitidos" on public.cupon_emitidos;
create policy "admin emitidos" on public.cupon_emitidos for all to authenticated using (public.es_admin()) with check (public.es_admin());
drop policy if exists "admin bitacora cupones" on public.cupones_bitacora;
create policy "admin bitacora cupones" on public.cupones_bitacora for select to authenticated using (public.es_admin());

-- La fecha de aprobación la pone el servidor; la administradora es la única que cambia estado, destacado, topes y motivo (el público ni siquiera puede escribir).
create or replace function public.cupones_ts() returns trigger language plpgsql as $$
begin
  if new.estado = 'aprobado' and (tg_op = 'INSERT' or old.estado is distinct from 'aprobado') then new.aprobado_at := now(); end if;
  if new.estado <> 'aprobado' and tg_op = 'UPDATE' and old.estado = 'aprobado' then new.aprobado_at := old.aprobado_at; end if;
  return new;
end $$;
revoke all on function public.cupones_ts() from public, anon, authenticated;
drop trigger if exists cupones_ts_t on public.cupones;
create trigger cupones_ts_t before insert or update on public.cupones for each row execute function public.cupones_ts();

-- 37d. El negocio crea cupones con su enlace personal: entran SIEMPRE pendientes, sin destacar, con topes dentro del máximo.
create or replace function public.crear_cupon(p_token text, p_titulo text, p_detalle text, p_codigo text, p_desde date, p_hasta date,
                                              p_limite_usos integer default null, p_tope_periodo integer default null, p_periodo text default 'dia')
returns uuid language plpgsql security definer set search_path = public as $$
declare n public.negocios; v_id uuid; v_cod text := upper(btrim(coalesce(p_codigo, ''))); v_tit text := btrim(coalesce(p_titulo, ''));
        v_per text := coalesce(nullif(p_periodo, ''), 'dia'); v_tp integer := coalesce(p_tope_periodo, 30);
begin
  if not public.cuponera_activa() then raise exception 'Los cupones no están disponibles por ahora.'; end if;
  if p_token is null or char_length(p_token) < 20 then raise exception 'Enlace no válido'; end if;
  select * into n from public.negocios where token_edicion = p_token and estado = 'aprobado';
  if not found then raise exception 'Enlace no válido'; end if;
  if char_length(v_tit) not between 3 and 80 or char_length(coalesce(p_detalle, '')) > 200 or v_cod !~ '^[A-Z0-9]{3,8}$' or v_per not in ('dia', 'semana', 'mes')
     or p_desde is null or p_hasta is null or p_desde < public.hoy_mx() or p_hasta < p_desde or p_hasta - p_desde > 120
     or (p_limite_usos is not null and p_limite_usos <= 0) or v_tp <= 0 or v_tp > 200 then
    raise exception 'Revisa los datos del cupón.'; end if;
  if (select count(*) from public.cupones where negocio_id = n.id and estado = 'pendiente') >= 3 then raise exception 'Ya tienes 3 cupones en revisión. Espera a que los revisemos.'; end if;
  if (select count(*) from public.cupones where negocio_id = n.id and (created_at at time zone 'America/Mexico_City')::date = public.hoy_mx()) >= 10 then raise exception 'Hoy ya mandaste muchos cupones. Intenta mañana.'; end if;
  begin
    insert into public.cupones (negocio_id, titulo, detalle, codigo, vigente_desde, vigente_hasta, limite_usos, tope_total, tope_periodo, periodo, estado, destacado, motivo)
    values (n.id, v_tit, btrim(coalesce(p_detalle, '')), v_cod, p_desde, p_hasta, p_limite_usos, 500, v_tp, v_per, 'pendiente', false, '') returning id into v_id;
  exception when unique_violation then raise exception 'Ya tienes un cupón con ese código.'; end;
  return v_id;
end $$;
revoke all on function public.crear_cupon(text, text, text, text, date, date, integer, integer, text) from public;
grant execute on function public.crear_cupon(text, text, text, text, date, date, integer, integer, text) to anon, authenticated;

-- 37e. La persona obtiene su código (en pantalla; sin datos personales). Bloquea la fila del cupón mientras cuenta para no pasar del tope.
create or replace function public.obtener_cupon(p_cupon uuid) returns text language plpgsql security definer set search_path = public as $$
declare c public.cupones; v_ini date; v_hoy date := public.hoy_mx(); v_cod text; i integer; k integer; v_alf constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; v_b bytea;
begin
  if not public.cuponera_activa() or p_cupon is null then raise exception 'Este cupón no está disponible.'; end if;
  select * into c from public.cupones where id = p_cupon for update;
  if not found or not public.cupon_con_cupo(p_cupon) then raise exception 'Este cupón no está disponible.'; end if;
  v_ini := case c.periodo when 'semana' then date_trunc('week', v_hoy::timestamp)::date when 'mes' then date_trunc('month', v_hoy::timestamp)::date else v_hoy end;
  if c.tope_periodo is not null and (select count(*) from public.cupon_emitidos where cupon_id = c.id and periodo_ini = v_ini) >= c.tope_periodo then raise exception 'Este cupón no está disponible.'; end if;
  if (select count(*) from public.cupon_emitidos where cupon_id = c.id and emitido_at > now() - interval '1 minute') >= 10
     or (select count(*) from public.cupon_emitidos where emitido_at > now() - interval '1 hour') >= 120 then raise exception 'Hay muchas solicitudes en este momento. Intenta de nuevo en un rato.'; end if;
  for i in 1..6 loop
    v_b := decode(replace(gen_random_uuid()::text, '-', ''), 'hex'); v_cod := c.codigo || '-';
    for k in 1..6 loop v_cod := v_cod || substr(v_alf, (get_byte(v_b, k + 4) % 31) + 1, 1); end loop;
    begin insert into public.cupon_emitidos (cupon_id, codigo, periodo_ini) values (c.id, v_cod, v_ini); return v_cod;
    exception when unique_violation then null; end;
  end loop;
  raise exception 'No pudimos generar tu código. Intenta de nuevo.';
end $$;
revoke all on function public.obtener_cupon(uuid) from public;
grant execute on function public.obtener_cupon(uuid) to anon, authenticated;

-- 37f. El negocio canjea el código de una persona (una sola vez) con su enlace personal. Todos los fallos dan el mismo mensaje.
create or replace function public.canjear_cupon(p_token text, p_codigo text) returns jsonb language plpgsql security definer set search_path = public as $$
declare ng public.negocios; e public.cupon_emitidos; c public.cupones; v integer; v_cod text := upper(btrim(coalesce(p_codigo, ''))); v_msg constant text := 'Código no válido o ya usado.';
begin
  if not public.cuponera_activa() then raise exception 'Los cupones no están disponibles por ahora.'; end if;
  if p_token is null or char_length(p_token) < 20 then raise exception 'Enlace no válido'; end if;
  select * into ng from public.negocios where token_edicion = p_token and estado = 'aprobado';
  if not found then raise exception 'Enlace no válido'; end if;
  insert into public.cupon_ritmo (negocio_id, minuto, n) values (ng.id, date_trunc('minute', now()), 1) on conflict (negocio_id, minuto) do update set n = public.cupon_ritmo.n + 1 returning public.cupon_ritmo.n into v;
  if v > 30 then return jsonb_build_object('ok', false, 'mensaje', 'Demasiados intentos. Espera un minuto.'); end if;   -- se devuelve (no se lanza error) para que el conteo no se deshaga
  if random() < 0.01 then delete from public.cupon_ritmo where minuto < now() - interval '1 day'; end if;
  if v_cod !~ '^[A-Z0-9]{3,8}-[A-Z2-9]{6}$' then return jsonb_build_object('ok', false, 'mensaje', v_msg); end if;
  select e2.* into e from public.cupon_emitidos e2 join public.cupones c2 on c2.id = e2.cupon_id where e2.codigo = v_cod and c2.negocio_id = ng.id for update of e2;
  if not found or e.canjeado_at is not null then return jsonb_build_object('ok', false, 'mensaje', v_msg); end if;
  select * into c from public.cupones where id = e.cupon_id for update;
  if c.estado <> 'aprobado' or public.hoy_mx() not between c.vigente_desde and c.vigente_hasta or (c.limite_usos is not null and c.usos >= c.limite_usos) then return jsonb_build_object('ok', false, 'mensaje', v_msg); end if;
  update public.cupon_emitidos set canjeado_at = now() where id = e.id and canjeado_at is null;
  if not found then return jsonb_build_object('ok', false, 'mensaje', v_msg); end if;
  update public.cupones set usos = usos + 1 where id = c.id;
  insert into public.cupones_bitacora (cupon_id, emitido_id, accion) values (c.id, e.id, 'canje');
  return jsonb_build_object('ok', true, 'titulo', c.titulo, 'detalle', c.detalle);
end $$;
revoke all on function public.canjear_cupon(text, text) from public;
grant execute on function public.canjear_cupon(text, text) to anon, authenticated;

-- 37g. Solo la administradora anula un canje (queda en la bitácora)
create or replace function public.anular_canje(p_codigo text) returns void language plpgsql security definer set search_path = public as $$
declare e public.cupon_emitidos;
begin
  if not public.es_admin() then raise exception 'Solo la administradora puede anular un canje.'; end if;
  select * into e from public.cupon_emitidos where codigo = upper(btrim(coalesce(p_codigo, ''))) for update;
  if not found or e.canjeado_at is null then raise exception 'Ese código no está canjeado.'; end if;
  update public.cupon_emitidos set canjeado_at = null where id = e.id;
  update public.cupones set usos = greatest(usos - 1, 0) where id = e.cupon_id;
  insert into public.cupones_bitacora (cupon_id, emitido_id, accion) values (e.cupon_id, e.id, 'anulacion');
end $$;
revoke all on function public.anular_canje(text) from public;
grant execute on function public.anular_canje(text) to authenticated;

-- 37h. El negocio ve solo sus cupones y sus conteos (sin motivo interno)
create or replace function public.mis_cupones(p_token text) returns jsonb language plpgsql security definer stable set search_path = public as $$
declare n public.negocios;
begin
  if p_token is null or char_length(p_token) < 20 then raise exception 'Enlace no válido'; end if;
  select * into n from public.negocios where token_edicion = p_token and estado <> 'rechazado';
  if not found then raise exception 'Enlace no válido'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'titulo', c.titulo, 'detalle', c.detalle, 'codigo', c.codigo, 'estado', c.estado, 'vigente_desde', c.vigente_desde, 'vigente_hasta', c.vigente_hasta,
            'limite_usos', c.limite_usos, 'usos', c.usos, 'tope_total', c.tope_total, 'tope_periodo', c.tope_periodo, 'periodo', c.periodo,
            'obtenidos', (select count(*) from public.cupon_emitidos e where e.cupon_id = c.id), 'canjeados', (select count(*) from public.cupon_emitidos e where e.cupon_id = c.id and e.canjeado_at is not null)) order by c.created_at desc)
     from public.cupones c where c.negocio_id = n.id), '[]'::jsonb);
end $$;
revoke all on function public.mis_cupones(text) from public;
grant execute on function public.mis_cupones(text) to anon, authenticated;

-- 37i. Métricas: tipos cupon_vista y cupon_toque (referencia = id del cupón; debe existir). Misma función que la sección 30, con estos dos tipos más.
alter table public.metricas drop constraint if exists metricas_tipo_check;
alter table public.metricas add constraint metricas_tipo_check
  check (tipo in ('visita','vista','wa','web','cupon','evento_wa','evento_link','zona','cat','compartir','registro_vista','registro_inicio','registro_envio','registro_error','evento_vista','evento_inicio','evento_envio','otro_envio','utm_visita','utm_wa','utm_registro','envio_descartado','tope_envios','busqueda_vacia','cupon_vista','cupon_toque'));
create or replace function public.registrar_evento(p_tipo text, p_ref text default '')
returns void language plpgsql security definer set search_path = public as $$
declare v_ref text := left(coalesce(p_ref, ''), 60);
begin
  if p_tipo not in ('visita','vista','wa','web','cupon','evento_wa','evento_link','zona','cat','compartir','registro_vista','registro_inicio','registro_envio','registro_error','evento_vista','evento_inicio','evento_envio','otro_envio','utm_visita','utm_wa','utm_registro','envio_descartado','tope_envios','busqueda_vacia','cupon_vista','cupon_toque') then return; end if;
  if p_tipo = 'envio_descartado' and v_ref !~ '^(registro|evento):(trampa|rapido)$' then return; end if;
  if p_tipo = 'tope_envios' and v_ref !~ '^(negocios|eventos):(hora|whatsapp)$' then return; end if;
  if p_tipo = 'busqueda_vacia' and (v_ref !~ '^[a-z0-9ñ ]{3,30}\|[A-Za-zÁÉÍÓÚÜáéíóúüñÑ: -]{1,28}$' or v_ref ~ '[0-9]{4,}' or v_ref ~* '(@|http|www)') then return; end if;
  if p_tipo in ('vista','wa','web','cupon') and not exists (select 1 from public.negocios where id = v_ref) then return; end if;
  if p_tipo in ('cupon_vista','cupon_toque') and (v_ref !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or not exists (select 1 from public.cupones where id = v_ref::uuid)) then return; end if;
  if p_tipo in ('evento_wa','evento_link') and not exists (select 1 from public.eventos where id = v_ref) then return; end if;
  if p_tipo = 'compartir' and v_ref !~ '^[nep]:[A-Za-z0-9_-]{1,50}$' then return; end if;
  if p_tipo like 'utm\_%' and v_ref !~ '^[a-z0-9_-]{0,20}\|[a-z0-9_-]{0,12}\|[a-z0-9_-]{0,24}$' then return; end if;
  if not exists (select 1 from public.metricas m where m.dia = current_date and m.tipo = p_tipo and m.ref = v_ref)
     and (select count(*) from public.metricas m where m.dia = current_date and m.tipo = p_tipo) >= 300 then return; end if;
  insert into public.metricas (dia, tipo, ref, n) values (current_date, p_tipo, v_ref, 1)
  on conflict (dia, tipo, ref) do update set n = public.metricas.n + 1;
end $$;
revoke all on function public.registrar_evento(text, text) from public;
grant execute on function public.registrar_evento(text, text) to anon, authenticated;

-- 37j. Ensayo de la migración de negocios.cupones (SOLO LEE: devuelve qué se convertiría y qué no)
create or replace function public.cuponera_ensayo_migracion()
returns table (negocio_id text, titulo text, codigo text, vence text, se_convierte boolean, nota text) language sql stable security definer set search_path = public as $$
  select n.id, left(coalesce(c->>'titulo', ''), 80), upper(coalesce(c->>'codigo', '')), coalesce(c->>'vence', ''),
         coalesce(char_length(btrim(coalesce(c->>'titulo', ''))) between 3 and 80 and upper(coalesce(c->>'codigo', '')) ~ '^[A-Z0-9]{3,8}$' and coalesce(c->>'vence', '') ~ '^\d{4}-\d{2}-\d{2}$' and (c->>'vence') >= to_char(public.hoy_mx(), 'YYYY-MM-DD'), false),
         case when char_length(btrim(coalesce(c->>'titulo', ''))) not between 3 and 80 then 'título no válido'
              when upper(coalesce(c->>'codigo', '')) !~ '^[A-Z0-9]{3,8}$' then 'código no válido (3 a 8 letras o números)'
              when coalesce(c->>'vence', '') !~ '^\d{4}-\d{2}-\d{2}$' then 'sin fecha de vencimiento clara'
              when (c->>'vence') < to_char(public.hoy_mx(), 'YYYY-MM-DD') then 'ya venció' else 'ok' end
    from public.negocios n cross join lateral jsonb_array_elements(case when jsonb_typeof(n.cupones) = 'array' then n.cupones else '[]'::jsonb end) c
   where public.es_admin() $$;
revoke all on function public.cuponera_ensayo_migracion() from public, anon;
grant execute on function public.cuponera_ensayo_migracion() to authenticated;

-- 37k. Retención (manual; no se programa nada): borra los códigos emitidos y NO canjeados de cupones vencidos hace más de p_dias días (por omisión 90). Los canjeados se conservan.
create or replace function public.cuponera_limpiar_emitidos(p_dias integer default 90) returns integer language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  if not public.es_admin() then raise exception 'Solo la administradora.'; end if;
  delete from public.cupon_emitidos e using public.cupones c where c.id = e.cupon_id and e.canjeado_at is null and c.vigente_hasta < public.hoy_mx() - greatest(p_dias, 30);
  get diagnostics v = row_count; return v;
end $$;
revoke all on function public.cuponera_limpiar_emitidos(integer) from public, anon;
grant execute on function public.cuponera_limpiar_emitidos(integer) to authenticated;

-- Para ENCENDER la cuponera (solo con tu decisión, después del 12 de dic; apagar es la misma línea con 'false'):
--   update public.config set valor = 'true'::jsonb, updated_at = now() where clave = 'cuponera_activa';
-- MIGRACIÓN REAL de los cupones actuales (NO la corras sin tu OK; primero mira  select * from public.cuponera_ensayo_migracion();  y haz respaldo de negocios en CSV):
--   create table if not exists public.respaldo_cupones_37 as select id as negocio_id, cupones, now() as respaldado_at from public.negocios where cupones <> '[]'::jsonb;
--   alter table public.respaldo_cupones_37 enable row level security;  revoke all on public.respaldo_cupones_37 from public, anon, authenticated;
--   insert into public.cupones (negocio_id, titulo, detalle, codigo, vigente_desde, vigente_hasta, tope_total, tope_periodo, estado)
--   select negocio_id, titulo, '', codigo, public.hoy_mx(), vence::date, 500, 30, 'pendiente' from public.cuponera_ensayo_migracion() where se_convierte on conflict do nothing;   -- entran PENDIENTES: tú los apruebas en Admin > Cupones
-- DESHACER 37 (borra los cupones y códigos de la cuponera; negocios.cupones no se toca. Exporta antes lo que quieras conservar):
--   drop function if exists public.cuponera_limpiar_emitidos(integer), public.cuponera_ensayo_migracion(), public.mis_cupones(text), public.anular_canje(text), public.canjear_cupon(text, text), public.obtener_cupon(uuid),
--     public.crear_cupon(text, text, text, text, date, date, integer, integer, text), public.cupon_con_cupo(uuid), public.cuponera_activa(), public.hoy_mx(), public.cupones_ts();
--   drop table if exists public.cupon_ritmo, public.cupones_bitacora, public.cupon_emitidos, public.cupones, public.config;
--   (y los tipos de métrica nuevos: vuelve a correr la sección 30 para dejar registrar_evento y su regla como antes)
