#!/usr/bin/env node

import { zoteroCliJson, buscarPorColeccionKey } from "../connectors/zotero.js";

interface CollectionRaw {
  collectionID: number;
  key: string;
  collectionName: string;
  parentCollectionID: number | null;
  itemCount: number;
}

interface ItemJson {
  key: string;
  title: string;
  fields: { date?: string; abstractNote?: string; publicationTitle?: string; DOI?: string };
  creators?: { firstName?: string; lastName?: string }[];
  typeName?: string;
}

const raws = zoteroCliJson<CollectionRaw[]>("collection list");
const inest = raws.find((c) => c.collectionName === "Inestabilidad PFM")!;

console.log("\n\x1b[1;34m═ ANÁLISIS: Inestabilidad PFM ═\x1b[0m\n");
console.log(`  Colección: "${inest.collectionName}"`);
console.log(`  Items totales: ${inest.itemCount}`);
console.log(`  Key: ${inest.key}`);

// Padre
const padre = raws.find((c) => c.collectionID === inest.parentCollectionID);
console.log(`  Padre: "${padre?.collectionName ?? "raíz"}"`);
console.log();

// Subcolecciones
const subs = raws.filter((c) => c.parentCollectionID === inest.collectionID);
console.log(`\x1b[1mSubcolecciones (${subs.length}):\x1b[0m`);
for (const s of subs) {
  console.log(`  • "${s.collectionName}" → ${s.itemCount} items`);
}
console.log();

// Items directos de Inestabilidad PFM
const items = zoteroCliJson<ItemJson[]>(`collection items ${inest.key}`);
console.log(`\x1b[1mItems DIRECTOS en Inestabilidad PFM (${items.length}):\x1b[0m\n`);

const porAnio = new Map<string, number>();
const porTipo = new Map<string, number>();
const tipos = new Set<string>();

for (const item of items) {
  const year = item.fields?.date ? item.fields.date.slice(0, 4) : "????";
  const tipo = item.typeName ?? "unknown";
  tipos.add(tipo);
  porAnio.set(year, (porAnio.get(year) ?? 0) + 1);
  porTipo.set(tipo, (porTipo.get(tipo) ?? 0) + 1);

  const autor = item.creators?.[0]
    ? `${item.creators[0].lastName ?? ""} ${item.creators[0].firstName?.[0] ?? ""}.`
    : "s/a";
  const revista = item.fields?.publicationTitle
    ? ` (${item.fields.publicationTitle})`
    : "";
  const doi = item.fields?.DOI ?? "";
  const abstract = item.fields?.abstractNote ?? "";

  console.log(`  [${year}] ${item.title}`);
  console.log(`         ${autor}${revista}`);
  if (doi) console.log(`         DOI: ${doi}`);
  if (abstract) {
    const preview = abstract.length > 150 ? abstract.slice(0, 150) + "..." : abstract;
    console.log(`         Resumen: ${preview}`);
  }
  console.log();
}

// Items de subcolecciones
for (const s of subs) {
  const subItems = zoteroCliJson<ItemJson[]>(`collection items ${s.key}`);
  console.log(`\x1b[1mItems en "${s.collectionName}" (${subItems.length}):\x1b[0m`);
  for (const item of subItems) {
    const year = item.fields?.date ? item.fields.date.slice(0, 4) : "????";
    console.log(`  [${year}] ${item.title}`);
  }
  console.log();
}

// Estadísticas
console.log(`\x1b[1;34m📊 ESTADÍSTICAS\x1b[0m\n`);
console.log(`  Total items (directos + subcols): ${items.length + subs.reduce((s, c) => s + c.itemCount, 0)}`);
console.log(`  Tipos de documento: ${Array.from(tipos).join(", ")}`);

console.log(`\n  Items por año:`);
const sortedYears = Array.from(porAnio.entries()).sort((a, b) => a[0].localeCompare(b[0]));
for (const [year, count] of sortedYears) {
  console.log(`    ${year}: ${count} items`);
}

console.log(`\n  Items por tipo:`);
for (const [tipo, count] of porTipo) {
  console.log(`    ${tipo}: ${count}`);
}

// Sugerencias
console.log(`\n\x1b[1;32m💡 OBSERVACIONES\x1b[0m\n`);

// Detectar si faltan subcolecciones para temas recurrentes
const titles = [...items.map((i) => i.title), ...subs.flatMap((s) => zoteroCliJson<ItemJson[]>(`collection items ${s.key}`).map((i) => i.title))];
const titleText = titles.join(" ").toLowerCase();

const topicKeywords = [
  ["MPFL", "medial patellofemoral ligament", "reconstrucción mpfl"],
  ["TT-TG", "tibial tuberosity", "tuberosidad tibial"],
  ["Osteotomía", "osteotomy", "osteotomia"],
  ["Trocleoplastia", "trochleoplasty", "trocleoplastia"],
  ["Rotación femoral", "femoral anteversion", "torsion", "torsión", "rotacion femoral"],
  ["Inestabilidad recurrente", "recurrent dislocation", "luxación recidivante"],
  ["Cierre medial femoral", "medial closing wedge", "cierre medial"],
  ["Evaluación imagenológica", "mri", "tc", "ct scan", "ángulo", "angle"],
];

for (const [tema, ...palabras] of topicKeywords) {
  const encontrado = palabras.some((p) => titleText.includes(p));
  if (!encontrado) {
    console.log(`  ❓ No se encontraron items sobre "${tema}" - ¿falta una subcolección?`);
  } else {
    console.log(`  ✓ Hay items sobre "${tema}"`);
  }
}
