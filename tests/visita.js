#!/usr/bin/env node
/* Pruebas del conteo de visitas: la visita se cuenta apenas abre la página (aunque los datos tarden o nunca lleguen, como pasa al llegar desde el
   navegador interno de TikTok), una sola vez por sesión, con su origen y su etiqueta utm, y sin contar el admin ni la edición por enlace.
   También revisa que el contador de Cloudflare Web Analytics se cargue con el token. Supabase va simulado. Uso: node tests/visita.js */
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const fallos = []; let pruebas = 0;
const ok = (c, m) => { pruebas++; if(!c){ fallos.push(m); console.log("  ✗ " + m); } else console.log("  ✓ " + m); };

async function pagina(browser, vp, o = {}){
  const ctx = await browser.newContext({ viewport: vp }), p = await ctx.newPage(), s = { errores: [], rpc: [], cf: 0 };
  p.on("console", m => { if(m.type() === "error" && !/ERR_|Failed to load resource|404/.test(m.text())) s.errores.push(m.text()); });
  p.on("pageerror", e => s.errores.push(String(e)));
  const json = body => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  await p.route("https://zonaqro.com/**", r => r.fulfill({ status: 200, contentType: "text/html", body: html }));
  await p.route("https://fonts.*/**", r => r.fulfill({ status: 200, body: "" }));
  await p.route("https://static.cloudflareinsights.com/**", r => { s.cf++; r.fulfill({ status: 200, contentType: "application/javascript", body: "" }); });
  await p.route("**/rest/v1/**", r => o.colgado ? new Promise(() => {}) : r.fulfill(json([])));   // colgado: los datos nunca llegan
  await p.route("**/rest/v1/rpc/registrar_evento", r => { s.rpc.push(JSON.parse(r.request().postData())); r.fulfill(json(null)); });
  if(o.admin) await p.addInitScript(() => { try{ sessionStorage.setItem("zq_tok", "token-de-admin"); }catch(e){} });
  await p.goto("https://zonaqro.com/" + (o.query || "") + (o.hash || ""), { waitUntil: "domcontentloaded" }); await p.waitForTimeout(o.espera || 1200);
  return { ctx, p, s };
}
const visitas = s => s.rpc.filter(x => x.p_tipo === "visita");

async function casos(browser, nombre, vp){
  console.log("\n== " + nombre);
  { console.log(" Datos que nunca llegan");
    const { ctx, s } = await pagina(browser, vp, { colgado: true });
    ok(visitas(s).length === 1 && visitas(s)[0].p_ref === "sitio", "la visita se cuenta aunque los negocios y eventos no carguen (se perdía antes)"); await ctx.close(); }
  { console.log(" Datos normales");
    const { ctx, p, s } = await pagina(browser, vp, {});
    ok(visitas(s).length === 1, "con datos normales se cuenta una sola visita");
    await p.evaluate(() => { location.hash = "#directorio"; }); await p.waitForTimeout(400); await p.evaluate(() => { location.hash = "#cupones"; }); await p.waitForTimeout(400);
    ok(visitas(s).length === 1, "navegar entre secciones no cuenta más visitas");
    await p.reload({ waitUntil: "domcontentloaded" }); await p.waitForTimeout(800);
    ok(visitas(s).length === 1, "recargar en la misma sesión tampoco cuenta otra");
    ok(s.errores.length === 0, "sin errores de consola" + (s.errores[0] ? ": " + s.errores[0] : "")); await ctx.close(); }
  { console.log(" Origen y campaña");
    const { ctx, s } = await pagina(browser, vp, { query: "?o=tarjeta&utm_source=tiktok&utm_medium=video&utm_campaign=zibata1" });
    ok(visitas(s).length === 1 && visitas(s)[0].p_ref === "o:tarjeta", "guarda el origen (?o=tarjeta)");
    ok(s.rpc.some(x => x.p_tipo === "utm_visita" && x.p_ref === "tiktok|video|zibata1"), "guarda la campaña utm (tiktok|video|zibata1)"); await ctx.close(); }
  { console.log(" Lo que no cuenta");
    const a = await pagina(browser, vp, { admin: true, hash: "#admin" });
    ok(visitas(a.s).length === 0, "abrir el admin no cuenta como visita"); await a.ctx.close();
    const b = await pagina(browser, vp, { hash: "#editar-abc123" });
    ok(visitas(b.s).length === 0, "abrir la edición de una ficha por enlace no cuenta como visita"); await b.ctx.close(); }
  { console.log(" Cloudflare Web Analytics");
    const { ctx, p, s } = await pagina(browser, vp, {});
    const tok = await p.evaluate(() => { const e = document.querySelector("script[data-cf-beacon]"); try{ return e ? JSON.parse(e.getAttribute("data-cf-beacon")).token : ""; }catch(x){ return ""; } });
    ok(/^[0-9a-f]{32}$/.test(tok), "el sitio carga el contador de Cloudflare con su token");
    ok(s.cf >= 1, "el navegador pide el script de Cloudflare"); await ctx.close(); }
}

(async () => {
  const browser = await chromium.launch();
  await casos(browser, "Celular 390 px", { width: 390, height: 844 });
  await casos(browser, "Escritorio 1280 px", { width: 1280, height: 800 });
  await browser.close();
  if(fallos.length){ console.log("\nFallaron " + fallos.length + " de " + pruebas + ":"); fallos.forEach(f => console.log(" - " + f)); process.exit(1); }
  console.log("\nTodo bien: " + pruebas + " pruebas");
})();
