#!/usr/bin/env node
/* Pruebas de aprobación en lote en el admin: marcar varias solicitudes de negocios o eventos y aprobarlas juntas.
   Solo aprueba (rechazar pide motivo y sigue una por una). Confirma antes, procesa una por una, solo toca las que siguen
   pendientes y avisa cuáles fallaron. Supabase va simulado. Uso: node tests/lote.js */
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const fallos = []; let pruebas = 0;
const ok = (c, m) => { pruebas++; if(!c){ fallos.push(m); console.log("  ✗ " + m); } else console.log("  ✓ " + m); };
const base = { categoria: "gastronomia", tipo: "local", zonas: ["Zibatá"], descripcion: "Tacos al pastor y de guisado, desde 1998 en el barrio.", horarios: {}, fotos: [], cupones: [], clics: 0, origen: "registro", verificado: false, seguimiento: "sin_contactar", created_at: "2026-11-01T10:00:00Z" };
const neg = (id, nombre, estado = "pendiente") => Object.assign({ id, nombre, whatsapp: "44211100" + id.slice(-2), estado }, base);
const NEG = [neg("n-01", "Tacos Uno"), neg("n-02", "Tacos Dos"), neg("n-03", "Tacos Tres"), neg("n-04", "Ya Publicado", "aprobado")];
const EV = [1, 2].map(i => ({ id: "e-0" + i, titulo: "Evento " + i, tipo: "concierto", zona: "Zibatá", lugar: "Foro", fecha: "2026-12-12", hora: "8 pm", precio: "Libre", whatsapp: "4421234567", descripcion: "", estado: "pendiente", created_at: "2026-11-02T10:00:00Z" }));

