#!/usr/bin/env node

import { Command } from "commander";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { crearCuadernoDesdeBiblioteca, descubrirColecciones } from "./pipeline/orchestrator.js";

const program = new Command();

program
  .name("crear-cuaderno")
  .description("Pipeline: Zotero → PDFs → Cuaderno en NotebookLM")
  .version("1.0.0");

// ─── Comando: ejecutar pipeline ──────────────────────────────────────────────

program
  .command("ejecutar")
  .description("Ejecuta el pipeline completo")
  .option("-q, --query <text>", "Término de búsqueda en Zotero")
  .option("-c, --coleccion <name>", "Nombre de la colección en Zotero")
  .option(
    "-m, --max-docs <number>",
    "Máximo de documentos",
    (v) => parseInt(v, 10),
    20
  )
  .option("-n, --nombre-cuaderno <name>", "Nombre del cuaderno en NotebookLM")
  .option(
    "--no-validacion",
    "Omitir smoke tests post-ingesta",
  )
  .option(
    "-a, --actualizar",
    "Actualizar run existente (solo añade PDFs nuevos)",
  )
  .option(
    "--headless",
    "Ejecutar Chrome en modo headless (sin ventana visible)",
  )
  .option(
    "--headed",
    "Ejecutar Chrome en modo headed (visible, default)",
  )
  .action(async (options) => {
    try {
      const baseDir = join(process.cwd(), "data", "runs");
      if (!existsSync(baseDir)) {
        const { mkdirSync } = await import("node:fs");
        mkdirSync(baseDir, { recursive: true });
      }

      const resultado = await crearCuadernoDesdeBiblioteca({
        query: options.query,
        coleccion: options.coleccion,
        maxDocs: options.maxDocs,
        nombreCuaderno: options.nombreCuaderno,
        modoValidacion: options.validacion !== false,
        modoActualizar: options.actualizar ?? false,
        headless: options.headless ?? false,
        baseDir,
      });

      console.log("\n📊 Resumen final:");
      console.log(JSON.stringify(resultado, null, 2));
    } catch (err) {
      console.error("\n❌ Error:", err instanceof Error ? err.message : err);
      process.exit(1);
    }
  });

// ─── Comando: listar colecciones ─────────────────────────────────────────────

program
  .command("colecciones")
  .aliases(["collections", "coll"])
  .description("Lista las colecciones disponibles en Zotero")
  .action(() => {
    try {
      const colecciones = descubrirColecciones();
      console.log("\n📚 Colecciones en Zotero:\n");
      colecciones.forEach((c, i) => console.log(`  ${i + 1}. ${c}`));
      console.log();
    } catch (err) {
      console.error("\n❌ Error:", err instanceof Error ? err.message : err);
      process.exit(1);
    }
  });

// ─── Comando: version ────────────────────────────────────────────────────────

program
  .command("info")
  .description("Muestra información del pipeline")
  .action(() => {
    console.log(`
🔧 NotebookLM ↔ Zotero Pipeline
================================
  Versión: 1.0.0
  Node:    ${process.version}
  Plataforma: ${process.platform}

  Flujo:
    1. Buscar documentos en Zotero (colección o query)
    2. Resolver y descargar PDFs con hash SHA-256
    3. Crear cuaderno y subir PDFs a NotebookLM (automático)
    4. [Opcional] Smoke tests de validación

  Uso:
    crear-cuaderno colecciones                    # Ver colecciones
    crear-cuaderno ejecutar -q "tema"             # Pipeline por búsqueda
    crear-cuaderno ejecutar -c "Mi Coll"          # Pipeline por colección
    crear-cuaderno ejecutar -q "tema" --headless  # Modo invisible
`);
  });

program.parse(process.argv);
