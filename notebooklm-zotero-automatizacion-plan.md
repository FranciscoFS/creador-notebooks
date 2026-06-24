# Pipeline MCP: Biblioteca -> PDFs Relevantes -> Cuaderno en NotebookLM

## Objetivo
Automatizar un flujo de punta a punta que haga lo siguiente:
1. Conectarse a un MCP de biblioteca (por ejemplo Zotero).
2. Buscar documentos, con opcion de acotar por carpeta/coleccion.
3. Rankear relevancia de forma semantica.
4. Seleccionar y descargar PDFs.
5. Crear cuaderno en NotebookLM y subir esos PDFs automaticamente.

## Flujo Funcional

### 1) Descubrimiento en Biblioteca (MCP)
Entrada minima:
1. query de busqueda (tema/pregunta).
2. carpeta o coleccion opcional para acotar.
3. numero maximo de PDFs.

Salida:
1. lista candidata con metadatos (titulo, autores, anio, id, ruta o URL de adjunto).

### 2) Filtro y Ranking Semantico
1. Construir embedding del query y del resumen/titulo de cada documento.
2. Calcular score semantico y aplicar umbral minimo.
3. Penalizar duplicados y priorizar fuentes mas recientes o mas citadas (regla configurable).

Salida:
1. top N documentos relevantes con score.

### 3) Resolucion de Adjuntos PDF
1. Verificar que cada documento tenga adjunto PDF.
2. Descargar/copiar PDF a carpeta de trabajo temporal.
3. Calcular hash SHA-256 para idempotencia.

Salida:
1. manifiesto de ingesta (JSON) con: doc_id, titulo, ruta_pdf, hash, score.

### 4) Provision de Cuaderno en NotebookLM
1. Abrir NotebookLM y validar sesion.
2. Crear cuaderno nuevo con nombre derivado del query/coleccion.
3. Subir PDFs por lote.
4. Esperar estado de procesamiento.

Salida:
1. notebook_url final.
2. detalle de subidas exitosas/fallidas.

### 5) Validacion Post-Ingesta
1. Ejecutar 1-2 preguntas de smoke test.
2. Confirmar que las respuestas referencien las fuentes esperadas.

Salida:
1. reporte final de calidad de indexacion.

## API Propuesta (Paquetizacion)

### Opcion A: Funcion local unica
Nombre sugerido:
`crear_cuaderno_desde_biblioteca(...)`

Parametros sugeridos:
1. `query: str`
2. `carpeta: str | None`
3. `max_docs: int = 20`
4. `score_min: float = 0.35`
5. `nombre_cuaderno: str | None`
6. `modo_validacion: bool = true`

Retorno sugerido:
1. `notebook_url`
2. `documentos_seleccionados[]`
3. `documentos_subidos[]`
4. `documentos_fallidos[]`
5. `reporte_validacion`

### Opcion B: MCP propio de orquestacion
Tools sugeridas:
1. `buscar_documentos_relevantes`
2. `descargar_pdfs`
3. `crear_cuaderno_notebooklm`
4. `subir_fuentes_notebooklm`
5. `validar_cuaderno`
6. `pipeline_desde_biblioteca` (tool todo-en-uno)

## Reglas Operativas Importantes
1. Idempotencia: si hash ya existe en el cuaderno, no volver a subir.
2. Reintentos: backoff exponencial en red/subida.
3. Human-in-the-loop: pausar si hay captcha o bloqueo de cuenta.
4. Trazabilidad: log por documento con motivo de inclusion/exclusion.
5. Limites: respetar cuota de NotebookLM y tamano de lotes.

## Estructura de Proyecto Sugerida
1. `src/connectors/zotero_mcp.py`
2. `src/retrieval/semantic_ranker.py`
3. `src/pipeline/pdf_resolver.py`
4. `src/automation/notebooklm_browser.py`
5. `src/pipeline/orchestrator.py`
6. `data/runs/<timestamp>/manifest.json`
7. `data/runs/<timestamp>/report.json`

## Roadmap de Implementacion

### Fase 1 (MVP)
1. Buscar por carpeta en Zotero MCP.
2. Seleccionar top N por semantica.
3. Crear cuaderno y subir PDFs.
4. Generar reporte.

### Fase 2
1. Sincronizacion incremental por coleccion.
2. Deteccion de novedades por hash/fecha.
3. Pipeline programable por cron o trigger.

### Fase 3
1. Multiples cuadernos por tema.
2. Politicas de versionado de cuaderno.
3. Dashboard simple de estado y metricas.

## Nota para el Proximo Proyecto
Este flujo ya fue validado manualmente en NotebookLM (crear cuaderno + subir PDFs + verificar fuentes). El siguiente paso es encapsularlo en una funcion/orquestador para que la ejecucion sea de un solo comando desde el agente.

---

## ✅ Estado de Implementacion (MVP - Completado)

### Infraestructura
- [x] `zotero-mcp-server` instalado globalmente (v0.4.1) via `uv tool install`
- [x] Configurado en modo local (`ZOTERO_LOCAL=true`)
- [x] Servidor MCP registrado en VS Code (`mcp.json`)
- [x] `notebooklm-mcp` MCP server ya disponible (pre-existente)

### Estructura del Proyecto (TypeScript)
```
notebooklm-zotero-automatizacion/
├── package.json                          # Dependencias: commander, conf, pino
├── tsconfig.json                         # TS config ESNext
├── .vscode/settings.json                 # MCP discovery settings
├── src/
│   ├── cli.ts                            # Entry point CLI (commander)
│   ├── connectors/
│   │   └── zotero.ts                     # Wrapper sobre zotero-cli
│   ├── pipeline/
│   │   ├── pdf-resolver.ts               # Resolucion + hash SHA-256 + manifiesto
│   │   └── orchestrator.ts               # Pipeline principal
│   └── automation/
│       └── notebooklm.ts                 # Instrucciones para MCP NotebookLM
└── data/runs/                            # Output de ejecuciones
```

### Modulos Implementados

| Modulo | Archivo | Estado |
|--------|---------|--------|
| Conector Zotero | `src/connectors/zotero.ts` | ✅ Completo |
| Resolvedor PDFs | `src/pipeline/pdf-resolver.ts` | ✅ Completo |
| Wrapper NotebookLM | `src/automation/notebooklm.ts` | ✅ Completo |
| Orquestador | `src/pipeline/orchestrator.ts` | ✅ Completo |
| CLI | `src/cli.ts` | ✅ Completo |

### Decisiones de Diseno
1. **Sin ranking semantico**: se omite, se busca directamente por coleccion o query textual.
2. **Lenguaje**: TypeScript/Node.js en vez de Python.
3. **Zotero MCP**: [`54yyyu/zotero-mcp`](https://github.com/54yyyu/zotero-mcp) instalado como tool global.
4. **Orquestacion hibrida**: el CLI prepara PDFs y manifiesto; el agente ejecuta las tools MCP de NotebookLM.
5. **Idempotencia**: hash SHA-256 de cada PDF; archivos ya existentes no se recopian.

### Comandos Disponibles
```bash
npx tsx src/cli.ts info                  # Info del pipeline
npx tsx src/cli.ts colecciones            # Listar colecciones Zotero
npx tsx src/cli.ts ejecutar -c "Coleccion"  # Pipeline por coleccion
npx tsx src/cli.ts ejecutar -q "tema" -m 10  # Pipeline por busqueda
```

### Proximos Pasos (Fase 2)
1. Probar el flujo completo con una coleccion real de Zotero.
2. Sincronizacion incremental por coleccion.
3. Deteccion de novedades por hash/fecha.
4. Pipeline programable por cron o trigger.
