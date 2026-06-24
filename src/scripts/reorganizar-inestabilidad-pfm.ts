#!/usr/bin/env node

import { zoteroCliJson } from "../connectors/zotero.js";

interface CollectionRaw { collectionID: number; key: string; collectionName: string; parentCollectionID: number | null; itemCount: number }
interface ItemJson { key: string; title: string; fields: { abstractNote?: string }; typeName?: string }

const raws = zoteroCliJson<CollectionRaw[]>("collection list");
const inest = raws.find((c) => c.collectionName === "Inestabilidad PFM")!;
const oldSubs = raws.filter((c) => c.parentCollectionID === inest.collectionID);

console.log("\x1b[1;34m=== Plan de Reorganizaci\u00f3n: Inestabilidad PFM ===\x1b[0m\n");
console.log(`Key de Inestabilidad PFM: ${inest.key}`);
console.log(`Subcolecciones actuales: ${oldSubs.map((s) => `"${s.collectionName}"`).join(", ")}\n`);

// ─── 1. Obtener todos los items ───

interface ItemInfo { key: string; title: string; keywords: string[]; origen: string }

function getItems(collectionKey: string, origen: string): ItemInfo[] {
  const items = zoteroCliJson<ItemJson[]>(`collection items ${collectionKey}`);
  return items
    .filter((i) => i.typeName !== "attachment")
    .map((i) => {
      const text = `${i.title} ${i.fields?.abstractNote ?? ""}`.toLowerCase();
      return { key: i.key, title: i.title, keywords: text.split(/\s+/), origen };
    });
}

const itemsDirectos = getItems(inest.key, "Inestabilidad PFM");
const itemsSubs = oldSubs.flatMap((s) => getItems(s.key, s.collectionName));

console.log(`Items directos: ${itemsDirectos.length}`);
console.log(`Items en subcols: ${itemsSubs.length} (${oldSubs.map((s) => `${s.collectionName}: ${getItems(s.key, s.collectionName).length}`).join(", ")})\n`);

// ─── 2. Clasificar ───

interface Category { name: string; items: ItemInfo[] }
const cats: Category[] = [
  { name: "01. MPFL - Anatom\u00eda y Biomec\u00e1nica", items: [] },
  { name: "02. MPFL - T\u00e9cnicas Quir\u00fargicas", items: [] },
  { name: "03. MPFL - Resultados y Revisiones", items: [] },
  { name: "04. Evaluaci\u00f3n Imagenol\u00f3gica", items: [] },
  { name: "05. Trocleoplastia / Osteotom\u00eda Femoral", items: [] },
  { name: "06. Osteotom\u00eda Tuberosidad Tibial (OTT)", items: [] },
  { name: "07. Gu\u00edas y Consensos / State of Art", items: [] },
  { name: "08. Manejo Inicial / Primera Luxaci\u00f3n", items: [] },
  { name: "09. Manejo No Quir\u00fargico / Rehab", items: [] },
  { name: "10. Pediatr\u00eda / Esqueleto Inmaduro", items: [] },
  { name: "11. Anteversi\u00f3n Femoral", items: [] },
  { name: "12. Predictores / Scoring", items: [] },
];

const rules: [number, string[]][] = [
  [0, ["anatomy", "biomechanics", "medial patellofemoral ligament anatomy"]],
  [1, ["reconstruction technique", "surgical technique", "v-shaped", "all suture", "gracilis", "plastie"]],
  [2, ["outcomes", "systematic review", "meta-analysis", "scoping review", "comprehensive review", "autograft versus allograft"]],
  [3, ["imaging", "mri", "ct ", "radiographic", "tt-tg", "dejour", "measurement", "roman arch", "flexion angle", "trochlear dysplasia"]],
  [4, ["trochleoplasty", "groove deepening", "recession wedge", "entrance grooveplasty", "derotational"]],
  [5, ["tibial tubercle osteotomy", "tibial tuberosity osteotomy", "tibial tubercle osteotomies"]],
  [6, ["current concepts", "current approach", "state of the art", "guidelines", "consensus", "towards a better understanding"]],
  [7, ["first-time", "first time", "management of the first"]],
  [8, ["non-surgical", "nonsurgical", "rehabilitation", "conservative"]],
  [9, ["skeletally immature", "children", "adolescents"]],
  [10, ["anteversion", "femoral anteversion"]],
  [11, ["predictive", "scoring", "risk factor"]],
];

