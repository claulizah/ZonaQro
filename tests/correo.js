#!/usr/bin/env node
/* Pruebas de "correo con consentimiento" (SQL 35): el campo es opcional, la casilla viene desmarcada, el correo solo se manda DESPUÉS de que el
   registro o el reclamo se guardó, nunca viaja en el registro del negocio, no se pide en consultas públicas, y el admin exporta solo a quienes
   aceptaron (con indicador de baja). Si la sección 35 no se corrió, el sitio no muestra el campo. Supabase y WhatsApp van simulados.
   Uso: node tests/correo.js */
const { chromium } = require("playwright"), fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const fallos = []; let pruebas = 0;
const ok = (c, m) => { pruebas++; if(!c){ fallos.push(m); console.log("  ✗ " + m); } else console.log("  ✓ " + m); };
const base = { categoria: "gastronomia", tipo: "local", estado: "aprobado", zonas: ["Zibatá"], descripcion: "Tacos al pastor y de guisado, desde 1998 en el barrio.", horarios: {}, fotos: [], cupones: [], clics: 0, alta: "2026-01-10" };
const NEG = [Object.assign({ id: "zq1", nombre: "Tacos Don Pepe", whatsapp: "4421110001", origen: "zonaqro", verificado: false, token_edicion: "t".repeat(64), seguimiento: "sin_contactar", created_at: "2026-11-01T10:00:00Z" }, base)];
const CORREOS = [
  { id: "c1", correo: "ana@correo.com", whatsapp: "4421110001", origen: "registro", ref: "", consentimiento: true, consentimiento_at: "2026-12-01T10:00:00Z", baja_at: null, created_at: "2026-12-01T10:00:00Z" },
  { id: "c2", correo: "=cmd@correo.com", whatsapp: "4421110002", origen: "reclamo", ref: "zq1", consentimiento: true, consentimiento_at: "2026-12-01T11:00:00Z", baja_at: "2026-12-02T09:00:00Z", created_at: "2026-12-01T11:00:00Z" },
  { id: "c3", correo: "luis@correo.com", whatsapp: "4421110003", origen: "registro", ref: "", consentimiento: false, consentimiento_at: null, baja_at: null, created_at: "2026-12-01T12:00:00Z" }
];

