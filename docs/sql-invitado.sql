-- ===== Seguimiento: fecha de invitación (negocios.invitado_at) =====
-- PARA EJECUTAR A MANO en el SQL Editor de Supabase. Es opcional: sin esto, el botón «WhatsApp» de Seguimiento igual abre el mensaje y
-- marca «Invitado»; solo falta guardar la fecha. No cambia nada de lo público: la columna no se le da a anon (anon no tiene SELECT a nivel de tabla en negocios).
-- Idempotente: se puede correr más de una vez.
alter table public.negocios add column if not exists invitado_at date;

-- Para comprobar que quedó (debe devolver una fila con existe = true y anon_lee = false):
--   select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'negocios' and column_name = 'invitado_at') as existe,
--          has_column_privilege('anon', 'public.negocios', 'invitado_at', 'SELECT') as anon_lee;

-- DESHACER (borra las fechas de invitación; el estado «Invitado» se queda):
--   alter table public.negocios drop column if exists invitado_at;
