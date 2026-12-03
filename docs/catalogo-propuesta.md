# Catálogo por negocio — propuesta de tablas y RLS (v1, para aprobar)

Estado: **solo propuesta, sin código**. Rama `claude/catalogo`. No se mezcla antes del 12 dic (congelamiento 3–12 dic).
Mismo método que la cuponera: SQL numerado, idempotente, con RLS, ensayo, respaldo y DESHACER; ella lo corre a mano.

## 1. Situación actual

- Hoy el catálogo es `negocios.catalogo` (jsonb, `[{nombre, precio}]`), público porque `catalogo` está en las columnas legibles por anon.
- La ficha pública lo muestra con botón "Lo quiero" (WhatsApp con el producto escrito).
- **Quien edita:** `editar_ficha(p_token, p_cambios)` **no** acepta `catalogo` (solo descripción, dirección, horarios, redes, entrega, sitio, fotos). Hoy solo ella lo cambia desde el admin. Un negocio no puede cargar sus productos solo.
- Límites del jsonb: sin foto por producto, sin descripción, sin orden, sin "agotado", sin conteo por producto, y la validación está repartida (cliente + `check` mínimo).

## 2. Qué se propone

Una tabla propia `productos`, editable por el negocio con su enlace personal (por funciones, igual que `crear_cupon`), legible por el público solo si el producto y el negocio están aprobados. `negocios.catalogo` queda **solo como respaldo de lectura** hasta migrar y verificar; después se vacía (paso aparte, con su OK).

Razones: (a) se puede limitar y moderar por producto; (b) permite foto, descripción, orden y "agotado"; (c) métricas por producto sin tocar la ficha; (d) un negocio con muchos productos no reescribe un jsonb entero cada vez.

## 3. Tabla `productos` (sección 38 propuesta)

| Columna | Tipo | Regla |
|---|---|---|
| `id` | uuid, `gen_random_uuid()` | PK |
| `negocio_id` | text → `negocios(id)` `on delete cascade` | índice |
| `nombre` | text | 3–80 caracteres, sin saltos |
| `descripcion` | text | ≤ 200, vacío permitido |
| `precio` | numeric(10,2) | `null` = "Consultar precio"; si hay valor, entre 0.01 y 99,999 |
| `foto` | text | vacío o ruta del bucket `fotos` (misma validación `.jpg` que las fichas) |
| `orden` | integer | 0–999; menor sale primero |
| `disponible` | boolean | default true; false = se ve con "Agotado" y sin botón |
| `estado` | text | `visible` / `oculto` (ver §6, decisión 1) |
| `motivo` | text | motivo interno si ella oculta; **nunca público** |
| `created_at`, `updated_at` | timestamptz | trigger que fija `updated_at` |

Restricciones: `unique (negocio_id, lower(nombre))`; máximo **30 productos activos por negocio** (lo hace la función, no el cliente).

No hay correos, teléfonos ni nombres de personas en la tabla. El WhatsApp del negocio sigue saliendo de `negocios.whatsapp`, como hoy.

## 4. RLS y permisos

Principio ya usado en el sitio: anon lee por **permisos de columna**; cualquier sesión `authenticated` tiene select a nivel de tabla, así que lo privado va con política `es_admin()`.

- `alter table productos enable row level security`.
- `revoke all on productos from public, anon, authenticated` y luego:
  - `grant select (id, negocio_id, nombre, descripcion, precio, foto, orden, disponible) to anon` — **sin** `estado`, `motivo`, ni fechas.
  - Política `publico lee productos` para `anon`: `estado = 'visible' and exists (select 1 from negocios n where n.id = negocio_id and n.estado = 'aprobado') and catalogo_activo()`.
  - Política `admin productos` para `authenticated`: `es_admin()` en todo (ver, ocultar, borrar).
