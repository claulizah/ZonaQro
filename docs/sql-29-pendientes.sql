-- SQL 29 PENDIENTE (para ejecutar a mano): partes 29a, 29c y 29e de la sección 29 de supabase.sql, copiadas tal cual.
-- Por qué: en producción NO están (0 triggers limitar_envios_*, no existe clics_ritmo, no existe la regla negocios_id_largo).
-- Qué NO se corre aquí: 29b (métricas) ya está activa porque la sección 30 trae la misma función con el tope de 300; 29d (permisos) la reemplaza la sección 36.
-- Orden: 29a, luego 29c, luego 29e. Cada parte es independiente e idempotente. Corre UNA parte a la vez.
-- ENSAYO (no deja nada): para cada parte ejecuta  BEGIN;  la parte  ROLLBACK;
-- RESPALDO: no cambia datos. Reemplaza la función registrar_clic (29c) y la política de fotos (29e); su versión anterior está en DESHACER abajo.
-- Efecto para el público: 5 envíos por WhatsApp al día y 40 registros por hora en total (negocios y eventos), 60 opiniones por hora; 30 clics por minuto por negocio;
--   fotos solo con ruta <id>/<número>-<letras>.jpg, máx. 12 por carpeta y 150 por hora. La administradora no se ve afectada.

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


-- Comprobación (las cuatro columnas deben decir true):
select (select count(*) from pg_trigger where tgname like 'limitar_envios_%' and not tgisinternal) = 3 as triggers_ok,
       (select pg_get_functiondef('public.registrar_clic(text)'::regprocedure) like '%clics_ritmo%') as clics_ok,
       (select count(*) from pg_policies where policyname = 'publico sube fotos' and with_check like '%jpg%') = 1 as fotos_ok,
       (select count(*) from pg_constraint where conname = 'negocios_id_largo') = 1 as id_largo_ok;

-- DESHACER (quita los comentarios de lo que quieras revertir):
--   29a límites de envío:  drop trigger limitar_envios_negocios on public.negocios; drop trigger limitar_envios_eventos on public.eventos; drop trigger limitar_envios_resenas on public.resenas;
--                          alter table public.negocios drop constraint if exists negocios_id_largo;
--   29c clics (versión original):
--     create or replace function public.registrar_clic(nid text) returns void language sql security definer set search_path = public
--       as $f$ update public.negocios set clics = clics + 1 where id = nid and estado = 'aprobado' $f$;
--   29e fotos (política original, sin restricciones de ruta):
--     drop policy if exists "publico sube fotos" on storage.objects;
--     create policy "publico sube fotos" on storage.objects for insert to anon, authenticated with check (bucket_id = 'fotos');