async function pagina(browser, vp, o = {}){
  const ctx = await browser.newContext({ viewport: vp }), p = await ctx.newPage(), s = { errores: [], patch: [], dialogos: [], datos: { negocios: NEG.map(x => Object.assign({}, x)), eventos: EV.map(x => Object.assign({}, x)) } };
  p.on("console", m => { if(m.type() === "error" && !/ERR_|Failed to load resource|404|400|409/.test(m.text())) s.errores.push(m.text()); });
  p.on("pageerror", e => s.errores.push(String(e)));
  p.on("dialog", d => { s.dialogos.push(d.message()); if(o.cancelar) d.dismiss(); else d.accept(); });
  await p.addInitScript(() => { try{ sessionStorage.setItem("zq_tok", "token-de-admin"); }catch(e){} });
  const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  await ctx.route(/^https:\/\/(wa\.me|api\.whatsapp\.com)\//, r => r.fulfill({ status: 200, contentType: "text/html", body: "<title>wa</title>" }));
  await p.route("https://zonaqro.com/**", r => r.fulfill(r.request().url().includes("/rest/") ? json([]) : { status: 200, contentType: "text/html", body: html }));
  await p.route("https://fonts.*/**", r => r.fulfill({ status: 200, body: "" }));
  await p.route("**/rest/v1/**", r => r.fulfill(json([])));
  const tabla = (nombre, clave) => p.route("**/rest/v1/" + nombre + "*", r => {
    const req = r.request();
    if(req.method() === "PATCH"){
      const q = new URL(req.url()).searchParams, id = q.get("id").replace("eq.", ""), est = q.get("estado"), b = JSON.parse(req.postData());
      s.patch.push({ tabla: nombre, id, guarda: est, body: b });
      if(o.fallaId === id){ r.fulfill(json({ message: "boom" }, 500)); return; }
      const x = s.datos[clave].find(y => y.id === id);
      if(!x || (est === "eq.pendiente" && x.estado !== "pendiente")){ r.fulfill(json([])); return; }
      Object.assign(x, b); r.fulfill(json([x])); return;
    }
    r.fulfill(json(s.datos[clave]));
  });
  await tabla("negocios", "negocios"); await tabla("eventos", "eventos");
  await p.route("**/rpc/**", r => r.fulfill({ status: 200, body: "null" }));
  await p.goto("https://zonaqro.com/#admin"); await p.waitForSelector('[data-atab="solicitudes"]'); await p.waitForTimeout(300);
  return { ctx, p, s };
}

async function casos(browser, nombre, vp){
  console.log("\n== " + nombre);
  { console.log(" Negocios pendientes");
    const { ctx, p, s } = await pagina(browser, vp);
    ok((await p.$$(".lote-ck")).length === 3 && await p.isVisible("#lote-todas"), "cada solicitud pendiente tiene casilla y hay 'Seleccionar todas'");
    ok(await p.isDisabled("[data-lote-ap]"), "'Aprobar seleccionadas' está apagado mientras no haya nada marcado");
    await p.check('.lote-ck[data-lote="negocios:n-01"]'); await p.check('.lote-ck[data-lote="negocios:n-03"]');
    ok(/2 marcadas/.test(await p.textContent("#lote-cuenta")) && !(await p.isDisabled("[data-lote-ap]")), "cuenta las marcadas y enciende el botón");
    await p.uncheck('.lote-ck[data-lote="negocios:n-01"]'); await p.uncheck('.lote-ck[data-lote="negocios:n-03"]');
    ok(await p.isDisabled("[data-lote-ap]") && (await p.textContent("#lote-cuenta")).trim() === "", "al desmarcar todo, el botón se apaga otra vez y la cuenta se limpia");
    await p.check('.lote-ck[data-lote="negocios:n-01"]'); await p.check('.lote-ck[data-lote="negocios:n-03"]');
    await p.click("[data-lote-ap]"); await p.waitForTimeout(700);
    ok(s.dialogos.length === 1 && /PUBLICAR 2/.test(s.dialogos[0]) && /Tacos Uno/.test(s.dialogos[0]) && /Tacos Tres/.test(s.dialogos[0]) && !/Tacos Dos/.test(s.dialogos[0]), "pide confirmar y lista exactamente cuáles se publican");
    ok(s.patch.length === 2 && s.patch.every(x => x.guarda === "eq.pendiente" && x.body.estado === "aprobado" && /^\d{4}-\d\d-\d\d$/.test(x.body.alta)), "aprueba una por una, solo si siguen pendientes, y les pone la fecha de alta");
    ok(s.datos.negocios.find(x => x.id === "n-02").estado === "pendiente" && s.datos.negocios.find(x => x.id === "n-01").estado === "aprobado", "la que no se marcó sigue pendiente");
    ok(/2 aprobadas/.test(await p.textContent("#toast")), "avisa '2 aprobadas'");
    ok(!/rechaz/i.test(JSON.stringify(s.patch)), "el lote nunca rechaza");
    ok(s.errores.length === 0, "sin errores de consola" + (s.errores[0] ? ": " + s.errores[0] : "")); await ctx.close(); }
  { console.log(" Seleccionar todas, cancelar y errores");
    let { ctx, p, s } = await pagina(browser, vp, { cancelar: true });
    await p.check("#lote-todas");
    ok((await p.$$(".lote-ck:checked")).length === 3 && /3 marcadas/.test(await p.textContent("#lote-cuenta")), "'Seleccionar todas' marca las 3");
    await p.uncheck('.lote-ck[data-lote="negocios:n-02"]');
    ok(!(await p.isChecked("#lote-todas")), "al desmarcar una, 'Seleccionar todas' se apaga");
    await p.click("[data-lote-ap]"); await p.waitForTimeout(400);
    ok(s.patch.length === 0 && s.dialogos.length === 1, "si cancelas la confirmación no se publica nada");
    await ctx.close();
    ({ ctx, p, s } = await pagina(browser, vp, { fallaId: "n-02" })); await p.check("#lote-todas"); await p.click("[data-lote-ap]"); await p.waitForTimeout(900);
    ok(s.patch.length === 3 && s.datos.negocios.filter(x => x.estado === "aprobado").length === 3, "si una falla, las otras dos igual se aprueban");
    const t = await p.textContent("#toast"); ok(/2 aprobadas/.test(t) && /1 con error/.test(t) && /Tacos Dos/.test(t), "avisa cuántas salieron y cuál falló");
    await ctx.close(); }
  { console.log(" Ya no estaba pendiente");
    const { ctx, p, s } = await pagina(browser, vp);
    await p.check("#lote-todas"); s.datos.negocios.find(x => x.id === "n-02").estado = "rechazado";
    await p.click("[data-lote-ap]"); await p.waitForTimeout(900);
    ok(s.datos.negocios.find(x => x.id === "n-02").estado === "rechazado" && /1 con error/.test(await p.textContent("#toast")), "una que otra persona rechazó mientras tanto NO se reaprueba y se avisa");
    await ctx.close(); }
  { console.log(" Eventos pendientes");
    const { ctx, p, s } = await pagina(browser, vp);
    await p.click('[data-atab="eventos"]'); await p.waitForTimeout(300);
    ok((await p.$$('.lote-ck[data-lote^="eventos:"]')).length === 2, "los eventos pendientes también tienen casilla");
    await p.check("#lote-todas"); await p.click("[data-lote-ap]"); await p.waitForTimeout(800);
    ok(s.patch.length === 2 && s.patch.every(x => x.tabla === "eventos" && x.body.estado === "aprobado" && !("alta" in x.body)), "aprueba los 2 eventos (sin fecha de alta, que es de negocios)");
    await ctx.close(); }
  { console.log(" Una sola solicitud");
    const { ctx, p } = await pagina(browser, vp);
    await p.evaluate(() => { estado.admin.neg = estado.admin.neg.filter(x => x.id === "n-01" || x.estado !== "pendiente"); render(); });
    await p.waitForTimeout(300);
    ok((await p.$$("#lote-todas")).length === 0, "con una sola pendiente no se muestra la barra de lote");
    await ctx.close(); }
}
(async () => {
  const browser = await chromium.launch();
  await casos(browser, "Celular 390 px", { width: 390, height: 800 });
  await casos(browser, "Escritorio 1280 px", { width: 1280, height: 800 });
  await browser.close();
  console.log("\n" + (fallos.length ? fallos.length + " fallaron de " + pruebas : "Todo bien: " + pruebas + " pruebas"));
  process.exit(fallos.length ? 1 : 0);
})();
