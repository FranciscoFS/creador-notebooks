import { chromium, type BrowserContext, type Page } from "playwright";
import { existsSync, mkdirSync } from "node:fs";
import { join, basename } from "node:path";

// ─── Config ────────────────────────────────────────────────────────────────

const PROFILE_DIR = join(process.cwd(), "data", "notebooklm-profile");
const NOTEBOOKLM_URL = "https://notebooklm.google.com";
const LOGIN_TIMEOUT = 120_000; // 2 min para que el usuario se loguee

// ─── Tipos ─────────────────────────────────────────────────────────────────

export interface NotebookLMResult {
  ok: boolean;
  notebookUrl?: string;
  subidasExitosas: string[];
  subidasFallidas: string[];
  error?: string;
}

export interface NotebookLMConfig {
  headless?: boolean;
  timeout?: number; // total timeout en ms
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

// ─── Browser Automation ────────────────────────────────────────────────────

/**
 * Lanza Chromium (bundled con Playwright) con un perfil persistente DEDICADO.
 * La primera vez el usuario debe iniciar sesión en Google manualmente
 * (se abre en modo headed). Las siguientes reusa la sesión guardada.
 */
async function launchContext(headless: boolean): Promise<BrowserContext> {
  if (!existsSync(PROFILE_DIR)) {
    mkdirSync(PROFILE_DIR, { recursive: true });
  }

  return chromium.launchPersistentContext(PROFILE_DIR, {
    headless,
    args: [
      "--disable-blink-features=AutomationControlled",
      "--no-sandbox",
      "--disable-dev-shm-usage",
    ],
    timeout: 60000,
  });
}

/**
 * Busca un botón visible por texto, aria-label o parcial.
 */
async function tryClick(page: Page, selectors: string[], timeout = 5000, force = false): Promise<boolean> {
  for (const sel of selectors) {
    const loc = page.locator(sel).first();
    try {
      if (await loc.isVisible({ timeout: Math.min(timeout, 2000) }).catch(() => false)) {
        await loc.click({ force, timeout });
        return true;
      }
    } catch {
      // continuar
    }
  }
  return false;
}

/**
 * Navega a NotebookLM, crea un cuaderno nuevo, sube PDFs y devuelve la URL.
 */
/**
 * Asegura que hay sesión en NotebookLM. Si no, abre navegador headed para login manual.
 * Devuelve { context, page } listos para usar.
 */
async function ensureLogin(context: BrowserContext, page: Page): Promise<{ context: BrowserContext; page: Page }> {
  const currentUrl = page.url();
  if (!currentUrl.includes("accounts.google.com") && !currentUrl.includes("SignIn")) {
    return { context, page }; // ya logueado
  }

  console.log("  ⚠️  No hay sesión de Google. Cambiando a modo headed para login manual...");
  await context.close();

  const ctx = await chromium.launchPersistentContext(PROFILE_DIR, {
    headless: false,
    args: ["--disable-blink-features=AutomationControlled"],
    timeout: LOGIN_TIMEOUT + 10000,
  });
  const p = ctx.pages()[0] || await ctx.newPage();
  await p.goto(NOTEBOOKLM_URL, { waitUntil: "networkidle", timeout: 30000 });

  console.log("  👆 Inicia sesión en Google en la ventana que se abrió.");
  console.log(`     Esperando hasta ${LOGIN_TIMEOUT / 1000}s...`);

  await p.waitForFunction(
    () => !window.location.href.includes("accounts.google.com"),
    { timeout: LOGIN_TIMEOUT, polling: 1000 }
  );

  console.log("  ✅ Sesión iniciada. Continuando...");
  return { context: ctx, page: p };
}

export async function crearCuadernoYSubirPDFs(
  nombre: string,
  pdfPaths: string[],
  config?: NotebookLMConfig
): Promise<NotebookLMResult> {
  const headless = config?.headless ?? false;
  const exitosas: string[] = [];
  const fallidas: string[] = [];

  let context = await launchContext(headless);
  let page = await context.newPage();
  page.setDefaultTimeout(15000);

  try {
    console.log(`\n  ▶ Abriendo NotebookLM...`);
    await page.goto(NOTEBOOKLM_URL, { waitUntil: "networkidle", timeout: 30000 });
    await sleep(3000);

    console.log(`  URL: ${page.url().slice(0, 100)}`);

    // Asegurar sesión (login manual si es necesario)
    ({ context, page } = await ensureLogin(context, page));

    // ── Crear nuevo cuaderno ──
    console.log(`  ▶ Creando cuaderno "${nombre}"...`);

    // NotebookLM tiene diferentes UIs; intentar varios selectores
    // Usar force=true para evitar el overlay backdrop
    const clickedNew = await tryClick(page, [
      '[aria-label="Crear cuaderno"]',
      'button:has-text("Crear nuevo")',
      'button:has-text("New notebook")',
      'button:has-text("Nuevo cuaderno")',
      'button:has-text("New")',
      'button:has-text("Nuevo")',
    ], 10000, true);

    if (!clickedNew) {
      throw new Error("No se pudo encontrar el botón para crear nuevo cuaderno.");
    }

    // Esperar a que la URL cambie al nuevo cuaderno (con ?addSource=true)
    try {
      await page.waitForFunction(
        () => window.location.href.includes("/notebook/"),
        { timeout: 15000, polling: 500 }
      );
    } catch {
      console.log("  ⚠️  Reintentando click en Crear cuaderno...");
      await tryClick(page, ['[aria-label="Crear cuaderno"]'], 5000, true);
      await page.waitForFunction(
        () => window.location.href.includes("/notebook/"),
        { timeout: 10000, polling: 500 }
      ).catch(() => {});
    }

    console.log(`  URL: ${page.url().slice(0, 100)}`);
    await sleep(2000);

    // ── Subir PDFs ──
    // NotebookLM permite subir múltiples archivos en una sola operación.
    // Intentamos subir todos los PDFs válidos en un solo filechooser.
    console.log(`  ▶ Subiendo ${pdfPaths.length} PDFs...`);

    const pdfsValidos = pdfPaths.filter((p) => existsSync(p));
    if (pdfsValidos.length === 0) {
      throw new Error("No hay PDFs válidos para subir.");
    }

    // Escuchar filechooser ANTES del click
    const fileChooserPromise = page.waitForEvent("filechooser", { timeout: 20000 }).catch(() => null);

    // Click en "Subir archivos" dentro del overlay
    const clickedUpload = await tryClick(page, [
      'button:has-text("Subir archivos")',
      'button:has-text("upload")',
      '[aria-label*="upload" i]',
      'button:has-text("Upload")',
      'button:has-text("Subir")',
    ], 10000, true);

    if (!clickedUpload) {
      throw new Error("No se pudo abrir el selector de archivos.");
    }

    const fileChooser = await fileChooserPromise;

    if (!fileChooser) {
      throw new Error("No se abrió el selector de archivos del sistema.");
    }

    // Subir todos los PDFs en una sola operación
    await fileChooser.setFiles(pdfsValidos);

    for (const pdf of pdfsValidos) {
      console.log(`    ✓ ${basename(pdf)}`);
      exitosas.push(pdf);
    }

    // Marcar como fallidos los que no existían
    for (const pdf of pdfPaths.filter((p) => !existsSync(p))) {
      console.log(`    ✗ ${basename(pdf)}: archivo no encontrado`);
      fallidas.push(pdf);
    }

    // Esperar procesamiento (~15s por lote)
    console.log(`  ⏳ Esperando procesamiento...`);
    await sleep(15000 + pdfPaths.length * 3000);

    // Cerrar el panel de subida
    await tryClick(page, [
      '[aria-label="Cerrar"]',
      'button:has-text("close")',
      'button:has-text("Cerrar")',
      'button[aria-label="Close"]',
      'button:has-text("Close")',
    ], 3000);
    await sleep(2000);

    // ── URL final ──
    const notebookUrl = page.url();
    console.log(`\n  ✅ Cuaderno "${nombre}" listo`);
    console.log(`  URL: ${notebookUrl}`);

    return {
      ok: true,
      notebookUrl,
      subidasExitosas: exitosas,
      subidasFallidas: fallidas,
    };

  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`\n  ❌ Error: ${msg}`);
    return { ok: false, subidasExitosas: exitosas, subidasFallidas: [...fallidas, ...pdfPaths.slice(exitosas.length)], error: msg };
  } finally {
    await context.close();
  }
}

