import { execSync } from "node:child_process";
import { existsSync, mkdirSync, copyFileSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

// ─── Tipos ───────────────────────────────────────────────────────────────────

export interface ZoteroItem {
  key: string;
  title: string;
  creators?: string;
  date: string;
}

export interface ZoteroCollection {
  nombre: string;
  key: string;
  nivel: number;
}

export interface AttachmentJson {
  key: string;
  title: string;
  contentType: string;
  attachmentPath: string | null;
}

interface ZoteroAttachment {
  itemKey: string;
  title: string;
  contentType: string;
  path: string | null;
}

export interface ResolvedPDF {
  docId: string;
  titulo: string;
  rutaPdf: string;
  hash: string;
  score: number;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function zoteroCli(args: string): string {
  const envPath = `${process.env.USERPROFILE}\\AppData\\Local\\Programs\\Python\\Python312\\Scripts`;
  const path = process.env.PATH?.includes("zotero-cli")
    ? process.env.PATH
    : `${envPath};${process.env.PATH}`;
  try {
    return execSync(`zotero-cli ${args}`, {
      encoding: "utf-8",
      env: {
        ...process.env,
        PATH: path,
        PYTHONUTF8: "1",
        PYTHONIOENCODING: "utf-8",
      },
      timeout: 30_000,
    });
  } catch (err: unknown) {
    const error = err as Error & { stdout?: string; stderr?: string };
    throw new Error(
      `zotero-cli falló: ${error.message}\n${error.stderr ?? ""}${error.stdout ?? ""}`
    );
  }
}

export function zoteroCliJson<T>(args: string): T {
  return JSON.parse(zoteroCli(`${args} --json`)) as T;
}

function computeHashSync(filePath: string): string {
  const content = readFileSync(filePath);
  return createHash("sha256").update(content).digest("hex");
}

// ─── API: Colecciones ────────────────────────────────────────────────────────

/**
 * Lista todas las colecciones de Zotero con su key y nivel jerárquico.
 */
interface CollectionJson {
  collectionID: number;
  key: string;
  collectionName: string;
  parentCollectionID: number | null;
}

export function listarColecciones(): ZoteroCollection[] {
  const raw = zoteroCliJson<CollectionJson[]>("collection list");
  const nivelMap = new Map<number, number>();

  function calcularNivel(collId: number, collections: CollectionJson[]): number {
    if (nivelMap.has(collId)) return nivelMap.get(collId)!;
    const coll = collections.find((c) => c.collectionID === collId);
    if (!coll || coll.parentCollectionID === null) {
      nivelMap.set(collId, 0);
      return 0;
    }
    const nivel = calcularNivel(coll.parentCollectionID, collections) + 1;
    nivelMap.set(collId, nivel);
    return nivel;
  }

  return raw.map((c) => ({
    nombre: c.collectionName,
    key: c.key,
    nivel: calcularNivel(c.collectionID, raw),
  }));
}

/**
 * Busca una colección por nombre (case-insensitive, substring).
 * Devuelve la primera coincidencia.
 */
export function buscarColeccionPorNombre(
  nombre: string
): ZoteroCollection | undefined {
  const colecciones = listarColecciones();
  const lower = nombre.toLowerCase();
  return colecciones.find((c) => c.nombre.toLowerCase().includes(lower));
}

/**
 * Retorna los nombres de colecciones como strings planos (para el CLI).
 */
export function listarNombresColecciones(): string[] {
  return listarColecciones().map((c) => c.nombre);
}

// ─── API: Búsqueda de Items ──────────────────────────────────────────────────

/**
 * Busca elementos en Zotero por query de texto.
 * Opcionalmente acotado a una colección (por key).
 */
interface ItemJson {
  key: string;
  title: string;
  fields: {
    date?: string;
  };
  creators?: { firstName?: string; lastName?: string }[];
}

export function buscarItems(
  query: string,
  limit = 50,
  coleccionKey?: string
): ZoteroItem[] {
  let cmd = `item find "${query}" --limit ${limit} --scope everything`;
  if (coleccionKey) cmd += ` --collection ${coleccionKey}`;
  const raw = zoteroCliJson<ItemJson[]>(cmd);
  return raw.map((item) => ({
    key: item.key,
    title: item.title,
    creators: item.creators?.map((c) => `${c.lastName ?? ""}, ${c.firstName ?? ""}`).join("; ") ?? "",
    date: (item.fields?.date ?? "").trim(),
  }));
}

/**
 * Obtiene los items de una colección específica (por key).
 */
export function buscarPorColeccionKey(
  coleccionKey: string,
  limit = 50
): ZoteroItem[] {
  const raw = zoteroCliJson<ItemJson[]>(`collection items ${coleccionKey}`);
  return raw.slice(0, limit).map((item) => ({
    key: item.key,
    title: item.title,
    creators: item.creators?.map((c) => `${c.lastName ?? ""}, ${c.firstName ?? ""}`).join("; ") ?? "",
    date: (item.fields?.date ?? "").trim(),
  }));
}

/**
 * Obtiene los items de una colección buscándola por nombre.
 */
export function buscarPorColeccion(
  nombreColeccion: string,
  limit = 50
): ZoteroItem[] {
  const coll = buscarColeccionPorNombre(nombreColeccion);
  if (!coll) {
    throw new Error(
      `Colección "${nombreColeccion}" no encontrada. ` +
        `Usa 'listarColecciones()' para ver las disponibles.`
    );
  }
  console.log(`   → Colección: "${coll.nombre}" (key: ${coll.key})`);
  return buscarPorColeccionKey(coll.key, limit);
}

// ─── API: Adjuntos ───────────────────────────────────────────────────────────

/**
 * Obtiene los hijos (adjuntos/notas) de un item.
 */
export function obtenerAdjuntos(itemKey: string): ZoteroAttachment[] {
  const raw = zoteroCliJson<AttachmentJson[]>(`item children ${itemKey}`);
  return raw.map((a) => ({
    itemKey: a.key,
    title: a.title,
    contentType: a.contentType ?? "",
    path: a.attachmentPath,
  }));
}

/**
 * Resuelve y descarga PDFs de una lista de items de Zotero.
 * Devuelve un manifiesto con hash SHA-256 para idempotencia.
 */
export async function resolverPDFs(
  items: ZoteroItem[],
  outputDir: string
): Promise<ResolvedPDF[]> {
  if (!existsSync(outputDir)) {
    mkdirSync(outputDir, { recursive: true });
  }

  const manifiesto: ResolvedPDF[] = [];

  const ZOTERO_STORAGE = "C:\\Users\\franc\\Zotero\\storage";

  for (const item of items) {
    try {
      const adjuntos = obtenerAdjuntos(item.key);
      const pdfs = adjuntos.filter(
        (a) => a.contentType === "application/pdf"
      );

      if (pdfs.length === 0) {
        console.warn(`  ⚠  Sin PDF: ${item.title} (${item.key})`);
        continue;
      }

      for (const pdf of pdfs) {
        // Try direct path first, then search Zotero storage
        let srcPath = pdf.path ?? "";

        if (!srcPath || !existsSync(srcPath)) {
          // Search in Zotero local storage by attachment key
          const storageDir = join(ZOTERO_STORAGE, pdf.itemKey);
          if (existsSync(storageDir)) {
            const files = readdirSync(storageDir).filter(
              (f) => f.endsWith(".pdf") || f.endsWith(".PDF")
            );
            if (files.length > 0) {
              srcPath = join(storageDir, files[0]);
            }
          }
        }

        if (!srcPath || !existsSync(srcPath)) {
          console.warn(`  ⚠  PDF no encontrado en storage: ${item.title} (key: ${pdf.itemKey})`);
          continue;
        }

        const hash = computeHashSync(srcPath);
        const ext = srcPath.split(".").pop() || "pdf";
        const destName = `${item.key}_${hash.slice(0, 12)}.${ext}`;
        const destPath = join(outputDir, destName);

        if (!existsSync(destPath)) {
          copyFileSync(srcPath, destPath);
        }

        manifiesto.push({
          docId: item.key,
          titulo: item.title,
          rutaPdf: destPath,
          hash,
          score: 1.0,
        });
      }
    } catch (err) {
      console.error(`  ✗ Error procesando ${item.key}:`, err);
    }
  }

  return manifiesto;
}

// ─── Parsers ─────────────────────────────────────────────────────────────────
// (All parsing is now done via JSON responses from zotero-cli)
