#!/usr/bin/env node
/* Pruebas del bloque B: accesibilidad (axe-core, sin violaciones en las vistas públicas), error de red con "Reintentar",
   envío sin conexión (no debe fingir éxito) y estados vacíos. Supabase va simulado; nada sale a la red real.
   Uso: node tests/accesibilidad.js   (necesita axe-core: npm install --no-save axe-core@4.10.2) */
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
let axeSrc = "";
for(const r of [() => require.resolve("axe-core/axe.min.js"), () => require.resolve("axe-core/axe.min.js", { paths: [process.cwd(), process.env.NODE_PATH || "."] })]){ try{ axeSrc = fs.readFileSync(r(), "utf8"); break; }catch(e){} }
if(!axeSrc){ console.log("Falta axe-core: npm install --no-save axe-core@4.10.2"); process.exit(1); }
const fallos = []; let pruebas = 0;
const ok = (c, m) => { pruebas++; if(!c){ fallos.push(m); console.log("  ✗ " + m); } else console.log("  ✓ " + m); };
const L = "Descripción suficientemente larga para pasar el mínimo de la ficha.";
const todos = h => ({ lun: h, mar: h, mie: h, jue: h, vie: h, sab: h, dom: h });
const NEGS = [...Array(8)].map((_, i) => ({ id: "n-" + i, nombre: "Negocio " + i, estado: "aprobado", tipo: "local", categoria: "gastronomia", zonas: ["Zibatá"], descripcion: L, whatsapp: "44212345" + (10 + i), horarios: todos(["09:00", "20:00"]), alta: "2026-01-10", clics: 0, cupones: i < 2 ? [{ titulo: "10% de descuento", detalle: "Presenta este cupón", codigo: "ZQ" + i, vigencia: "31 dic 2026" }] : [], fotos: [] }));
const EVS = [{ id: "e1", titulo: "Concierto", tipo: "concierto", zona: "Zibatá", lugar: "Foro", fecha: "2026-12-12", hora: "8:00 pm", precio: "Entrada libre", organizador: "Org", whatsapp: "4421234567", descripcion: "", estado: "aprobado" }];
const json = b => ({ status: 200, contentType: "application/json", body: JSON.stringify(b) });

async function pagina(browser, vp, modo, datos){
  const ctx = await browser.newContext({ viewport: vp }), p = await ctx.newPage(), s = { errores: [], estado: { caido: modo === "caido" }, wa: 0 };
  p.on("pageerror", e => s.errores.push(String(e)));
  await ctx.route(/wa\.me/, r => { s.wa++; r.abort(); });
  await p.route("https://zonaqro.com/**", r => r.fulfill(r.request().url().includes("/rest/") ? json([]) : { status: 200, contentType: "text/html", body: html }));
  await p.route("https://fonts.*/**", r => r.fulfill({ status: 200, body: "" }));
  await p.route("**/rest/v1/**", r => s.estado.caido ? r.abort() : r.fulfill(json([])));
  await p.route("**/rest/v1/negocios*", r => s.estado.caido ? r.abort() : r.fulfill(json(datos.negocios)));
  await p.route("**/rest/v1/eventos*", r => s.estado.caido ? r.abort() : r.fulfill(json(datos.eventos)));
  await p.route("**/rpc/**", r => r.fulfill({ status: 200, body: "null" }));
  await p.goto("https://zonaqro.com/#inicio"); await p.waitForSelector("#app *"); await p.waitForTimeout(900);
  return { ctx, p, s };
}
const texto = p => p.evaluate(() => document.getElementById("app").textContent.replace(/\s+/g, " "));