- **Anon no tiene INSERT/UPDATE/DELETE/TRUNCATE.** Todo cambio entra por funciones `security definer` con el enlace del negocio:
  - `mis_productos(p_token)` → lista del negocio (sin `motivo`).
  - `guardar_producto(p_token, p_id, p_nombre, p_descripcion, p_precio, p_foto, p_orden, p_disponible)` → crea (si `p_id` es null) o edita **solo si el producto es del negocio del token**.
  - `borrar_producto(p_token, p_id)`.
  - Todas validan el enlace (≥ 20 caracteres, negocio `aprobado`), mismo mensaje genérico "Enlace no válido".
- Límites anti-abuso: ≤ 30 productos activos, ≤ 60 escrituras por hora por negocio (bitácora/ritmo como `cupon_ritmo`), foto solo de nuestro bucket.
- `es_admin()` sigue siendo el único camino para ocultar o borrar productos de otros.
- Después de crear: `revoke ... truncate, references, trigger` explícito (regla de la sección 36) y fila 38 en `docs/verificar-sql.sql`.

## 5. Interruptor, migración y reversión

- Interruptor `catalogo_activo` en la tabla `config` (la crea la sección 37 de la cuponera; **este SQL depende de que la 37 ya esté aplicada**, o crea `config` con `if not exists` si va antes). Apagado por omisión: la ficha sigue leyendo `negocios.catalogo` como hoy.
- **Ensayo** (`catalogo_ensayo_migracion()`, solo lee, solo admin): por cada negocio, cuántos productos del jsonb se convertirían y cuáles no (nombre fuera de 3–80, precio no numérico o negativo, duplicado, más de 30), con la razón.
- **Respaldo:** `respaldo_catalogo_38` = copia de `id, catalogo` de todos los negocios, con RLS cerrada.
- **Migración** (bloque comentado, solo con su OK): inserta con `on conflict do nothing`, `estado = 'visible'`, `orden` según posición. No borra el jsonb.
- **DESHACER:** apagar `catalogo_activo` (inmediato, sin tocar datos) o `drop table productos` + restaurar desde `respaldo_catalogo_38` si se hubiera vaciado el jsonb.

## 6. Decisiones (con lo que propongo)

1. **¿Moderación previa?** Propongo **publicar de inmediato** (`visible`) con límites duros y que ella pueda ocultar. Razón: el negocio ya edita su ficha sin revisión, y un catálogo con revisión de cada precio no escala. Alternativa: `pendiente` como los cupones (más seguro, más trabajo para ella). *Por confirmar.*
2. **Precio:** opcional ("Consultar precio"). Sin moneda ni promesas de envío. *Por confirmar.*
3. **Foto por producto:** sí, mismo bucket `fotos`, jpg ≤ 600 KB (mismo límite actual). *Por confirmar.*
4. **Tope:** 30 productos por negocio al inicio. *Por confirmar.*
5. **Carrito/pedidos:** **fuera de alcance**. Solo "Lo quiero" por WhatsApp, como hoy.
6. **Métricas:** `producto_toque` (clic en "Lo quiero") como tipo nuevo de `metricas`, igual que `cupon_toque`. Sin datos personales.

## 7. Pruebas previstas

- Postgres local (como `tests/postgres/cuponera.sql`): apagado no cambia nada; anon no lee `estado`/`motivo`; anon no escribe; el token de un negocio no toca productos de otro; tope de 30; mismo mensaje para producto ajeno e inexistente; ensayo no escribe; migración repetida no duplica; DESHACER.
- Playwright 390/1280 px con Supabase simulado: ficha con y sin productos, "Agotado" sin botón, "Consultar precio", panel del negocio (alta/edición/borrado), sin desborde, sin errores de consola; con mutaciones.

## 8. Cronograma sugerido

Propuesta aprobada → SQL + pruebas en rama (sin PR) → ella lo corre a mano **después del 12 dic** → panel del negocio detrás del interruptor → encender con su OK.
Nada de esto toca main antes del 12 dic.
