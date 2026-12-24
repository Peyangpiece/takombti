// 招待リンクの見出し画像 public/og-invite.png を、design/og-invite.html から作る。
// Playwright（Chromium）が要る。アプリの依存には入れていないので、使うときだけ用意する
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");
const at = (p) => fileURLToPath(new URL(p, import.meta.url));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(`file://${at("og-invite.html")}`, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: at("../public/og-invite.png") });
await browser.close();