async function casos(browser, nombre, vp){
  console.log("\n== " + nombre);
  { console.log(" Accesibilidad (axe, WCAG 2 A/AA + buenas prácticas)");
    const { ctx, p, s } = await pagina(browser, vp, "ok", { negocios: NEGS, eventos: EVS });
    for(const h of ["inicio", "directorio", "vecinos", "cupones", "eventos", "n-n-0", "registrar", "publicar-evento", "ayuda", "recomendar", "privacidad", "terminos", "negocios"]){
      await p.goto("https://zonaqro.com/#" + h); await p.waitForTimeout(500);
      if((await p.evaluate(() => typeof window.axe)) === "undefined") await p.addScriptTag({ content: axeSrc });
      const r = await p.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "best-practice"] }));
      ok(r.violations.length === 0, "#" + h + ": sin violaciones" + (r.violations[0] ? " (" + r.violations.map(v => v.id + " " + v.nodes[0].target.join(" ")).join("; ") + ")" : ""));
    }
    ok(await p.evaluate(() => { const a = document.querySelector(".skip"); return !!a && document.querySelector(a.getAttribute("href")) !== null; }), "el enlace 'Saltar al contenido' apunta a un elemento que existe");
    ok(s.errores.length === 0, "sin errores de página" + (s.errores[0] ? ": " + s.errores[0] : "")); await ctx.close(); }
  { console.log(" Sin conexión con Supabase");
    const { ctx, p, s } = await pagina(browser, vp, "caido", { negocios: NEGS, eventos: EVS });
    for(const h of ["inicio", "directorio", "vecinos", "cupones", "eventos"]){
      await p.goto("https://zonaqro.com/#" + h); await p.waitForTimeout(300);
      ok(/No pudimos cargar la información/.test(await texto(p)) && (await p.$("[data-reintentar]")) !== null, "#" + h + ": avisa del error de red y ofrece Reintentar (no dice 'sin negocios')");
    }
    ok((await p.$$("#app [role=alert]")).length === 1, "el aviso se anuncia a lectores de pantalla (role=alert)");
    const sinEx = await p.evaluate(() => { const box = document.createElement("div"); box.hidden = true; document.body.appendChild(box); window.__l = 0; enviar("negocios", { nombre: "X" }, () => { window.__l++; }, () => "<p>EXITO_FALSO</p>", box); return { visible: !box.hidden, txt: box.textContent, local: window.__l, app: document.getElementById("app").textContent.includes("EXITO_FALSO") }; });
    ok(sinEx.visible && /No pudimos conectar/.test(sinEx.txt) && !sinEx.app && sinEx.local === 0, "enviar un registro sin conexión avisa y NO muestra éxito ni guarda en local");
    await p.waitForTimeout(900); s.estado.caido = false;
    await p.goto("https://zonaqro.com/#directorio"); await p.click("[data-reintentar]"); await p.waitForTimeout(900);
    ok(!/No pudimos cargar/.test(await texto(p)) && /Negocio 0/.test(await texto(p)), "Reintentar con conexión recupera el directorio");
    ok(s.errores.length === 0, "sin errores de página" + (s.errores[0] ? ": " + s.errores[0] : "")); await ctx.close(); }
  { console.log(" Estados vacíos (conexión buena, sin datos)");
    const { ctx, p } = await pagina(browser, vp, "ok", { negocios: [], eventos: [] });
    await p.goto("https://zonaqro.com/#cupones"); await p.waitForTimeout(300);
    ok(/Pronto/.test(await texto(p)) && !/No pudimos cargar/.test(await texto(p)), "cupones vacío: dice 'Pronto', no error");
    await p.goto("https://zonaqro.com/#n-x"); await p.waitForTimeout(300);
    ok(/No encontramos este negocio/.test(await texto(p)), "ficha inexistente: mensaje claro con salida al directorio");
    await ctx.close(); }
}
(async () => {
  const browser = await chromium.launch();
  await casos(browser, "Celular 390 px", { width: 390, height: 800 });
  await casos(browser, "Escritorio 1280 px", { width: 1280, height: 800 });
  await browser.close();
  console.log("\n" + (pruebas - fallos.length) + "/" + pruebas + " pruebas pasan");
  process.exit(fallos.length ? 1 : 0);
})();
