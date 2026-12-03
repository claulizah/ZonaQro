# ZonaQro

Directorio hiperlocal de negocios, cupones y eventos en Zibatá, Zakia, Juriquilla y El Refugio (Querétaro).

- `index.html`: todo el sitio (se publica con GitHub Pages desde `main`).
- `supabase.sql`: tablas, seguridad (RLS) y funciones de la base de datos.

## Puesta en marcha de la base de datos

1. En Supabase, abre SQL Editor, pega el contenido de `supabase.sql` y ejecútalo.
2. En Authentication, Users, crea tu usuario administradora (correo y contraseña, marcado como confirmado).
3. En Authentication, Sign In / Providers, desactiva "Allow new users to sign up".
4. Entra a `#admin` en el sitio para aprobar solicitudes.

Mientras no haya negocios aprobados en la base, el sitio muestra datos de ejemplo. Con el primer negocio aprobado cambia a datos reales.


## Actualización: horarios, fotos, web, opiniones

Vuelve a correr **todo** `supabase.sql` en Supabase (es idempotente). Agrega:
- horarios estructurados (filtro por día/hora y "Abierto ahora"),
- hasta 3 fotos por negocio (bucket `fotos`),
- pregunta de página web y prospectos mimx (solo con consentimiento),
- correo opcional y motivo de rechazo,
- opiniones moderadas (tabla `resenas`),
- columnas privadas: el público ya no puede leer correo, interés mimx ni WhatsApp de quien opina.


## Reclutamiento de negocios (admin → Reclutamiento)

Flujo para invitar negocios que todavía no se registran:

1. **Agregar prospecto**: negocio, WhatsApp (10 dígitos; acepta +52, espacios y guiones), zona, ola o campaña (opcional; si va vacía se usa `rec-<zona>`) y nota.
2. **Mensaje listo**: el botón abre WhatsApp con un mensaje corto (ZonaQro es gratis, sin compromiso, con enlace y salida fácil: "dímelo y no te vuelvo a escribir"). El enlace lleva `utm_source=whatsapp&utm_medium=reclutar&utm_campaign=<ola>`, así que en **Métricas → Campañas** se ve cuántos entraron y se registraron por ola. Si el WhatsApp ya tiene ficha aprobada en ZonaQro, el mensaje enlaza a esa ficha.
3. **Seguimiento**: nuevo → contactado (al abrir WhatsApp, con fecha) → respondió / registrado / no le interesa. A los **5 días** sin respuesta sale **un solo** recordatorio; después ya no se insiste. "No le interesa" deja al prospecto marcado para no volver a escribirle. Si ya se escribió a 10 prospectos en un día, el admin sugiere pausar.

Base de datos: **sección 33** de `supabase.sql` (tabla `prospectos`, solo la administradora). Si no se ha corrido, la pestaña lo avisa. Son números de terceros: úsalos solo para esta invitación y borra a quien lo pida (retención y aviso: por confirmar con revisión legal).


## Página para negocios (`#negocios`)

Es la página a la que apuntan los anuncios y los mensajes de reclutamiento. Muestra el título "Aparece gratis en ZonaQro", tres beneficios en tres líneas, un **ejemplo de ficha** (negocio inventado, marcado como ejemplo y sin enlaces), el **registro corto**, "Qué te llevas", "Cómo funciona" y preguntas frecuentes. No habla de mimx ni de precios (lo cubre una prueba).

- **Registro corto**: nombre, WhatsApp, zona, categoría y cómo atiende (local, a domicilio o desde casa). Crea una solicitud *pendiente* con lo mínimo; después se completan horario y fotos con el enlace personal (admin → Pedir datos). Usa el mismo filtro anti-spam (campo escondido y 2.5 s mínimo) y los mismos límites de la base (SQL 29). No requiere SQL nuevo.
- **Formulario completo**: sigue en `#registrar` (hay un enlace desde la página).
- **Medición por ola**: el enlace puede traer `?utm_source=…&utm_medium=…&utm_campaign=…`. El sitio guarda la etiqueta 7 días (primer contacto gana) y la manda al registrar, ya sea con el formulario corto o con el completo; se ve en **Métricas → Campañas**. **Límites de las etiquetas**: fuente 20 letras, medio 12 y campaña 24 (minúsculas, números, guion y guion bajo); si te pasas, el sitio las recorta (por eso se usa `utm_medium=reclutar`).


## Reclamar una ficha (negocios agregados por ZonaQro)

Las fichas "Agregado por ZonaQro" muestran **¿Es tu negocio? Reclámalo**. El dueño deja su WhatsApp (y, si quiere, su nombre) y acepta el aviso de privacidad; no se publica nada y la ficha no cambia.