/**
 * Función para detectar selectores actuales de NotebookLM.
 * Corre en modo headed para que el usuario pueda ver y después inspeccionamos.
 */
export async function diagnosticarSelectores(): Promise<void> {
  console.log("Abriendo NotebookLM en modo diagnóstico...");
  const context = await launchContext(false);
  const page = await context.newPage();
  await page.goto(NOTEBOOKLM_URL, { waitUntil: "networkidle" });
  await page.waitForTimeout(5000);

  const dump = await page.evaluate(() => {
    const all = document.querySelectorAll("button, a, [role='button'], input, [tabindex]");
    return Array.from(all)
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
      .map((el) => ({
        tag: el.tagName,
        text: (el.textContent || "").trim().slice(0, 80),
        aria: el.getAttribute("aria-label") || "",
        href: el.getAttribute("href") || "",
        class: (el.className || "").slice(0, 80),
        role: el.getAttribute("role") || "",
        type: (el as HTMLInputElement).type || "",
      }));
  });

  console.log("\nElementos interactivos encontrados:");
  for (const e of dump) {
    console.log(`  [${e.tag}] text="${e.text}" aria="${e.aria}" href="${e.href}" class="${e.class}"`);
  }

  await page.screenshot({ path: "D:\\Proyectos\\Creador_Notebooks\\notebooklm_diag.png" });
  console.log("\nScreenshot guardado: notebooklm_diag.png");

  await context.close();
}
