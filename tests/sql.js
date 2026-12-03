#!/usr/bin/env node
/* Pruebas de la consulta de verificación de SQL (sin base de datos, solo texto): cada sección numerada de supabase.sql (y cada parte 29a a 29e) tiene su fila en
   docs/verificar-sql.sql, la consulta no escribe nada y el README la exige en el despliegue y en el checklist go/no-go. Uso: node tests/sql.js */
const fs = require("fs"), path = require("path"), raiz = path.join(__dirname, "..");
const sql = fs.readFileSync(path.join(raiz, "supabase.sql"), "utf8"), ver = fs.readFileSync(path.join(raiz, "docs", "verificar-sql.sql"), "utf8"), readme = fs.readFileSync(path.join(raiz, "README.md"), "utf8");
const fallos = []; let pruebas = 0;
const ok = (c, m) => { pruebas++; if(!c){ fallos.push(m); console.log("  ✗ " + m); } else console.log("  ✓ " + m); };

// Secciones que declara supabase.sql: "-- 7) ..." (1 a 19), "-- ===== 27. ..." y las partes "-- 29a. ..."
const secciones = [...new Set([...sql.matchAll(/^-- (\d+)\) /gm)].map(m => m[1]).concat([...sql.matchAll(/^-- ===== (\d+)\. /gm)].map(m => m[1])).concat([...sql.matchAll(/^-- (29[a-e])\. /gm)].map(m => m[1])))].filter(s => s !== "29");  // la 29 se verifica por partes (29a a 29e)
const filas = new Set([...ver.matchAll(/select\s+[\d.]+(?:\s+ord)?,\s*'(\d+[a-e]?)'\s*(?:sec)?,/g)].map(m => m[1]));
console.log("\n== Cobertura");
ok(secciones.length >= 39, "supabase.sql declara " + secciones.length + " secciones/partes (se esperan 39 o más: 1 a 35 y 29a a 29e)");
const sinFila = [...new Set(secciones)].filter(s => !filas.has(s));
ok(sinFila.length === 0, "toda sección de supabase.sql tiene su fila en docs/verificar-sql.sql" + (sinFila.length ? " (faltan: " + sinFila.join(", ") + ")" : ""));
const maxN = Math.max(...secciones.map(s => parseInt(s, 10)).filter(n => n < 100)), siguiente = String(maxN + 1);  // una fila adelantada (la siguiente sección, aún en una rama) se permite
const huerfanas = [...filas].filter(f => !secciones.includes(f) && f !== siguiente);
ok(huerfanas.length === 0, "la consulta no tiene filas de secciones que no existen" + (huerfanas.length ? " (sobran: " + huerfanas.join(", ") + ")" : ""));
// La detección de faltantes funciona: con una sección inventada, el chequeo la marcaría
const inventada = "99"; ok(![...new Set(secciones.concat([inventada]))].every(s => filas.has(s)), "el chequeo de cobertura detecta una sección nueva sin fila");

console.log("\n== La consulta solo lee");
const sinComentarios = ver.replace(/--.*$/gm, "");
ok(!/\b(insert|update|delete|drop|alter|create|grant|revoke|truncate)\b/i.test(sinComentarios.replace(/'[^']*'/g, "''")), "no contiene instrucciones que escriban (insert, update, delete, drop, alter, create, grant, revoke, truncate)");
ok(/order by ord/i.test(ver) && /'TODAS'/.test(ver) && /bool_and\(ok\)/i.test(ver), "devuelve una fila por sección y una fila final TODAS");
ok(/pg_get_functiondef|pg_get_constraintdef|aclexplode|information_schema\.columns|pg_policies|pg_trigger/.test(ver) && !/count\(\*\)\s+from\s+public\.(negocios|eventos|resenas|metricas|correos|reclamos|prospectos)\b/i.test(ver), "mira objetos del catálogo, no cuenta filas de tablas que podrían no existir");

console.log("\n== README");
const dep = readme.slice(readme.indexOf("### 4. Despliegue"), readme.indexOf("### 5."));
const chk = readme.slice(readme.indexOf("### 10. Checklist go/no-go"), readme.indexOf("### 11. "));
ok(/docs\/verificar-sql\.sql/.test(dep), "el Despliegue manda correr docs/verificar-sql.sql");
ok(/docs\/verificar-sql\.sql/.test(chk) && /TODAS/.test(chk), "el checklist go/no-go exige la consulta de verificación con TODAS en true");
ok(/### 11\. /.test(readme) && /docs\/verificar-sql\.sql/.test(readme.slice(readme.indexOf("### 11. "))), "hay una sección del runbook que explica cómo leer la consulta");

console.log("\n" + (fallos.length ? fallos.length + " fallaron de " + pruebas : "Todo bien: " + pruebas + " pruebas"));
process.exit(fallos.length ? 1 : 0);
