import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import {
  listarNombresColecciones,
  listarColecciones,
  buscarPorColeccion,
  buscarPorColeccionKey,
  buscarItems,
  type ZoteroItem,
  type ZoteroCollection,
} from "../connectors/zotero.js";
import { resolverYManifestar, type ManifiestoIngesta } from "./pdf-resolver.js";
import { escribirReporte, type NotebookResult, type ValidacionReport } from "../automation/notebooklm.js";
import { crearCuadernoYSubirPDFs } from "../automation/notebooklm-browser.js";

// ─── Tipos ───────────────────────────────────────────────────────────────────

export interface PipelineOptions {
  /** Término de búsqueda (opcional si se especifica colección) */
  query?: string;
  /** Nombre de la colección de Zotero (opcional) */
  coleccion?: string;
  /** Máximo de documentos a procesar */
  maxDocs: number;
  /** Nombre para el cuaderno en NotebookLM */
  nombreCuaderno?: string;
  /** Ejecutar smoke tests post-ingesta */
  modoValidacion: boolean;
  /** Modo actualización: solo añadir PDFs nuevos al run existente */
  modoActualizar: boolean;
  /** Directorio base para los runs */
  baseDir: string;
  /** Headless mode para el browser */
  headless?: boolean;
}

export interface PipelineResult {
  runDir: string;
  query: string;
  coleccion: string;
  itemsEncontrados: number;
  manifiesto: ManifiestoIngesta;
  notebookResult?: NotebookResult;
  validacion?: ValidacionReport;
  timestamp: string;
}

// ─── Orquestador ─────────────────────────────────────────────────────────────

/**
 * Pipeline principal: Zotero → PDFs → NotebookLM.
 *
 * Flujo:
 * 1. Descubrir items en Zotero (por query o colección)
 * 2. Resolver y descargar PDFs con hash
 * 3. Generar manifiesto de ingesta
 * 4. [Agente] Crear cuaderno en NotebookLM y subir PDFs
 * 5. [Agente] Validar post-ingesta (opcional)
 * 6. Generar reporte final
 */
