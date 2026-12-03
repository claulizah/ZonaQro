# Cuponera v1: propuesta de tablas y reglas de RLS (versión 2, con tus ajustes)

Estado: **solo propuesta, aprobada con ajustes; el código se escribe cuando apruebes esta versión.** No hay SQL ejecutable todavía. No se mezcla antes del 12 de dic. Lo marcado **(por confirmar)** es un valor de partida que puedes cambiar.

## Cambios respecto a la versión 1
1. **Código único por persona** al pulsar "Obtener cupón" (tabla `cupon_emitidos`, de un solo uso, sin datos personales), con tope de emisiones por cupón y por periodo. El canje valida y marca ese código. Métricas: obtenidos vs canjeados.
2. **Todas las fechas en `America/Mexico_City`**, no en UTC (vigencias, topes por periodo y comparaciones).
3. Columna **`destacado`** (booleano, solo admin) para patrocinios.
4. Admin: al aprobar o rechazar, botón **"Copiar mensaje"** para avisar al negocio por WhatsApp.
5. Preguntas abiertas resueltas: código en pantalla con botón de compartir por WhatsApp; estado `rechazado`; 120 días máximo y 3 pendientes por negocio.

## Lo que ya existe
Hoy los cupones viven como lista dentro de cada negocio (`negocios.cupones`, JSON con título, detalle, código y vigencia). El público los ve en la ficha y en Promos; se cuentan vistas (`metricas.tipo = 'cupon'`). No hay estados, topes, emisión por persona ni canje. La cuponera v1 los pasa a tablas propias.

## Interruptor (apagado)
Tabla `config(clave text primary key, valor jsonb, updated_at)`.
- Fila inicial: `('cuponera_activa', 'false')`.
- Lectura pública **solo** de claves en lista blanca (`cuponera_activa`); escritura solo administradora.
- Apagado: la sección **Descuentos** no aparece, `cupones` no devuelve filas al público y `obtener_cupon()` / `canjear_cupon()` rechazan. El sitio sigue mostrando los cupones viejos de `negocios.cupones` como hoy.
- Encender o apagar = una fila (`update config set valor = 'true' where clave = 'cuponera_activa'`). Apagar es reversa inmediata y no borra nada.

## Zona horaria (America/Mexico_City)
- En la base: función `hoy_mx()` = `(now() at time zone 'America/Mexico_City')::date`. **Toda** comparación de vigencia usa `hoy_mx()`; `vigente_desde` y `vigente_hasta` son fechas **de la Ciudad de México** (el cupón vale hasta las 23:59 del día indicado, hora de allá).
- Los periodos de los topes (`dia`, `semana`, `mes`) se calculan con `date_trunc(…, now() at time zone 'America/Mexico_City')`. La semana empieza en lunes.
- En el sitio: una sola función `hoyMx()` con `Intl.DateTimeFormat('en-CA', {timeZone:'America/Mexico_City'})`, usada por la cuponera (no `hoyISO()`, que usa la hora del navegador). Los tiempos guardados (`emitido_at`, `canjeado_at`) son `timestamptz`; solo los días se interpretan en hora de la Ciudad de México.
- Pruebas planeadas con reloj fijado: 31 dic 23:30 hora de México (que ya es 1 ene en UTC) sigue vigente; 1 ene 00:10 de México ya venció; y lo mismo para el cambio de periodo en la medianoche de México.

## Tabla `cupones`
| columna | tipo | regla |
|---|---|---|
| `id` | uuid, pk | `gen_random_uuid()` |
| `negocio_id` | text, fk → `negocios(id)` | `on delete cascade on update cascade` |
| `titulo` | text | 3 a 80 letras |
| `detalle` | text | hasta 200 |
| `codigo` | text | **prefijo** del cupón: `^[A-Z0-9]{3,8}$`, único por negocio (`unique (negocio_id, codigo)`) |
| `vigente_desde`, `vigente_hasta` | date | fechas de la Ciudad de México; `vigente_hasta >= vigente_desde`; máximo 120 días de duración |
| `limite_usos` | integer, nulo = sin límite | `> 0`; máximo de **canjes** |
| `usos` | integer, default 0 | canjes hechos; solo lo cambia `canjear_cupon()`; check `usos <= limite_usos` |
| `tope_total` | integer, nulo = sin tope | `> 0`; máximo de códigos **emitidos** en toda la vida del cupón |
| `tope_periodo` | integer, nulo = sin tope | `> 0`; máximo de códigos emitidos por periodo |
| `periodo` | text | `dia` · `semana` · `mes` (por defecto `dia`) |
| `estado` | text | `pendiente` · `aprobado` · `vencido` · `rechazado` |
| `destacado` | boolean, default false | **solo la administradora** lo cambia (patrocinios) |
| `motivo` | text | nota interna del rechazo, solo admin |
| `created_at`, `aprobado_at` | timestamptz | los pone el servidor |

