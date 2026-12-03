#!/usr/bin/env node
/* Registro completo (#registrar): la base acepta de 1 a 6 zonas por negocio (negocios_zonas_check). El formulario no debe dejar pasar más
   (antes fallaba con "No pudimos enviar tu solicitud") y "Atiendo en todo Querétaro" manda solo esa zona. Supabase y WhatsApp simulados.
   Uso: node tests/registro-zonas.js */
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const fallos = []; let pruebas = 0;
const ok = (c, m) => { pruebas++; if(!c){ fallos.push(m); console.log("  ✗ " + m); } else console.log("  ✓ " + m); };
const ZONAS6 = ["Zibatá", "Zakia", "Juriquilla", "Jurica", "El Refugio", "La Pradera"];

async function pagina(browser, vp, o = {}){
  const ctx = await browser.newContext({ viewport: vp }), p = await ctx.newPage(), s = { errores: [], posts: [] };
  p.on("console", m => { if(m.type() === "error" && !/ERR_|Failed to load resource|400/.test(m.text())) s.errores.push(m.text()); });
  p.on("pageerror", e => s.errores.push(String(e)));
  const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  await ctx.route(/^https:\/\/(wa\.me|api\.whatsapp\.com)\//, r => r.fulfill({ status: 200, contentType: "text/html", body: "<title>wa</title>" }));
  await p.route("https://zonaqro.com/**", r => r.fulfill(r.request().url().includes("/rest/") ? json([]) : { status: 200, contentType: "text/html", body: html }));
  await p.route("https://fonts.*/**", r => r.fulfill({ status: 200, body: "" }));
  await p.route("**/rest/v1/**", r => r.fulfill(json([])));
  await p.route("**/rest/v1/negocios*", r => {
    if(r.request().method() !== "POST"){ r.fulfill(json([])); return; }
    const b = JSON.parse(r.request().postData()); s.posts.push(b);
    if(o.errorZonas) r.fulfill(json({ code: "23514", message: 'new row for relation "negocios" violates check constraint "negocios_zonas_check"' }, 400)); else r.fulfill({ status: 201, body: "" });
  });
  await p.route("**/storage/v1/object/fotos/**", r => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await p.route("**/rest/v1/rpc/**", r => r.fulfill(json(null)));
  await p.goto("https://zonaqro.com/#registrar"); await p.waitForSelector("#fReg"); await p.waitForTimeout(400);
  return { ctx, p, s };
}
async function llenar(p, tipo, zonas){
  await p.fill("#r-nombre", "Pasteles de prueba"); await p.check("#tipo-" + tipo); await p.selectOption("#r-cat", "tienda");
  for(const z of zonas) await p.check('input[name="zonas"][value="' + z + '"]');
  await p.fill("#r-desc", "Pasteles y postres por encargo, entrega a domicilio en varias zonas.");
  if(tipo === "emprendimiento") await p.fill("#r-ent", "Entrega sin costo");
  if(tipo === "domicilio"){ const h = await p.$("#r-ent"); if(h && await h.isVisible()) await h.fill("Entrega"); }
  await p.fill("#r-wa", "4421234567"); await p.check("#r-ok");
}
async function enviar(p){ await p.waitForTimeout(2700); await p.click("#fReg button[type=submit]"); await p.waitForTimeout(700); }
const sinDesborde = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

async function casos(browser, nombre, vp){
  console.log("\n== " + nombre);
  { console.log(" Hasta 6 zonas: se envía tal cual");
    const { ctx, p, s } = await pagina(browser, vp); await llenar(p, "emprendimiento", ZONAS6); await enviar(p);
    ok(s.posts.length === 1 && s.posts[0].zonas.length === 6, "con 6 zonas se manda el registro con las 6"); await ctx.close(); }
  { console.log(" Más de 6 zonas: se avisa antes de enviar");
    const { ctx, p, s } = await pagina(browser, vp); await llenar(p, "emprendimiento", ZONAS6.concat(["La Vista"])); await enviar(p);
    ok(s.posts.length === 0, "con 7 zonas no se manda nada al servidor");
    const t = await p.textContent("#r-err");
    ok(/hasta 6 zonas/.test(t) && /todo Querétaro/.test(t), "el mensaje explica el límite y la alternativa: " + t.trim().slice(0, 90));
    ok(await sinDesborde(p), "sin desborde horizontal"); ok(s.errores.length === 0, "sin errores de consola " + s.errores.join("|")); await ctx.close(); }
  { console.log(" Todo Querétaro junto con otras zonas: se manda solo esa");
    const { ctx, p, s } = await pagina(browser, vp); await llenar(p, "emprendimiento", ["Todo Querétaro"].concat(ZONAS6)); await enviar(p);
    ok(s.posts.length === 1 && JSON.stringify(s.posts[0].zonas) === JSON.stringify(["Todo Querétaro"]), "se manda únicamente «Todo Querétaro» (la base acepta máximo 6)"); await ctx.close(); }
  { console.log(" A domicilio con muchas zonas y Todo Querétaro");
    const { ctx, p, s } = await pagina(browser, vp); await llenar(p, "domicilio", ["Todo Querétaro", "Zibatá", "Centro Histórico", "Candiles", "Carretas", "Cimatario", "El Pueblito"]); await enviar(p);
    ok(s.posts.length === 1 && s.posts[0].zonas.length === 1, "a domicilio también"); await ctx.close(); }
  { console.log(" Un local sigue en una sola zona");
    const { ctx, p, s } = await pagina(browser, vp); await llenar(p, "local", ["Zibatá", "Zakia"]); await p.fill("#r-dir", "Plaza 1"); await enviar(p);
    ok(s.posts.length === 0 && /una sola zona/.test(await p.textContent("#r-err")), "un local con dos zonas sigue sin pasar"); await ctx.close(); }
  { console.log(" Si el servidor igual rechaza por zonas, el mensaje es claro");
    const { ctx, p, s } = await pagina(browser, vp, { errorZonas: true }); await llenar(p, "emprendimiento", ["Zibatá"]); await enviar(p);
    const t = await p.textContent("#r-err"); ok(/hasta 6 zonas/.test(t) && !/Revisa tu conexión/.test(t), "no dice «revisa tu conexión»"); await ctx.close(); }
  { console.log(" Con fotos: si el envío falla, el botón vuelve a «Enviar solicitud»");
    const { ctx, p, s } = await pagina(browser, vp, { errorZonas: true }); await llenar(p, "emprendimiento", ["Zibatá"]);
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    await p.setInputFiles("#r-fotos", { name: "a.png", mimeType: "image/png", buffer: png }); await p.waitForTimeout(800);
    await enviar(p);
    ok(s.posts.length === 1 && s.posts[0].fotos.length === 1, "las fotos se subieron y el envío se intentó");
    ok((await p.textContent("#fReg button[type=submit]")).trim() === "Enviar solicitud" && await p.isEnabled("#fReg button[type=submit]"), "el botón vuelve a «Enviar solicitud» y se puede reintentar"); await ctx.close(); }
}
(async () => {
  const browser = await chromium.launch();
  await casos(browser, "celular 390 px", { width: 390, height: 800 });
  await casos(browser, "escritorio 1280 px", { width: 1280, height: 900 });
  await browser.close();
  console.log("\n" + (fallos.length ? fallos.length + " de " + pruebas + " pruebas fallaron" : "Todo bien: " + pruebas + " pruebas"));
  process.exit(fallos.length ? 1 : 0);
})();
