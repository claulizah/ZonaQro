#!/usr/bin/env node
/* Prueba del aviso de WhatsApp público: los tres formularios que publican un WhatsApp (registro corto, registro completo y evento)
   dicen junto al campo y en la casilla de aceptación que ese número se muestra público. Supabase va simulado.
   Uso: node tests/aviso.js */
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const fallos = []; let pruebas = 0;
const ok = (c, m) => { pruebas++; if(!c){ fallos.push(m); console.log("  ✗ " + m); } else console.log("  ✓ " + m); };

async function pagina(browser, vp, hash){
  const ctx = await browser.newContext({ viewport: vp }), p = await ctx.newPage();
  const json = b => ({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
  await p.route("https://zonaqro.com/**", r => r.fulfill(r.request().url().includes("/rest/") ? json([]) : { status: 200, contentType: "text/html", body: html }));
  await p.route("https://fonts.*/**", r => r.fulfill({ status: 200, body: "" }));
  await p.route("**/rest/v1/**", r => r.fulfill(json([])));
  await p.route("**/rpc/**", r => r.fulfill({ status: 200, body: "null" }));
  await p.goto("https://zonaqro.com/" + hash); await p.waitForTimeout(800);
  return { ctx, p };
}
const txt = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, " ") : ""; }, sel);

async function casos(browser, nombre, vp){
  console.log("\n== " + nombre);
  for(const [hash, campo, caja, que] of [["#negocios", "label[for=q-wa]", "label:has(#q-ok)", "registro corto"], ["#registrar", "label[for=r-wa]", "label:has(#r-ok)", "registro completo"], ["#publicar-evento", "label[for=e-wa]", "label:has(#e-ok)", "publicar evento"]]){
    const { ctx, p } = await pagina(browser, vp, hash);
    ok(/se muestra público/.test(await txt(p, campo)), que + ": el campo de WhatsApp dice que se muestra público");
    ok(/incluido el WhatsApp/.test(await txt(p, caja)), que + ": la casilla de aceptación menciona el WhatsApp");
    await ctx.close();
  }
}
(async () => {
  const browser = await chromium.launch();
  await casos(browser, "Celular 390 px", { width: 390, height: 800 });
  await casos(browser, "Escritorio 1280 px", { width: 1280, height: 800 });
  await browser.close();
  console.log("\n" + (fallos.length ? fallos.length + " fallaron de " + pruebas : "Todo bien: " + pruebas + " pruebas"));
  process.exit(fallos.length ? 1 : 0);
})();
