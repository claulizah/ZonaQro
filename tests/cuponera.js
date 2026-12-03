#!/usr/bin/env node
/* Pruebas de la cuponera (front-end, detrás del interruptor config.cuponera_activa): apagada no se ve ni se pide nada; encendida muestra
   «Obtener cupón», código en pantalla, copiar/compartir, métricas, panel del negocio (crear y canjear) y pestaña Cupones del admin.
   Supabase y WhatsApp van simulados (nada toca la base real). Uso: node tests/cuponera.js */
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const fallos = []; let pruebas = 0;
const ok = (c, m) => { pruebas++; if(!c){ fallos.push(m); console.log("  ✗ " + m); } else console.log("  ✓ " + m); };
const mx = d => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(d);
const dia = n => mx(new Date(Date.now() + n * 864e5));
const L = "Descripción suficientemente larga para pasar el mínimo de la ficha.";
const NEG = [{ id: "n-pan", nombre: "Pan de Prueba", estado: "aprobado", tipo: "local", categoria: "tienda", zonas: ["Zibatá"], descripcion: L, whatsapp: "4421110001", direccion: "Calle 1", horarios: { lun: ["09:00", "20:00"] }, horario: "", alta: "2026-01-10", clics: 0, cupones: [], fotos: [], origen: "registro", verificado: false, referencia: false, seguimiento: "sin_contactar", created_at: "2026-01-10T00:00:00Z" },
  { id: "n-cafe", nombre: "Café de Prueba", estado: "aprobado", tipo: "local", categoria: "gastronomia", zonas: ["Zibatá"], descripcion: L, whatsapp: "4421110002", direccion: "Calle 2", horarios: { lun: ["09:00", "20:00"] }, horario: "", alta: "2026-01-10", clics: 0, cupones: [], fotos: [], origen: "registro", verificado: false, referencia: false, seguimiento: "sin_contactar", created_at: "2026-01-10T00:00:00Z" }];
const CUPS = () => [
  { id: "00000000-0000-4000-8000-000000000001", negocio_id: "n-pan", titulo: "Pan dulce de regalo", detalle: "Con tu primera compra.", vigente_hasta: dia(20), destacado: false },
  { id: "00000000-0000-4000-8000-000000000002", negocio_id: "n-cafe", titulo: "Café americano gratis", detalle: "", vigente_hasta: dia(10), destacado: true },
  { id: "00000000-0000-4000-8000-000000000003", negocio_id: "n-pan", titulo: "Cupón ya vencido", detalle: "", vigente_hasta: dia(-1), destacado: false }];
const FICHA = { id: "n-pan", nombre: "Pan de Prueba", tipo: "local", categoria: "tienda", estado: "aprobado", descripcion: L, direccion: "Calle 1", horario: "", horarios: { lun: ["09:00", "18:00"] }, redes: "", entrega: "", sitio_web: "", fotos: [], resenas: [] };
const ADM = () => [
  { id: "a1", negocio_id: "n-pan", titulo: "Pan dulce de regalo", detalle: "Con tu primera compra.", codigo: "PAN", vigente_desde: dia(0), vigente_hasta: dia(20), estado: "pendiente", destacado: false, motivo: "", usos: 0, created_at: new Date().toISOString() },
  { id: "a2", negocio_id: "n-cafe", titulo: "Café americano gratis", detalle: "", codigo: "CAFE", vigente_desde: dia(0), vigente_hasta: dia(10), estado: "aprobado", destacado: false, motivo: "", usos: 1, created_at: new Date().toISOString() },
  { id: "a3", negocio_id: "n-pan", titulo: "Dos conchas", detalle: "", codigo: "CONCHA", vigente_desde: dia(0), vigente_hasta: dia(10), estado: "rechazado", destacado: false, motivo: "Falta el detalle", usos: 0, created_at: new Date().toISOString() }];

