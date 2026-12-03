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
async function pagina(browser, vp){
  const ctx = await browser.newContext({ viewport: vp }), p = await ctx.newPage(), s = { errores: [], wa: [], escrituras: [] };
  p.on("console", m => { if(m.type() === "error" && !/ERR_|Failed to load resource|404|400|409/.test(m.text())) s.errores.push(m.text()); });
  p.on("pageerror", e => s.errores.push(String(e)));
  await p.addInitScript(() => { try{ sessionStorage.setItem("zq_tok", "token-de-admin"); }catch(e){} });
  const json = body => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  await ctx.route(/^https:\/\/(wa\.me|api\.whatsapp\.com)\//, r => { s.wa.push(r.request().url()); r.fulfill({ status: 200, contentType: "text/html", body: "<title>wa</title>" }); });
  await p.route("https://zonaqro.com/**", r => r.fulfill(r.request().url().includes("/rest/") ? json([]) : { status: 200, contentType: "text/html", body: html }));
  await p.route("https://fonts.*/**", r => r.fulfill({ status: 200, body: "" }));
  await p.route("**/rest/v1/**", r => { if(r.request().method() !== "GET") s.escrituras.push(r.request().method() + " " + r.request().url()); r.fulfill(json([])); });
  await p.route("**/rest/v1/negocios*", r => { if(r.request().method() !== "GET"){ s.escrituras.push(r.request().method() + " " + r.request().url()); return r.fulfill(json([])); } r.fulfill(json(NEG)); });
  await p.route("**/rpc/**", r => r.fulfill({ status: 200, body: "null" }));
  await p.goto("https://zonaqro.com/#admin"); await p.waitForSelector('[data-atab="seguimiento"]'); await p.click('[data-atab="seguimiento"]'); await p.waitForTimeout(400);
  return { ctx, p, s };
}
const texto = href => decodeURIComponent((href.split("?text=")[1] || ""));
async function casos(browser, nombre, vp){
  console.log("\n== " + nombre);
  const { ctx, p, s } = await pagina(browser, vp);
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
  ok(s.escrituras.length === 0, "abrir WhatsApp no cambia el estado ni escribe nada en la base");
  ok(await p.evaluate(() => document.querySelector('select[data-seg="n1"]').value) === "sin_contactar", "el estado del negocio sigue igual (lo cambias tú con el menú)");
  await p.click('[data-segf="contactado"]'); await p.waitForTimeout(200);
  ok((await p.$$("#app tbody tr")).length === 1 && (await p.$$("a[data-segwa]")).length === 1, "el filtro por estado sigue funcionando con el botón");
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