export async function crearCuadernoDesdeBiblioteca(
  options: PipelineOptions
): Promise<PipelineResult> {
  const ahora = new Date();
  const timestamp = ahora.toISOString().replace(/[:.]/g, "-");
  const fecha = ahora.toISOString().slice(0, 10); // YYYY-MM-DD

  // Generar nombre legible para el run
  const slugBase = generarSlug(options.coleccion ?? options.query ?? "sin-titulo");
  const runDir = join(options.baseDir, `${slugBase}-${fecha}`);

  console.log("=".repeat(60));
  console.log("🚀 Pipeline: Zotero → PDFs → NotebookLM");
  console.log("=".repeat(60));
  console.log(`⏱  ${ahora.toLocaleString()}`);
  console.log(`📁 Run: ${runDir}`);
  console.log("");

  // ── Paso 1: Descubrimiento ──────────────────────────────────────────────

  console.log("📚 Paso 1: Descubrimiento en Zotero");
  console.log("-".repeat(40));

  let items: ZoteroItem[] = [];
  let coleccionUsada = options.coleccion;
  const modoActualizar = options.modoActualizar && existsSync(runDir);

  if (modoActualizar) {
    console.log(`   🔄 Modo actualización: run existente detectado`);
  }

  if (options.coleccion) {
    console.log(`   Colección: "${options.coleccion}"`);
    items = buscarPorColeccion(options.coleccion, options.maxDocs);
  } else if (options.query) {
    items = buscarPorTemaMulticoleccion(options.query, options.maxDocs);
    coleccionUsada = `"${options.query}" (multicolección)`;
  } else {
    const colecciones = listarNombresColecciones();
    throw new Error(
      `Debes especificar una búsqueda (query) o una colección.\n` +
        `Colecciones disponibles:\n${colecciones.join("\n")}`
    );
  }

  console.log(`   Items encontrados: ${items.length}`);
  items.slice(0, 5).forEach((item, i) => {
    console.log(`   ${i + 1}. ${item.title} (${item.date ?? "s.f."})`);
  });
  if (items.length > 5) {
    console.log(`   ... y ${items.length - 5} más`);
  }

  if (items.length === 0) {
    throw new Error("No se encontraron items en Zotero.");
  }

  // ── Paso 2: Resolver PDFs ───────────────────────────────────────────────

  console.log("\n📄 Paso 2: Resolución de PDFs");
  console.log("-".repeat(40));

  let hashesPrevios: string[] = [];

  if (modoActualizar) {
    // Cargar hashes del manifiesto anterior para filtrar duplicados
    const manifestPrev = join(runDir, "manifest.json");
    if (existsSync(manifestPrev)) {
      const prev = JSON.parse(readFileSync(manifestPrev, "utf-8")) as ManifiestoIngesta;
      hashesPrevios = prev.documentos.map((d) => d.hash);
      console.log(`   📦 Run anterior: ${prev.documentos.length} PDFs ya procesados`);
    }
  }

  const manifiesto = await resolverYManifestar(items, runDir, {
    query: options.query ?? "",
    coleccion: options.coleccion ?? "",
  });

  if (modoActualizar && hashesPrevios.length > 0) {
    const nuevos = manifiesto.documentos.filter(
      (d) => !hashesPrevios.includes(d.hash)
    );
    console.log(`   🆕 PDFs nuevos respecto al run anterior: ${nuevos.length}`);
  }

  if (manifiesto.documentos.length === 0) {
    throw new Error("No se pudieron resolver PDFs para ningún item.");
  }

  // ── Paso 3: NotebookLM ──────────────────────────────────────────────────

  console.log("\n📓 Paso 3: NotebookLM");
  console.log("-".repeat(40));

  const nombreCuaderno =
    options.nombreCuaderno ??
    `Zotero: ${options.coleccion ?? options.query ?? "Sin título"}`;

  const pdfPaths = manifiesto.documentos.map((d) => d.rutaPdf);

  console.log(`   Cuaderno: "${nombreCuaderno}"`);
  console.log(`   PDFs a subir: ${pdfPaths.length}`);

  // Ejecutar automatización browser
  const notebookResult = await crearCuadernoYSubirPDFs(nombreCuaderno, pdfPaths, {
    headless: options.headless ?? false,
  });

  if (notebookResult.ok && notebookResult.notebookUrl) {
    console.log(`   ✅ Cuaderno creado: ${notebookResult.notebookUrl}`);
  } else {
    console.log(`   ⚠️  Falló automatización: ${notebookResult.error ?? "desconocido"}`);
    console.log(`   Las instrucciones manuales están abajo.`);
  }

  // ── Guardar resultado ────────────────────────────────────────

  const result: PipelineResult = {
    runDir,
    query: options.query ?? "",
    coleccion: coleccionUsada ?? options.coleccion ?? "",
    itemsEncontrados: items.length,
    manifiesto,
    notebookResult: notebookResult.ok ? {
      notebookUrl: notebookResult.notebookUrl ?? "",
      subidasExitosas: notebookResult.subidasExitosas.map((p) => ({
        archivo: p,
        exito: true,
      })),
      subidasFallidas: notebookResult.subidasFallidas.map((p) => ({
        archivo: p,
        exito: false,
      })),
    } : undefined,
    timestamp,
  };

  escribirReporte(runDir, {
    timestamp,
    query: options.query ?? "",
    coleccion: coleccionUsada ?? options.coleccion ?? "",
    notebooks: result.notebookResult ?? { notebookUrl: "", subidasExitosas: [], subidasFallidas: [] },
  });

  console.log("\n" + "=".repeat(60));
  if (notebookResult.ok) {
    console.log("✅ Pipeline completado.");
    console.log(`   URL: ${notebookResult.notebookUrl}`);
  } else {
    console.log("✅ Pipeline completado parcialmente (falta subir PDFs).");
    console.log("📋 Instrucciones para subida manual:");
    console.log(generarInstruccionesAgente(nombreCuaderno, pdfPaths, runDir));
  }
  console.log(`   Run dir: ${runDir}`);
  console.log(`   PDFs: ${notebookResult.subidasExitosas.length} exitosos, ${notebookResult.subidasFallidas.length} fallidos`);

  return result;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Genera un slug legible a partir de un texto.
 * Ej: "Multiligamentous Knee injuries" → "MLKI"
 *      "LCA" → "LCA"
 *      "Mi Colección" → "Mi-Coleccion"
 */
function generarSlug(texto: string): string {
  return texto
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")         // quitar tildes
    .replace(/[^a-zA-Z0-9\s-]/g, "")          // solo alfanumérico
    .replace(/\s+/g, "-")                     // espacios → guiones
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase()
    .slice(0, 50);                            // límite 50 chars
}

function generarInstruccionesAgente(
  nombreCuaderno: string,
  pdfPaths: string[],
  runDir: string
): string {
  return (
    `\n### 1. Crear cuaderno en NotebookLM\n` +
    `Usa las herramientas MCP de notebooklm para:\n` +
    `  - Crear un nuevo cuaderno llamado "${nombreCuaderno}"\n` +
    `  - Obtener el notebookId y notebookUrl\n\n` +
    `### 2. Subir PDFs al cuaderno\n` +
    `Sube los siguientes PDFs como fuentes:\n` +
    pdfPaths.map((p) => `  - \`${p}\``).join("\n") +
    `\n\n### 3. Validar (opcional)\n` +
    `Haz preguntas sobre los documentos subidos para verificar\n` +
    `que se indexaron correctamente.\n\n` +
    `### 4. Finalizar\n` +
    `Actualiza el reporte en ${runDir}/report.json con:\n` +
    `  - notebookUrl\n` +
    `  - subidasExitosas[]\n` +
    `  - subidasFallidas[]\n` +
    `  - validacion (si aplica)\n`
  );
}

// ─── Detección inteligente de colecciones ────────────────────────────────

/**
 * Normaliza un texto: minúsculas, sin tildes, sin caracteres especiales.
 */
function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, "")
    .trim();
}

