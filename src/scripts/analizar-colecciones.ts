#!/usr/bin/env node

import { zoteroCliJson } from "../connectors/zotero.js";

// ─── Tipos ───────────────────────────────────────────────────────────────

interface CollectionRaw {
  collectionID: number;
  key: string;
  collectionName: string;
  parentCollectionID: number | null;
  itemCount: number;
}

interface CollNode {
  raw: CollectionRaw;
  children: CollNode[];
  level: number;
}

interface DupGroup {
  name: string;
  colecciones: CollectionRaw[];
}

interface NearDup {
  a: string;
  b: string;
  distance: number;
}

// ─── Helpers ─────────────────────────────────────────────────────────────

function normalizar(t: string): string {
  return t.toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, "").trim();
}

function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

function tokenize(t: string): string[] {
  return normalizar(t).split(/\s+/).filter(Boolean);
}

function colorear(n: number, s: string): string {
  if (n === 0) return s;
  const colores = ["\x1b[31m", "\x1b[33m", "\x1b[34m", "\x1b[35m", "\x1b[36m"];
  return `${colores[(n - 1) % colores.length]}${s}\x1b[0m`;
}

// ─── Regiones / Grupos semánticos ────────────────────────────────────────

interface RegionDef {
  nombre: string;
  palabras: string[];
}

const REGIONES: RegionDef[] = [
  { nombre: "Cadera y Pelvis", palabras: ["cadera", "pelvis", "coxal", "coxis", "femoral neck", "cuello femoral", "cuello femora", "displasia", "pfa", "trocanter", "artroplastia cadera", "fx periprotesica cadera"] },
  { nombre: "Rodilla", palabras: ["rodilla", "knee", "menisco", "lca", "lcp", "pcl", "acl", "let", "mpfl", "mlki", "platillos", "platillo", "tibial plateau", "shaft femur", "femur distal", "patella", "hoffa", "ep", "epml", "epl", "aparto extensor", "aparato extensor", "osteotomia", "pts", "tka", "uni", "artroplastia rodilla", "stener"] },
  { nombre: "Hombro y Brazo", palabras: ["hombro", "shoulder", "humero", "húmero", "manguito", "rotator", "subescapular", "inestabilidad hombro", "clavicula", "codo", "elbow", "artroplastia codo"] },
  { nombre: "Columna", palabras: ["columna", "spine", "lumbar", "cervical", "escoliosis", "espondilolistesis", "espondilodiscitis", "mielopatia", "hnp", "vertebroplastia", "fvo"] },
  { nombre: "Mano y Muñeca", palabras: ["mano", "hand", "muñeca", "wrist", "falanges", "escafoides", "scaphoid", "kienbock", "pulgar", "stener", "tunel cubital", "carpal", "mallet", "epitroclea", "polidactilia", "sindactilia", "dedo"] },
  { nombre: "Pie y Tobillo", palabras: ["tobillo", "ankle", "pie", "foot", "calcaneo", "astragalo", "talo", "lisfranc", "aquiles", "hallux", "fascitis plantar", "flatfoot", "charcot", "ortejos"] },
  { nombre: "Antebrazo y Codo", palabras: ["antebrazo", "codo", "radio", "cubito"] },
  { nombre: "Trauma y Fracturas", palabras: ["fractura", "fx ", "trauma", "open fracture", "supracondileas", "tobillo fx", "femur fx", "tibia fx"] },
  { nombre: "Infantil / Pediátrico", palabras: ["infantil", "pediatric", "pediátrico", "niños", "epifisiolisis", "pie bot", "talipes", "crecimiento guiado"] },
  { nombre: "Tumores", palabras: ["tumor", "tumores"] },
  { nombre: "Infección / PJI", palabras: ["pji", "infeccion", "infección", "artritis septica", "calprotectina"] },
  { nombre: "Proyectos de Investigación", palabras: ["proyecto", "investigacion", "clustering", "unsupervised", "segmentacion", "ia ", "robot", "simulacion"] },
  { nombre: "Revisiones y Consensos", palabras: ["revision", "consenso", "review", "guias", "costs", "tamaño muestra", "fragilidad estadística", "escalas"] },
  { nombre: "Ciencias Básicas", palabras: ["anatomia", "biomecanica", "biomecánica", "biologia", "biología", "ciencias basicas", "biomx"] },
];

