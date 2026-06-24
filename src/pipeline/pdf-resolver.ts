import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { resolverPDFs, type ZoteroItem } from "../connectors/zotero.js";

// ─── Tipos ───────────────────────────────────────────────────────────────────

export interface ResolvedPDF {
  docId: string;
  titulo: string;
  rutaPdf: string;
  hash: string;
  score: number;
}

export interface ManifiestoIngesta {
  timestamp: string;
  query: string;
  coleccion: string;
  documentos: ResolvedPDF[];
  total: number;
  exitosos: number;
  fallidos: number;
}

// ─── API Pública ─────────────────────────────────────────────────────────────

/**
 * Resuelve PDFs desde Zotero y genera un manifiesto de ingesta.
 * - Descarga/copia PDFs a la carpeta de trabajo
 * - Calcula hash SHA-256 para idempotencia
 * - Genera manifiesto JSON
 */
export async function resolverYManifestar(
  items: ZoteroItem[],
  outputDir: string,
  metadata: { query: string; coleccion: string }
): Promise<ManifiestoIngesta> {
  if (!existsSync(outputDir)) {
    mkdirSync(outputDir, { recursive: true });
  }

  const pdfDir = join(outputDir, "pdfs");
  const documentos = await resolverPDFs(items, pdfDir);

  const manifieso: ManifiestoIngesta = {
    timestamp: new Date().toISOString(),
    query: metadata.query,
    coleccion: metadata.coleccion,
    documentos,
    total: items.length,
    exitosos: documentos.length,
    fallidos: items.length - documentos.length,
  };

  // Escribir manifiesto
  const manifestPath = join(outputDir, "manifest.json");
  writeFileSync(manifestPath, JSON.stringify(manifieso, null, 2), "utf-8");

  console.log(`\n📄 Manifiesto generado: ${manifestPath}`);
  console.log(`   Total items: ${manifieso.total}`);
  console.log(`   PDFs resueltos: ${manifieso.exitosos}`);
  console.log(`   Fallidos: ${manifieso.fallidos}`);

  return manifieso;
}

/**
 * Filtra duplicados por hash SHA-256.
 */
export function filtrarDuplicados(
  documentos: ResolvedPDF[],
  hashesExistentes: string[]
): ResolvedPDF[] {
  const hashSet = new Set(hashesExistentes);
  return documentos.filter((d) => !hashSet.has(d.hash));
}

/**
 * Agrupa documentos por hash (para detectar duplicados).
 */
export function detectarDuplicados(
  documentos: ResolvedPDF[]
): Map<string, ResolvedPDF[]> {
  const grupos = new Map<string, ResolvedPDF[]>();
  for (const doc of documentos) {
    const existentes = grupos.get(doc.hash) ?? [];
    existentes.push(doc);
    grupos.set(doc.hash, existentes);
  }
  // Solo devolver los que tienen más de 1
  for (const [hash, docs] of grupos) {
    if (docs.length <= 1) grupos.delete(hash);
  }
  return grupos;
}
