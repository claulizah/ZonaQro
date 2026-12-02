#!/usr/bin/env node
/* Pruebas del SEO local (D): páginas por categoría y por zona + categoría, datos estructurados (LocalBusiness, ItemList, Event, migas de pan),
   sitemap al día, títulos y descripciones únicos, enlaces internos sin romper y sin datos personales.
   Corre el generador con datos de prueba (nunca toca Supabase). Uso: node tests/seo.js */
const fs = require("fs"), os = require("os"), path = require("path"), cp = require("child_process");
const RAIZ = path.join(__dirname, "..");
const BASE = "https://zonaqro.com";
const fallos = []; let pruebas = 0;
const ok = (c, m) => { pruebas++; if(!c){ fallos.push(m); console.log("  ✗ " + m); } else console.log("  ✓ " + m); };
const dia = n => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const L = "Descripción suficientemente larga para pasar el mínimo de la ficha del negocio.";
let k = 0;
const neg = (nombre, zona, cat, ex = {}) => Object.assign({ id: "id" + (++k), nombre, categoria: cat, tipo: "local", zonas: [zona], descripcion: L + " Ficha " + k, whatsapp: "44299" + String(10000 + k), horario: "Lun a Vie 9 a 6", horarios: null, estado: "aprobado", direccion: "Calle Uno " + k, referencia: false, alta: "2026-01-01", fotos: [], sitio_web: "", entrega: "" }, ex);
const NEG = [
  neg("Tacos Uno", "Zibatá", "gastronomia"), neg("Tacos Uno", "Zibatá", "gastronomia"), neg("Café Dos", "Zibatá", "gastronomia"), neg("<script>alert(1)</script> Tacos", "Zibatá", "gastronomia"),
  neg("Plomería Express", "Zibatá", "hogar"), neg("Electricista Luz", "Zibatá", "hogar"),                                            // solo 2 en Zibatá: sin página de zona + categoría
  neg("Estética Bella", "Zakia", "belleza"), neg("Nails Ana", "Zakia", "belleza"), neg("Barbería Uno", "Zakia", "belleza"), neg("Café Zakia", "Zakia", "gastronomia"),
  neg("Sin Horario", "Zibatá", "gastronomia", { horario: "" }), neg("Lugar Referencia", "Zibatá", "gastronomia", { referencia: true, whatsapp: "" }), neg("correo@x.com", "Zibatá", "gastronomia")
];
const EV = [
  { id: "e1", titulo: "Bazar de invierno", tipo: "bazar", zona: "Zibatá", lugar: "Parque central", fecha: dia(5), fecha_fin: null, hora: "8:00 pm", precio: "Entrada libre", organizador: "Comité vecinal", descripcion: "Mesas de comida y artesanías.", estado: "aprobado" },
  { id: "e2", titulo: "Concierto <en vivo>", tipo: "concierto", zona: "Ciudad de Querétaro", lugar: "Foro Central", fecha: dia(9), fecha_fin: null, hora: "Por confirmar", precio: "$350", organizador: "Por confirmar", descripcion: "", estado: "aprobado" },
  { id: "e3", titulo: "Feria de la primavera", tipo: "feria", zona: "Zakia", lugar: "Explanada", fecha: dia(3), fecha_fin: dia(6), hora: "4:00 pm a 9:00 pm", precio: "Gratis", organizador: "", descripcion: "", estado: "aprobado" },
  { id: "e4", titulo: "Evento que ya pasó", tipo: "bazar", zona: "Zibatá", lugar: "Plaza", fecha: dia(-5), fecha_fin: null, hora: "5 pm", precio: "Gratis", organizador: "", descripcion: "", estado: "aprobado" },
  { id: "e5", titulo: "Evento sin lugar", tipo: "bazar", zona: "Zibatá", lugar: "", fecha: dia(4), fecha_fin: null, hora: "5 pm", precio: "Gratis", organizador: "", descripcion: "", estado: "aprobado" }
];
const base = fs.mkdtempSync(path.join(os.tmpdir(), "zq-seo-"));
let n = 0;
function genera(datos){ const d = path.join(base, "s" + (++n)); fs.mkdirSync(d); const f = path.join(d, "datos.json"); fs.writeFileSync(f, JSON.stringify(datos)); const out = cp.execFileSync(process.execPath, [path.join(RAIZ, "scripts", "generar-paginas.js"), "--datos", f, "--salida", d], { encoding: "utf8" }); return { d, out }; }
function paginas(d){ const r = []; const ir = (rel) => { for(const e of fs.readdirSync(path.join(d, rel), { withFileTypes: true })){ const p = path.join(rel, e.name); if(e.isDirectory()) ir(p); else if(e.name === "index.html") r.push(rel); } }; for(const t of ["n", "z", "c", "eventos"]) if(fs.existsSync(path.join(d, t))) ir(t); return r; }
const leer = (d, rel) => fs.readFileSync(path.join(d, rel, "index.html"), "utf8");
const lds = html => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
const titulo = h => h.match(/<title>([^<]*)<\/title>/)[1], desc = h => h.match(/name="description" content="([^"]*)"/)[1];
const loc = d => [...fs.readFileSync(path.join(d, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
const aRel = u => u.replace(BASE + "/", "").replace(/\/$/, "");

const { d, out } = genera({ negocios: NEG, eventos: EV });
const todas = paginas(d), sm = loc(d);
console.log("Generador: " + out.trim());
{ console.log("\n== Qué páginas existen (reglas de 3 negocios)");
  const hay = rel => fs.existsSync(path.join(d, rel, "index.html"));
  ok(hay("c/gastronomia") && hay("c/belleza"), "hay página de categoría cuando hay 3 negocios o más (gastronomía y belleza)");
  ok(!hay("c/hogar"), "no hay página de categoría con solo 2 negocios (hogar)");
  ok(hay("z/zibata/gastronomia") && hay("z/zakia/belleza"), "hay página de zona + categoría con 3 negocios o más");
  ok(!hay("z/zibata/hogar") && !hay("z/zakia/gastronomia"), "no hay zona + categoría con menos de 3 (hogar en Zibatá, gastronomía en Zakia)");
  const g = leer(d, "c/gastronomia");
  ok(!/Sin Horario|Lugar Referencia|correo@x\.com/.test(g), "no entran negocios incompletos, de referencia ni con un correo como nombre");
  ok(hay("eventos") && !hay("eventos/x"), "hay página de eventos cuando hay eventos próximos");
  const ev = lds(leer(d, "eventos")).filter(x => x["@type"] === "Event");
  ok(ev.length === 3 && !ev.some(e => /ya pasó|sin lugar/i.test(e.name)), "solo entran eventos próximos y completos (3 de 5: sin el que ya pasó ni el que no tiene lugar)"); }
{ console.log("\n== Sitemap al día");
  ok(sm.every(u => u === BASE + "/" || fs.existsSync(path.join(d, aRel(u), "index.html"))), "todas las direcciones del sitemap existen (" + sm.length + ")");
  ok(new Set(sm).size === sm.length, "sin direcciones repetidas");
  ok(sm.includes(BASE + "/c/gastronomia/") && sm.includes(BASE + "/z/zibata/gastronomia/") && sm.includes(BASE + "/eventos/") && sm.includes(BASE + "/z/zibata/"), "incluye categorías, zona + categoría, eventos y zonas activas");
  ok(!sm.includes(BASE + "/c/hogar/") && !sm.includes(BASE + "/z/juriquilla/"), "no incluye páginas que no cumplen su regla ni zonas sin activar");
  const noindex = todas.filter(r => /name="robots" content="noindex/.test(leer(d, r))).map(r => BASE + "/" + r + "/");
  ok(noindex.length > 0 && noindex.every(u => !sm.includes(u)), "ninguna página con noindex aparece en el sitemap (" + noindex.length + " con noindex)");
  ok(todas.filter(r => r.startsWith("n/")).every(r => sm.includes(BASE + "/" + r + "/")), "todas las páginas de negocio están en el sitemap"); }
{ console.log("\n== Títulos y descripciones únicos");
  const ts = todas.map(r => titulo(leer(d, r))), ds = todas.map(r => desc(leer(d, r)));
  const dup = a => a.filter((x, i) => a.indexOf(x) !== i);
  ok(dup(ts).length === 0, "ningún título se repite en las " + todas.length + " páginas" + (dup(ts).length ? ": " + dup(ts)[0] : ""));
  ok(dup(ds).length === 0, "ninguna descripción se repite" + (dup(ds).length ? ": " + dup(ds)[0] : ""));
  ok(ds.every(x => x.length > 40 && x.length <= 200) && ts.every(x => x.length <= 90), "títulos de hasta 90 y descripciones de 40 a 200 caracteres");
  ok(todas.every(r => leer(d, r).includes(`<link rel="canonical" href="${BASE}/${r}/">`) && /<html lang="es">/.test(leer(d, r)) && /property="og:title"/.test(leer(d, r))), "todas tienen idioma, dirección canónica y datos para compartir");
  const tacos = todas.filter(r => r.startsWith("n/") && /Tacos Uno/.test(titulo(leer(d, r)))).map(r => titulo(leer(d, r)));
  ok(tacos.length === 2 && tacos[0] !== tacos[1], "dos negocios con el mismo nombre y zona reciben títulos distintos"); }
const unaN = todas.find(r => r.startsWith("n/") && /Café Dos/.test(leer(d, r)));
{ console.log("\n== Datos estructurados");
  ok(todas.every(r => { try{ return lds(leer(d, r)).length > 0; }catch(e){ return false; } }), "todas las páginas tienen JSON-LD válido (se pudo leer)");
  const nlds = todas.filter(r => r.startsWith("n/")).map(r => lds(leer(d, r)));
  ok(nlds.every(l => l[0]["@type"] === "LocalBusiness" && l[1]["@type"] === "BreadcrumbList"), "cada negocio: LocalBusiness y migas de pan");
  bc = lds(leer(d, unaN))[1].itemListElement;
  ok(bc[0].name === "Inicio" && bc.some(x => x.name === "Zibatá") && bc[bc.length - 1].item === `${BASE}/${unaN}/` && bc.every((x, i) => x.position === i + 1), "las migas de pan van de Inicio a la zona y la categoría, y terminan en la propia página");
  const cat = lds(leer(d, "c/gastronomia")), it = cat.find(x => x["@type"] === "ItemList");
  ok(it.numberOfItems === 5 && it.itemListElement.length === 5 && (leer(d, "c/gastronomia").match(/<li><a href="https:\/\/zonaqro\.com\/n\//g) || []).length === 5, "la lista de categoría tiene 5 negocios y coincide con lo que se ve");
  ok(it.itemListElement.every(x => x.url.startsWith(BASE + "/n/") && fs.existsSync(path.join(d, aRel(x.url), "index.html"))), "cada elemento de la lista enlaza a la página de su negocio");
  const evs = lds(leer(d, "eventos")).filter(x => x["@type"] === "Event"), por = id => evs.find(e => e.name.includes(id));
  ok(evs.every(e => e.name && /^\d{4}-\d\d-\d\d(T\d\d:\d\d:\d\d-06:00)?$/.test(e.startDate) && e.location && e.location.name && e.location.address && e.location.address.addressLocality && e.eventStatus && e.url), "cada Event tiene nombre, fecha de inicio válida, lugar con dirección, estado y dirección");
  const bazar = por("Bazar"), conc = por("Concierto"), feria = por("Feria");
  ok(bazar.startDate === dia(5) + "T20:00:00-06:00" && feria.startDate === dia(3) + "T16:00:00-06:00", "la hora se entiende ('8:00 pm' → 20:00, '4:00 pm a 9:00 pm' → 16:00, zona horaria de Querétaro)");
  ok(conc.startDate === dia(9), "si la hora es 'Por confirmar', solo va la fecha (no se inventa una hora)");
  ok(feria.endDate === dia(6) && !bazar.endDate, "un evento de varios días lleva fecha de fin; uno de un día, no");
  ok(bazar.offers && bazar.offers.price === "0" && feria.offers && !conc.offers, "'Entrada libre' y 'Gratis' llevan oferta de $0; uno de $350 no se marca como gratis");
  ok(bazar.organizer && bazar.organizer.name === "Comité vecinal" && !conc.organizer, "el organizador se publica solo si es real ('Por confirmar' no)");
  ok(/Concierto &lt;en vivo&gt;/.test(leer(d, "eventos")) && !/Concierto <en vivo>/.test(leer(d, "eventos")), "el HTML del evento va escapado");
  const web = fs.readFileSync(path.join(RAIZ, "index.html"), "utf8"), w = lds(web.slice(0, web.indexOf("</head>"))).filter(x => x["@graph"]);
  ok(w.length === 1 && w[0]["@graph"].map(x => x["@type"]).join() === "Organization,WebSite" && !/@[a-z]|\d{7}/i.test(JSON.stringify(w[0]).replace(/"@[a-z]+"/g, "")), "la portada declara Organization y WebSite, sin correos ni teléfonos"); }
{ console.log("\n== Enlaces internos y datos personales");
  const hrefs = r => [...leer(d, r).matchAll(/href="(https:\/\/zonaqro\.com\/(?:n|z|c|eventos)\/[^"#?]*)"/g)].map(m => m[1]);
  const rotos = []; for(const r of todas) for(const u of hrefs(r)) if(!fs.existsSync(path.join(d, aRel(u), "index.html"))) rotos.push(r + " → " + u);
  ok(rotos.length === 0, "ningún enlace interno apunta a una página que no existe" + (rotos[0] ? ": " + rotos[0] : ""));
  const zib = leer(d, "z/zibata");
  ok(zib.includes(`${BASE}/z/zibata/gastronomia/`) && !zib.includes(`${BASE}/z/zibata/hogar/`), "la página de la zona enlaza a sus categorías con página (y solo a esas)");
  ok(leer(d, unaN).includes(`${BASE}/z/zibata/gastronomia/`) && leer(d, unaN).includes(`${BASE}/z/zibata/"`), "el negocio enlaza a su zona y a su categoría en esa zona");
  const listas = todas.filter(r => !r.startsWith("n/"));
  ok(listas.every(r => !/44299\d{5}|\+52/.test(leer(d, r))), "las páginas de zona, categoría y eventos no publican teléfonos");
  ok(!/<script>alert\(1\)<\/script> Tacos/.test(leer(d, "c/gastronomia")) && /&lt;script&gt;alert\(1\)&lt;\/script&gt; Tacos/.test(leer(d, "c/gastronomia")), "un nombre con HTML se muestra como texto");
  ok(todas.every(r => lds(leer(d, r)).every(x => !/telephone/.test(JSON.stringify(x)) || x["@type"] === "LocalBusiness")), "solo la ficha de cada negocio lleva teléfono en sus datos estructurados (como ya hacía)"); }
{ console.log("\n== Reglas que cambian con los datos y repetibilidad");
  const menos = NEG.filter(x => x.nombre !== "Café Dos" && !/script/.test(x.nombre)), r2 = genera({ negocios: menos, eventos: [] });
  const hay2 = rel => fs.existsSync(path.join(r2.d, rel, "index.html"));
  ok(!hay2("z/zibata/gastronomia") && !hay2("c/gastronomia") === false, "si una zona + categoría baja de 3 negocios, su página desaparece (y la de categoría sigue si hay 3 en total)");
  ok(!hay2("eventos") && !loc(r2.d).includes(BASE + "/eventos/"), "sin eventos próximos no hay página de eventos ni entrada en el sitemap");
  ok(loc(r2.d).every(u => u === BASE + "/" || fs.existsSync(path.join(r2.d, aRel(u), "index.html"))), "y el sitemap sigue sin direcciones que no existen");
  const a = genera({ negocios: NEG, eventos: EV }), b = genera({ negocios: NEG, eventos: EV }), pa = paginas(a.d);
  ok(pa.length === paginas(b.d).length && pa.every(r => leer(a.d, r) === leer(b.d, r)) && fs.readFileSync(path.join(a.d, "sitemap.xml"), "utf8") === fs.readFileSync(path.join(b.d, "sitemap.xml"), "utf8"), "correrlo dos veces da exactamente lo mismo (" + pa.length + " páginas)");
  const wf = fs.readFileSync(path.join(RAIZ, ".github", "workflows", "paginas.yml"), "utf8");
  ok(/git add -A n z c eventos sitemap\.xml robots\.txt/.test(wf), "el workflow diario guarda las carpetas nuevas (c y eventos)");
  const zonas = genera(NEG); ok(fs.existsSync(path.join(zonas.d, "z", "zibata", "index.html")), "el archivo de datos puede seguir siendo solo la lista de negocios (compatibilidad)"); }

console.log("\n" + (fallos.length ? fallos.length + " de " + pruebas + " pruebas fallaron" : "Todo bien: " + pruebas + " pruebas"));
process.exit(fallos.length ? 1 : 0);