// ─── Análisis ────────────────────────────────────────────────────────────

function analizar(raws: CollectionRaw[]) {
  console.log("\n\x1b[1;34m═ ANÁLISIS SEMÁNTICO DE COLECCIONES ═\x1b[0m\n");

  // ── 1. Estadísticas generales ──
  console.log(`Total colecciones: ${raws.length}`);
  const rootLevel = raws.filter((r) => r.parentCollectionID === null);
  console.log(`  Raíz: ${rootLevel.length}`);
  const conItems = raws.filter((r) => r.itemCount > 0);
  console.log(`  Con items: ${conItems.length} (${raws.length - conItems.length} vacías)`);
  const totalItems = raws.reduce((s, r) => s + r.itemCount, 0);
  console.log(`  Items totales: ${totalItems}`);
  console.log();

  // ── 2. Duplicados exactos ──
  const normMap = new Map<string, CollectionRaw[]>();
  for (const r of raws) {
    const n = normalizar(r.collectionName);
    const arr = normMap.get(n) ?? [];
    arr.push(r);
    normMap.set(n, arr);
  }
  const dups = Array.from(normMap.entries())
    .filter(([, arr]) => arr.length > 1)
    .map(([name, arr]) => ({ name, colecciones: arr }));

  if (dups.length > 0) {
    console.log(`\x1b[1;31m⚠ DUPLICADOS EXACTOS (${dups.length} grupos)\x1b[0m`);
    for (const d of dups) {
      console.log(`  "${d.colecciones[0].collectionName}" aparece ${d.colecciones.length} veces:`);
      for (const c of d.colecciones) {
        const padre = raws.find((r) => r.collectionID === c.parentCollectionID);
        console.log(`    - key: ${c.key} (${c.itemCount} items)${padre ? ` → padre: "${padre.collectionName}"` : " (raíz)"}`);
      }
    }
    console.log();
  } else {
    console.log("\x1b[32m✓ Sin duplicados exactos\x1b[0m\n");
  }

  // ── 3. Near-duplicates ──
  const normNames = Array.from(normMap.keys());
  const nearDups: NearDup[] = [];
  for (let i = 0; i < normNames.length; i++) {
    for (let j = i + 1; j < normNames.length; j++) {
      const dist = levenshtein(normNames[i], normNames[j]);
      if (dist > 0 && dist <= 3) {
        nearDups.push({ a: normNames[i], b: normNames[j], distance: dist });
      }
    }
  }
  if (nearDups.length > 0) {
    console.log(`\x1b[1;33m⚠ NEAR-DUPLICADOS (${nearDups.length} pares, Levenshtein ≤ 3)\x1b[0m`);
    for (const nd of nearDups) {
      const origA = normMap.get(nd.a)![0];
      const origB = normMap.get(nd.b)![0];
      console.log(`  "${origA.collectionName}" ↔ "${origB.collectionName}" (dist: ${nd.distance})`);
    }
    console.log();
  }

  // ── 4. Clasificación por región ──
  const sinRegion: CollectionRaw[] = [];
  const porRegion = new Map<string, CollectionRaw[]>();
  const nombreUsado = new Set<string>();

  // Primero pasar las colecciones de proyectos (para que no estorben)
  const proyectosRaw = raws.filter((r) => normalizar(r.collectionName).startsWith("proyecto") || normalizar(r.collectionName) === "proyectos" || normalizar(r.collectionName) === "investigacion");
  const resto = raws.filter((r) => !proyectosRaw.includes(r));

  for (const r of resto) {
    const norm = normalizar(r.collectionName);
    let asignada = false;
    for (const region of REGIONES) {
      const match = region.palabras.some((p) => norm.includes(normalizar(p)));
      if (match) {
        const arr = porRegion.get(region.nombre) ?? [];
        arr.push(r);
        porRegion.set(region.nombre, arr);
        nombreUsado.add(norm);
        asignada = true;
        break;
      }
    }
    if (!asignada) {
      // Intentar detectar por token
      const tokens = tokenize(r.collectionName);
      for (const region of REGIONES) {
        const match = region.palabras.some((p) =>
          tokens.some((t) => t.length > 2 && normalizar(p).includes(t))
        );
        if (match) {
          const arr = porRegion.get(region.nombre) ?? [];
          arr.push(r);
          porRegion.set(region.nombre, arr);
          nombreUsado.add(norm);
          asignada = true;
          break;
        }
      }
    }
    if (!asignada) {
      sinRegion.push(r);
    }
  }

  // Proyectos van a su región aparte
  if (proyectosRaw.length > 0) {
    porRegion.set("Proyectos de Investigación", proyectosRaw);
  }

  console.log(`\x1b[1;34m📂 CLASIFICACIÓN POR REGIÓN/TEMA\x1b[0m\n`);
  const sortedRegions = Array.from(porRegion.entries()).sort((a, b) => b[1].length - a[1].length);
  for (const [region, colls] of sortedRegions) {
    const itemsTotal = colls.reduce((s, c) => s + c.itemCount, 0);
    console.log(`  \x1b[1m${region}\x1b[0m (${colls.length} cols, ${itemsTotal} items)`);
    for (const c of colls) {
      const padre = raws.find((r) => r.collectionID === c.parentCollectionID);
      const padreStr = padre ? ` → ${padre.collectionName}` : "";
      console.log(`    ${colorear(c.parentCollectionID ?? 0, "•")} "${c.collectionName}" [${c.itemCount}]${padreStr}`);
    }
    console.log();
  }

  if (sinRegion.length > 0) {
    console.log(`\x1b[1;90m❓ SIN CLASIFICAR (${sinRegion.length})\x1b[0m`);
    for (const c of sinRegion) {
      const padre = raws.find((r) => r.collectionID === c.parentCollectionID);
      const padreStr = padre ? ` → ${padre.collectionName}` : "";
      console.log(`    "${c.collectionName}" [${c.itemCount}]${padreStr}`);
    }
    console.log();
  }

  // ── 5. Árbol de jerarquía ──
  console.log(`\x1b[1;34m🌳 JERARQUÍA ACTUAL\x1b[0m\n`);
  function buildTree(parentId: number | null, level: number): CollNode[] {
    return raws
      .filter((r) => r.parentCollectionID === parentId)
      .sort((a, b) => a.collectionName.localeCompare(b.collectionName))
      .map((r) => ({
        raw: r,
        children: buildTree(r.collectionID, level + 1),
        level,
      }));
  }
  const tree = buildTree(null, 0);
  function printTree(nodes: CollNode[], prefix = "") {
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const isLast = i === nodes.length - 1;
      const conn = isLast ? "└── " : "├── ";
      console.log(`${prefix}${conn}${n.raw.collectionName} [${n.raw.itemCount}]`);
      const childPrefix = prefix + (isLast ? "    " : "│   ");
      printTree(n.children, childPrefix);
    }
  }
  printTree(tree);
  console.log();

  // ── 6. Sugerencias ──
  console.log(`\x1b[1;32m💡 SUGERENCIAS DE REORGANIZACIÓN\x1b[0m\n`);

  // Sugerir agrupar duplicados
  for (const d of dups) {
    const itemsTotal = d.colecciones.reduce((s, c) => s + c.itemCount, 0);
    console.log(`  • Unificar "${d.colecciones[0].collectionName}" (${d.colecciones.length} copias, ${itemsTotal} items totales) en una sola colección`);
  }

  // Sugerir agrupar similares
  for (const nd of nearDups) {
    const a = normMap.get(nd.a)![0];
    const b = normMap.get(nd.b)![0];
    if (a.collectionName !== b.collectionName) {
      console.log(`  • Revisar: "${a.collectionName}" ↔ "${b.collectionName}" (muy similares, dist: ${nd.distance})`);
    }
  }

  // Sugerir mover colecciones sin región a una categoría
  for (const c of sinRegion) {
    if (c.itemCount > 0) {
      console.log(`  • Clasificar "${c.collectionName}" [${c.itemCount} items] en una región temática`);
    }
  }

  console.log();
}

// ─── Main ────────────────────────────────────────────────────────────────

const raw = zoteroCliJson<CollectionRaw[]>("collection list");
analizar(raw);
