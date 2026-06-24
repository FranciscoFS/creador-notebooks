import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  buscarItems,
  buscarPorColeccionKey,
  listarColecciones,
  type ZoteroCollection,
  type ZoteroItem,
} from "../connectors/zotero.js";

interface TopicConfig {
  id: string;
  nombre: string;
  keywords: string[];
  phraseBoost: string[];
  collectionHints: string[];
  query: string;
}

interface Candidate {
  item: ZoteroItem;
  collections: string[];
}

interface RankedItem {
  item: ZoteroItem;
  collections: string[];
  score: number;
  scoreBreakdown: string[];
}

const TOPICS: TopicConfig[] = [
  {
    id: "menisco-discoideo",
    nombre: "Menisco discoideo",
    keywords: ["discoid", "discoideo", "lateral meniscus", "menisco lateral"],
    phraseBoost: ["discoid meniscus", "menisco discoideo"],
    collectionHints: ["discoid", "discoideo", "menisco"],
    query: "menisco discoideo discoid meniscus",
  },
  {
    id: "sutura-meniscal",
    nombre: "Sutura meniscal",
    keywords: ["repair", "suture", "suturing", "inside-out", "all-inside", "meniscal repair", "sutura", "meniscal"],
    phraseBoost: ["meniscal repair", "sutura meniscal"],
    collectionHints: ["sutura", "repair", "menisco"],
    query: "sutura meniscal meniscal repair all-inside inside-out",
  },
  {
    id: "lesiones-ramp",
    nombre: "Lesiones de Ramp",
    keywords: ["ramp", "meniscocapsular", "posteromedial", "medial meniscus posterior horn", "ramp lesion"],
    phraseBoost: ["ramp lesion", "ramp lesions", "lesion de ramp", "lesiones de ramp"],
    collectionHints: ["ramp", "posteromedial", "meniscocapsular"],
    query: "ramp lesion medial meniscus posterior horn meniscocapsular",
  },
  {
    id: "lesiones-raiz-meniscal",
    nombre: "Lesiones de raiz meniscal",
    keywords: ["root", "raiz", "root tear", "root repair", "posterior root", "meniscal root"],
    phraseBoost: ["meniscal root", "root tear", "lesion de raiz", "lesiones de raiz"],
    collectionHints: ["root", "raiz", "meniscal root"],
    query: "meniscal root root tear root repair posterior root",
  },
];

const MAX_PER_TOPIC = 10;
const MAX_PER_COLLECTION = 120;
const MAX_TEXT_SEARCH = 120;
const MAX_FINAL_NOTEBOOK = 25;

function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseYear(dateRaw: string): number | null {
  const match = dateRaw.match(/(19|20)\d{2}/);
  return match ? parseInt(match[0], 10) : null;
}

