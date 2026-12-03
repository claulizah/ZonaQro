#!/usr/bin/env node
/* Pruebas de rendimiento (Lighthouse móvil): nada bloquea el primer pintado (el script de QR va con defer y las fuentes de Google se piden
   sin bloquear, con respaldo si JavaScript está apagado) y el número de los filtros tiene contraste suficiente (≥ 4.5:1) también
   en el filtro marcado. Supabase va simulado. Uso: node tests/rendimiento.js */
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const fallos = []; let pruebas = 0;
const ok = (c, m) => { pruebas++; if(!c){ fallos.push(m); console.log("  ✗ " + m); } else console.log("  ✓ " + m); };
const L = "Descripción suficientemente larga para pasar el mínimo de la ficha.";
const todos = h => ({ lun: h, mar: h, mie: h, jue: h, vie: h, sab: h, dom: h });
const NEGS = [...Array(9)].map((_, i) => ({ id: "n-" + i, nombre: "Negocio " + i, estado: "aprobado", tipo: "local", categoria: ["gastronomia", "hogar", "profesional"][i % 3], zonas: ["Zibatá"], descripcion: L, whatsapp: "44212345" + (10 + i), horarios: todos(["09:00", "20:00"]), alta: "2026-01-10", clics: 0, cupones: [], fotos: [] }));