1. **Admin → Reclamos** (también sale en "Hoy toca"): cada reclamo aparece como *Reclamo pendiente*, con dos botones de WhatsApp: **confirmar con el WhatsApp que ya está en la ficha** (lo más seguro) o escribir a quien reclama.
2. **Aprobar y verificar**: pide confirmación; marca la ficha como verificada (la palomita que ya existe) y deja el reclamo aprobado. Después ofrece **Enviar enlace de edición** al WhatsApp de quien reclamó. **Rechazar** guarda un motivo que solo ves tú.
3. Solo se puede reclamar una ficha aprobada, agregada por ZonaQro, que no sea de referencia y que aún no esté verificada. Límites: un reclamo pendiente por negocio y WhatsApp, 3 por WhatsApp al día y 20 por hora, más el campo escondido y los 2.5 s mínimos.

Base de datos: **sección 34** de `supabase.sql` (tabla `reclamos`; el público solo puede insertar, nunca leer). Si no se ha corrido, la ficha ofrece reclamar por WhatsApp con el nombre del negocio y el admin avisa que falta.


## Material para compartir

- **Imagen por zona** (`og/<zona>.png`, 1200 x 630; estilo editorial: crema, serifa y un solo verde). Se genera a mano con `node scripts/generar-og.js` (necesita Playwright) cuando cambie la lista de zonas o el diseño, y las imágenes se guardan en el repo.
- **Página por zona** (`/z/<zona>/`), la genera cada día `scripts/generar-paginas.js` junto con las páginas de negocios. Lleva la imagen de su zona para que se vea al pegar el enlace en WhatsApp o Facebook. Si la zona está activa (3 negocios con ficha completa) se indexa y lleva a sus negocios (`/?zona=<Zona>#directorio`); si no, lleva `noindex`, invita a registrar negocios y no presume cifras. Los botones conservan las etiquetas `utm_*` del enlace con el que llegaron.
- **Enlaces `?zona=`**: `https://zonaqro.com/?zona=Juriquilla` deja elegida esa zona (si no existe, se ignora).
- **Admin → Compartir**: por zona, un texto para vecinos y otro para negocios, listos para copiar (corto, gratuito, sin emojis), con el enlace de la zona y `utm_source=grupo&utm_medium=vecinal&utm_campaign=<ola>`. Revisa las reglas de cada grupo y publica una sola vez. Los textos son propuestos: edítalos en `index.html` (`textoVecinos` y `textoNegocios`) si quieres otro tono.
- **Compartir mi ficha**: en el enlace personal de edición, el negocio con ficha publicada ve un botón para mandarla por WhatsApp (o copiar el texto), con `utm_source=compartir&utm_medium=negocio`.

## SEO local (páginas por categoría, zona y eventos)

`scripts/generar-paginas.js` (lo corre `paginas.yml` a diario y a mano) genera, solo con datos públicos:

- `/n/…` ficha de cada negocio completo (LocalBusiness + migas de pan).
- `/z/<zona>/` zona (indexable solo si tiene 3 fichas completas; si no, `noindex`).
- `/c/<categoría>/` y `/z/<zona>/<categoría>/`: solo existen con **3 o más** negocios con ficha completa (`MIN_LISTA`).
- `/eventos/`: solo si hay eventos aprobados próximos y completos (Event con fecha, hora si es real, gratis → oferta $0).
- `sitemap.xml` solo con páginas que existen e indexables; `robots.txt`.

Las listas no publican teléfonos. Prueba: `node tests/seo.js` (no toca Supabase). Sin SQL.


## Runbook (operación, respaldo y reversa)

### 1. Orden del SQL
`supabase.sql` es **un solo archivo en secciones numeradas, todas idempotentes**: correrlo completo otra vez no rompe nada. Reglas:

1. Las secciones nuevas se agregan **al final**, en orden numérico. Nunca se editan las ya corridas (si algo cambia, va en una sección nueva).
2. Cada sección trae arriba qué hace y qué pasa si no se corre (el sitio avisa con un mensaje claro en el admin y degrada sin romperse), y al final **DESHACER** con el SQL para revertirla.
3. Para correr una sola sección: pega solo ese bloque en SQL Editor. Para ensayar sin dejar nada: `BEGIN;` + bloque + `ROLLBACK;`.
4. Antes de producción el archivo completo se corre **dos veces** en un Postgres local (roles `anon` y `authenticated`, y los esquemas `auth` y `storage` simulados) y debe terminar sin error las dos veces.
5. Cada PR dice si lleva SQL y lo marca **"para ejecutar a mano"**: el SQL lo corre la administradora, nunca el CI.
6. **"Ejecutada" se comprueba, no se recuerda**: después de correr cualquier sección, corre `docs/verificar-sql.sql` (sección 11) y confirma `true`. Toda sección nueva de `supabase.sql` trae su fila en esa consulta (`tests/sql.js` lo exige).

