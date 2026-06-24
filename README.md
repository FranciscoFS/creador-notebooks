# Creador de Cuadernos NotebookLM

Pipeline automatizado que extrae documentos desde **Zotero**, resuelve sus PDFs y los sube como fuentes a un cuaderno en **NotebookLM** usando Playwright.

```mermaid
flowchart LR
  Z[Zotero] -->|zotero-cli| P[Pipeline]
  P -->|resolver PDFs| M[Manifiesto]
  M -->|Playwright| N[NotebookLM]
```

## Requisitos

| Herramienta | Versión | Instalación |
|---|---|---|
| Node.js | ≥ 20 | [nodejs.org](https://nodejs.org) |
| Zotero | ≥ 7 | [zotero.org](https://www.zotero.org) |
| JS Bridge plugin | ≥ 1.1.0 | [zotero-js-bridge](https://github.com/frangantn/zotero-js-bridge) |
| zotero-cli | ≥ 1.0.0 | `pip install cli-anything-zotero` |
| Chrome | ≥ 120 | Instalación normal |

## Instalación

```bash
# 1. Clonar
git clone https://github.com/FranciscoFS/creador-notebooks.git
cd creador-notebooks

# 2. Dependencias Node
npm install

# 3. Chromium para Playwright
npx playwright install chromium

# 4. Verificar zotero-cli (opcional)
zotero-cli --version
```

## Configuración

### Zotero
1. Abre Zotero
2. Activa el plugin **JS Bridge** (Tools → JS Bridge → habilitar)
3. Verifica que el endpoint esté activo en `http://127.0.0.1:23119`

### Variables de entorno
```bash
# Obligatorio: usar API local de Zotero (no Zotero.org)
set ZOTERO_LOCAL=true

# Opcional: ruta de zotero-cli si no está en PATH
set PATH=%PATH%;C:\Users\tu-usuario\AppData\Local\Programs\Python\Python312\Scripts
```

## Uso

### Primera ejecución (configuración inicial)

```bash
# Listar colecciones disponibles
npx tsx src/cli.ts colecciones

# Ejecutar pipeline (modo headed para login la primera vez)
npx tsx src/cli.ts ejecutar -c "Mi Colección" --max-docs 30
```

La primera vez se abrirá Chrome para que inicies sesión en Google. La sesión queda guardada en `data/notebooklm-profile/` para ejecuciones futuras.

### Ejecuciones posteriores

```bash
# Modo headless (sin ventana)
npx tsx src/cli.ts ejecutar -c "Mi Colección" --max-docs 30 --headless

# Búsqueda por tema (multicolección)
npx tsx src/cli.ts ejecutar -q "Inestabilidad PFM" --max-docs 30 --headless

# Actualizar run existente (solo añade PDFs nuevos)
npx tsx src/cli.ts ejecutar -c "Mi Colección" --actualizar --headless

# Nombre personalizado para el cuaderno
npx tsx src/cli.ts ejecutar -c "ACL" -n "Mi Revisión de LCA" --headless
```

### Compilar para uso sin tsx

```bash
npm run build
node dist/cli.js ejecutar -c "Mi Colección" --headless
```

## Opciones del CLI

```
Comando: ejecutar

  -q, --query <text>       Búsqueda textual en Zotero
  -c, --coleccion <name>   Nombre exacto de la colección
  -m, --max-docs <number>  Máximo documentos (default: 20, máx ~30)
  -n, --nombre-cuaderno    Nombre del cuaderno en NotebookLM
  --no-validacion          Omitir validación post-ingesta
  -a, --actualizar         Añadir PDFs nuevos a un run existente
  --headless               Sin ventana de Chrome visible
  --headed                 Chrome visible (default)
```

## Estructura del proyecto

```
├── src/
│   ├── cli.ts                          # CLI con commander
│   ├── connectors/
│   │   └── zotero.ts                   # Interfaz con zotero-cli
│   ├── pipeline/
│   │   ├── orchestrator.ts             # Orquestador del pipeline
│   │   └── pdf-resolver.ts             # Resolución y hash de PDFs
│   ├── automation/
│   │   ├── notebooklm.ts               # Tipos y reportes
│   │   └── notebooklm-browser.ts       # Automatización Playwright
│   └── scripts/                        # Scripts auxiliares
├── data/
│   ├── notebooklm-profile/             # Perfil Chrome persistente
│   └── runs/                           # Outputs del pipeline
├── package.json
└── tsconfig.json
```

## Flujo del pipeline

1. **Descubrimiento** — Busca items en Zotero (por colección exacta o por tema detectando colecciones relacionadas)
2. **Resolución** — Descarga los PDFs adjuntos, calcula hash SHA-256 y genera manifiesto
3. **Subida** — Abre NotebookLM con Playwright, crea el cuaderno y sube todos los PDFs en batch
4. **Reporte** — Guarda manifiesto + resultados en `data/runs/<slug-fecha>/`

## Notas importantes

- Chrome debe estar **cerrado** al ejecutar el pipeline (el perfil persistente requiere acceso exclusivo)
- NotebookLM tiene un límite de ~30 fuentes por cuaderno
- Zotero debe estar **abierto** con JS Bridge activo mientras se ejecuta
- Los PDFs se almacenan con hash SHA-256 para evitar duplicados
- El modo `--actualizar` permite añadir PDFs nuevos a un run existente sin duplicar

## Licencia

MIT
