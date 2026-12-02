#!/usr/bin/env node
/* Pruebas de métricas por negocio en el admin (pestaña Reportes): vistas y toques a WhatsApp de los últimos 7 y 30 días, y el botón
   "Copiar resumen" con el texto corto de la semana. No lleva SQL: usa las métricas que el admin ya carga (30 días). Supabase va simulado.
   Uso: node tests/metricas.js */
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const fallos = []; let pruebas = 0;
const ok = (c, m) => { pruebas++; if(!c){ fallos.push(m); console.log("  ✗ " + m); } else console.log("  ✓ " + m); };
const dia = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const base = { categoria: "gastronomia", tipo: "local", estado: "aprobado", zonas: ["Zibatá"], descripcion: "Tacos al pastor y de guisado, desde 1998 en el barrio.", horarios: {}, fotos: [], cupones: [], clics: 0, alta: "2026-01-10", origen: "registro", verificado: false, seguimiento: "sin_contactar", created_at: "2026-11-01T10:00:00Z" };
const NEG = [
  Object.assign({ id: "n1", nombre: "Tacos Don Pepe", whatsapp: "4421110001" }, base),
  Object.assign({ id: "n2", nombre: "Café Tranquilo", whatsapp: "4421110002" }, base),
  Object.assign({ id: "n3", nombre: "Sin Visitas SA", whatsapp: "4421110003" }, base)
];
const MET = [
  { dia: dia(0), tipo: "vista", ref: "n1", n: 5 }, { dia: dia(6), tipo: "vista", ref: "n1", n: 3 }, { dia: dia(7), tipo: "vista", ref: "n1", n: 10 },
  { dia: dia(0), tipo: "wa", ref: "n1", n: 2 }, { dia: dia(10), tipo: "wa", ref: "n1", n: 4 },
  { dia: dia(12), tipo: "vista", ref: "n2", n: 7 }, { dia: dia(0), tipo: "visita", ref: "sitio", n: 99 }
];

async function pagina(browser, vp){
  const ctx = await browser.newContext({ viewport: vp }), p = await ctx.newPage(), s = { errores: [], copiado: [] };
  p.on("console", m => { if(m.type() === "error" && !/ERR_|Failed to load resource|404|400|409/.test(m.text())) s.errores.push(m.text()); });
  p.on("pageerror", e => s.errores.push(String(e)));
  await p.addInitScript(() => { try{ sessionStorage.setItem("zq_tok", "token-de-admin"); }catch(e){} window.__copiado = []; Object.defineProperty(navigator, "clipboard", { value: { writeText: t => { window.__copiado.push(t); return Promise.resolve(); } }, configurable: true }); });
  const json = body => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  await ctx.route(/^https:\/\/(wa\.me|api\.whatsapp\.com)\//, r => r.fulfill({ status: 200, contentType: "text/html", body: "<title>wa</title>" }));
  await p.route("https://zonaqro.com/**", r => r.fulfill(r.request().url().includes("/rest/") ? json([]) : { status: 200, contentType: "text/html", body: html }));
  await p.route("https://fonts.*/**", r => r.fulfill({ status: 200, body: "" }));
  await p.route("**/rest/v1/**", r => r.fulfill(json([])));
  await p.route("**/rest/v1/negocios*", r => r.fulfill(json(NEG)));
  await p.route("**/rest/v1/metricas*", r => r.fulfill(json(MET)));
  await p.route("**/rpc/**", r => r.fulfill({ status: 200, body: "null" }));
  await p.goto("https://zonaqro.com/#admin"); await p.waitForSelector('[data-atab="reportes"]'); await p.click('[data-atab="reportes"]'); await p.waitForTimeout(400);
  return { ctx, p, s };
}
const fila = (p, nombre) => p.$$eval("#app tbody tr", (trs, n) => { const tr = trs.find(t => t.cells[0].textContent.trim() === n); return tr ? [...tr.cells].slice(1, 5).map(c => c.textContent.trim()) : null; }, nombre);

async function casos(browser, nombre, vp){
  console.log("\n== " + nombre);
  const { ctx, p, s } = await pagina(browser, vp);
  const enc = await p.$$eval("#app thead th", t => t.map(x => x.textContent.trim()));
  ok(["Vistas 7 d", "Vistas 30 d", "WhatsApp 7 d", "WhatsApp 30 d"].every(h => enc.includes(h)), "la tabla muestra vistas y WhatsApp a 7 y a 30 días");
  ok(JSON.stringify(await fila(p, "Tacos Don Pepe")) === JSON.stringify(["8", "18", "2", "6"]), "Tacos Don Pepe: 7 d = 8 vistas y 2 WhatsApp; 30 d = 18 vistas y 6 WhatsApp (hoy y hace 6 días cuentan; hace 7 no)");
  ok(JSON.stringify(await fila(p, "Café Tranquilo")) === JSON.stringify(["0", "7", "0", "0"]), "un negocio con visitas solo de hace 12 días sale con 0 en la semana y 7 en el mes");
  ok((await fila(p, "Sin Visitas SA")) === null, "un negocio sin visitas no sale en la lista");
  ok(!(await p.textContent("#app tbody")).includes("99"), "las visitas generales del sitio no se cuelan en ningún negocio");
  await p.click('[data-copres="n1"]'); await p.waitForTimeout(200);
  const t1 = (await p.evaluate(() => window.__copiado))[0] || "";
  ok(/Tacos Don Pepe/.test(t1) && /8 vistas a tu ficha/.test(t1) && /2 personas te escribieron por WhatsApp/.test(t1) && /18 vistas y 6 mensajes/.test(t1), "Copiar resumen: texto con los números de la semana y del mes");
  ok(/Gracias/i.test(t1) && !/\$|gratis|garant|precio|mimx/i.test(t1), "el texto es amable y no promete ni menciona precios");
  ok(/Resumen copiado/.test(await p.textContent("#toast")), "avisa 'Resumen copiado'");
  await p.click('[data-copres="n2"]'); await p.waitForTimeout(200);
  const t2 = (await p.evaluate(() => window.__copiado))[1] || "";
  ok(/0 vistas a tu ficha/.test(t2) && /Nadie te escribió/.test(t2) && /te ayudo a mejorar tu ficha/.test(t2), "semana sin movimiento: lo dice con tacto y ofrece ayudar");
  ok((await p.$$("[data-rep]")).length === 2, "el botón 'Enviar reporte' mensual sigue ahí");
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1) || vp.width < 500, "sin desborde de página (la tabla scrollea sola en celular)");
  ok(s.errores.length === 0, "sin errores de consola" + (s.errores[0] ? ": " + s.errores[0] : "")); await ctx.close();
}
(async () => {
  const browser = await chromium.launch();
  await casos(browser, "Celular 390 px", { width: 390, height: 800 });
  await casos(browser, "Escritorio 1280 px", { width: 1280, height: 800 });
  await browser.close();
  console.log("\n" + (fallos.length ? fallos.length + " fallaron de " + pruebas : "Todo bien: " + pruebas + " pruebas"));
  process.exit(fallos.length ? 1 : 0);
})();
