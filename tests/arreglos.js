#!/usr/bin/env node
/* Arreglos del congelamiento (3–12 dic): «Este finde en tu zona» sin eventos con fecha pasada y el bloque «¿Tienes un negocio en la zona?»
   con todo alineado a la izquierda en celular. Supabase simulado. Uso: node tests/arreglos.js */
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const fallos = []; let pruebas = 0;
const ok = (c, m) => { pruebas++; if(!c){ fallos.push(m); console.log("  ✗ " + m); } else console.log("  ✓ " + m); };
const L = "Descripción suficientemente larga para pasar el mínimo de la ficha.";
const NEG = ["Tacos Uno", "Tacos Dos", "Tacos Tres"].map((n, i) => ({ id: "n-" + i, nombre: n, estado: "aprobado", tipo: "local", categoria: "gastronomia", zonas: ["Zibatá"], descripcion: L, whatsapp: "442111000" + i, horarios: { lun: ["09:00", "20:00"] }, horario: "", alta: "2026-01-10", clics: 0, cupones: [], fotos: [], origen: "registro", verificado: false, referencia: false, created_at: "2026-01-10T00:00:00Z" }));
const ev = (id, titulo, fecha, fecha_fin) => ({ id, titulo, tipo: "cultura", zona: "Ciudad de Querétaro", lugar: "Centro", fecha, fecha_fin: fecha_fin || null, hora: "20:00", precio: "", organizador: "", whatsapp: "", destacado: false, descripcion: "", fuente: "" });
// "hoy" = viernes 4 dic 2026 (mediodía, hora local de la prueba)
const HOY = "2026-12-04T12:00:00";
async function pagina(browser, vp, eventos){
  const ctx = await browser.newContext({ viewport: vp }), p = await ctx.newPage(), errores = [];
  p.on("pageerror", e => errores.push(String(e)));
  await p.clock.setFixedTime(new Date(HOY));
  const json = b => ({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
  await p.route("https://zonaqro.com/**", r => r.fulfill(r.request().url().includes("/rest/") ? json([]) : { status: 200, contentType: "text/html", body: html }));
  await p.route("https://fonts.*/**", r => r.fulfill({ status: 200, body: "" }));
  await p.route("**/rest/v1/**", r => r.fulfill(json([])));
  await p.route("**/rest/v1/negocios*", r => r.fulfill(json(NEG)));
  await p.route("**/rest/v1/eventos*", r => r.fulfill(json(eventos)));
  await p.route("**/rest/v1/rpc/**", r => r.fulfill(json(null)));
  await p.goto("https://zonaqro.com/#inicio"); await p.waitForTimeout(900);
  return { ctx, p, errores };
}
const bloque = async p => p.$$eval(".tres-bloques .bloque, .tres-bloques > *, #sec-eventos", els => els.map(e => ({ t: (e.querySelector("h2,h3") || {}).textContent || "", x: e.textContent.replace(/\s+/g, " ") })));
async function casos(browser, nombre, vp){
  console.log("\n== " + nombre);
  { console.log(" Este finde en tu zona");
    const { ctx, p, errores } = await pagina(browser, vp, [ev("e1", "Festival de Coros pasado", "2026-11-30", "2026-12-04"), ev("e2", "Concierto del sábado", "2026-12-05"), ev("e3", "Evento de hoy", "2026-12-04")]);
    const f = (await bloque(p)).find(b => /Este finde/.test(b.t));
    ok(!!f && /Concierto del sábado/.test(f.x) && /Evento de hoy/.test(f.x), "salen los eventos de hoy y del fin de semana");
    ok(!!f && !/Festival de Coros pasado/.test(f.x), "un evento que empezó el 30 de nov (aunque dure hasta hoy) ya no sale con su fecha pasada");
    await p.goto("https://zonaqro.com/#eventos"); await p.waitForTimeout(500); ok(/Festival de Coros pasado/.test(await p.textContent("#app")), "en la agenda de eventos sigue apareciendo mientras dure");
    ok(errores.length === 0, "sin errores " + errores.join("|")); await ctx.close(); }
  { const { ctx, p } = await pagina(browser, vp, [ev("e1", "Festival de Coros pasado", "2026-11-30", "2026-12-04")]);
    ok(!(await bloque(p)).some(b => /Este finde/.test(b.t)), "si solo quedaba ese, la sección «Este finde» se oculta (sin cuadro vacío)"); await ctx.close(); }
  { console.log(" Bloque «¿Tienes un negocio en la zona?»");
    const { ctx, p } = await pagina(browser, vp, []);
    const r = await p.evaluate(() => { const s = document.querySelector("section.mimx"); const q = e => Math.round(e.getBoundingClientRect().left); return s ? { h: q(s.querySelector("h2")), pp: q(s.querySelector("p")), b: q(s.querySelector("a.btn")), s: q(s), bw: Math.round(s.querySelector("a.btn").getBoundingClientRect().right), sw: Math.round(s.getBoundingClientRect().right) } : null; });
    ok(!!r, "el bloque existe");
    if(vp.width <= 520) ok(r && r.h === r.pp && r.pp === r.b, "en celular título, subtítulo y botón empiezan en la misma línea (" + [r.h, r.pp, r.b].join("/") + ")");
    else ok(r && r.h === r.pp && r.b > r.pp && r.bw <= r.sw, "en escritorio sigue igual: título y subtítulo alineados y el botón al lado, dentro del bloque"); await ctx.close(); }
}
(async () => {
  const browser = await chromium.launch();
  for (const [n, w] of [["celular 360 px", 360], ["celular 390 px", 390], ["escritorio 1280 px", 1280]]) await casos(browser, n, { width: w, height: 800 });
  await browser.close();
  console.log("\n" + (fallos.length ? fallos.length + " de " + pruebas + " pruebas fallaron" : "Todo bien: " + pruebas + " pruebas"));
  process.exit(fallos.length ? 1 : 0);
})();