// El <head> tal como llega, antes de que corra cualquier JavaScript
const head = html.slice(0, html.indexOf("</head>"));
console.log("\n== HTML (sin navegador)");
const scripts = [...head.matchAll(/<script\b([^>]*)>/g)].map(m => m[1]);
const externos = scripts.filter(a => /\bsrc=/.test(a));
ok(externos.length > 0 && externos.every(a => /\b(defer|async)\b/.test(a)), "todo script externo del <head> va con defer o async (ninguno bloquea el pintado)");
ok(/qrcode\.min\.js"\s+defer>/.test(head), "el script de QR va con defer");
const fuentes = [...head.matchAll(/<link\b[^>]*fonts\.googleapis\.com\/css2[^>]*>/g)].map(m => m[0]);
const bloq = fuentes.filter(t => !/media="print"/.test(t));
ok(fuentes.length === 2 && bloq.length === 1 && /<noscript>\s*<link[^>]*fonts\.googleapis/.test(head), "las fuentes se piden con media=print + onload y hay un respaldo en <noscript>");
ok(fuentes.some(t => /media="print"/.test(t) && /onload="this\.media='all'"/.test(t)), "al cargar, la hoja de fuentes pasa a media=all");
ok(/rel="preconnect" href="https:\/\/fonts\.googleapis\.com"/.test(head) && /rel="preconnect" href="https:\/\/fonts\.gstatic\.com"/.test(head), "siguen los preconnect a los dominios de fuentes");

async function pagina(browser, vp){
  const ctx = await browser.newContext({ viewport: vp }), p = await ctx.newPage(), s = { errores: [] };
  p.on("pageerror", e => s.errores.push(String(e)));
  const json = b => ({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
  await p.route("https://zonaqro.com/**", r => r.fulfill(r.request().url().includes("/rest/") ? json([]) : { status: 200, contentType: "text/html", body: html }));
  await p.route("https://fonts.googleapis.com/**", r => r.fulfill({ status: 200, contentType: "text/css", body: "/* vacío */" }));
  await p.route("https://fonts.gstatic.com/**", r => r.fulfill({ status: 200, body: "" }));
  await p.route("**/rest/v1/**", r => r.fulfill(json([])));
  await p.route("**/rest/v1/negocios*", r => r.fulfill(json(NEGS)));
  await p.route("**/rpc/**", r => r.fulfill({ status: 200, body: "null" }));
  await p.goto("https://zonaqro.com/#directorio"); await p.waitForSelector(".chip small"); await p.waitForTimeout(500);
  return { ctx, p, s };
}
const contraste = p => p.evaluate(() => {
  const rgb = c => c.match(/[\d.]+/g).slice(0, 4).map(Number), lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
  const fondo = el => { for(let e = el; e; e = e.parentElement){ const c = rgb(getComputedStyle(e).backgroundColor); if(c.length < 4 || c[3] > 0) return c; } return [255, 255, 255]; };
  const r = [...document.querySelectorAll(".chip small")].map(sm => { const cs = getComputedStyle(sm), c = rgb(cs.color), b = fondo(sm), a = Number(cs.opacity), mix = c.slice(0, 3).map((v, i) => v * a + b[i] * (1 - a)), l1 = lum(mix), l2 = lum(b), pres = sm.closest(".chip").getAttribute("aria-pressed") === "true"; return { ratio: (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05), pres }; });
  return r;
});

async function casos(browser, nombre, vp){
  console.log("\n== " + nombre);
  const { ctx, p, s } = await pagina(browser, vp);
  const r = await contraste(p);
  ok(r.length > 0, "el directorio muestra el número de negocios en los filtros");
  ok(r.filter(x => !x.pres).every(x => x.ratio >= 4.5), "número de los filtros sin marcar: contraste ≥ 4.5:1 (" + r.filter(x => !x.pres).map(x => x.ratio.toFixed(1)).join(", ") + ")");
  await p.click('.chip[aria-pressed="false"]:has(small)'); await p.waitForTimeout(400);
  const r2 = await contraste(p);
  ok(r2.some(x => x.pres), "al marcar un filtro con número, ese número se sigue mostrando");
  ok(r2.filter(x => x.pres).every(x => x.ratio >= 4.5), "número del filtro marcado: contraste ≥ 4.5:1 (" + r2.filter(x => x.pres).map(x => x.ratio.toFixed(1)).join(", ") + ")");
  ok(await p.evaluate(() => [...document.querySelectorAll(".chip small")].every(e => getComputedStyle(e).opacity === "1")), "el número ya no se aclara con opacidad");
  ok(await p.evaluate(() => [...document.querySelectorAll('link[href*="fonts.googleapis.com/css2"]')].some(l => l.media === "all")), "tras cargar, la hoja de fuentes quedó en media=all");
  ok(s.errores.length === 0, "sin errores de página" + (s.errores[0] ? ": " + s.errores[0] : "")); await ctx.close();
  // Salto de diseño al abrir en frío una ficha, el directorio y la portada (el pie no debe saltar cuando llegan los datos)
  for(const h of ["#n-n-0", "#directorio", "#inicio"]){
    const c2 = await browser.newContext({ viewport: vp }), q = await c2.newPage();
    const json = b => ({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
    await q.route("https://zonaqro.com/**", r => r.fulfill(r.request().url().includes("/rest/") ? json([]) : { status: 200, contentType: "text/html", body: html }));
    await q.route("https://fonts.*/**", r => r.fulfill({ status: 200, body: "" }));
    await q.route("**/rest/v1/**", r => r.fulfill(json([])));
    await q.route("**/rest/v1/negocios*", r => r.fulfill(json(NEGS)));
    await q.route("**/rpc/**", r => r.fulfill({ status: 200, body: "null" }));
    await q.addInitScript(() => { window.__cls = 0; new PerformanceObserver(l => { for(const e of l.getEntries()) if(!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true }); });
    await q.goto("https://zonaqro.com/" + h); await q.waitForTimeout(1500);
    const cls = await q.evaluate(() => window.__cls);
    ok(cls < 0.1, "abrir " + h + " en frío no salta el diseño (CLS " + cls.toFixed(3) + " < 0.1)");
    ok(await q.evaluate(() => getComputedStyle(document.querySelector("footer")).visibility === "visible"), "al terminar de cargar, el pie de página se ve (" + h + ")");
    await c2.close();
  }
  // Página corta (Promos vacío): el pie queda pegado al contenido, sin hueco enorme
  { const c3 = await browser.newContext({ viewport: vp }), q = await c3.newPage();
    const json = b => ({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
    await q.route("https://zonaqro.com/**", r => r.fulfill(r.request().url().includes("/rest/") ? json([]) : { status: 200, contentType: "text/html", body: html }));
    await q.route("https://fonts.*/**", r => r.fulfill({ status: 200, body: "" }));
    await q.route("**/rest/v1/**", r => r.fulfill(json([])));
    await q.route("**/rpc/**", r => r.fulfill({ status: 200, body: "null" }));
    await q.goto("https://zonaqro.com/#cupones"); await q.waitForTimeout(1200);
    const hueco = await q.evaluate(() => { const a = document.getElementById("app"), u = a.lastElementChild; return Math.round(a.getBoundingClientRect().bottom - u.getBoundingClientRect().bottom); });
    ok(hueco <= 80, "página corta (Promos vacío): el pie queda pegado al contenido, sin hueco (" + hueco + " px ≤ 80)");
    await c3.close(); }
  // Si la carga de datos se cuelga, el pie vuelve a verse solo (a los 4 s)
  { const c4 = await browser.newContext({ viewport: vp }), q = await c4.newPage();
    await q.route("https://zonaqro.com/**", r => r.request().url().includes("/rest/") ? new Promise(() => {}) : r.fulfill({ status: 200, contentType: "text/html", body: html }));
    await q.route("https://fonts.*/**", r => r.fulfill({ status: 200, body: "" }));
    await q.route("**/rest/v1/**", () => new Promise(() => {}));
    await q.goto("https://zonaqro.com/#privacidad"); await q.waitForTimeout(500);
    const antes = await q.evaluate(() => getComputedStyle(document.querySelector("footer")).visibility);
    await q.waitForTimeout(4200);
    const despues = await q.evaluate(() => getComputedStyle(document.querySelector("footer")).visibility);
    ok(antes === "hidden" && despues === "visible", "si la carga se cuelga, el pie está oculto al inicio y vuelve a verse a los 4 s (" + antes + " → " + despues + ")");
    await c4.close(); }
  // Portada: el texto principal se pinta sin esperar los datos; después llegan las secciones y el diseño no salta
  { const c5 = await browser.newContext({ viewport: vp }), q = await c5.newPage();
    const json = b => ({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
    await q.route("https://zonaqro.com/**", r => r.fulfill(r.request().url().includes("/rest/") ? json([]) : { status: 200, contentType: "text/html", body: html }));
    await q.route("https://fonts.*/**", r => r.fulfill({ status: 200, body: "" }));
    await q.route("**/rest/v1/**", r => r.fulfill(json([])));
    await q.route("**/rest/v1/negocios*", async r => { await new Promise(f => setTimeout(f, 1500)); r.fulfill(json(NEGS)); });
    await q.route("**/rpc/**", r => r.fulfill({ status: 200, body: "null" }));
    await q.addInitScript(() => { window.__cls = 0; new PerformanceObserver(l => { for(const e of l.getEntries()) if(!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true }); });
    await q.goto("https://zonaqro.com/#inicio"); await q.waitForTimeout(500);
    const antes = await q.evaluate(() => ({ h1: !!document.querySelector("#app h1"), lead: !!document.querySelector("#app .lead"), form: !!document.querySelector("#app #fBuscar"), cargando: /Cargando/.test(document.getElementById("app").innerText), fichas: document.querySelectorAll('#app a[href^="#n-"]').length }));
    ok(antes.h1 && antes.lead && antes.form, "portada: título, texto y buscador aparecen antes de que lleguen los datos");
    ok(antes.cargando && antes.fichas === 0, "mientras llegan los datos se avisa 'Cargando…' y no se muestran negocios de ejemplo");
    await q.waitForSelector('#app a[href^="#n-"]', { timeout: 6000 }); await q.waitForTimeout(400);
    const desp = await q.evaluate(() => ({ h1: document.querySelectorAll("#app h1").length, cls: window.__cls, cargando: /Cargando/.test(document.getElementById("app").innerText) }));
    ok(desp.h1 === 1 && !desp.cargando, "al llegar los datos la portada se completa (un solo título, sin 'Cargando…')");
    ok(desp.cls < 0.1, "la portada no salta el diseño al completarse (CLS " + desp.cls.toFixed(3) + " < 0.1)");
    await c5.close(); }
}
(async () => {
  const browser = await chromium.launch();
  await casos(browser, "Celular 390 px", { width: 390, height: 800 });
  await casos(browser, "Escritorio 1280 px", { width: 1280, height: 800 });
  await browser.close();
  console.log("\n" + (fallos.length ? fallos.length + " fallaron de " + pruebas : "Todo bien: " + pruebas + " pruebas"));
  process.exit(fallos.length ? 1 : 0);
})();