**Valores de partida (por confirmar):** si el negocio no pide topes, la función los llena con `tope_periodo = 30` por `dia` y `tope_total = 500`. Siempre hay un tope: nada queda sin límite por omisión.

**Vencido**: no depende de una tarea programada. Se calcula en la vista `cupones_vigentes` (`vigente_hasta < hoy_mx()`, o `usos >= limite_usos`, o `emitidos >= tope_total`); `estado = 'vencido'` solo lo pone la administradora o una función diaria opcional.

### RLS de `cupones`
1. **Público (anon)**: `select` solo de filas `aprobado`, en vigencia (`hoy_mx()`), con cupo disponible, de negocios aprobados, **y** con el interruptor encendido. Columnas (grant por columna): `id, negocio_id, titulo, detalle, vigente_hasta, destacado`. El prefijo `codigo`, los topes y `motivo` **no** son públicos.
2. **Público**: sin `insert`, `update` ni `delete` directos.
3. **Administradora**: `all` con `es_admin()`; es la única que puede cambiar `destacado`, `estado` y los topes.
4. **Negocio con su enlace personal (token)**: crea cupones con `crear_cupon(p_token, …)` (`security definer`): entran siempre `pendiente`, con `destacado = false` y topes dentro de un máximo (por confirmar: 200 por periodo); límites de 3 pendientes por negocio y 10 creados por día; no toca `usos`, `estado` ni `destacado`. Nadie se aprueba solo.

## Código único por persona: `cupon_emitidos`
Flujo: en la ficha o en Promos la persona pulsa **Obtener cupón**; el sitio llama `obtener_cupon(p_cupon uuid)` y muestra **en pantalla** su código (más un botón para compartirlo por WhatsApp). El negocio lo valida y lo canjea.

| columna | tipo | regla |
|---|---|---|
| `id` | uuid, pk | |
| `cupon_id` | uuid, fk → `cupones(id)` | `on delete cascade` |
| `codigo` | text, **único global** | prefijo del cupón + `-` + 6 caracteres al azar de un alfabeto sin ambiguos (sin `0 O 1 I L`); ej. `PAN-K7P4XM` |
| `emitido_at` | timestamptz | lo pone el servidor |
| `periodo_ini` | date | inicio del periodo en hora de México (para contar topes) |
| `canjeado_at` | timestamptz, nulo | lo marca `canjear_cupon()`; **un código se canjea una sola vez** |

- **Sin datos personales**: no se guarda IP, navegador, teléfono, correo ni identificador del dispositivo. La función no escribe ningún registro propio de visitante.
- **`obtener_cupon()`** (`security definer`, ejecutable por anon): rechaza si el interruptor está apagado, el cupón no está aprobado/vigente, o se alcanzó `tope_total` o `tope_periodo`. Bloquea la fila del cupón mientras cuenta, para que dos personas al mismo tiempo no pasen del tope. Devuelve solo el código. Mensajes de error genéricos.
- **Anti-abuso sin datos personales**: además de los topes del cupón, máximo 10 emisiones por cupón por minuto y 120 por hora en total. El sitio guarda el código ya obtenido en el navegador (para volver a mostrarlo sin pedir otro), pero **eso no es una protección**: quien quiera pedir códigos en masa solo se frena con los topes. Es la razón de que siempre haya un tope.
- **Perder el código**: si la persona borra los datos del navegador no puede recuperarlo (no sabemos quién es); puede pedir otro mientras haya cupo.
- **RLS**: anon sin ningún `select`, `insert`, `update` ni `delete` directo; administradora `all`; el negocio ve solo conteos con `mis_cupones(p_token)`.

## Canje manual
El negocio abre su enlace personal, escribe (o escanea) el código de la persona y pulsa **Canjear**.
- `canjear_cupon(p_token text, p_codigo text)` (`security definer`): valida token → negocio; busca el código en `cupon_emitidos` de **un cupón de ese negocio**; exige cupón `aprobado`, vigente (`hoy_mx()`) y con `usos < limite_usos`; marca `canjeado_at = now()` **solo si estaba nulo** (`update … where canjeado_at is null returning`) e incrementa `usos` en la misma transacción. Un código usado, ajeno o inexistente da el mismo mensaje genérico.
- Máximo 30 intentos por minuto por negocio (mismo patrón que `registrar_clic`).
- **Anular un canje**: solo la administradora (`anular_canje`: `canjeado_at = null` y `usos - 1`), con registro en una tabla de bitácora.

