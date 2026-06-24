import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

// ─── Tipos ───────────────────────────────────────────────────────────────────

export interface SubidaResult {
  archivo: string;
  exito: boolean;
  error?: string;
}

export interface NotebookResult {
  notebookUrl: string;
  subidasExitosas: SubidaResult[];
  subidasFallidas: SubidaResult[];
}

export interface SmokeTestResult {
  pregunta: string;
  respuesta: string;
  referenciaFuentes: boolean;
  ok: boolean;
}

export interface ValidacionReport {
  smokeTests: SmokeTestResult[];
  calidadGeneral: "buena" | "regular" | "mala";
  observaciones: string[];
}

// ─── Configuración del MCP NotebookLM ────────────────────────────────────────

/**
 * NOTA: Este módulo genera comandos/instrucciones para que el agente
 * (GitHub Copilot/Claude) ejecute las herramientas MCP de NotebookLM.
 *
 * Las tools reales de NotebookLM están disponibles via el MCP
 * `notebooklm-mc` que el agente puede invocar directamente.
 *
 * Este wrapper produce la estructura de datos y las instrucciones
 * necesarias para orquestar el flujo.
 */

export interface NotebookLMSession {
  notebookId?: string;
  notebookUrl?: string;
  nombre: string;
}

// ─── API Pública ─────────────────────────────────────────────────────────────

/**
 * Genera el prompt/instrucciones para crear un cuaderno en NotebookLM
 * usando las tools MCP disponibles.
 */
export function generarInstruccionCrearCuaderno(
  nombre: string
): string {
  return (
    `## Acción: Crear cuaderno en NotebookLM\n` +
    `Crea un nuevo cuaderno en NotebookLM con el nombre: "${nombre}"\n\n` +
    `Usa la herramienta MCP de notebooklm para crear el cuaderno.\n` +
    `Devuelve el ID y URL del cuaderno creado.`
  );
}

/**
 * Genera instrucciones para subir PDFs a un cuaderno de NotebookLM.
 */
export function generarInstruccionSubirPDFs(
  notebookId: string,
  pdfPaths: string[]
): string {
  const lista = pdfPaths.map((p) => `  - ${p}`).join("\n");
  return (
    `## Acción: Subir fuentes a NotebookLM\n` +
    `Cuaderno ID: ${notebookId}\n` +
    `Sube los siguientes PDFs como fuentes:\n${lista}\n\n` +
    `Espera a que terminen de procesarse antes de continuar.`
  );
}

/**
 * Genera instrucciones para ejecutar smoke tests en el cuaderno.
 */
export function generarInstruccionSmokeTest(
  notebookId: string,
  preguntas: string[]
): string {
  const lista = preguntas.map((p, i) => `  ${i + 1}. ${p}`).join("\n");
  return (
    `## Acción: Validar cuaderno en NotebookLM\n` +
    `Cuaderno ID: ${notebookId}\n` +
    `Haz las siguientes preguntas al cuaderno:\n${lista}\n\n` +
    `Para cada respuesta, verifica que referencie las fuentes PDF subidas.\n` +
    `Devuelve un reporte de validación.`
  );
}

/**
 * Lee el manifiesto de ingesta y prepara el resumen.
 */
export function leerManifiesto(
  runDir: string
): { docId: string; titulo: string; rutaPdf: string; hash: string }[] {
  const manifestPath = join(runDir, "manifest.json");
  if (!existsSync(manifestPath)) {
    throw new Error(`Manifiesto no encontrado: ${manifestPath}`);
  }
  return JSON.parse(readFileSync(manifestPath, "utf-8"));
}

/**
 * Escribe el reporte final de la ejecución.
 */
export function escribirReporte(
  runDir: string,
  reporte: {
    timestamp: string;
    query: string;
    coleccion: string;
    notebooks: NotebookResult;
    validacion?: ValidacionReport;
  }
): string {
  const reportPath = join(runDir, "report.json");
  writeFileSync(reportPath, JSON.stringify(reporte, null, 2), "utf-8");
  return reportPath;
}