async function pagina(browser, vp, o = {}){
  const ctx = await browser.newContext({ viewport: vp, acceptDownloads: true }), p = await ctx.newPage();
  const s = { errores: [], sondas: 0, correos: [], negPosts: [], recPosts: [], patch: [], urls: [], estado: { sonda: o.sonda !== "falta", postFalla: !!o.postFalla } };
  p.on("console", m => { if(m.type() === "error" && !/ERR_|Failed to load resource|404|400|409|500/.test(m.text())) s.errores.push(m.text()); });
  p.on("pageerror", e => s.errores.push(String(e)));
  if(o.admin) await p.addInitScript(() => { try{ sessionStorage.setItem("zq_tok", "token-de-admin"); }catch(e){} });
  const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  await ctx.route(/^https:\/\/(wa\.me|api\.whatsapp\.com)\//, r => r.fulfill({ status: 200, contentType: "text/html", body: "<title>wa</title>" }));
  await p.route("https://zonaqro.com/**", r => r.fulfill(r.request().url().includes("/rest/") ? json([]) : { status: 200, contentType: "text/html", body: html }));
  await p.route("https://fonts.*/**", r => r.fulfill({ status: 200, body: "" }));
  p.on("request", r => { if(r.url().includes("/rest/v1/")) s.urls.push(r.method() + " " + r.url()); });
  await p.route("**/rest/v1/**", r => r.fulfill(json([])));
  await p.route("**/rest/v1/negocios*", r => {
    const req = r.request();
    if(req.method() === "POST"){ if(s.estado.postFalla){ r.fulfill(json({ message: "boom" }, 500)); return; } s.negPosts.push(JSON.parse(req.postData())); r.fulfill({ status: 201, body: "" }); return; }
    r.fulfill(json(NEG));
  });
  await p.route("**/rest/v1/reclamos*", r => { const req = r.request(); if(req.method() === "POST"){ s.recPosts.push(JSON.parse(req.postData())); r.fulfill({ status: 201, body: "" }); return; } r.fulfill(json([])); });
  await p.route("**/rest/v1/correos*", r => {
    const req = r.request();
    if(o.sinTabla){ r.fulfill(json({ code: "PGRST205", message: "no existe" }, 404)); return; }
    if(req.method() === "PATCH"){ s.patch.push(JSON.parse(req.postData())); r.fulfill({ status: 204, body: "" }); return; }
    r.fulfill(json(CORREOS));
  });
  await p.route("**/rpc/**", r => r.fulfill({ status: 200, body: "null" }));
  await p.route("**/rest/v1/rpc/registrar_correo", r => {
    const b = JSON.parse(r.request().postData());
    if(!s.estado.sonda){ r.fulfill(json({ code: "PGRST202", message: "no existe la función" }, 404)); return; }
    if(b.p_correo === "") s.sondas++; else s.correos.push(b);
    r.fulfill({ status: 204, body: "" });
  });
  await p.goto("https://zonaqro.com/" + (o.hash || "#negocios")); await p.waitForTimeout(900);
  return { ctx, p, s };
}
const rapido = async (p, { mail, caja } = {}) => {
  await p.fill("#q-nombre", "Tacos Prueba"); await p.fill("#q-wa", "4421234567"); await p.selectOption("#q-zona", { index: 1 }); await p.selectOption("#q-cat", { index: 1 });
  if(mail !== undefined) await p.fill("#q-mail", mail); if(caja) await p.check("#q-mail-ok"); await p.check("#q-ok");
  await p.waitForTimeout(2700); await p.click("#fRapido button[type=submit]"); await p.waitForTimeout(700);
};

async function casos(browser, nombre, vp){
  console.log("\n== " + nombre);
  { console.log(" Sin la sección 35 en Supabase");
    const { ctx, p, s } = await pagina(browser, vp, { sonda: "falta" });
    ok((await p.$$("#q-mail, #q-mail-ok")).length === 0, "el registro corto NO muestra correo ni casilla");
    await p.goto("https://zonaqro.com/#registrar"); await p.waitForTimeout(600);
    ok((await p.$$("#r-mail-ok")).length === 0, "el registro completo no muestra la casilla de novedades");
    await p.goto("https://zonaqro.com/#n-zq1"); await p.waitForTimeout(600); await p.click("#reclamo summary");
    ok((await p.$$("#rm-mail, #rm-mail-ok")).length === 0, "reclamar ficha no muestra correo");
    ok(s.errores.length === 0, "sin errores de consola" + (s.errores[0] ? ": " + s.errores[0] : "")); await ctx.close(); }
  { console.log(" Registro corto con la sección 35");
    const { ctx, p, s } = await pagina(browser, vp);
    ok(s.sondas === 1, "al cargar comprueba la sección 35 sin guardar nada (sonda con correo vacío)");
    ok(await p.isVisible("#q-mail") && !(await p.isChecked("#q-mail-ok")), "el correo es opcional y la casilla de novedades viene DESMARCADA");
    ok(/aviso de privacidad/.test(await p.textContent("label:has(#q-mail-ok)")) && (await p.getAttribute("label:has(#q-mail-ok) a", "href")) === "#privacidad", "la casilla enlaza al aviso de privacidad");
    await rapido(p, { mail: "no-es-correo" });
    ok(/revisa el correo/.test(await p.textContent("#q-err")) && s.negPosts.length === 0, "un correo mal escrito avisa y no manda nada");
    await p.fill("#q-mail", ""); await p.check("#q-mail-ok"); await p.waitForTimeout(2700); await p.click("#fRapido button[type=submit]"); await p.waitForTimeout(300);
    ok(/escribe tu correo o desmarca/.test(await p.textContent("#q-err")) && s.negPosts.length === 0, "casilla marcada sin correo: avisa y no manda");
    await p.fill("#q-mail", " Ana@Correo.com "); await p.waitForTimeout(2700); await p.click("#fRapido button[type=submit]"); await p.waitForTimeout(800);
    ok(s.negPosts.length === 1 && !JSON.stringify(s.negPosts[0]).match(/correo|consiente|ana@/i), "el registro del negocio NO lleva el correo ni el consentimiento");
    ok(s.correos.length === 1 && s.correos[0].p_correo === "ana@correo.com" && s.correos[0].p_consiente === true && s.correos[0].p_origen === "registro" && s.correos[0].p_whatsapp === "4421234567", "con casilla marcada manda el correo (en minúsculas) con consentimiento = sí");
    ok(!s.urls.some(u => /\/negocios\?/.test(u) && /correo/i.test(u)), "ninguna consulta pública pide columnas de correo");
    ok(s.errores.length === 0, "sin errores de consola" + (s.errores[0] ? ": " + s.errores[0] : "")); await ctx.close(); }
  { console.log(" Sin casilla / sin correo / registro fallido");
    let { ctx, p, s } = await pagina(browser, vp);
    await rapido(p, { mail: "luis@correo.com", caja: false });
    ok(s.correos.length === 1 && s.correos[0].p_consiente === false, "correo sin casilla: consentimiento = no");
    await ctx.close();
    ({ ctx, p, s } = await pagina(browser, vp)); await rapido(p, {});
    ok(s.negPosts.length === 1 && s.correos.length === 0, "sin correo: el registro sale y no se manda ningún correo");
    await ctx.close();
    ({ ctx, p, s } = await pagina(browser, vp, { postFalla: true })); await rapido(p, { mail: "x@correo.com", caja: true });
    ok(s.negPosts.length === 0 && s.correos.length === 0, "si el registro falla NO se manda el correo");
    await ctx.close(); }
  { console.log(" Registro completo y reclamar ficha");
    let { ctx, p, s } = await pagina(browser, vp, { hash: "#registrar" });
    ok(await p.isVisible("#r-mail") && (await p.$("#r-mail-ok")) !== null && !(await p.isChecked("#r-mail-ok")), "el registro completo suma la casilla (desmarcada) junto a su correo opcional");
    await ctx.close();
    ({ ctx, p, s } = await pagina(browser, vp, { hash: "#n-zq1" })); await p.waitForSelector("#reclamo summary"); await p.click("#reclamo summary");
    ok(await p.isVisible("#rm-mail") && !(await p.isChecked("#rm-mail-ok")), "reclamar ficha: correo opcional y casilla desmarcada");
    await p.fill("#rm-wa", "4429990001"); await p.fill("#rm-mail", "dueno@correo.com"); await p.check("#rm-mail-ok"); await p.check("#rm-ok"); await p.waitForTimeout(2700); await p.click("#fReclamo button[type=submit]"); await p.waitForTimeout(700);
    ok(s.recPosts.length === 1 && !JSON.stringify(s.recPosts[0]).match(/correo|consiente/i), "el reclamo no lleva el correo");
    ok(s.correos.length === 1 && s.correos[0].p_origen === "reclamo" && s.correos[0].p_ref === "zq1" && s.correos[0].p_consiente === true && s.correos[0].p_whatsapp === "4429990001", "el correo se manda aparte, como reclamo de la ficha zq1");
    await ctx.close(); }
  { console.log(" Admin: lista, CSV y baja");
    const { ctx, p, s } = await pagina(browser, vp, { admin: true, hash: "#admin" });
    await p.waitForSelector('[data-atab="correos"]'); await p.click('[data-atab="correos"]'); await p.waitForTimeout(400);
    const t = await p.textContent("#app");
    ok(/2<\/b> con consentimiento|2 con consentimiento/.test(t) && /1 de baja/.test(t) && /1 sin consentimiento/.test(t), "resumen: 2 con consentimiento, 1 de baja, 1 sin consentimiento");
    const [dl] = await Promise.all([p.waitForEvent("download"), p.click("[data-corr-csv]")]);
    const csv = fs.readFileSync(await dl.path(), "utf8");
    ok(/^﻿correo,origen,negocio,fecha_consentimiento,baja/.test(csv), "el CSV trae encabezados");
    ok(csv.includes("ana@correo.com,registro,,2026-12-01,no") && !csv.includes("luis@correo.com"), "el CSV incluye a quien aceptó y NO a quien no aceptó");
    ok(csv.includes("'=cmd@correo.com,reclamo de ficha,Tacos Don Pepe,2026-12-01,SI"), "marca la baja (SI), pone el nombre del negocio y neutraliza fórmulas (=…)");
    await p.click('[data-corr-baja="c1"]'); await p.waitForTimeout(400);
    ok(s.patch.length === 1 && typeof s.patch[0].baja_at === "string", "Marcar baja guarda la fecha de baja");
    await ctx.close(); }
  { console.log(" Admin sin la sección 35");
    const { ctx, p } = await pagina(browser, vp, { admin: true, hash: "#admin", sinTabla: true });
    await p.waitForSelector('[data-atab="correos"]'); await p.click('[data-atab="correos"]'); await p.waitForTimeout(300);
    ok(/sección 35/.test(await p.textContent("#app")), "avisa que falta correr la sección 35");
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
