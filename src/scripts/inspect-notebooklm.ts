import { chromium } from "playwright";
import { join } from "node:path";

const USER_DATA = "C:\\Users\\franc\\AppData\\Local\\Google\\Chrome\\User Data";
const PROFILE_DIR = "Default";

async function inspectNotebookLM() {
  const context = await chromium.launchPersistentContext(join(USER_DATA, PROFILE_DIR), {
    channel: "chrome",
    headless: false,
    args: ["--disable-blink-features=AutomationControlled"],
  });

  const page = context.pages()[0] || await context.newPage();
  await page.goto("https://notebooklm.google.com", { waitUntil: "networkidle", timeout: 30000 });
  await page.waitForTimeout(5000);

  console.log("URL:", page.url());
  console.log("Title:", await page.title());

  // Listar todos los botones visibles
  const buttons = await page.locator("button, a, [role='button']").all();
  console.log("\nBotones/links encontrados:");
  for (const btn of buttons) {
    if (await btn.isVisible()) {
      const text = await btn.textContent();
      const tag = await btn.evaluate((el) => el.tagName);
      const href = await btn.getAttribute("href").catch(() => null);
      const aria = await btn.getAttribute("aria-label").catch(() => null);
      if (text?.trim() || aria) {
        console.log(`  [${tag}] text="${text?.trim().slice(0, 60)}" href="${href ?? ""}" aria="${aria ?? ""}"`);
      }
    }
  }

  // Buscar inputs de archivo
  const fileInputs = await page.locator("input[type='file']").all();
  console.log(`\nInputs de archivo: ${fileInputs.length}`);

  // Screenshot
  await page.screenshot({ path: "D:\\Proyectos\\Creador_Notebooks\\notebooklm.png", fullPage: true });
  console.log("\nScreenshot: notebooklm.png");

  await context.close();
}

inspectNotebookLM().catch(console.error);