/**
 * Genera un acrónimo a partir de las iniciales de cada palabra.
 * Ej: "Multiligamentous Knee injuries" → "MKI" / "MLKI"
 *     "Tobillo y Pie" → "TyP" / "TP"
 */
function generarAcronimos(texto: string): string[] {
  const palabras = texto.split(/\s+/).filter(Boolean);
  if (palabras.length < 2) return [];

  const acronimos: string[] = [];

  // Versión 1: primera letra de cada palabra
  acronimos.push(palabras.map((p) => p[0].toUpperCase()).join(""));

  // Versión 2: palabras significativas (ignorando artículos/conjunciones)
  const palabrasSig = palabras.filter(
    (p) => !["y", "e", "o", "a", "de", "del", "la", "el", "los", "las", "un", "una", "en", "con"].includes(p.toLowerCase())
  );
  if (palabrasSig.length >= 2) {
    acronimos.push(palabrasSig.map((p) => p[0].toUpperCase()).join(""));
  }

  // Versión 3: primeras 2 letras de cada palabra significativa
  if (palabrasSig.length >= 2) {
    acronimos.push(palabrasSig.map((p) => p.slice(0, 2).toUpperCase()).join(""));
  }

  return [...new Set(acronimos)];
}

/**
 * Distancia de Levenshtein entre dos strings.
 */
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

/**
 * Detecta automáticamente si un tema corresponde a una colección de Zotero.
 */
export function detectarColeccionPorTema(
  tema: string
): ZoteroCollection | undefined {
  const colecciones = listarColecciones();
  const temaNorm = normalizar(tema);
  const palabrasTema = temaNorm.split(/\s+/).filter(Boolean);
  const acronimosTema = generarAcronimos(tema);

  // 1. Coincidencia exacta (normalizada)
  let match = colecciones.find(
    (c) => normalizar(c.nombre) === temaNorm
  );
  if (match) return match;

  // 2. Coincidencia por substring
  match = colecciones.find(
    (c) =>
      normalizar(c.nombre).includes(temaNorm) ||
      temaNorm.includes(normalizar(c.nombre))
  );
  if (match) return match;

  // 3. Coincidencia por acrónimos
  //    Ej: "Multiligamentous Knee injuries" → "MKI" ≈ "MLKI"
  //         "Tobillo y Pie" → "TyP"
  for (const acr of acronimosTema) {
    const acrNorm = acr.toLowerCase();

    // 3a. Acrónimo exacto
    match = colecciones.find(
      (c) => normalizar(c.nombre) === acrNorm
    );
    if (match) return match;

    // 3b. Acrónimo del tema coincide con acrónimo de la colección
    match = colecciones.find((c) => {
      const colAcronimos = generarAcronimos(c.nombre);
      return colAcronimos.some((ca) => ca.toLowerCase() === acrNorm);
    });
    if (match) return match;

    // 3c. Coincidencia fuzzy (distancia Levenshtein ≤ 1)
    //     Ej: "MKI" → "MLKI" (insert L)
    match = colecciones.find((c) => {
      const colNorm = normalizar(c.nombre);
      if (colNorm.length > 5) return false; // solo acrónimos cortos
      const dist = levenshtein(acrNorm, colNorm);
      return dist <= 1 && colNorm.length >= 2;
    });
    if (match) return match;
  }

  // 4. Coincidencia por palabras clave (cobertura ≥ 60%)
  const MIN_COBERTURA = 0.6;
  const candidatos: { coll: ZoteroCollection; score: number }[] = [];

  for (const coll of colecciones) {
    const nombreNorm = normalizar(coll.nombre);
    const palabrasColl = nombreNorm.split(/\s+/).filter(Boolean);

    const aciertos = palabrasTema.filter((p) =>
      palabrasColl.some((cp) => cp.includes(p) || p.includes(cp))
    ).length;

    const cobertura =
      palabrasTema.length > 0 ? aciertos / palabrasTema.length : 0;

    if (cobertura >= MIN_COBERTURA) {
      candidatos.push({ coll, score: cobertura });
    }
  }

  candidatos.sort((a, b) => b.score - a.score);
  return candidatos[0]?.coll;
}

