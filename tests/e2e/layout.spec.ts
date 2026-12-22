import { expect, test, type Page } from "@playwright/test";
import {
  SHOTS,
  auditLayout,
  choice,
  facility,
  orderCard,
  tab,
  waitForDrawer,
  waitForFonts,
} from "./helpers";

// Вёрстка проверяется с настоящими веб-шрифтами (без stubFonts):
// Orbitron и Rajdhani шире системных, и именно они могут не поместиться.
const LANDSCAPE_VISIBLE = [
  "#renderCanvas",
  ".brand",
  ".resources",
  ".ai-corner",
  "#colony-dock",
  "#action-dock",
  ".hud-bottom",
  ".tabs",
  ".shift-clock",
];
const PORTRAIT_VISIBLE = [
  "#renderCanvas",
  ".brand",
  ".resources",
  ".drawer-controls",
  ".hud-bottom",
  ".tabs",
  ".shift-clock",
];
const PORTRAIT_HIDDEN = ["#colony-dock", "#action-dock", ".ai-corner", ".drawer-backdrop"];

/** Нагруженная колония: работы, постройка, миссия, диалог. */
async function fillColony(page: Page, portrait = false): Promise<void> {
  // В портрете правая панель — выдвижной док, его нужно открыть.
  const right = page.locator("#action-dock");
  if (portrait) {
    await page.locator('[data-drawer="right"]').click();
    await expect(right).toBeVisible();
  }
  await facility(page, "extractor").click();
  await orderCard(page, "extractRegolith").click();
  await facility(page, "solar").click();
  await orderCard(page, "generatePower").click();
  await facility(page, "habitat").click();
  await orderCard(page, "maintain").click();
  await tab(page, "shipyard").click();
  await page.locator('[data-action="build-ship"][data-ship-class="tug"]').click();
  await tab(page, "map").click();
  await page.locator('[data-action="launch-mission"][data-target="lunar-orbit"]').click();
  await tab(page, "system").click();
  await page.locator("[data-ai-name-input]").fill("Нора");
  await page.locator('[data-action="name-ai"]').click();
  await choice(page, "listen").click();
  if (portrait) {
    await right.locator(".drawer-close").click();
    await expect(right).toBeHidden();
  }
}

async function openGame(page: Page, portrait = false): Promise<void> {
  await page.goto("/");
  await waitForFonts(page);
  await fillColony(page, portrait);
}

test.describe("landscape", () => {
  for (const viewport of [
    { width: 1280, height: 720, name: "1280x720" },
    { width: 1024, height: 600, name: "1024x600" },
    { width: 844, height: 390, name: "844x390" },
  ]) {
    test(`вёрстка без наложений: ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await openGame(page);

      for (const mode of ["base", "shipyard", "map", "system"]) {
        await tab(page, mode).click();
        const report = await auditLayout(page, { visible: LANDSCAPE_VISIBLE });
        expect(report.problems, `режим ${mode}`).toEqual([]);
        expect(report.minFontSize, report.minFontSelector).toBeGreaterThanOrEqual(9);
      }

      await tab(page, "base").click();
      await page.screenshot({ path: `${SHOTS}/landscape-${viewport.name}.png` });
      await tab(page, "system").click();
      await page.screenshot({ path: `${SHOTS}/landscape-${viewport.name}-system.png` });
    });
  }
});

test("аудит замечает наложение и обрезанный текст", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/");
  await waitForFonts(page);

  // Намеренно ломаем вёрстку: подпись ИИ наезжает на ресурсы, вкладки узкие.
  await page.addStyleTag({
    content: ".ai-corner { left: 85%; } .tab { width: 60px; font-size: 20px; }",
  });

  const report = await auditLayout(page, { visible: LANDSCAPE_VISIBLE });
  expect(
    report.problems.some(
      (problem) => problem.includes(".ai-corner") && problem.includes("перекрывает")
    )
  ).toBe(true);
  expect(
    report.problems.some(
      (problem) => problem.includes(".tab") && problem.includes("текст шире блока")
    )
  ).toBe(true);
});

test.describe("portrait", () => {
  test.use({ deviceScaleFactor: 2, isMobile: true, hasTouch: true });

  for (const viewport of [
    { width: 390, height: 844, name: "390x844" },
    { width: 360, height: 640, name: "360x640" },
  ]) {
    test(`свёрнутые доки и открытые панели: ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await openGame(page, true);

      for (const mode of ["base", "shipyard", "map", "system"]) {
        await tab(page, mode).tap();
        const closed = await auditLayout(page, {
          visible: PORTRAIT_VISIBLE,
          hidden: PORTRAIT_HIDDEN,
        });
        expect(closed.problems, `режим ${mode}`).toEqual([]);
        expect(closed.minFontSize, closed.minFontSelector).toBeGreaterThanOrEqual(9);
      }
      await tab(page, "base").tap();
      await page.screenshot({ path: `${SHOTS}/portrait-${viewport.name}.png` });

      // Левая панель: список работ и журнал помещаются в прокручиваемый док.
      await page.locator('[data-drawer="left"]').tap();
      const left = page.locator("#colony-dock");
      await expect(left).toBeVisible();
      await waitForDrawer(page, "#colony-dock");
      const leftBox = await left.boundingBox();
      expect(leftBox!.x).toBeGreaterThanOrEqual(0);
      expect(leftBox!.x + leftBox!.width).toBeLessThanOrEqual(viewport.width);
      expect(leftBox!.y + leftBox!.height).toBeLessThanOrEqual(viewport.height);
      await expect(left.locator(".work-item")).toHaveCount(3);
      await page.screenshot({ path: `${SHOTS}/portrait-${viewport.name}-colony.png` });
      await page.locator(".drawer-backdrop").tap({ position: { x: 6, y: 6 } });
      await expect(left).toBeHidden();

      // Правая панель: длинный диалог прокручивается, кнопка закрытия остаётся видимой.
      await tab(page, "system").tap();
      await page.locator('[data-drawer="right"]').tap();
      const right = page.locator("#action-dock");
      await expect(right).toBeVisible();
      await waitForDrawer(page, "#action-dock");
      const rightBox = await right.boundingBox();
      expect(rightBox!.x).toBeGreaterThanOrEqual(0);
      expect(rightBox!.x + rightBox!.width).toBeLessThanOrEqual(viewport.width);
      expect(rightBox!.y + rightBox!.height).toBeLessThanOrEqual(viewport.height);

      const scroll = await right.evaluate((element) => {
        const before = element.scrollTop;
        element.scrollTop = element.scrollHeight;
        return {
          scrollable: element.scrollHeight > element.clientHeight,
          moved: element.scrollTop > before,
        };
      });
      expect(scroll.scrollable).toBe(true);
      expect(scroll.moved).toBe(true);
      const closeBox = await right.locator(".drawer-close").boundingBox();
      expect(closeBox!.y).toBeGreaterThanOrEqual(rightBox!.y - 1);
      expect(closeBox!.y + closeBox!.height).toBeLessThanOrEqual(viewport.height);

      const open = await auditLayout(page, {
        visible: ["#action-dock", ".drawer-backdrop"],
        hidden: ["#colony-dock"],
        pairs: [],
      });
      expect(open.problems).toEqual([]);
      await page.screenshot({ path: `${SHOTS}/portrait-${viewport.name}-system.png` });
    });
  }
});