Secciones que **tocan datos existentes** (más cuidado y respaldo antes): **27** (renombra ids de negocios; deja copia en `respaldo_ids_27`). Las demás solo agregan columnas, tablas, funciones o políticas.

### 2. Respaldo antes de correr SQL
- Exporta a CSV las tablas con datos reales: `negocios`, `eventos`, `resenas`, `ediciones`, `metricas`, `prospectos`, `reclamos`, `gastos_campana` y, si ya existe, `correos` (Supabase → Table Editor → la tabla → Export, o SQL Editor → resultado → Download CSV).
- Si tu plan de Supabase incluye respaldos automáticos, anota la fecha del último en la checklist. **Por confirmar**: qué plan tiene el proyecto y cuántos días de respaldo guarda.
- Guarda los CSV fuera del repositorio (contienen datos de terceros; nunca los subas a GitHub).

### 3. Deshacer
- **SQL**: el bloque DESHACER de la sección (por ejemplo, la 34: `drop table public.reclamos;`). Si borra datos, exporta antes el CSV.
- **Sitio**: GitHub → Pulls → el PR mezclado → **Revert**; se crea un PR que deja `main` como estaba. Pages publica solo desde `main`.
- **Páginas estáticas** (`/n`, `/z`, `/c`, `/eventos`, `sitemap.xml`): se regeneran solas cada día; si un cambio las dañó, corrige `scripts/generar-paginas.js` y corre el workflow a mano.

### 4. Despliegue
- El sitio se publica con **GitHub Pages desde `main`** (dominio en `CNAME`). No hay paso de build.
- Workflow **Actualizar páginas para Google** (`paginas.yml`): corre cada día y a mano (Actions → el workflow → Run workflow). Lee solo datos públicos de Supabase y hace commit de `n/ z/ c/ eventos/ sitemap.xml robots.txt`.
- Antes de mezclar un PR: suites en verde, `main` actualizado dentro de la rama y, si lleva SQL, el SQL ya corrido o el sitio degradando bien sin él.
- **En cada despliegue** (y después de correr SQL): corre `docs/verificar-sql.sql` en Supabase y anota qué secciones salen `false`; solo se acepta un `false` en algo que el PR dice explícitamente que aún no se corre (sección 11).

### 5. Pruebas
```bash
npm install --no-save playwright@1.63.0 axe-core@4.10.2
npx playwright install chromium
for f in tests/*.js; do node "$f" || echo "FALLÓ $f"; done
```
Todas usan Supabase y WhatsApp simulados (nada llega a internet) y revisan 390 px (celular) y 1280 px (escritorio). `tests/accesibilidad.js` corre axe-core en todas las vistas públicas. Cada regla nueva debe traer una prueba que **falle** si se rompe la regla.

### 6. Si falla CI (workflow Pruebas)
1. Abre el job → el grupo del archivo que falló (`tests/<nombre>.js`) → busca la línea con `✗`.
2. Reprodúcelo en local con `node tests/<nombre>.js`.
3. Si falla solo en CI: casi siempre es un tiempo (el formulario exige 2.5 s antes de enviar) o `main` cambió. Actualiza la rama contra `main` y repite.
4. Nunca se salta ni se borra una prueba para ponerlo en verde.

### 7. Ola de reclutamiento
Admin → **Reclutamiento** (sección 33): agrega prospectos (negocio, WhatsApp, zona, ola), manda el mensaje listo por WhatsApp, y el seguimiento pasa de *nuevo* a *contactado* y a *respondió / registrado / no le interesa*. Un solo recordatorio a los 5 días; "no le interesa" no vuelve a recibir mensajes. El avance por ola se ve en **Métricas → Campañas** (etiquetas `utm_*`). Lista de la ola: la que vive en la tabla `prospectos` (no está en el repositorio, son números de terceros).

### 8. Cómo se alimentan los eventos sugeridos
`eventos-sugeridos.json` lo actualiza una tarea programada semanal (lunes, hora de la Ciudad de México): busca eventos de las próximas 6 semanas en fuentes públicas, quita los pasados y evita duplicados, y hace commit **"Eventos sugeridos: revisión semanal"** directo a `main` (es la única escritura automática a `main` aparte de las páginas). Nada se publica solo: se aprueban en Admin → **Sugeridos**. Si una semana falla, el JSON queda como estaba; revisa la última ejecución de la tarea programada.