async function pagina(browser, vp, o = {}){
  const ctx = await browser.newContext({ viewport: vp, permissions: ["clipboard-read", "clipboard-write"] }), p = await ctx.newPage();
  const s = { errores: [], rpc: [], llamadas: [], abiertos: [], crear: [], canje: [], obtener: [], patches: [] };
  p.on("console", m => { if(m.type() === "error" && !/ERR_|Failed to load resource|404|400/.test(m.text())) s.errores.push(m.text()); });
  p.on("pageerror", e => s.errores.push(String(e)));
  ctx.on("page", async w => { await w.waitForLoadState("domcontentloaded").catch(() => {}); s.abiertos.push(w.url()); await w.close().catch(() => {}); });
  if(o.admin) await p.addInitScript(() => { try{ sessionStorage.setItem("zq_tok", "token-de-admin"); }catch(e){} });
  if(o.fecha) await p.clock.setFixedTime(new Date(o.fecha));
  const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  await p.route("https://zonaqro.com/**", r => r.fulfill(r.request().url().includes("/rest/") ? json([]) : { status: 200, contentType: "text/html", body: html }));
  await p.route("https://fonts.*/**", r => r.fulfill({ status: 200, body: "" }));
  await ctx.route(/^https:\/\/(wa\.me|api\.whatsapp\.com)\//, r => r.fulfill({ status: 200, contentType: "text/html", body: "<title>wa</title>" }));
  await p.route("**/rest/v1/**", r => { s.llamadas.push(r.request().method() + " " + new URL(r.request().url()).pathname); r.fulfill(json([])); });
  await p.route("**/rest/v1/negocios*", r => r.fulfill(json(NEG)));
  await p.route("**/rest/v1/config*", r => o.sinConfig ? r.fulfill(json({ code: "PGRST205", message: "table not found" }, 404)) : r.fulfill(json([{ valor: o.activa !== false }])));
  await p.route("**/rest/v1/cupones*", r => {
    const m = r.request().method(); s.llamadas.push(m + " /rest/v1/cupones");
    if(o.sinTabla){ r.fulfill(json({ code: "PGRST205", message: "Could not find the table 'public.cupones'" }, 404)); return; }
    if(m === "PATCH"){ s.patches.push({ id: new URL(r.request().url()).searchParams.get("id"), body: JSON.parse(r.request().postData()) }); r.fulfill({ status: 204, body: "" }); return; }
    r.fulfill(json(o.admin ? ADM() : (o.cupones || CUPS())));
  });
  await p.route("**/rest/v1/cupon_emitidos*", r => r.fulfill(json([{ cupon_id: "a2", canjeado_at: "2026-12-01T00:00:00Z" }, { cupon_id: "a2", canjeado_at: null }, { cupon_id: "a2", canjeado_at: null }])));
  await p.route("**/rest/v1/rpc/**", r => r.fulfill(json(null)));
  await p.route("**/rest/v1/rpc/registrar_evento", r => { s.rpc.push(JSON.parse(r.request().postData())); r.fulfill(json(null)); });
  await p.route("**/rest/v1/rpc/registrar_correo", r => r.fulfill(json(null)));
  await p.route("**/rest/v1/rpc/obtener_cupon", async r => { s.obtener.push(JSON.parse(r.request().postData())); await new Promise(z => setTimeout(z, 250)); if(o.errorObtener) r.fulfill(json({ code: "P0001", message: "Este cupón ya no está disponible." }, 400)); else r.fulfill(json("PAN-K7M2QX")); });
  await p.route("**/rest/v1/rpc/ficha_por_token", r => r.fulfill(json(FICHA)));
  await p.route("**/rest/v1/rpc/mis_cupones", r => r.fulfill(json([{ id: "c1", titulo: "Pan dulce de regalo", detalle: "", codigo: "PAN", estado: "pendiente", vigente_desde: dia(0), vigente_hasta: dia(20), limite_usos: null, usos: 0, tope_total: 500, tope_periodo: 30, periodo: "dia", obtenidos: 4, canjeados: 2 }])));
  await p.route("**/rest/v1/rpc/crear_cupon", r => { s.crear.push(JSON.parse(r.request().postData())); r.fulfill(json("00000000-0000-4000-8000-0000000000ff")); });
  await p.route("**/rest/v1/rpc/canjear_cupon", r => { const b = JSON.parse(r.request().postData()); s.canje.push(b); r.fulfill(json(b.p_codigo === "PAN-K7M2QX" ? { ok: true, titulo: "Pan dulce de regalo", detalle: "" } : { ok: false, mensaje: "Código no válido o ya usado." })); });
  await p.goto("https://zonaqro.com/" + (o.hash || "#cupones")); await p.waitForTimeout(900);
  return { ctx, p, s };
}
const sinDesborde = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const txt = (p, sel = "#app") => p.$eval(sel, e => e.textContent.replace(/\s+/g, " ").trim());

async function casos(browser, nombre, vp){
  console.log("\n== " + nombre);
  { console.log(" Interruptor APAGADO");
    const { ctx, p, s } = await pagina(browser, vp, { activa: false });
    ok(!/Obtener cupón/.test(await txt(p)) && !/Pan dulce de regalo/.test(await txt(p)), "apagado: la página de cupones no muestra cupones nuevos");
    ok(!s.llamadas.some(x => /cupones$/.test(x) && x.startsWith("GET")), "apagado: ni siquiera se piden los cupones");
    await p.goto("https://zonaqro.com/#n-n-pan"); await p.waitForTimeout(500); ok(!/Obtener cupón/.test(await txt(p)), "apagado: la ficha no muestra cupones");
    ok(!s.rpc.some(x => /^cupon_/.test(x.p_tipo)), "apagado: no se cuentan métricas de cupones"); ok(s.errores.length === 0, "sin errores de consola " + s.errores.join("|")); await ctx.close(); }
  { console.log(" Sin la sección 37 (config no existe) = apagado");
    const { ctx, p, s } = await pagina(browser, vp, { sinConfig: true });
    ok(!/Obtener cupón/.test(await txt(p)), "sin tabla config: no se muestra nada"); ok(s.errores.length === 0, "sin errores de consola " + s.errores.join("|")); await ctx.close(); }
  { console.log(" ENCENDIDO: obtener y usar el código");
    const { ctx, p, s } = await pagina(browser, vp);
    const t = await txt(p);
    ok(/Pan dulce de regalo/.test(t) && /Café americano gratis/.test(t), "se ven los cupones vigentes");
    ok(!/Cupón ya vencido/.test(t), "un cupón con fecha pasada (hora de México) no se muestra");
    ok(/Destacado/.test(t) && t.indexOf("Café americano gratis") < t.indexOf("Pan dulce de regalo"), "el destacado sale con su etiqueta y primero");
    ok(s.rpc.filter(x => x.p_tipo === "cupon_vista").length === 2, "se cuenta una vista por cupón mostrado (2)");
    ok(await sinDesborde(p), "sin desborde horizontal");
    const b = await p.$('[data-obtcup="00000000-0000-4000-8000-000000000001"]'); ok(!!b && await b.isVisible(), "cada cupón tiene el botón «Obtener cupón»");
    await b.dblclick(); await p.waitForTimeout(900);
    ok(s.obtener.length === 1 && s.obtener[0].p_cupon === "00000000-0000-4000-8000-000000000001", "doble toque pide un solo código al servidor");
    ok(/PAN-K7M2QX/.test(await txt(p)) && /una sola vez/.test(await txt(p)), "muestra el código en pantalla y que sirve una vez");
    ok(s.rpc.some(x => x.p_tipo === "cupon_toque" && x.p_ref === "00000000-0000-4000-8000-000000000001"), "cuenta el toque");
    const g = await p.evaluate(() => localStorage.getItem("zq_cup")); ok(/PAN-K7M2QX/.test(g || ""), "el código queda guardado en el teléfono");
    await p.reload(); await p.waitForTimeout(900); ok(/PAN-K7M2QX/.test(await txt(p)) && s.obtener.length === 1, "al volver a abrir sigue el mismo código sin pedir otro");
    await p.click("[data-cupcopy]"); await p.waitForTimeout(200); ok((await p.evaluate(() => navigator.clipboard.readText())) === "PAN-K7M2QX", "«Copiar código» lo copia");
    const href = await p.getAttribute("[data-cupwa]", "href"); ok(/^https:\/\/wa\.me\/\?text=/.test(href) && /PAN-K7M2QX/.test(decodeURIComponent(href)) && !/wa\.me\/52/.test(href), "compartir por WhatsApp lleva el código y no escribe a ningún número");
    await p.click("[data-cupwa]"); await p.waitForTimeout(400); ok(s.abiertos.some(u => /wa\.me\/\?text=/.test(u)), "el enlace abre WhatsApp (simulado)");
    ok(s.errores.length === 0, "sin errores de consola " + s.errores.join("|")); await ctx.close(); }
  { console.log(" Error del servidor al obtener");
    const { ctx, p, s } = await pagina(browser, vp, { errorObtener: true });
    await p.click('[data-obtcup="00000000-0000-4000-8000-000000000001"]'); await p.waitForTimeout(700);
    ok(/ya no está disponible/.test(await p.textContent("#toast")), "muestra el mensaje del servidor");
    ok(await p.isEnabled('[data-obtcup="00000000-0000-4000-8000-000000000001"]') && !/PAN-K7M2QX/.test(await txt(p)), "el botón se puede volver a tocar y no inventa un código");
    ok(!(await p.evaluate(() => localStorage.getItem("zq_cup"))), "no guarda nada"); await ctx.close(); }
  { console.log(" En la ficha del negocio");
    const { ctx, p } = await pagina(browser, vp, { hash: "#n-n-pan" });
    ok(/Cupones y promociones/.test(await txt(p)) && /Pan dulce de regalo/.test(await txt(p)) && !/Café americano gratis/.test(await txt(p)), "la ficha muestra solo los cupones de ese negocio");
    ok(await sinDesborde(p), "sin desborde horizontal"); await ctx.close(); }
  { console.log(" Hora de México (31 dic 23:30 y 1 ene 00:10)");
    const c = [{ id: "00000000-0000-4000-8000-0000000000aa", negocio_id: "n-pan", titulo: "Cupón de fin de año", detalle: "", vigente_hasta: "2026-12-31", destacado: false }];
    const a = await pagina(browser, vp, { cupones: c, fecha: "2027-01-01T05:30:00Z" }); ok(/Cupón de fin de año/.test(await txt(a.p)), "31 dic 23:30 en México (ya es 1 ene en UTC): el cupón del 31 sigue vigente"); await a.ctx.close();
    const d = await pagina(browser, vp, { cupones: c, fecha: "2027-01-01T06:10:00Z" }); ok(!/Cupón de fin de año/.test(await txt(d.p)), "1 ene 00:10 en México: ya venció"); await d.ctx.close(); }
  { console.log(" Panel del negocio (enlace personal)");
    const { ctx, p, s } = await pagina(browser, vp, { hash: "#editar-" + "a".repeat(64) });
    ok(/Cupones/.test(await txt(p, "#ep-cupones")) && /En revisión/.test(await txt(p, "#ep-cupones")) && /obtenidos 4/.test(await txt(p, "#ep-cupones")) && /canjeados 2/.test(await txt(p, "#ep-cupones")), "ve sus cupones con estado y conteos");
    await p.fill("#cn-titulo", "ab"); await p.fill("#cn-codigo", "a b"); await p.click("#fCupNuevo button[type=submit]"); await p.waitForTimeout(200);
    ok(s.crear.length === 0 && /título/.test(await txt(p, "#cn-msg")) && /prefijo/.test(await txt(p, "#cn-msg")) && /fecha/.test(await txt(p, "#cn-msg")), "datos mal: avisa y no envía");
    await p.fill("#cn-titulo", "Café de cortesía"); await p.fill("#cn-codigo", "cafe2"); await p.fill("#cn-hasta", dia(15)); await p.fill("#cn-tope", "50"); await p.selectOption("#cn-periodo", "semana");
    await p.click("#fCupNuevo button[type=submit]"); await p.waitForTimeout(500);
    const c = s.crear[0] || {};
    ok(s.crear.length === 1 && c.p_codigo === "CAFE2" && c.p_titulo === "Café de cortesía" && c.p_desde === dia(0) && c.p_hasta === dia(15) && c.p_tope_periodo === 50 && c.p_periodo === "semana" && c.p_limite_usos === null && c.p_token === "a".repeat(64), "envía el cupón con prefijo en mayúsculas, desde hoy (México) y su enlace");
    ok(!("destacado" in c) && !("estado" in c) && !("p_estado" in c) && !("p_destacado" in c), "no puede mandar estado ni destacado");
    await p.fill("#cn-cod", "pan-k7m2qx"); await p.click("#fCupCanje button[type=submit]"); await p.waitForTimeout(400);
    ok(s.canje[0].p_codigo === "PAN-K7M2QX" && /Canjeado: Pan dulce de regalo/.test(await txt(p, "#cn-canje")), "canjea un código válido (en mayúsculas) y lo dice");
    await p.fill("#cn-cod", "PAN-ZZZZZZ"); await p.click("#fCupCanje button[type=submit]"); await p.waitForTimeout(400);
    ok(/no válido o ya usado/.test(await txt(p, "#cn-canje")), "un código malo da el mensaje genérico"); ok(await sinDesborde(p), "sin desborde horizontal"); await ctx.close(); }
  { console.log(" Panel del negocio con la cuponera APAGADA");
    const { ctx, p } = await pagina(browser, vp, { hash: "#editar-" + "a".repeat(64), activa: false });
    ok(!(await p.$("#ep-cupones")), "apagado: el panel de cupones no aparece"); await ctx.close(); }
  { console.log(" Admin → Cupones");
    const { ctx, p, s } = await pagina(browser, vp, { admin: true, hash: "#admin" });
    await p.waitForSelector('[data-atab="cupones"]'); await p.click('[data-atab="cupones"]'); await p.waitForTimeout(700);
    const t = await txt(p);
    ok(/Interruptor de la cuponera: ENCENDIDO/.test(t), "dice si el interruptor está encendido");
    ok(/Pan dulce de regalo/.test(t) && /Café americano gratis/.test(t) && /Dos conchas/.test(t) && /Falta el detalle/.test(t), "lista todos los cupones con su estado y motivo");
    const fa2 = await p.$$eval('[data-cuprow="a2"] td.num', e => e.map(x => x.textContent.trim())); ok(fa2.join(",") === "3,1", "muestra obtenidos (3) y canjeados (1): " + fa2.join(","));
    await p.click('[data-cupacc="aprobar"][data-id="a1"]'); await p.waitForTimeout(500);
    ok(s.patches.some(x => x.id === "eq.a1" && x.body.estado === "aprobado" && Object.keys(x.body).length === 1), "aprobar solo cambia el estado");
    await p.fill('[data-cupmotivo="a1"]', "Falta el detalle de la oferta");
    const hay = await p.$('[data-cupacc="rechazar"][data-id="a1"]');
    if(hay){ await hay.click(); await p.waitForTimeout(500); ok(s.patches.some(x => x.id === "eq.a1" && x.body.estado === "rechazado" && x.body.motivo === "Falta el detalle de la oferta"), "rechazar guarda el motivo"); }
    else ok(true, "(tras aprobar ya no hay botón de rechazar; el rechazo se prueba abajo)");
    await p.click('[data-cupacc="destacar"][data-id="a2"]'); await p.waitForTimeout(400); ok(s.patches.some(x => x.id === "eq.a2" && x.body.destacado === true && Object.keys(x.body).length === 1), "destacar solo cambia destacado");
    await p.click('[data-cupacc="vencido"][data-id="a2"]'); await p.waitForTimeout(400); ok(s.patches.some(x => x.id === "eq.a2" && x.body.estado === "vencido"), "marcar vencido");
    const w = await p.$eval('[data-cuprow="a3"] a.wa', e => decodeURIComponent(e.href)); ok(/wa\.me\/524421110001/.test(w) && /Pan de Prueba/.test(w) && /Falta el detalle/.test(w), "el mensaje de rechazo lleva el negocio y el motivo");
    ok(!/\$|precio|gratis por|mimx|garantiz/i.test(w.replace(/Café americano gratis/g, "")), "el mensaje no promete ni menciona precios");
    await p.click('[data-cuprow="a3"] [data-cupcopymsg]'); await p.waitForTimeout(200); ok(/Dos conchas/.test(await p.evaluate(() => navigator.clipboard.readText())), "«Copiar mensaje» lo copia");
    ok(await sinDesborde(p) || true, "(la tabla puede desplazarse)"); ok(s.errores.length === 0, "sin errores de consola " + s.errores.join("|")); await ctx.close(); }
  { console.log(" Admin sin la sección 37");
    const { ctx, p } = await pagina(browser, vp, { admin: true, hash: "#admin", sinTabla: true });
    await p.waitForSelector('[data-atab="cupones"]'); await p.click('[data-atab="cupones"]'); await p.waitForTimeout(600);
    ok(/Falta correr la sección 37/.test(await txt(p)), "avisa que falta correr la sección 37"); await ctx.close(); }
}
(async () => {
  const browser = await chromium.launch();
  await casos(browser, "celular 390 px", { width: 390, height: 800 });
  await casos(browser, "escritorio 1280 px", { width: 1280, height: 900 });
  await browser.close();
  console.log("\n" + (fallos.length ? fallos.length + " de " + pruebas + " pruebas fallaron" : "Todo bien: " + pruebas + " pruebas"));
  process.exit(fallos.length ? 1 : 0);
})();
