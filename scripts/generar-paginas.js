#!/usr/bin/env node
/* Genera páginas estáticas a partir de los datos públicos de Supabase:
   - /n/<slug>/            una por negocio con ficha completa (LocalBusiness + migas de pan)
   - /z/<zona>/            una por zona, con su imagen para compartir en /og/<zona>.png
   - /z/<zona>/<cat>/      zona + categoría (solo con 3 negocios o más)
   - /c/<cat>/             categoría en todo Querétaro (solo con 3 negocios o más)
   - /eventos/             próximos eventos, con datos estructurados Event (solo si hay eventos)
   - sitemap.xml y robots.txt
   Todo se regenera completo en cada corrida; una página que deja de cumplir su regla desaparece, y el sitemap solo lista páginas que existen.
   Uso: node scripts/generar-paginas.js [--datos archivo.json] [--salida carpeta]
   Solo usa la llave pública (anon) que ya está en index.html y las mismas columnas que lee el sitio. */
const fs = require("fs"), path = require("path");
const arg = n => { const i = process.argv.indexOf(n); return i > -1 ? process.argv[i + 1] : null; };
const RAIZ = path.resolve(__dirname, ".."), SAL = path.resolve(arg("--salida") || RAIZ);
const src = fs.readFileSync(path.join(RAIZ, "index.html"), "utf8");
const tomar = r => { const m = src.match(r); if(!m) throw new Error("No encontré " + r); return m[1]; };
const SB_URL = tomar(/const SB_URL = "([^"]+)"/), SB_KEY = tomar(/const SB_KEY = "([^"]+)"/), BASE = tomar(/const BASE_URL = "([^"]+)"/).replace(/\/$/, "");
const CATS = eval(tomar(/const CATEGORIAS = (\[[\s\S]*?\n\]);/));
const MACROS = eval(tomar(/const MACROS = (\[[\s\S]*?\n\]);/));
const catNombre = id => (CATS.find(c => c.id === id) || {}).nombre || id;
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const slug = t => String(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "negocio";
const DK = ["lun","mar","mie","jue","vie","sab","dom"], DN = {lun:"Lun",mar:"Mar",mie:"Mié",jue:"Jue",vie:"Vie",sab:"Sáb",dom:"Dom"}, SCH = {lun:"Monday",mar:"Tuesday",mie:"Wednesday",jue:"Thursday",vie:"Friday",sab:"Saturday",dom:"Sunday"};
const h12 = t => { const [H, M] = t.split(":").map(Number); return (H % 12 || 12) + ":" + String(M).padStart(2, "0") + " " + (H >= 12 ? "pm" : "am"); };
function horarios(b){
  const h = b.horarios; if(!h || typeof h !== "object") return null; const o = {};
  for(const d of DK){ const t = h[d]; if(Array.isArray(t) && /^\d\d:\d\d$/.test(t[0]) && /^\d\d:\d\d$/.test(t[1])) o[d] = t; }
  return Object.keys(o).length ? o : null;
}
function horarioTexto(h){
  const g = []; let i = 0;
  while(i < 7){ const t = h[DK[i]]; if(!t){ i++; continue; } let j = i; while(j + 1 < 7 && h[DK[j+1]] && h[DK[j+1]][0] === t[0] && h[DK[j+1]][1] === t[1]) j++;
    const n = j - i + 1; g.push((n === 7 ? "Todos los días" : n === 1 ? DN[DK[i]] : DN[DK[i]] + " a " + DN[DK[j]]) + ", " + h12(t[0]) + " a " + h12(t[1])); i = j + 1; }
  return g.join(" · ");
}
const fotos = b => (Array.isArray(b.fotos) ? b.fotos : []).filter(u => typeof u === "string" && u.startsWith(SB_URL + "/storage/v1/object/public/fotos/") && !/[\s"'<>]/.test(u)).slice(0, 3);
const tel = w => { const d = String(w || "").replace(/\D/g, ""); return d.length === 10 ? "52" + d : d.length >= 11 ? d : ""; };
const urlSeguro = u => { try{ const x = new URL(/^https?:/i.test(u) ? u : "https://" + u); return /^https?:$/.test(x.protocol) ? x.href : ""; }catch(e){ return ""; } };
const completa = b => b.estado !== "rechazado" && !b.referencia && !/@/.test(b.nombre || "") && (b.descripcion || "").trim().length >= 30 && !(b.nombre === b.nombre.toUpperCase() && /[A-ZÁÉÍÓÚÑ]{3}/.test(b.nombre));

function pagina(b, url, nav = {}){
  const zonas = (b.zonas || []).join(", "), cat = catNombre(b.categoria), hor = horarios(b), ft = fotos(b), t = tel(b.whatsapp), web = urlSeguro(b.sitio_web || "");
  const titulo = `${b.nombre} en ${zonas} | ZonaQro`;
  const desc = (b.descripcion.replace(/\s+/g, " ").trim().slice(0, 150) + (b.descripcion.length > 150 ? "…" : "")).replace(/…$/, "…");
  const ld = {"@context":"https://schema.org","@type":"LocalBusiness",name:b.nombre,description:b.descripcion,url,areaServed:(b.zonas || []).map(z => ({"@type":"Place",name:z + ", Querétaro"}))};
  if(ft.length) ld.image = ft;
  if(b.direccion) ld.address = {"@type":"PostalAddress",streetAddress:b.direccion,addressLocality:zonas.split(",")[0],addressRegion:"Querétaro",addressCountry:"MX"};
  if(t) ld.telephone = "+" + t;
  if(hor) ld.openingHoursSpecification = Object.entries(hor).map(([d, h]) => ({"@type":"OpeningHoursSpecification",dayOfWeek:SCH[d],opens:h[0],closes:h[1] === "00:00" ? "23:59" : h[1]}));
  const wa = t ? `https://wa.me/${t}?text=${encodeURIComponent("Hola, vi su negocio en ZonaQro y quisiera más información.")}` : "";
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title>
<meta name="description" content="${esc(cat + " en " + zonas + ". " + desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="ZonaQro"><meta property="og:title" content="${esc(titulo)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(ft[0] || BASE + "/og.png")}">
<link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>
${jsonld(miga([["Inicio", BASE + "/"]].concat(nav.zona ? [[nav.zona[0], nav.zona[1]]] : []).concat(nav.cat ? [[nav.cat[0], nav.cat[1]]] : []).concat([[b.nombre, url]])))}
<style>
:root{--bg:#F4F7F2;--ink:#17231C;--muted:#56665B;--line:#D9E2D6;--agave:#2C674B;--wa:#187A42}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
header{background:#fff;border-bottom:1px solid var(--line);padding:12px 16px}header a{color:var(--agave);font-weight:800;text-decoration:none;font-size:1.1rem}
main{max-width:720px;margin:0 auto;padding:20px 16px 40px}h1{font-size:1.7rem;line-height:1.2;margin:.2em 0 .3em}
.tag{color:var(--muted);margin:0 0 16px}.card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:16px;margin:14px 0}
.card h2{font-size:1.05rem;margin:0 0 6px}.fotos{display:flex;gap:8px;overflow-x:auto;margin:12px 0}.fotos img{height:190px;border-radius:12px;flex:none;max-width:90%;object-fit:cover}
.btn{display:block;text-align:center;padding:14px;border-radius:12px;font-weight:700;text-decoration:none;margin:10px 0;border:2px solid var(--agave);color:var(--agave);background:#fff}
.btn.wa{background:var(--wa);border-color:var(--wa);color:#fff}footer{color:var(--muted);font-size:.9rem;text-align:center;padding:20px 16px}footer a{color:var(--agave)}
</style></head><body>
<header><a href="/">ZonaQro</a></header>
<main>
<h1>${esc(b.nombre)}</h1>
<p class="tag">${esc(cat)} · ${esc(zonas)}, Querétaro</p>
${ft.length ? `<div class="fotos">${ft.map(u => `<img src="${esc(u)}" alt="${esc(b.nombre)}" loading="lazy">`).join("")}</div>` : ""}
${wa ? `<a class="btn wa" href="${esc(wa)}" rel="nofollow noopener">Escribir por WhatsApp</a>` : ""}
<div class="card"><h2>Acerca de este negocio</h2><p style="margin:0">${esc(b.descripcion).replace(/\n/g, "<br>")}</p></div>
${hor || b.horario || b.direccion || b.entrega || web ? `<div class="card"><h2>Información</h2>
${hor ? `<p style="margin:.2em 0"><strong>Horario:</strong> ${esc(horarioTexto(hor))}</p>` : b.horario ? `<p style="margin:.2em 0"><strong>Horario:</strong> ${esc(b.horario)}</p>` : ""}
${b.direccion ? `<p style="margin:.2em 0"><strong>Dirección:</strong> ${esc(b.direccion)}</p>` : ""}
${b.entrega ? `<p style="margin:.2em 0"><strong>Entrega:</strong> ${esc(b.entrega)}</p>` : ""}
${web ? `<p style="margin:.2em 0"><strong>Sitio web:</strong> <a href="${esc(web)}" rel="nofollow noopener">${esc(web.replace(/^https?:\/\//, "").replace(/\/$/, ""))}</a></p>` : ""}</div>` : ""}
<a class="btn" href="/#n-${esc(b.id)}">Ver opiniones y cupones en ZonaQro</a>
${nav.cat ? `<a class="btn" href="${esc(nav.cat[1])}">Más de ${esc(nav.cat[0].replace(/ en .*$/, "").toLowerCase())} en ${esc((b.zonas || ["tu zona"])[0])}</a>` : ""}
<a class="btn" href="${esc(nav.zona ? nav.zona[1] : "/#directorio")}">Más negocios en ${esc((b.zonas || ["tu zona"])[0])}</a>
</main>
<footer>ZonaQro · directorio de negocios, servicios y eventos de Querétaro.<br><a href="/#registrar">Registra tu negocio gratis</a></footer>
</body></html>`;
}

/* ===== Páginas por zona: sirven para compartir (imagen og propia de cada zona) y para buscar "negocios en <zona>" ===== */
const MIN_ZONA = 3; // una zona está activa con 3 negocios con ficha completa (igual que el sitio)
const compDe = b => !b.referencia && !!(horarios(b) || b.horario) && (b.descripcion || "").trim().length >= 30 && String(b.whatsapp || "").replace(/\D/g, "").length >= 10;
function paginaZona(zona, macro, activa, n, url, cats = [], hayEventos = false){
  const sl = slug(zona), og = `${BASE}/og/${sl}.png`, dest = `${BASE}/?zona=${encodeURIComponent(zona)}`;
  const titulo = activa ? `${zona}: negocios y servicios | ZonaQro` : `${zona}: próximamente en ZonaQro`;
  const desc = activa ? `${n} negocios y servicios de ${zona}, Querétaro, con su horario y contacto directo por WhatsApp. Directorio gratuito.` : `ZonaQro está sumando los primeros negocios de ${zona}, Querétaro. Si tienes uno, puedes aparecer gratis y que te escriban directo por WhatsApp.`;
  const h1 = activa ? `Negocios y servicios en ${zona}` : `ZonaQro llega pronto a ${zona}`;
  const texto = activa ? `${n} negocios de ${zona} con su ficha completa. Busca por categoría, mira su horario y escríbeles directo por WhatsApp, sin intermediarios.` : `Estamos sumando los primeros negocios de ${zona}. Si tienes uno, puedes aparecer gratis y tus vecinos te encontrarán y te escribirán directo por WhatsApp.`;
  const prim = activa ? [`${dest}#directorio`, `Ver negocios en ${zona}`] : [`${dest}#negocios`, "Registra tu negocio gratis"];
  const sec = activa ? [`${dest}#negocios`, "Registra tu negocio gratis"] : [`${BASE}/#directorio`, "Ver negocios de Querétaro"];
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
${activa ? "" : '<meta name="robots" content="noindex, follow">\n'}<meta property="og:type" content="website"><meta property="og:site_name" content="ZonaQro"><meta property="og:title" content="${esc(titulo)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(og)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32">
${jsonld(miga([["Inicio", BASE + "/"], [zona, url]]))}
<style>
:root{--bg:#F4F7F2;--ink:#17231C;--muted:#56665B;--line:#D9E2D6;--agave:#2C674B}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
header{background:#fff;border-bottom:1px solid var(--line);padding:12px 16px}header a{color:var(--agave);font-weight:800;text-decoration:none;font-size:1.1rem}
main{max-width:720px;margin:0 auto;padding:28px 16px 40px}h1{font-size:1.9rem;line-height:1.2;margin:.2em 0 .4em}.eyebrow{color:var(--muted);text-transform:uppercase;letter-spacing:.08em;font-size:.8rem;margin:0}
.btn{display:block;text-align:center;padding:14px;border-radius:12px;font-weight:700;text-decoration:none;margin:10px 0;border:2px solid var(--agave);color:var(--agave);background:#fff}.btn.p{background:var(--agave);color:#fff}
h2{font-size:1.15rem;margin:1.4em 0 .4em}.lista{list-style:none;padding:0;margin:10px 0}.lista li{background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin:10px 0}.lista a{font-weight:700;color:var(--agave);text-decoration:none}
footer{color:var(--muted);font-size:.9rem;text-align:center;padding:20px 16px}footer a{color:var(--agave)}
</style></head><body>
<header><a href="/">ZonaQro</a></header>
<main>
<p class="eyebrow">${esc(macro)} · Querétaro</p>
<h1>${esc(h1)}</h1>
<p>${esc(texto)}</p>
<a class="btn p" href="${esc(prim[0])}" data-utm>${esc(prim[1])}</a>
<a class="btn" href="${esc(sec[0])}" data-utm>${esc(sec[1])}</a>
${cats.length ? `<h2>Categorías en ${esc(zona)}</h2><ul class="lista">${cats.map(c => `<li><a href="${esc(c[1])}">${esc(c[0])}</a></li>`).join("")}</ul>` : ""}
</main>
<footer>ZonaQro · directorio gratuito de negocios, servicios y eventos de Querétaro.${hayEventos ? ' <a href="/eventos/">Eventos en Querétaro</a>.' : ""}</footer>
<script>/* conserva las etiquetas utm_* del enlace con el que llegaron, para medir cada ola */
try{ var q = new URLSearchParams(location.search), u = new URLSearchParams(); ["utm_source","utm_medium","utm_campaign"].forEach(function(k){ if(q.get(k)) u.set(k, q.get(k)); });
  if([...u.keys()].length) document.querySelectorAll("a[data-utm]").forEach(function(a){ var x = new URL(a.href); u.forEach(function(v, k){ x.searchParams.set(k, v); }); a.href = x.href; }); }catch(e){}</script>
</body></html>`;
}

/* ===== Utilidades de SEO ===== */
const jsonld = o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`;
const miga = items => ({"@context":"https://schema.org","@type":"BreadcrumbList",itemListElement:items.map((x, i) => ({"@type":"ListItem",position:i + 1,name:x[0],item:x[1]}))});
const ZONAS_TODAS = MACROS.reduce((a, m) => a.concat(m.zonas), []), macroDe = z => MACROS.find(m => m.zonas.includes(z));
const unesc = t => String(t).replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const MIN_LISTA = 3; // una página de categoría o de zona + categoría necesita 3 negocios con ficha completa; con menos sería contenido casi vacío
const CSS_BASE = `:root{--bg:#F4F7F2;--ink:#17231C;--muted:#56665B;--line:#D9E2D6;--agave:#2C674B}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
header{background:#fff;border-bottom:1px solid var(--line);padding:12px 16px}header a{color:var(--agave);font-weight:800;text-decoration:none;font-size:1.1rem}
main{max-width:720px;margin:0 auto;padding:24px 16px 40px}h1{font-size:1.8rem;line-height:1.2;margin:.2em 0 .4em}h2{font-size:1.15rem;margin:1.4em 0 .4em}.eyebrow{color:var(--muted);text-transform:uppercase;letter-spacing:.08em;font-size:.8rem;margin:0}
nav.miga{font-size:.85rem;color:var(--muted);margin:0 0 8px}nav.miga a{color:var(--agave)}
.lista{list-style:none;padding:0;margin:10px 0}.lista li{background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin:10px 0}.lista a{font-weight:700;color:var(--agave);text-decoration:none}.lista p{margin:.2em 0 0;color:var(--muted);font-size:.92rem}
.btn{display:block;text-align:center;padding:14px;border-radius:12px;font-weight:700;text-decoration:none;margin:10px 0;border:2px solid var(--agave);color:var(--agave);background:#fff}.btn.p{background:var(--agave);color:#fff}
footer{color:var(--muted);font-size:.9rem;text-align:center;padding:20px 16px}footer a{color:var(--agave)}`;
const cortar = (t, n) => { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : t; };
function envoltura({titulo, desc, url, og, lds, noindex, miga: ruta, h1, eyebrow, cuerpo, hayEventos}){
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
${noindex ? '<meta name="robots" content="noindex, follow">\n' : ""}<meta property="og:type" content="website"><meta property="og:site_name" content="ZonaQro"><meta property="og:title" content="${esc(titulo)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(og || BASE + "/og.png")}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32">
${(lds || []).map(jsonld).join("\n")}
<style>${CSS_BASE}</style></head><body>
<header><a href="/">ZonaQro</a></header>
<main>
<nav class="miga" aria-label="Ruta">${ruta.map((x, i) => i < ruta.length - 1 ? `<a href="${esc(x[1])}">${esc(x[0])}</a>` : esc(x[0])).join(" › ")}</nav>
<p class="eyebrow">${esc(eyebrow)}</p>
<h1>${esc(h1)}</h1>
${cuerpo}
</main>
<footer>ZonaQro · directorio gratuito de negocios, servicios y eventos de Querétaro.${hayEventos ? ' <a href="/eventos/">Eventos en Querétaro</a>.' : ""}<br><a href="/#negocios">Registra tu negocio gratis</a></footer>
</body></html>`;
}
/* Lista de negocios (categoría en todo Querétaro, o zona + categoría). Cada negocio enlaza a su página; no lleva teléfonos. */
function paginaLista({titulo, desc, url, h1, eyebrow, intro, items, enlaces, ruta, og, hayEventos}){
  const ld = {"@context":"https://schema.org","@type":"ItemList",name:h1,numberOfItems:items.length,itemListElement:items.map((x, i) => ({"@type":"ListItem",position:i + 1,url:x.url,name:x.nombre}))};
  const cuerpo = `<p>${esc(intro)}</p>
<ul class="lista">
${items.map(x => `<li><a href="${esc(x.url)}">${esc(x.nombre)}</a><p>${esc(x.zonas)}${x.desc ? " · " + esc(x.desc) : ""}</p></li>`).join("\n")}
</ul>
${enlaces.length ? `<h2>${esc(enlaces.titulo)}</h2><ul class="lista">${enlaces.map(e => `<li><a href="${esc(e[1])}">${esc(e[0])}</a></li>`).join("")}</ul>` : ""}
<a class="btn p" href="${esc(BASE + "/#directorio")}">Ver todo el directorio</a>`;
  return envoltura({titulo, desc, url, og, lds: [ld, miga(ruta)], miga: ruta, h1, eyebrow, cuerpo, hayEventos});
}
/* ===== Eventos ===== */
function horaIso(h){ // "8:00 pm", "20:00", "4:00 pm a 9:00 pm" → "20:00:00"; si no se entiende ("Por confirmar", "8"), vacío
  const m = String(h || "").match(/(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s?m\b\.?/i) || String(h || "").match(/(\d{1,2}):(\d{2})()/);
  if(!m) return ""; let H = +m[1]; const M = +(m[2] || 0), ap = (m[3] || "").toLowerCase();
  if(ap === "p" && H < 12) H += 12; if(ap === "a" && H === 12) H = 0;
  return H > 23 || M > 59 ? "" : String(H).padStart(2, "0") + ":" + String(M).padStart(2, "0") + ":00";
}
const esGratis = t => /gratis|entrada libre|\blibre\b|\$\s*0(\.0+)?\b/i.test(String(t || ""));
function eventoLd(e, url){
  const t = horaIso(e.hora), ld = {"@context":"https://schema.org","@type":"Event",name:e.titulo,startDate:e.fecha + (t ? "T" + t + "-06:00" : ""),
    eventStatus:"https://schema.org/EventScheduled",eventAttendanceMode:"https://schema.org/OfflineEventAttendanceMode",url,
    location:{"@type":"Place",name:e.lugar,address:{"@type":"PostalAddress",addressLocality:e.zona,addressRegion:"Querétaro",addressCountry:"MX"}}};
  if(e.fecha_fin && e.fecha_fin > e.fecha) ld.endDate = e.fecha_fin;
  if(e.descripcion) ld.description = cortar(e.descripcion, 300);
  if(e.organizador && !/^\s*por confirmar\s*$/i.test(e.organizador)) ld.organizer = {"@type":"Organization",name:e.organizador};
  if(esGratis(e.precio)) ld.offers = {"@type":"Offer",price:"0",priceCurrency:"MXN",availability:"https://schema.org/InStock",url};
  return ld;
}
const MESES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
const fechaTxt = f => { const [a, m, d] = f.split("-").map(Number); return `${d} de ${MESES[m - 1]}`; };
function paginaEventos(eventos, url){
  const n = eventos.length, primeros = eventos.slice(0, 3).map(e => e.titulo);
  const titulo = "Eventos en Querétaro: lo que viene | ZonaQro";
  const desc = cortar(`${n} ${n === 1 ? "evento próximo" : "eventos próximos"} en Querétaro: ${primeros.join(", ")}${n > 3 ? " y más" : ""}. Fecha, lugar y cómo llegar.`, 158);
  const lds = [miga([["Inicio", BASE + "/"], ["Eventos", url]])].concat(eventos.map((e, i) => eventoLd(e, `${url}#e-${slug(e.id || String(i))}`)));
  const cuerpo = `<p>Lo que viene en Querétaro y sus alrededores. Las fechas y los horarios los confirma cada organizador.</p>
<ul class="lista">
${eventos.map((e, i) => `<li id="e-${esc(slug(e.id || String(i)))}"><a href="${esc(BASE + "/#eventos")}">${esc(e.titulo)}</a><p>${esc(fechaTxt(e.fecha))}${e.fecha_fin && e.fecha_fin > e.fecha ? " al " + esc(fechaTxt(e.fecha_fin)) : ""}${horaIso(e.hora) ? " · " + esc(e.hora) : ""} · ${esc(e.lugar)}, ${esc(e.zona)}${esGratis(e.precio) ? " · Gratis" : ""}</p></li>`).join("\n")}
</ul>
<a class="btn p" href="${esc(BASE + "/#eventos")}">Ver la agenda completa</a>`;
  return envoltura({titulo, desc, url, lds, miga: [["Inicio", "/"], ["Eventos", url]], h1: "Eventos en Querétaro", eyebrow: "Agenda", cuerpo, hayEventos: false});
}

async function datos(){
  const f = arg("--datos");
  if(f){ const j = JSON.parse(fs.readFileSync(f, "utf8")); return Array.isArray(j) ? {negocios:j, eventos:[]} : {negocios:j.negocios || [], eventos:j.eventos || []}; } // el archivo de prueba puede ser solo la lista de negocios
  const h = {headers:{apikey:SB_KEY, Authorization:"Bearer " + SB_KEY}};
  const cols = "id,nombre,categoria,tipo,zonas,descripcion,whatsapp,direccion,horario,horarios,entrega,envio,fotos,sitio_web,referencia,alta";
  const r = await fetch(`${SB_URL}/rest/v1/negocios?estado=eq.aprobado&select=${cols}&order=nombre`, h);
  if(!r.ok) throw new Error("Supabase respondió " + r.status);
  let eventos = [];
  try{ const e = await fetch(`${SB_URL}/rest/v1/eventos?estado=eq.aprobado&select=id,titulo,tipo,zona,lugar,fecha,fecha_fin,hora,precio,organizador,descripcion&order=fecha`, h); if(e.ok) eventos = await e.json(); }catch(err){} // sin eventos no se publica la página de eventos; no rompe lo demás
  return {negocios:await r.json(), eventos};
}

(async () => {
  const {negocios: todos, eventos} = await datos(); const lista = todos.filter(completa);
  if(!Array.isArray(todos) || !todos.length) throw new Error("Sin datos: no toco nada para no borrar páginas por un error de red.");
  const rm = d => fs.rmSync(path.join(SAL, d), {recursive:true, force:true});
  ["n", "z", "c", "eventos"].forEach(rm);
  // 1) dirección de cada negocio (sin repetir) y títulos únicos
  const usados = new Set(), titulos = new Set(), url = new Map(), titulo = new Map();
  for(const b of lista){
    let s = slug(b.nombre + " " + (b.zonas || [])[0]); if(usados.has(s)) s += "-" + slug(String(b.id)).slice(0, 6); usados.add(s);
    url.set(b.id, `${BASE}/n/${s}/`); url.set(b.id + ":dir", s);
  }
  // 2) qué zonas, categorías y zona + categoría tienen páginas
  const completos = lista.filter(compDe), zonasDe = b => (b.zonas || []).filter(z => ZONAS_TODAS.includes(z));
  const activa = z => todos.filter(b => compDe(b) && (b.zonas || []).includes(z)).length >= MIN_ZONA;
  const enCat = (cat, z) => completos.filter(b => b.categoria === cat && (!z || (b.zonas || []).includes(z)));
  const catsConPagina = CATS.filter(c => enCat(c.id).length >= MIN_LISTA), zcConPagina = new Set();
  for(const z of ZONAS_TODAS) for(const c of CATS) if(enCat(c.id, z).length >= MIN_LISTA) zcConPagina.add(z + "|" + c.id);
  const urlZ = z => `${BASE}/z/${slug(z)}/`, urlC = c => `${BASE}/c/${c}/`, urlZC = (z, c) => `${BASE}/z/${slug(z)}/${c}/`;
  const hayEventos = eventos.filter(e => e.fecha && (e.fecha_fin || e.fecha) >= new Date().toISOString().slice(0, 10)).length > 0;
  const escribir = (rel, html) => { const f = path.join(SAL, rel, "index.html"); fs.mkdirSync(path.dirname(f), {recursive:true}); fs.writeFileSync(f, html); };
  const urls = [];
  // 3) negocios
  for(const b of lista){
    const z = (b.zonas || []).find(x => ZONAS_TODAS.includes(x) && activa(x)), nav = {};
    if(z) nav.zona = [z, urlZ(z)]; if(z && zcConPagina.has(z + "|" + b.categoria)) nav.cat = [catNombre(b.categoria) + " en " + z, urlZC(z, b.categoria)];
    let html = pagina(b, url.get(b.id), nav), t = html.match(/<title>([^<]*)<\/title>/)[1];
    if(titulos.has(t)){ html = html.replace(t, esc(unesc(t).replace(/ \| ZonaQro$/, "") + " (" + catNombre(b.categoria) + ") | ZonaQro")); t = html.match(/<title>([^<]*)<\/title>/)[1]; }
    if(titulos.has(t)){ html = html.replace(t, t.replace(/ \| ZonaQro$/, "") + " · " + slug(String(b.id)).slice(0, 6) + " | ZonaQro"); t = html.match(/<title>([^<]*)<\/title>/)[1]; }
    titulos.add(t); escribir("n/" + url.get(b.id + ":dir"), html); urls.push(url.get(b.id));
  }
  // 4) zonas (todas, para poder compartirlas; las inactivas llevan noindex y no entran al sitemap)
  const urlsZ = [];
  for(const m of MACROS) for(const z of m.zonas){
    const n = todos.filter(b => compDe(b) && (b.zonas || []).includes(z)).length, act = n >= MIN_ZONA;
    const cats = act ? CATS.filter(c => zcConPagina.has(z + "|" + c.id)).map(c => [c.nombre + " en " + z, urlZC(z, c.id)]) : [];
    escribir("z/" + slug(z), paginaZona(z, m.nombre, act, n, urlZ(z), cats, hayEventos)); if(act) urlsZ.push(urlZ(z));
  }
  // 5) categoría en todo Querétaro y zona + categoría
  const urlsL = [];
  for(const c of catsConPagina){
    const bs = enCat(c.id), porZona = ZONAS_TODAS.map(z => [z, enCat(c.id, z).length]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
    const ruta = [["Inicio", BASE + "/"], [c.nombre, urlC(c.id)]];
    escribir("c/" + c.id, paginaLista({titulo:`${c.nombre}: negocios y servicios en Querétaro | ZonaQro`,
      desc:cortar(`${bs.length} negocios de ${c.nombre.toLowerCase()} en Querétaro${porZona.length ? " (" + porZona.slice(0, 3).map(x => x[0]).join(", ") + ")" : ""}, con horario y contacto directo por WhatsApp. Directorio gratuito.`, 158),
      url:urlC(c.id), h1:`${c.nombre} en Querétaro`, eyebrow:"Directorio", intro:`${c.sub}. Estos negocios de Querétaro tienen su ficha completa: mira su horario y escríbeles directo por WhatsApp, sin intermediarios.`,
      items:bs.map(b => ({nombre:b.nombre, url:url.get(b.id), zonas:(b.zonas || []).join(", "), desc:cortar(b.descripcion, 110)})),
      enlaces:Object.assign(porZona.filter(x => zcConPagina.has(x[0] + "|" + c.id)).map(x => [c.nombre + " en " + x[0], urlZC(x[0], c.id)]), {titulo:`${c.nombre} por zona`}), ruta, hayEventos})); urlsL.push(urlC(c.id));
    for(const [z] of porZona.filter(x => zcConPagina.has(x[0] + "|" + c.id))){
      const bz = enCat(c.id, z), rz = [["Inicio", BASE + "/"], [z, urlZ(z)], [c.nombre, urlZC(z, c.id)]];
      escribir("z/" + slug(z) + "/" + c.id, paginaLista({titulo:`${c.nombre} en ${z}, Querétaro | ZonaQro`,
        desc:cortar(`${bz.length} negocios de ${c.nombre.toLowerCase()} en ${z}: ${bz.slice(0, 3).map(b => b.nombre).join(", ")}${bz.length > 3 ? " y más" : ""}. Mira su horario y escríbeles directo por WhatsApp.`, 158),
        url:urlZC(z, c.id), h1:`${c.nombre} en ${z}`, eyebrow:`${(macroDe(z) || {}).nombre || "Querétaro"} · Querétaro`, intro:`${bz.length} negocios de ${c.nombre.toLowerCase()} en ${z} con su ficha completa. Escríbeles directo por WhatsApp, sin intermediarios.`,
        items:bz.map(b => ({nombre:b.nombre, url:url.get(b.id), zonas:(b.zonas || []).join(", "), desc:cortar(b.descripcion, 110)})),
        enlaces:Object.assign([[`Todos los negocios de ${z}`, urlZ(z)], [`${c.nombre} en todo Querétaro`, urlC(c.id)]], {titulo:"Más"}), ruta:rz, og:`${BASE}/og/${slug(z)}.png`, hayEventos})); urlsL.push(urlZC(z, c.id));
    }
  }
  // 6) eventos próximos
  const hoy = new Date().toISOString().slice(0, 10);
  const proximos = eventos.filter(e => e.titulo && e.lugar && e.zona && /^\d{4}-\d\d-\d\d$/.test(e.fecha || "") && (e.fecha_fin || e.fecha) >= hoy).sort((a, b) => a.fecha.localeCompare(b.fecha)).slice(0, 60);
  const urlsE = proximos.length ? [`${BASE}/eventos/`] : [];
  if(proximos.length) escribir("eventos", paginaEventos(proximos, `${BASE}/eventos/`));
  // 7) sitemap y robots: solo lo que existe y se puede indexar
  const todas = urlsZ.concat(urlsL, urlsE, urls);
  fs.writeFileSync(path.join(SAL, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${BASE}/</loc><lastmod>${hoy}</lastmod><priority>1.0</priority></url>\n${todas.map(u => `  <url><loc>${u}</loc><lastmod>${hoy}</lastmod></url>`).join("\n")}\n</urlset>\n`);
  fs.writeFileSync(path.join(SAL, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${BASE}/sitemap.xml\n`);
  console.log(`${lista.length} páginas de ${todos.length} negocios (omitidos: ${todos.length - lista.length} sin ficha completa), ${MACROS.reduce((a, m) => a + m.zonas.length, 0)} de zona (${urlsZ.length} activas), ${urlsL.length} de categoría y zona + categoría, ${proximos.length ? "1 de eventos (" + proximos.length + " eventos)" : "sin página de eventos"}`);
})().catch(e => { console.error(e.message); process.exit(1); });