/**
 * Busca items por tema en MÚLTIPLES colecciones + búsqueda textual.
 *
 * Estrategia:
 *   1. Encuentra la colección principal que mejor coincide
 *   2. Encuentra colecciones relacionadas (comparten palabras clave)
 *   3. Busca en todas ellas y combina resultados
 *   4. Complementa con búsqueda textual en toda la biblioteca
 *   5. Deduplica por key
 */
function buscarPorTemaMulticoleccion(
  tema: string,
  maxDocs: number
): ZoteroItem[] {
  const colecciones = listarColecciones();
  const temaNorm = normalizar(tema);
  const palabrasTema = temaNorm.split(/\s+/).filter(Boolean);

  // 1. Colección principal
  const coleccionPrincipal = detectarColeccionPorTema(tema);

  // 2. Colecciones relacionadas: comparten ≥1 palabra clave con el tema
  const coleccionesRelacionadas = colecciones.filter((c) => {
    if (coleccionPrincipal && c.key === coleccionPrincipal.key) return false;
    const nombreNorm = normalizar(c.nombre);
    return palabrasTema.some((p) => {
      const palabrasColl = nombreNorm.split(/\s+/);
      return palabrasColl.some((cp) => cp.includes(p) || p.includes(cp));
    });
  });

  // 3. Reunir todas las colecciones a buscar
  const coleccionesABuscar = [
    ...(coleccionPrincipal ? [coleccionPrincipal] : []),
    ...coleccionesRelacionadas,
  ];

  const itemsMap = new Map<string, ZoteroItem>();
  const docsPorColeccion = Math.max(5, Math.ceil(maxDocs / (coleccionesABuscar.length || 1)));

  console.log(`   🎯 Tema: "${tema}"`);
  if (coleccionPrincipal) {
    console.log(`   📂 Colección principal: "${coleccionPrincipal.nombre}"`);
  }
  if (coleccionesRelacionadas.length > 0) {
    console.log(`   🔗 Colecciones relacionadas: ${coleccionesRelacionadas.map((c) => `"${c.nombre}"`).join(", ")}`);
  }

  // Buscar en cada colección
  for (const coll of coleccionesABuscar) {
    try {
      const itemsColl = buscarPorColeccionKey(coll.key, docsPorColeccion);
      for (const item of itemsColl) {
        if (!itemsMap.has(item.key)) {
          itemsMap.set(item.key, item);
        }
      }
    } catch {
      // Ignorar errores de colecciones individuales
    }
  }

  // 4. Complementar con búsqueda textual
  if (itemsMap.size < maxDocs) {
    const restantes = maxDocs - itemsMap.size + 10; // un margen
    try {
      const itemsTextuales = buscarItems(tema, restantes, undefined);
      for (const item of itemsTextuales) {
        if (!itemsMap.has(item.key)) {
          itemsMap.set(item.key, item);
        }
      }
      console.log(`   📖 Complemento textual: +${itemsTextuales.length} resultados`);
    } catch {
      // Ignorar errores de búsqueda textual
    }
  }

  const itemsFinales = Array.from(itemsMap.values()).slice(0, maxDocs);
  console.log(`   📊 Total items únicos: ${itemsFinales.length} (de ${itemsMap.size} encontrados)`);

  return itemsFinales;
}

/**
 * Escenario rápido: descubre colecciones disponibles.
 */
export function descubrirColecciones(): string[] {
  return listarNombresColecciones();
}
