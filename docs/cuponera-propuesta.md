# Cuponera v1: propuesta de tablas y reglas de RLS (para revisar)

Estado: **solo propuesta**. No hay código ni SQL ejecutable todavía. No se mezcla antes del 12 de dic. Todo lo marcado **(por confirmar)** es una decisión tomada por seguridad y reversibilidad que puedes cambiar.

## Lo que ya existe
Hoy los cupones viven como lista dentro de cada negocio (`negocios.cupones`, JSON con título, detalle, código y vigencia). El público los ve en la ficha y en Promos; se cuentan vistas (`metricas.tipo = 'cupon'`). No hay estados, límite de usos ni canje. La cuponera v1 los pasa a su propia tabla.

## Interruptor (apagado)
Tabla `config(clave text primary key, valor jsonb, updated_at)`.
- Fila inicial: `('cuponera_activa', 'false')`.
- Lectura pública **solo** de claves en una lista blanca (`cuponera_activa`); escritura solo administradora.
- Con el interruptor apagado: la sección **Descuentos** no aparece, `cupones` no devuelve filas al público y `canjear_cupon()` rechaza. El sitio sigue mostrando los cupones viejos de `negocios.cupones` como hoy.
- Encender = una sola fila: `update config set valor = 'true' where clave = 'cuponera_activa'`. Apagar = la misma fila en `false` (reversa inmediata, sin borrar nada).

## Tabla `cupones`
| columna | tipo | regla |
|---|---|---|
| `id` | uuid, pk | `gen_random_uuid()` |
| `negocio_id` | text, fk → `negocios(id)` | `on delete cascade on update cascade` |
| `titulo` | text | 3 a 80 letras |
| `detalle` | text | hasta 200 |
| `codigo` | text | `^[A-Z0-9]{4,12}$`, **único por negocio** (`unique (negocio_id, codigo)`) |
| `vigente_desde`, `vigente_hasta` | date | `vigente_hasta >= vigente_desde`; máximo 120 días de duración **(por confirmar)** |
| `limite_usos` | integer, nulo = sin límite | `> 0` |
| `usos` | integer, default 0 | `>= 0`; solo lo cambia `canjear_cupon()`; nunca `> limite_usos` (check) |
| `estado` | text | `pendiente` · `aprobado` · `vencido` · `rechazado` **(rechazado agregado por mí, por confirmar)** |
| `motivo` | text | nota interna del rechazo, solo admin |
| `created_at`, `aprobado_at` | timestamptz | los pone el servidor |

**Vencido**: no hay tarea que lo cambie. `vencido` se calcula (`vigente_hasta < current_date` o `usos >= limite_usos`) en una vista `cupones_vigentes`; la columna `estado = 'vencido'` solo la pone la administradora o una función diaria opcional. Así nada se "queda vigente" por un proceso que falló.

### RLS de `cupones`
1. **Público (anon)**: `select` solo de filas con `estado = 'aprobado'`, dentro de vigencia, con usos disponibles, de negocios aprobados, **y** con el interruptor encendido. Columnas permitidas (grant por columna): `id, negocio_id, titulo, detalle, vigente_hasta`. **El `codigo` NO es público** (el cliente lo ve en su propio cupón; ver canje).
2. **Público**: sin `insert`, `update` ni `delete` directos.
3. **Administradora**: `all` con `es_admin()`.
4. **Negocio con su enlace personal (token)**: crea cupones con `crear_cupon(p_token, ...)` (función `security definer`): entra siempre como `pendiente`, con límites (3 pendientes por negocio, 10 creados por día) y sin tocar `usos`/`estado`. Nadie se aprueba solo.

## Canje manual
Flujo: la persona muestra su cupón (el código se le entrega al pulsar "Obtener cupón" en la ficha); el negocio abre su enlace personal, escribe o ve el código y pulsa **Canjear**.
- `canjear_cupon(p_token text, p_codigo text)` (`security definer`): valida token → negocio; busca el cupón por `(negocio_id, upper(codigo))`; exige `aprobado`, en vigencia y con usos; hace `usos = usos + 1` y escribe en `cupon_canjes` **en la misma transacción** (bloqueo de fila, para que dos canjes a la vez no pasen del límite).
- Tabla `cupon_canjes(id, cupon_id fk, negocio_id, canjeado_at)`; sin datos de la persona. RLS: solo la administradora lee; el negocio ve sus conteos con una función `mis_cupones(p_token)`.
- Anti-abuso: máximo 30 canjes por minuto por negocio (mismo patrón que `registrar_clic`); mensajes de error genéricos (no revelan si un código existe en otro negocio).
- Deshacer un canje: solo administradora (`delete` en `cupon_canjes` + `usos - 1` por función `anular_canje`).

## Métricas
- **Vistas** y **toques**: tipos nuevos en `registrar_evento` (`cupon_vista`, `cupon_toque`, `ref = cupon id`), con el mismo tope diario de referencias nuevas y formato validado que las demás métricas (sección 29b).
- **Canjes**: se cuentan directo de `cupon_canjes` (fuente de verdad), no de `metricas`.
- Admin → Cupones: por cupón, vistas, toques, canjes, usos restantes y estado; botones Aprobar / Rechazar (con motivo) / Marcar vencido.

## Migración de los cupones actuales (sin tocar nada hasta que lo apruebes)
Función de **ensayo** `cuponera_ensayo_migracion()` que solo *cuenta* y lista qué cupones de `negocios.cupones` se convertirían (devuelve filas, no escribe). La migración real es un bloque aparte, con respaldo del JSON en `respaldo_cupones_35b`, y **no se corre sin tu OK**. `negocios.cupones` no se borra.

## Qué toca la administradora (cuando exista el SQL)
1. Respaldo (CSV de `negocios`).
2. Ensayo (`BEGIN; … ROLLBACK;`).
3. Correr la sección (interruptor apagado).
4. Probar en el admin con un cupón de prueba.
5. Encender el interruptor solo con tu decisión (después del 12 de dic).

## Preguntas abiertas (decisión tomada, por confirmar)
- ¿El código lo ve el cliente al pulsar "Obtener cupón", o se imprime/manda por WhatsApp? Propuesto: se muestra en pantalla + botón para compartir por WhatsApp.
- ¿Estado `rechazado` además de pendiente/aprobado/vencido? Propuesto: sí.
- Duración máxima 120 días y 3 pendientes por negocio: valores de partida.
- Límite de usos por persona (una sola persona canjeando varias veces): **no** se controla en v1 (no guardamos datos de la persona); el límite global de usos es la protección.