### 9. Prueba rápida después de publicar (smoke test, 5 minutos)
1. `zonaqro.com` abre sin la franja "Versión de prueba" y sin ejemplos; inicio, Directorio, Promos, Eventos y Vecinos cargan.
2. Una ficha abre y su botón de WhatsApp abre `wa.me` (no mandes nada).
3. Desconecta internet y recarga: sale "No pudimos cargar la información" con **Reintentar**; al volver la conexión se recupera.
4. En `#admin` entra con tu usuario: ninguna pestaña dice "Falta correr la sección N" que ya hayas corrido.
5. Manda un registro corto de prueba (nombre **PRUEBA**, tu propio WhatsApp): aparece en **Solicitudes**; recházalo con motivo y bórralo.
6. `sitemap.xml` y una página `/n/…` abren; el sitemap solo lista páginas que existen.

### 10. Checklist go/no-go (viernes 5 de diciembre)
Marca cada punto; un "no" en los cuatro primeros es **no-go**.

- [ ] **Suites**: las 11+ suites pasan en `main` (último run de *Pruebas* en verde).
- [ ] **SQL idempotente**: `supabase.sql` completo corrido dos veces en Postgres local, sin error; las secciones nuevas ya corridas en Supabase o el sitio degrada bien sin ellas.
- [ ] **SQL realmente aplicado** (puntos 1 a 4 son no-go si fallan): `docs/verificar-sql.sql` corrido en Supabase **hoy** y la fila `TODAS` en `true`; cualquier `false` está justificado por escrito (sección 11). Guarda la captura de la fecha.
- [ ] **Respaldo reciente**: CSV de las tablas con datos reales de menos de 24 horas (sección 2) y fecha del último respaldo automático anotada.
- [ ] **Smoke test** (sección 9) hecho sobre producción, sin pasos fallidos.
- [ ] **Plan de reversa**: sabes cuál fue el último commit bueno de `main`, qué PR revertir y qué SQL de DESHACER aplica (sección 3).
- [ ] **Privacidad**: aviso de privacidad redactado y enlazado (**por confirmar**); retención de números de prospectos revisada por una persona del área legal (**por confirmar**); ninguna página pública muestra correos.
- [ ] **Accesibilidad**: `tests/accesibilidad.js` en verde; Lighthouse móvil ≥ 90 en las vistas públicas (si alguna queda debajo, anota la causa y la decisión).
- [ ] **Textos de WhatsApp y de grupos** revisados por una persona (**por confirmar**); sin promesas ni precios.
- [ ] **Congelamiento**: del 4 al 12 de dic solo correcciones en `main`; lo nuevo se queda en ramas sin mezclar.
- [ ] **Fecha**: lanzamiento sábado 12 de dic (respaldo: sábado 19 de dic).

### 11. Verificar qué SQL está aplicado de verdad (`docs/verificar-sql.sql`)
Una sola consulta de **solo lectura**: devuelve una fila por sección de `supabase.sql` (1 a 35, y las partes 29a a 29e, más la 36) con `true`/`false`, y una fila final `TODAS`. No mira lo que "se recuerda haber corrido": revisa objetos reales (tablas, columnas, restricciones, funciones, triggers, políticas y permisos).

1. Supabase → SQL Editor → New query → pega todo `docs/verificar-sql.sql` → Run.
2. Lee la columna `aplicada`. Un `false` en una sección que debía estar corrida = córrela (con ensayo `BEGIN; … ROLLBACK;`) y vuelve a ejecutar la consulta hasta ver `true`.
3. **Cuándo**: después de correr cualquier SQL, en cada despliegue y en el checklist go/no-go (sección 10).
4. **Qué significa cada `false`**: la fila dice qué se comprobó (por ejemplo "29a: límites de envío = 3 triggers + `limitar_envios()` + regla de id"). Falla si falta cualquiera de esas piezas.
5. **Falsos esperados**: la **36** (permisos de tabla) y las partes **29a, 29c y 29e** salen `false` hasta que las corras; la **29d** también, hasta que corra la 36. Anota la fecha en que dejaron de serlo.
6. **Al agregar una sección** a `supabase.sql`, agrega su fila en la consulta. `tests/sql.js` falla si una sección no tiene fila.

Esto prueba que las piezas existen; no prueba que el sitio las use bien. Después de la consulta, haz el smoke test (sección 9).
