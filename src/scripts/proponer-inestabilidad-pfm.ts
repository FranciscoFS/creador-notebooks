#!/usr/bin/env node

import { zoteroCliJson } from "../connectors/zotero.js";

interface CollectionRaw { collectionID: number; key: string; collectionName: string; parentCollectionID: number | null; itemCount: number }
interface ItemJson { key: string; title: string; fields: { date?: string; abstractNote?: string; publicationTitle?: string; DOI?: string }; creators?: { firstName?: string; lastName?: string }[]; typeName?: string }

const raws = zoteroCliJson<CollectionRaw[]>("collection list");
const inest = raws.find((c) => c.collectionName === "Inestabilidad PFM")!;
const subs = raws.filter((c) => c.parentCollectionID === inest.collectionID);

const todos: { item: ItemJson; origen: string; year: string }[] = [];

function addAll(key: string, origen: string) {
  const items = zoteroCliJson<ItemJson[]>(`collection items ${key}`);
  for (const item of items) {
    if (item.typeName !== "attachment") {
      const date = item.fields?.date ?? "";
      const year = date.match(/\b(19\d{2}|20\d{2})\b/)?.[1] ?? "????";
      todos.push({ item, origen, year });
    }
  }
}

addAll(inest.key, "Inestabilidad PFM");
for (const s of subs) addAll(s.key, s.collectionName);

// Clasificar por tema
interface Theme { name: string; keywords: string[]; items: typeof todos }
const themes: Theme[] = [
  { name: "MPFL - Anatom\u00eda y Biomec\u00e1nica", keywords: ["anatomy", "biomechanics", "medial patellofemoral ligament anatomy", "biomec\u00e1nica"], items: [] },
  { name: "MPFL - T\u00e9cnicas Quir\u00fargicas", keywords: ["reconstruction technique", "surgical technique", "mpfl reconstruction techniques", "plastie", "v-shaped", "all suture", "gracilis", "technique"], items: [] },
  { name: "MPFL - Resultados y Revisiones", keywords: ["outcomes", "systematic review", "meta-analysis", "scoping review", "comprehensive review", "autograft versus allograft"], items: [] },
  { name: "Evaluaci\u00f3n Imagenol\u00f3gica", keywords: ["imaging", "mri", "ct", "radiographic", "tt-tg", "tt tg", "dejour", "measurement", "roman arch", "flexion angle", "trochlear dysplasia classification"], items: [] },
  { name: "Trocleoplastia / Osteotom\u00eda Femoral", keywords: ["trochleoplasty", "groove deepening", "recession wedge", "entrance grooveplasty", "derotational femoral", "derotational distal", "femoral osteotomy", "distal femoral osteotomy"], items: [] },
  { name: "Osteotom\u00eda Tuberosidad Tibial (OTT)", keywords: ["tibial tubercle osteotomy", "tibial tuberosity osteotomy", "tibial tubercle", "tibial tuberosity", "ott"], items: [] },
  { name: "Gu\u00edas y Consensos", keywords: ["guidelines", "consensus", "state of the art", "current concepts", "current approach"], items: [] },
  { name: "Manejo Inicial / Primera Luxaci\u00f3n", keywords: ["first-time", "first time", "primary dislocation", "management of the first"], items: [] },
  { name: "Pediatr\u00eda / Esqueleto Inmaduro", keywords: ["skeletally immature", "children", "adolescents", "pediatric", "pedi\u00e1trico"], items: [] },
  { name: "Anteversi\u00f3n Femoral", keywords: ["anteversion", "femoral anteversion", "anteversi\u00f3n"], items: [] },
  { name: "Predictores / Scoring", keywords: ["predictive", "scoring", "risk factor"], items: [] },
];

const unassigned: typeof todos = [];

for (const t of todos) {
  const text = `${t.item.title} ${t.item.fields?.abstractNote ?? ""}`.toLowerCase();
  let assigned = false;
  for (const theme of themes) {
    if (theme.keywords.some((k) => text.includes(k))) {
      theme.items.push(t);
      assigned = true;
      break;
    }
  }
  if (!assigned) unassigned.push(t);
}

const K = "\x1b[1;34m";
const Kc = "\x1b[36m";
const Ky = "\x1b[33m";
const Kg = "\x1b[32m";
const Kx = "\x1b[0m";
const Kd = "\x1b[90m";

console.log(`\n${K}\u2550 REORGANIZACI\u00d3N SUGERIDA: Inestabilidad PFM ${Kx}\n`);
console.log(`Padre: Rodilla (${inest.itemCount} items directos + ${subs.reduce((s, c) => s + c.itemCount, 0)} en subcols)\n`);

console.log(`${Kc}Estructura propuesta:${Kx}\n`);

for (const theme of themes) {
  if (theme.items.length === 0) continue;
  const years = [...new Set(theme.items.map((t) => t.year))].filter((y) => y !== "????").sort();
  const yearRange = years.length > 0 ? `${years[0]}\u2013${years[years.length - 1]}` : "s/f";
  console.log(`  \x1b[1m${theme.name}${Kx} (${theme.items.length} items, ${yearRange})`);
  for (const t of theme.items) {
    const autor = t.item.creators?.[0]?.lastName ?? "s/a";
    const rev = t.item.fields?.publicationTitle ? ` - ${t.item.fields.publicationTitle}` : "";
    const preview = t.item.title.length > 100 ? t.item.title.slice(0, 97) + "..." : t.item.title;
    console.log(`    [${t.year}] ${autor}: ${preview}${rev}`);
  }
  console.log();
}

if (unassigned.length > 0) {
  console.log(`${Ky}Sin clasificar (${unassigned.length}):${Kx}`);
  for (const t of unassigned) {
    console.log(`  [${t.year}] ${t.item.title}`);
  }
  console.log();
}

console.log(`${Kg}Resumen de cambios propuestos:${Kx}\n`);
console.log("  \x1b[1mActual \u2192 Propuesto${Kx}");
console.log("  \u2500".repeat(60));
console.log("  Inestabilidad PFM (34)            \u2192 Inestabilidad PFM (0 items directos)");
console.log("    \u251c\u2500\u2500 Anteversion Femoral (3)       \u251c\u2500\u2500 MPFL - Anatom\u00eda y Biomec\u00e1nica");
console.log("    \u251c\u2500\u2500 OTT TAT (1)                   \u251c\u2500\u2500 MPFL - T\u00e9cnicas Quir\u00fargicas");
console.log("    \u251c\u2500\u2500 Tecnicas (4)                  \u251c\u2500\u2500 MPFL - Resultados y Revisiones");
console.log("    \u2514\u2500\u2500 TT-TG (1)                      \u251c\u2500\u2500 Evaluaci\u00f3n Imagenol\u00f3gica");
console.log("                                       \u251c\u2500\u2500 Trocleoplastia / Osteotom\u00eda Femoral");
console.log("                                       \u251c\u2500\u2500 Osteotom\u00eda Tuberosidad Tibial");
console.log("                                       \u251c\u2500\u2500 Gu\u00edas y Consensos");
console.log("                                       \u251c\u2500\u2500 Manejo Inicial / Primera Luxaci\u00f3n");
console.log("                                       \u251c\u2500\u2500 Pediatr\u00eda");
console.log("                                       \u251c\u2500\u2500 Anteversi\u00f3n Femoral");
console.log("                                       \u2514\u2500\u2500 Predictores / Scoring");
console.log(`\n${Kd}Las subcolecciones actuales se redistribuir\u00edan en los nuevos temas.${Kx}`);

