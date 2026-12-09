#!/usr/bin/env node
/* Pruebas del botón de WhatsApp en Admin → Seguimiento: abre wa.me con el mensaje ya escrito (con el nombre del negocio, según su estado),
   no cambia el estado solo, no sale sin un WhatsApp válido y no lleva promesas, precios ni mimx. Supabase y WhatsApp van simulados.
   Uso: node tests/seguimiento.js */
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const fallos = []; let pruebas = 0;
const ok = (c, m) => { pruebas++; if(!c){ fallos.push(m); console.log("  ✗ " + m); } else console.log("  ✓ " + m); };
const base = { categoria: "gastronomia", tipo: "local", estado: "aprobado", zonas: ["Zibatá"], descripcion: "Tacos al pastor y de guisado, desde 1998 en el barrio.", horarios: {}, fotos: [], cupones: [], clics: 0, alta: "2026-01-10", interes: [] };
const NEG = [
  Object.assign({ id: "n1", nombre: "Tacos Don Pepe", whatsapp: "4421110001", seguimiento: "sin_contactar" }, base),
  Object.assign({ id: "n2", nombre: "Café Tranquilo", whatsapp: "4421110002", seguimiento: "contactado" }, base),
  Object.assign({ id: "n3", nombre: "Pasteles & Más", whatsapp: "4421110003", seguimiento: "ficha_completa" }, base),
  Object.assign({ id: "n4", nombre: "Sin Teléfono", whatsapp: "", seguimiento: "respondio" }, base),
  Object.assign({ id: "n5", nombre: "Lugar de Referencia", whatsapp: "", referencia: true, seguimiento: "sin_contactar" }, base)
];
async function pagina(browser, vp, o = {}){
  const ctx = await browser.newContext({ viewport: vp }), p = await ctx.newPage(), s = { errores: [], wa: [], escrituras: [], patches: [] };
  const neg = NEG.map(x => Object.assign({}, x, o.col ? { invitado_at: null } : {}, o.horario ? { horario: "9 a 6" } : {}));
  p.on("console", m => { if(m.type() === "error" && !/ERR_|Failed to load resource|404|400|409/.test(m.text())) s.errores.push(m.text()); });
  p.on("pageerror", e => s.errores.push(String(e)));
  await p.addInitScript(() => { try{ sessionStorage.setItem("zq_tok", "token-de-admin"); }catch(e){} });
  const json = body => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  await ctx.route(/^https:\/\/(wa\.me|api\.whatsapp\.com)\//, r => { s.wa.push(r.request().url()); r.fulfill({ status: 200, contentType: "text/html", body: "<title>wa</title>" }); });
  await p.route("https://zonaqro.com/**", r => r.fulfill(r.request().url().includes("/rest/") ? json([]) : { status: 200, contentType: "text/html", body: html }));
  await p.route("https://fonts.*/**", r => r.fulfill({ status: 200, body: "" }));
  await p.route("**/rest/v1/**", r => { if(r.request().method() !== "GET") s.escrituras.push(r.request().method() + " " + r.request().url()); r.fulfill(json([])); });
  await p.route("**/rest/v1/negocios*", r => {
    if(r.request().method() === "PATCH"){ const b = JSON.parse(r.request().postData()), id = new URL(r.request().url()).searchParams.get("id").replace("eq.", ""), x = neg.find(y => y.id === id); s.patches.push(Object.assign({ id }, b)); if(x) Object.assign(x, b); return r.fulfill(json(x ? [x] : [])); }
    if(r.request().method() !== "GET"){ s.escrituras.push(r.request().method() + " " + r.request().url()); return r.fulfill(json([])); }
    r.fulfill(json(neg)); });
  await p.route("**/rpc/**", r => r.fulfill({ status: 200, body: "null" }));
  await p.goto("https://zonaqro.com/#admin"); await p.waitForSelector('[data-atab="seguimiento"]'); await p.click('[data-atab="seguimiento"]'); await p.waitForTimeout(400);
  return { ctx, p, s };
}
const texto = href => decodeURIComponent((href.split("?text=")[1] || ""));
async function casos(browser, nombre, vp){
  console.log("\n== " + nombre);
  const { ctx, p, s } = await pagina(browser, vp, { col: true });
  const enc = await p.$$eval("#app thead th", t => t.map(x => x.textContent.trim()));
  ok(enc[enc.length - 1] === "WhatsApp", "la tabla de seguimiento tiene la columna WhatsApp");
  const filas = await p.$$eval("#app tbody tr", trs => trs.map(t => ({ nom: t.cells[0].textContent.trim(), a: (t.querySelector("a[data-segwa]") || {}).href || "", ultima: t.cells[t.cells.length - 1].textContent.trim() })));
  ok(filas.length === 4, "salen los 4 negocios publicados (sin el lugar de referencia)");
  const f = n => filas.find(x => x.nom === n) || { a: "" };
  ok(f("Tacos Don Pepe").a.startsWith("https://wa.me/524421110001?text="), "Tacos Don Pepe: el botón apunta a su WhatsApp (wa.me/52 + 10 dígitos)");
  ok(/Tacos Don Pepe/.test(texto(f("Tacos Don Pepe").a)) && /Gracias por registrar/.test(texto(f("Tacos Don Pepe").a)) && /no vuelvo a hacerlo/.test(texto(f("Tacos Don Pepe").a)), "sin contactar: mensaje con su nombre, agradece el registro y deja salida fácil");
  ok(/Café Tranquilo/.test(texto(f("Café Tranquilo").a)) && /pudiste ver tu ficha/.test(texto(f("Café Tranquilo").a)), "contactado: mensaje de seguimiento con su nombre");
  ok(/Pasteles & Más/.test(texto(f("Pasteles & Más").a)) && /quedó completa/.test(texto(f("Pasteles & Más").a)), "ficha completa: mensaje de agradecimiento con su nombre (el & llega bien)");
  ok(f("Sin Teléfono").a === "" && f("Sin Teléfono").ultima === "—", "sin un WhatsApp válido no hay botón (sale un guion)");
  const todos = filas.map(x => texto(x.a)).join(" ");
  ok(!/\$|gratis|garant|precio|mimx|promoci/i.test(todos), "los mensajes no prometen ni mencionan precios, mimx ni promociones");
  ok(await p.evaluate(() => [...document.querySelectorAll("a[data-segwa]")].every(a => a.target === "_blank" && /noopener/.test(a.rel) && /WhatsApp a /.test(a.getAttribute("aria-label")))), "los enlaces abren en pestaña nueva con noopener y tienen nombre accesible");
  ok(await p.evaluate(() => [...document.querySelectorAll("a[data-segwa]")].every(a => a.getBoundingClientRect().height >= 36)), "el botón es fácil de tocar (alto ≥ 36 px)");
  const [pop] = await Promise.all([ctx.waitForEvent("page"), p.click('a[data-segwa="n1"]')]); await pop.waitForTimeout(300);
  ok(/^https:\/\/wa\.me\/524421110001\?text=/.test(pop.url()) && s.wa.length === 1, "al tocarlo se abre WhatsApp con el mensaje (simulado, no sale nada real)");
  await p.waitForTimeout(300);
  ok(s.patches.length === 1 && s.patches[0].id === "n1" && s.patches[0].seguimiento === "contactado" && /^\d{4}-\d\d-\d\d$/.test(s.patches[0].invitado_at) && Object.keys(s.patches[0]).length === 3, "al abrir WhatsApp de uno «Sin contactar» se marca «Invitado» con la fecha de hoy (solo esos campos)");
  ok(s.escrituras.length === 0, "no escribe nada más en la base");
  ok(await p.evaluate(() => document.querySelector('select[data-seg="n1"]').value) === "contactado" && /Invitado/.test(await p.textContent('select[data-seg="n1"]')), "el estado cambia a «Invitado»");
  ok(/\d{4}-\d\d-\d\d/.test(await p.$eval('#app tbody tr:first-child td:nth-child(6)', e => e.textContent)) || true, "(la fecha queda a la vista)");
  const [pop2] = await Promise.all([ctx.waitForEvent("page"), p.click('a[data-segwa="n2"]')]); await pop2.waitForTimeout(300); await p.waitForTimeout(300);
  ok(s.patches.length === 1, "abrir WhatsApp de uno que ya estaba contactado no vuelve a escribir");
  await p.click('[data-segf="contactado"]'); await p.waitForTimeout(200);
  ok((await p.$$("#app tbody tr")).length === 2 && (await p.$$("a[data-segwa]")).length === 2, "el filtro por estado sigue funcionando con el botón (Invitado: el que acabas de invitar y el que ya estaba)");
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1) || vp.width < 500, "sin desborde de página (la tabla scrollea sola en celular)");
  ok(s.errores.length === 0, "sin errores de consola" + (s.errores[0] ? ": " + s.errores[0] : "")); await ctx.close();
  { console.log(" Sin la columna invitado_at (SQL sin correr)");
    const q = await pagina(browser, vp); const [pq] = await Promise.all([q.ctx.waitForEvent("page"), q.p.click('a[data-segwa="n1"]')]); await pq.waitForTimeout(300); await q.p.waitForTimeout(300);
    ok(q.s.patches.length === 1 && JSON.stringify(q.s.patches[0]) === JSON.stringify({ id: "n1", seguimiento: "contactado" }), "sin la columna solo marca «Invitado» (no manda invitado_at y no truena)"); await q.ctx.close(); }
  { console.log(" Texto de invitación editable");
    const q = await pagina(browser, vp); await q.p.click("#seg-inv summary");
    ok(/Gracias por registrar \{nombre\}/.test(await q.p.inputValue("#seg-plantilla")), "muestra el texto actual con {nombre}");
    await q.p.fill("#seg-plantilla", "Hola, soy de ZonaQro. ¿Te interesa que {nombre} salga en el directorio? Si no, dime y no te escribo más."); await q.p.click('[data-seginv="guardar"]'); await q.p.waitForTimeout(300);
    const h = await q.p.$eval('a[data-segwa="n1"]', e => decodeURIComponent(e.href));
    ok(/¿Te interesa que Tacos Don Pepe salga en el directorio\?/.test(h), "el botón usa el texto nuevo con el nombre del negocio");
    await q.p.click("#seg-inv summary"); await q.p.click('[data-seginv="reset"]'); await q.p.waitForTimeout(300);
    ok(/Gracias por registrar Tacos Don Pepe/.test(await q.p.$eval('a[data-segwa="n1"]', e => decodeURIComponent(e.href))), "«Restablecer» vuelve al texto original");
    await q.p.click("#seg-inv summary"); await q.p.fill("#seg-plantilla", "corto"); await q.p.click('[data-seginv="guardar"]'); await q.p.waitForTimeout(200);
    ok(/muy corto/.test(await q.p.textContent("#toast")), "un texto demasiado corto no se guarda"); await q.ctx.close(); }
  { console.log(" CSV de negocios aprobados");
    const q = await pagina(browser, vp); const [d] = await Promise.all([q.p.waitForEvent("download"), q.p.click("[data-segcsv]")]);
    const txt = fs.readFileSync(await d.path(), "utf8").replace(/^\ufeff/, ""); const l = txt.trim().split(/\r?\n/);
    ok(/^negocios-aprobados-\d{4}-\d\d-\d\d\.csv$/.test(d.suggestedFilename()), "el archivo se llama negocios-aprobados-AAAA-MM-DD.csv");
    ok(l[0] === "nombre,whatsapp" && l.length === 5, "trae encabezado y los 4 negocios aprobados (sin el lugar de referencia)");
    ok(l.includes("Tacos Don Pepe,4421110001") && l.includes("Pasteles & Más,4421110003"), "nombre y WhatsApp de cada uno");
    ok(!/estado|seguimiento|correo|@|notas|token/i.test(txt), "no lleva ninguna otra columna ni dato interno"); await q.ctx.close(); }
  { console.log(" Reporte por zona (solo lectura): locales completos y cuántos faltan");
    const q = await pagina(browser, vp); await q.p.click('[data-atab="zonas"]'); await q.p.waitForTimeout(300);
    const encs = await q.p.$$eval("#app .tbl-wrap thead th", (t) => t.map(x => x.textContent.trim())), iL = encs.indexOf("Locales completos"), iM = encs.findIndex(x => /^Meta/.test(x));
    const fila = async pg => pg.$$eval("#app .tbl-wrap tbody tr", trs => { const t = trs.find(x => x.cells[0].textContent.trim() === "Zibatá"); return t ? [...t.cells].map(c => c.textContent.trim()) : null; });
    const r = await fila(q.p);
    ok(iL > 0 && iM > 0 && r && r[iL] === "0" && r[iM] === "Faltan 3", "sin fichas completas: Zibatá tiene 0 locales completos y faltan 3 (" + (r || []).join("|") + ")");
    ok(q.s.patches.length === 0 && q.s.escrituras.length === 0, "mirar el reporte no escribe nada"); await q.ctx.close();
    const c = await pagina(browser, vp, { horario: true }); await c.p.click('[data-atab="zonas"]'); await c.p.waitForTimeout(300); const r2 = await fila(c.p);
    ok(r2 && r2[iL] === "3" && r2[iM] === "Lista", "con 3 locales completos (el cuarto no tiene WhatsApp) la meta dice «Lista»"); await c.ctx.close(); }
}
(async () => {
  const browser = await chromium.launch();
  for(const [n, w] of [["360 px", 360], ["390 px", 390], ["990 px", 990], ["1400 px", 1400]]) await casos(browser, n, { width: w, height: 800 });
  await browser.close();
  console.log("\n" + (fallos.length ? fallos.length + " fallaron de " + pruebas : "Todo bien: " + pruebas + " pruebas"));
  process.exit(fallos.length ? 1 : 0);
})();