function escapePipe(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

function getMeniscoSubtree(allCollections: ZoteroCollection[]): ZoteroCollection[] {
  const exactRootIdx = allCollections.findIndex((c) => normalizar(c.nombre) === "menisco");
  const broadRootIdx = allCollections.findIndex((c) => {
    const n = normalizar(c.nombre);
    return n.startsWith("menisco") || n.includes(" menisco ") || n.includes(" menisco");
  });
  const rootIdx = exactRootIdx >= 0 ? exactRootIdx : broadRootIdx;

  if (rootIdx < 0) {
    throw new Error("No se encontro una coleccion base relacionada a 'Menisco'.");
  }

  const root = allCollections[rootIdx];
  const subtree: ZoteroCollection[] = [root];
  for (let i = rootIdx + 1; i < allCollections.length; i += 1) {
    const current = allCollections[i];
    if (current.nivel <= root.nivel) break;
    subtree.push(current);
  }

  // Fallback: si no hay descendientes jerarquicos, ampliar a colecciones tematicas Menisco.
  if (subtree.length <= 1) {
    const thematic = allCollections.filter((c) => {
      const n = normalizar(c.nombre);
      return (
        n.includes("menisco") ||
        n.includes("meniscal") ||
        n.includes("discoid") ||
        n.includes("discoideo") ||
        n.includes("ramp") ||
        n.includes("root") ||
        n.includes("raiz") ||
        n.includes("sutura") ||
        n.includes("repair")
      );
    });

    const map = new Map<string, ZoteroCollection>();
    for (const c of [root, ...thematic]) {
      map.set(c.key, c);
    }
    return Array.from(map.values());
  }

  return subtree;
}

function addCandidate(
  map: Map<string, Candidate>,
  item: ZoteroItem,
  collectionName: string
): void {
  const current = map.get(item.key);
  if (!current) {
    map.set(item.key, {
      item,
      collections: [collectionName],
    });
    return;
  }

  if (!current.collections.includes(collectionName)) {
    current.collections.push(collectionName);
  }
}

function scoreItem(candidate: Candidate, topic: TopicConfig): RankedItem {
  const titleNorm = normalizar(candidate.item.title);
  const collectionNorm = normalizar(candidate.collections.join(" "));
  let score = 0;
  const scoreBreakdown: string[] = [];

  let keywordHits = 0;
  for (const keyword of topic.keywords) {
    const k = normalizar(keyword);
    if (titleNorm.includes(k)) {
      keywordHits += 1;
    }
  }
  if (keywordHits > 0) {
    const keywordScore = keywordHits * 8;
    score += keywordScore;
    scoreBreakdown.push(`keywords(+${keywordScore})`);
  }

  for (const phrase of topic.phraseBoost) {
    const p = normalizar(phrase);
    if (titleNorm.includes(p)) {
      score += 12;
      scoreBreakdown.push("phrase(+12)");
      break;
    }
  }

  for (const hint of topic.collectionHints) {
    const h = normalizar(hint);
    if (collectionNorm.includes(h)) {
      score += 3;
      scoreBreakdown.push("collection(+3)");
      break;
    }
  }

  const year = parseYear(candidate.item.date);
  if (year !== null) {
    if (year >= 2020) {
      score += 4;
      scoreBreakdown.push("year>=2020(+4)");
    } else if (year >= 2015) {
      score += 2;
      scoreBreakdown.push("year>=2015(+2)");
    }
  }

  return {
    item: candidate.item,
    collections: candidate.collections,
    score,
    scoreBreakdown,
  };
}

function compareRanked(a: RankedItem, b: RankedItem): number {
  if (b.score !== a.score) return b.score - a.score;
  const by = parseYear(b.item.date) ?? -1;
  const ay = parseYear(a.item.date) ?? -1;
  if (by !== ay) return by - ay;
  return a.item.title.localeCompare(b.item.title);
}

function buildMarkdown(
  date: string,
  subtree: ZoteroCollection[],
  byTopic: Record<string, RankedItem[]>,
  finalNotebookSelection: RankedItem[]
): string {
  const lines: string[] = [];
  lines.push(`# Analisis Menisco - ${date}`);
  lines.push("");
  lines.push("## Coleccion base y subcarpetas detectadas");
  lines.push("");
  for (const coll of subtree) {
    const indent = "  ".repeat(Math.max(0, coll.nivel - subtree[0].nivel));
    lines.push(`- ${indent}${coll.nombre} (${coll.key})`);
  }

  lines.push("");
  lines.push("## Top 10 por tema");
  lines.push("");

  for (const topic of TOPICS) {
    const rows = byTopic[topic.id] ?? [];
    lines.push(`### ${topic.nombre}`);
    lines.push("");
    lines.push("| # | Zotero Key | Ano | Score | Titulo | Colecciones | Criterios |");
    lines.push("|---|---|---:|---:|---|---|---|");
    rows.forEach((r, idx) => {
      const y = parseYear(r.item.date);
      lines.push(
        `| ${idx + 1} | ${r.item.key} | ${y ?? "-"} | ${r.score.toFixed(0)} | ${escapePipe(r.item.title)} | ${escapePipe(r.collections.join("; "))} | ${escapePipe(r.scoreBreakdown.join(", "))} |`
      );
    });
    lines.push("");
  }

  lines.push("## Seleccion final recomendada para NotebookLM");
  lines.push("");
  lines.push("| # | Zotero Key | Ano | Score agregado | Titulo | Cobertura de temas | Colecciones |");
  lines.push("|---|---|---:|---:|---|---|---|");
  finalNotebookSelection.forEach((r, idx) => {
    const y = parseYear(r.item.date);
    lines.push(
      `| ${idx + 1} | ${r.item.key} | ${y ?? "-"} | ${r.score.toFixed(0)} | ${escapePipe(r.item.title)} | ${escapePipe(r.scoreBreakdown.join(" + "))} | ${escapePipe(r.collections.join("; "))} |`
    );
  });
  lines.push("");

  return lines.join("\n");
}

async function main(): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const outDir = join(process.cwd(), "data", "runs", `menisco-analisis-${today}`);
  mkdirSync(outDir, { recursive: true });

  console.log("\n=== Analisis Menisco por subtemas ===\n");
  const allCollections = listarColecciones();
  const subtree = getMeniscoSubtree(allCollections);
  console.log(`Colecciones detectadas en Menisco (incluye subcarpetas): ${subtree.length}`);

  const baseCandidates = new Map<string, Candidate>();
  for (const coll of subtree) {
    try {
      const items = buscarPorColeccionKey(coll.key, MAX_PER_COLLECTION);
      for (const item of items) {
        addCandidate(baseCandidates, item, coll.nombre);
      }
      console.log(`  - ${coll.nombre}: ${items.length} items`);
    } catch (err) {
      console.warn(`  - ${coll.nombre}: error al leer items (${String(err)})`);
    }
  }

  const byTopic: Record<string, RankedItem[]> = {};

  for (const topic of TOPICS) {
    const topicCandidates = new Map<string, Candidate>();

    for (const candidate of baseCandidates.values()) {
      topicCandidates.set(candidate.item.key, {
        item: candidate.item,
        collections: [...candidate.collections],
      });
    }

    try {
      const textItems = buscarItems(topic.query, MAX_TEXT_SEARCH);
      for (const item of textItems) {
        addCandidate(topicCandidates, item, "[busqueda textual]");
      }
      console.log(`\nTema: ${topic.nombre}`);
      console.log(`  Candidatos base+texto: ${topicCandidates.size}`);
    } catch (err) {
      console.warn(`\nTema: ${topic.nombre}`);
      console.warn(`  Error en busqueda textual: ${String(err)}`);
    }

    const ranked = Array.from(topicCandidates.values())
      .map((c) => scoreItem(c, topic))
      .filter((r) => r.score > 0)
      .sort(compareRanked)
      .slice(0, MAX_PER_TOPIC);

    byTopic[topic.id] = ranked;
    console.log(`  Top seleccionados: ${ranked.length}`);
  }

  // Seleccion final para NotebookLM: combina top por tema y prioriza cobertura cruzada.
  const aggregate = new Map<string, RankedItem>();
  for (const topic of TOPICS) {
    const ranked = byTopic[topic.id] ?? [];
    for (const row of ranked) {
      const current = aggregate.get(row.item.key);
      if (!current) {
        aggregate.set(row.item.key, {
          ...row,
          scoreBreakdown: [topic.nombre],
        });
      } else {
        current.score += row.score;
        if (!current.scoreBreakdown.includes(topic.nombre)) {
          current.scoreBreakdown.push(topic.nombre);
        }
        for (const coll of row.collections) {
          if (!current.collections.includes(coll)) current.collections.push(coll);
        }
      }
    }
  }

  const finalNotebookSelection = Array.from(aggregate.values())
    .map((r) => {
      const multiTopicBonus = (r.scoreBreakdown.length - 1) * 10;
      return {
        ...r,
        score: r.score + multiTopicBonus,
      };
    })
    .sort(compareRanked)
    .slice(0, MAX_FINAL_NOTEBOOK);

  const payload = {
    generatedAt: new Date().toISOString(),
    maxPerTopic: MAX_PER_TOPIC,
    maxFinalNotebook: MAX_FINAL_NOTEBOOK,
    collections: subtree,
    topics: TOPICS.map((t) => ({ id: t.id, nombre: t.nombre })),
    byTopic,
    finalNotebookSelection,
  };

  const jsonPath = join(outDir, "resultado-menisco.json");
  const mdPath = join(outDir, "resultado-menisco.md");

  writeFileSync(jsonPath, JSON.stringify(payload, null, 2), "utf-8");
  writeFileSync(
    mdPath,
    buildMarkdown(today, subtree, byTopic, finalNotebookSelection),
    "utf-8"
  );

  console.log("\n=== Analisis finalizado ===");
  console.log(`JSON: ${jsonPath}`);
  console.log(`Markdown: ${mdPath}`);
  console.log(`Seleccion final para NotebookLM: ${finalNotebookSelection.length} papers`);
}

main().catch((err) => {
  console.error("Error en analisis Menisco:", err);
  process.exit(1);
});
