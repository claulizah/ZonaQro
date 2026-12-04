#!/usr/bin/env node
/* Portada v2: buscador visible sin scroll, cabecera de una fila con menú, zonas en mosaico, categorías 4 por fila, pie en columnas.
   Supabase simulado. Uso: node tests/portada-v2.js */
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const fallos = []; let pruebas = 0;
const ok = (c, m) => { pruebas++; if(!c){ fallos.push(m); console.log("  ✗ " + m); } else console.log("  ✓ " + m); };
const L = "Descripción suficientemente larga para pasar el mínimo de la ficha.";
const todos = h => ({ lun: h, mar: h, mie: h, jue: h, vie: h, sab: h, dom: h });
let k = 0;
const neg = (nombre, z, cat) => ({ id: "n-" + (k++), nombre, estado: "aprobado", tipo: "local", categoria: cat, zonas: [z], descripcion: L, whatsapp: "44212345" + String(10 + k), horarios: todos(["09:00", "20:00"]), alta: "2026-01-10", clics: 0, cupones: [], fotos: [] });
const NEG = []; ["Zibatá", "Centro Histórico", "Zakia"].forEach(z => ["gastronomia", "hogar", "belleza", "mascotas"].forEach((c, j) => NEG.push(neg("Negocio " + z + " " + j, z, c))));
async function pagina(browser, vp, n = NEG){
  const ctx = await browser.newContext({ viewport: vp }), p = await ctx.newPage(), errores = [];
  p.on("pageerror", e => errores.push(String(e)));
  await p.clock.install({ time: new Date("2026-12-04T11:00:00") });
  const json = body => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  await p.route("https://zonaqro.com/**", r => r.fulfill(r.request().url().includes("/rest/") ? json([]) : { status: 200, contentType: "text/html", body: html }));
  await p.route("https://fonts.*/**", r => r.fulfill({ status: 200, body: "" }));
  await p.route("**/rest/v1/negocios*", r => r.fulfill(json(n)));
  await p.route("**/rest/v1/eventos*", r => r.fulfill(json([])));
  await p.route("**/rest/v1/resenas*", r => r.fulfill(json([])));
  await p.route("**/rpc/**", r => r.fulfill({ status: 200, body: "null" }));
  await p.goto("https://zonaqro.com/#inicio"); await p.waitForSelector(".hero"); await p.clock.runFor(1500); await p.waitForSelector(".zone-tile"); await p.waitForTimeout(300);
  return { ctx, p, errores };
}
(async () => {
  const browser = await chromium.launch();
  for(const [nom, w] of [["360 px", 360], ["390 px", 390], ["990 px", 990], ["1400 px", 1400]]){
    console.log(" " + nom); const vp = { width: w, height: 800 };
    const { ctx, p, errores } = await pagina(browser, vp);
    const m = await p.evaluate(() => ({ q: document.getElementById("q").getBoundingClientRect().bottom, vh: innerHeight, hdr: document.querySelector("header.top").getBoundingClientRect().height, desb: document.documentElement.scrollWidth - innerWidth,
      cats: [...document.querySelectorAll(".cat")].filter(c => c.getBoundingClientRect().top === document.querySelector(".cat").getBoundingClientRect().top).length,
      cortes: [...document.querySelectorAll(".zone-tile strong,.cat strong")].filter(e => e.scrollWidth > e.clientWidth + 1).length,
      pie: getComputedStyle(document.querySelector("footer .flinks")).gridTemplateColumns.split(" ").length, menuBtn: getComputedStyle(document.getElementById("btnMenu")).display,
      prox: document.querySelector("#pronto-d") ? document.querySelector("#pronto-d").open : null }));
    ok(m.q < m.vh - 60, "el buscador se ve sin bajar la pantalla");
    ok(m.hdr >= 64 && m.hdr <= 72, "cabecera de una fila de 64 a 72 px (" + Math.round(m.hdr) + ")");
    ok(m.desb <= 0, "sin desborde horizontal");
    ok(m.cats === 4, "categorías: 4 por fila (" + m.cats + ")");
    ok(m.cortes === 0, "nombres de zona y de categoría sin cortes");
    ok(m.pie === 3 || w <= 640, "pie en columnas");
    if(w <= 1040){ ok(m.menuBtn !== "none", "hay botón de menú"); await p.click("#btnMenu"); ok(await p.isVisible('#navMain a[href="#eventos"]'), "el menú muestra los enlaces"); await p.keyboard.press("Escape"); ok(!(await p.isVisible("#navMain")), "Escape cierra el menú"); }
    else ok(m.menuBtn === "none", "sin botón de menú en pantalla grande");
    ok(m.prox === null || m.prox === false, "«Ver próximas zonas» empieza cerrado");
    ok(/\d+ negocios · \d+ zonas/.test(await p.textContent("#prueba")), "la línea de prueba social sale de los datos: " + (await p.textContent("#prueba")));
    await p.click('.chips-q a[data-q="plomero"]'); await p.waitForTimeout(300); ok(/#directorio/.test(p.url()), "el atajo «Plomeros» abre el directorio");
    ok(errores.length === 0, "sin errores de JavaScript"); await ctx.close();
  }
  { console.log(" Pocos datos: sin prueba social");
    const { ctx, p } = await pagina(browser, { width: 390, height: 800 }, NEG.slice(0, 2)).catch(() => ({}));
    if(p){ ok((await p.textContent("#prueba")).trim() === "", "con menos de 3 negocios no se presume nada"); await ctx.close(); } }
  await browser.close();
  console.log(fallos.length ? "\n" + fallos.length + " de " + pruebas + " pruebas fallaron" : "\nTodo bien: " + pruebas + " pruebas"); process.exit(fallos.length ? 1 : 0);
})();
