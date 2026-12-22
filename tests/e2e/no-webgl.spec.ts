import { expect, test } from "@playwright/test";
import { facility, orderCard, stubFonts } from "./helpers";

// WebGL отключён на уровне браузера: игра должна остаться управляемой.
test.use({ launchOptions: { args: ["--disable-3d-apis"] } });

test("без WebGL интерфейс остаётся управляемым", async ({ page }) => {
  await stubFonts(page);
  await page.goto("/");

  await expect(page.locator("body")).toHaveClass(/no-3d/);
  await expect(page.locator(".scene-notice")).toBeVisible();
  await expect(page.locator("#renderCanvas")).toBeHidden();
  await expect(page.locator("[data-report]")).toContainText("3D-сцена недоступна");

  await facility(page, "extractor").click();
  await orderCard(page, "extractRegolith").click();
  await expect(page.locator(".work-item")).toHaveCount(1);
  await expect(page.locator("[data-crew]")).toHaveText("4 / 6");
});
