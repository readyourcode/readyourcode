import { chromium } from "playwright-core";
import { preview } from "vite";

const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
try {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({
      viewport: { width: 1320, height: 870 },
    });
    page.on("pageerror", (error) => console.error(error));
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole("button", { name: "Try sample" }).click();
    await page.getByText("session.ts").first().waitFor();
    await page.locator(".diff-row").first().waitFor();
    await page.screenshot({ path: process.argv[2] });
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