## Métricas
- **Vistas** y **toques**: tipos `cupon_vista` y `cupon_toque` en `registrar_evento` (`ref = cupon id`), con el tope diario de referencias nuevas y el formato validado de la sección 29b.
- **Obtenidos**: `count(*)` de `cupon_emitidos` (fuente de verdad). **Canjeados**: `count(*)` con `canjeado_at` no nulo. **Conversión** = canjeados / obtenidos.
- Admin → Cupones, por cupón: vistas, toques, obtenidos, canjeados, conversión, cupo restante, estado. Incluido en el reporte mensual y en el resumen semanal del negocio.

## Admin: aprobar, rechazar y avisar al negocio
- Botones **Aprobar** / **Rechazar** (con motivo) / **Marcar vencido** / **Destacar**.
- Tras aprobar o rechazar aparece **Copiar mensaje** (se copia; no se manda nada solo) con el WhatsApp del negocio a un toque. Textos de partida **(por confirmar)**, sin promesas ni precios:
  - Aprobado: «Hola, buen día 👋. Tu cupón "{título}" ya está publicado en ZonaQro y vale hasta el {fecha}. Cuando alguien te muestre su código, ábrelo en tu enlace personal para validarlo y canjearlo. ¡Gracias!»
  - Rechazado: «Hola, buen día 👋. Revisamos tu cupón "{título}" y por ahora no pudimos publicarlo: {motivo}. Si quieres lo ajustamos juntos y lo volvemos a enviar. ¡Gracias!»

## Destacados (patrocinios)
`destacado = true` sube el cupón al inicio de Promos y de la ficha, con la etiqueta visible **"Destacado"** (por confirmar la palabra; recomiendo que sea siempre visible para que no se confunda con contenido orgánico). Solo la administradora lo activa; no hay forma pública ni del negocio de ponerlo. No se publican precios ni condiciones comerciales en el sitio.

## Migración de los cupones actuales (nada se toca hasta que lo apruebes)
Función de **ensayo** `cuponera_ensayo_migracion()` que solo *cuenta* y lista qué cupones de `negocios.cupones` se convertirían (devuelve filas; no escribe). La migración real es un bloque aparte, con respaldo del JSON en `respaldo_cupones_35b`, y **no se corre sin tu OK**. `negocios.cupones` no se borra.

## Retención (por confirmar)
`cupon_emitidos` no guarda datos personales, pero crece. Propuesta: borrar los emitidos no canjeados 90 días después del vencimiento del cupón, y conservar los canjeados solo como conteo en `cupones.usos`. Función manual; no se programa nada sin tu aprobación.

## Qué toca la administradora (cuando exista el SQL)
1. Respaldo (CSV de `negocios`).
2. Ensayo (`BEGIN; … ROLLBACK;`).
3. Correr la sección (interruptor apagado).
4. Probar en el admin con un cupón de prueba y un canje de prueba.
5. Encender el interruptor solo con tu decisión (después del 12 de dic).

## Pruebas planeadas (se escriben con el código)
Cada una debe fallar si se rompe la regla: interruptor apagado (nada visible ni emisible); `codigo` y topes no públicos; `destacado` no editable por el negocio; código de un solo uso; dos canjes simultáneos; tope total y por periodo (incluyendo el cambio de día a medianoche de México); vigencia con reloj en 31 dic 23:30 y 1 ene 00:10 de México; códigos ajenos o inexistentes con el mismo mensaje; anon sin lectura de `cupon_emitidos`; botón Copiar mensaje; obtenidos vs canjeados en el admin; 390 y 1280 px.

## Decisiones cerradas
Código por persona de un solo uso · fechas en hora de la Ciudad de México · `destacado` solo admin · Copiar mensaje en el admin · código en pantalla con compartir por WhatsApp · estado `rechazado` · 120 días máximo · 3 pendientes por negocio.

## Preguntas abiertas (valor de partida, por confirmar)
- Topes por omisión: 30 por día y 500 en total; máximo que un negocio puede pedir: 200 por periodo.
- Etiqueta del cupón destacado: "Destacado".
- Retención de emitidos no canjeados: 90 días después del vencimiento.
- Un mismo código de cupón mostrado en pantalla y compartido por WhatsApp puede reenviarse a otra persona: v1 no lo impide (es de un solo uso, así que solo lo aprovecha quien lo canjee primero).