// More specific rules for items that need manual mapping
const manualMap: [string, number][] = [
  // Guías/Consensos
  ["Patellofemoral Instability Part I: Evaluation and Nonsurgical Treatment", 6],
  ["Patellofemoral Instability Part II: Surgical Treatment", 6],
  ["Patellofemoral joint including patellar instability part 3", 6],
  ["Patellofemoral instability part 1 (When to operate and soft tissue procedures): State of the art", 6],
  ["Patellofemoral instability part 2 (Bony procedure for patellar surgical stabilization): State of the art", 6],
  ["Patellar instability: current approach", 6],
  ["The management of lateral patellar dislocation: state of the art", 6],
  ["Current concepts in the treatment of first-time patella dislocation in children and adolescents", 6],
  ["Current concepts in the surgical management of patellar instability", 6],
  ["Consensus guidelines for management of patellofemoral instability", 6],
  ["Towards a better understanding of patellofemoral instability: a Tower of Babel challenge", 6],
  // Evaluación Imagenológica
  ["Tibial tuberosity", 3],
  ["Tibial tubercle to trochlear groove", 3],
  ["Measurement of TT-TG", 3],
  ["Knee surg sports traumatol arthrosc", 3],
  ["Medial patellofemoral ligament reconstruction: A review", 2],
  ["Reconstruction of the Medial Patellofemoral Ligament", 1],
  ["Imaging evaluation of patellofemoral joint instability: a review", 3],
  // Manejo No Quirúrgico
  ["Surgical versus non-surgical interventions for treating patellar dislocation", 8],
  ["Lateral Patellar Dislocation: A Critical Review and Update of Evidence-Based Rehabilitation Practice Guidelines", 8],
  // Manejo Inicial
  ["Management of the first-time lateral patellar dislocation", 7],
  // OTT
  ["Tibial Tubercle Osteotomies: a Review", 5],
  ["Tibial Tubercle Osteotomy: Indications, Outcomes, and Complications", 5],
  // Trocleoplastia
  ["Trochleoplasty: Groove-Deepening", 4],
  // Scoping review of MPFL techniques
  ["Medial Patellofemoral Ligament Reconstruction Techniques and Outcomes: a Scoping Review", 1],
  ["Medial Patellofemoral Ligament Reconstruction: Indications, Technique, and Outcomes", 1],
  // Predictores
  ["Predictive Scoring for Recurrent Patellar Instability After a First-time Patellar Dislocation", 11],
];

function classify(item: ItemInfo): number | null {
  // Manual mapping first (by title substring)
  for (const [titlePart, catIdx] of manualMap) {
    if (item.title.toLowerCase().includes(titlePart.toLowerCase())) return catIdx;
  }
  // Keyword-based
  const text = item.keywords.join(" ");
  for (const [catIdx, keywords] of rules) {
    if (keywords.some((k) => text.includes(k))) return catIdx;
  }
  return null;
}

const allItems = [...itemsDirectos, ...itemsSubs];
const unassigned: ItemInfo[] = [];

for (const item of allItems) {
  const catIdx = classify(item);
  if (catIdx !== null) {
    cats[catIdx].items.push(item);
  } else {
    unassigned.push(item);
  }
}

// Print classification
for (const cat of cats) {
  if (cat.items.length === 0) continue;
  console.log(`\x1b[1m${cat.name}\x1b[0m (${cat.items.length} items)`);
  for (const item of cat.items) {
    const preview = item.title.length > 90 ? item.title.slice(0, 87) + "..." : item.title;
    const src = item.origen !== "Inestabilidad PFM" ? ` \x1b[90m[desde: ${item.origen}]\x1b[0m` : "";
    console.log(`  \u2713 ${preview}${src}`);
  }
  console.log();
}

if (unassigned.length > 0) {
  console.log(`\x1b[1;33mSIN CLASIFICAR (${unassigned.length})\x1b[0m`);
  for (const item of unassigned) {
    console.log(`  ? ${item.title}`);
  }
  console.log();
}

// ─── 3. Generar comandos ───

console.log("\x1b[1;32m" + "=".repeat(60));
console.log("COMANDOS A EJECUTAR");
console.log("=".repeat(60) + "\x1b[0m\n");

// 3a. Crear colecciones
console.log("\x1b[1;36m# 1. Crear nuevas subcolecciones\x1b[0m\n");
for (const cat of cats) {
  if (cat.items.length === 0) continue;
  console.log(`collection create "${cat.name}" --parent ${inest.key}`);
}

// 3b. Move items to new collections
console.log(`\n\x1b[1;36m# 2. Mover items a las nuevas colecciones\x1b[0m\n`);
console.log("# NOTA: item add-to-collection AGREGA el item a la colecci\u00f3n,");
console.log("# no lo mueve. Primero crea las colecciones, luego ejecuta estos comandos.\n");

// We need to create collections first, get their keys, then add items
// For now, simulate with a plan that can be executed after getting keys
console.log("# Ejecutar en orden:");
console.log("# 1. Crear colecciones (comandos arriba)");
console.log("# 2. Obtener keys de las nuevas colecciones con: collection list");
console.log("# 3. Ejecutar add-to-collection para cada item\n");

// Print items by category for manual/script reference
for (const cat of cats) {
  if (cat.items.length === 0) continue;
  console.log(`# "${cat.name}"`);
  for (const item of cat.items) {
    console.log(`#   item add-to-collection ${item.key} <KEY_${cat.name.replace(/[^a-zA-Z0-9]/g, "_")}>`);
  }
  console.log();
}
