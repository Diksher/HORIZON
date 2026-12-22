import { expect, test } from "@playwright/test";
import {
  SHOTS,
  choice,
  closeBlank,
  facility,
  longPress,
  openBlank,
  orderCard,
  readJournal,
  readSave,
  removeJournal,
  stubFonts,
  tab,
  waitForDrawer,
  watchErrors,
  writeSave,
} from "./helpers";

test("игра запускается и идёт в реальном времени", async ({ page }) => {
  const errors = watchErrors(page);
  await stubFonts(page);
  await page.goto("/");

  await expect(page).toHaveTitle("HORIZON — 2081");
  await expect(page.locator(".brand-title")).toHaveText("HORIZON");
  await expect(page.locator("#renderCanvas")).toBeVisible();
  await expect(page.locator("body")).not.toHaveClass(/no-3d/);
  await expect(page.locator('[data-res="regolith"]')).toHaveText("120");
  await expect(page.locator("[data-time]")).toHaveText("1 / 1");
  await expect(page.locator("[data-crew]")).toHaveText("6 / 6");

  // Сцена действительно отрисована, а не пустой холст.
  const colors = await page.evaluate(() => {
    const source = document.getElementById("renderCanvas") as HTMLCanvasElement;
    const probe = document.createElement("canvas");
    probe.width = 64;
    probe.height = 36;
    const context = probe.getContext("2d")!;
    context.drawImage(source, 0, 0, probe.width, probe.height);
    const data = context.getImageData(0, 0, probe.width, probe.height).data;
    const unique = new Set<number>();
    for (let i = 0; i < data.length; i += 4) {
      unique.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
    }
    return unique.size;
  });
  expect(colors).toBeGreaterThan(20);

  // Смена идёт сама: таймер убывает без действий игрока.
  const eta = page.locator("[data-shift-eta]");
  const first = await eta.textContent();
  await page.waitForTimeout(2500);
  expect(await eta.textContent()).not.toBe(first);

  // Назначаем работу — экипаж занят, карточка заказа сменяется активной работой.
  await facility(page, "extractor").click();
  await orderCard(page, "extractRegolith").click();
  await expect(page.locator(".work-item")).toHaveCount(1);
  await expect(page.locator("[data-crew]")).toHaveText("4 / 6");
  await expect(orderCard(page, "extractRegolith")).toHaveCount(0);
  await expect(page.locator("[data-report]")).toContainText("Добыча реголита");

  expect(errors).toEqual([]);
});

test("ресурсы накапливаются при редких тиках", async ({ page }) => {
  // Дата фиксирована, таймеры идут в реальном времени: симуляция считает
  // шаг от Date.now(), поэтому скачок часов превращается в один большой тик.
  const start = new Date("2081-01-01T00:00:00Z").getTime();
  await page.clock.install({ time: start });
  await page.clock.setFixedTime(start);
  await stubFonts(page);
  await page.goto("/");

  await facility(page, "extractor").click();
  await orderCard(page, "extractRegolith").click();
  await facility(page, "solar").click();
  await orderCard(page, "generatePower").click();
  await expect(page.locator(".work-item")).toHaveCount(2);

  // Минута одним тиком — как у вкладки, которую браузер разбудил не сразу.
  await page.clock.setFixedTime(start + 60_000);

  // Добыча 12/смена и генерация 28/смена за 1/5 смены; расход базы 10/смена.
  await expect(page.locator('[data-res="regolith"]')).toHaveText("122");
  await expect(page.locator('[data-res="energy"]')).toHaveText("95");
  await expect(page.locator("[data-shift-eta]")).toHaveText("04:00");

  // Ещё пять секунд — ещё один тик, прогресс продолжается.
  await page.clock.setFixedTime(start + 65_000);
  await expect(page.locator('[data-res="regolith"]')).toHaveText("122");
  await expect(page.locator("[data-shift-eta]")).toHaveText("03:55");
});

test("кнопка срабатывает при долгом нажатии и с клавиатуры", async ({ page }) => {
  await stubFonts(page);
  await page.goto("/");

  // Панель перерисовывается каждую секунду; кнопка не должна исчезнуть под пальцем.
  await facility(page, "extractor").click();
  await longPress(page, '.order-card[data-kind="extractRegolith"]');
  await expect(page.locator(".work-item")).toHaveCount(1);

  // Кнопка отмены живёт в списке с таймером, который меняется каждый тик.
  await page.evaluate(() => {
    (document.querySelector(".work-cancel") as HTMLElement & { kept?: boolean }).kept = true;
  });
  await page.waitForTimeout(1600);
  expect(
    await page.evaluate(
      () => (document.querySelector(".work-cancel") as HTMLElement & { kept?: boolean }).kept
    )
  ).toBe(true);

  await longPress(page, ".work-cancel");
  await expect(page.locator(".work-item")).toHaveCount(0);
  await expect(page.locator("[data-crew]")).toHaveText("6 / 6");

  // С клавиатуры: фокус на кнопке не должен сбрасываться между тиками.
  await tab(page, "system").click();
  await choice(page, "listen").focus();
  await page.waitForTimeout(1600);
  await page.keyboard.press("Enter");
  await expect(page.locator(".narrative-title")).toHaveText("Что делать со знанием");
});

test("после часа отсутствия колония догоняет прогресс", async ({ page }) => {
  await stubFonts(page);
  await page.goto("/");
  await facility(page, "extractor").click();
  await orderCard(page, "extractRegolith").click();
  await facility(page, "solar").click();
  await orderCard(page, "generatePower").click();
  await expect(page.locator(".work-item")).toHaveCount(2);

  // Игру закрыли: страница ушла с экрана и сохранила журнал закрытия.
  await openBlank(page);
  const journal = await readJournal(page);
  expect(journal).not.toBeNull();
  expect(journal!.orders.filter((order) => order.status === "active")).toHaveLength(2);

  // Прошёл час: в основном сейве лежит то же состояние, но час назад.
  journal!.lastSeenAt = Date.now() - 60 * 60 * 1000;
  await writeSave(page, journal!);
  await removeJournal(page);
  await closeBlank(page);

  await page.goto("/");

  await expect(page.locator("[data-report]")).toContainText("С возвращением");
  await expect(page.locator("[data-report]")).toContainText("автономно");
  await expect(page.locator(".log-entry").first()).toContainText("Пока вас не было");
  // 12 смен: добыча 144 реголита, генерация 336 энергии.
  await expect(page.locator('[data-res="regolith"]')).toHaveText("264");
  await expect(page.locator('[data-res="energy"]')).toHaveText("260");
  await expect(page.locator("[data-time]")).toHaveText("5 / 1");
  // Циклы продолжаются — экипаж по-прежнему на работах.
  await expect(page.locator(".work-item")).toHaveCount(2);
});

test("прогресс сохраняется между запусками", async ({ page }) => {
  await stubFonts(page);
  await page.goto("/");

  await tab(page, "system").click();
  await page.locator("[data-ai-name-input]").fill("Нора");
  await page.locator('[data-action="name-ai"]').click();
  await expect(page.locator("[data-ai]")).toHaveText("Нора");
  await choice(page, "listen").click();
  await expect(page.locator(".narrative-title")).toHaveText("Что делать со знанием");

  await tab(page, "shipyard").click();
  await page.locator('[data-action="build-ship"][data-ship-class="survey"]').click();
  await expect(page.locator(".space-order")).toHaveCount(1);

  await tab(page, "map").click();
  await page.locator('[data-action="launch-mission"][data-target="lunar-orbit"]').click();
  await expect(page.locator('[data-key^="mission:"]')).toHaveCount(1);
  await expect(page.locator("[data-crew]")).toHaveText("5 / 6");

  // Последние секунды перед закрытием сохраняются обработчиком pagehide:
  // метка времени в сейве должна быть не раньше момента перед перезагрузкой.
  await page.waitForTimeout(3_000);
  const beforeClose = await page.evaluate(() => Date.now());
  await page.reload();

  await expect(page.locator("[data-ai]")).toHaveText("Нора");
  await expect
    .poll(async () => (await readSave(page))?.lastSeenAt ?? 0)
    .toBeGreaterThanOrEqual(beforeClose);
  await expect(page.locator('[data-key^="mission:"]')).toHaveCount(1);
  await expect(page.locator("[data-crew]")).toHaveText("5 / 6");
  await tab(page, "system").click();
  await expect(page.locator(".narrative-title")).toHaveText("Что делать со знанием");
  await expect(page.locator(".ai-message-text").last()).toContainText("терпения");
  await tab(page, "shipyard").click();
  await expect(page.locator(".space-order")).toHaveCount(1);
});

test("сейв более новой версии не теряется", async ({ page }) => {
  await stubFonts(page);
  await page.goto("/");
  await expect(page.locator('[data-res="regolith"]')).toHaveText("120");

  await openBlank(page);
  const newer = (await readSave(page))!;
  newer.version = 7;
  newer.sol = 9;
  newer.aiName = "Будущая";
  newer.resources.regolith = 777;
  newer.lastSeenAt = Date.now();
  newer.futureField = { note: "данные новой версии" };
  await writeSave(page, newer);
  await removeJournal(page);
  await closeBlank(page);

  await page.goto("/");

  await expect(page.locator("[data-report]")).toContainText("более новой версией");
  await expect(page.locator('[data-res="regolith"]')).toHaveText("777");
  await expect(page.locator("[data-time]")).toHaveText("9 / 1");

  // Исходная копия лежит отдельно и не затёрта текущей версией.
  await expect.poll(async () => (await readSave(page, "game-newer-backup"))?.version).toBe(7);
  const backup = (await readSave(page, "game-newer-backup"))!;
  expect(backup.futureField).toEqual({ note: "данные новой версии" });
  expect(backup.resources.regolith).toBe(777);

  // Основной слот тоже сохранил неизвестное поле и версию.
  await expect.poll(async () => (await readSave(page))?.version).toBe(7);
  const main = (await readSave(page))!;
  expect(main.futureField).toEqual({ note: "данные новой версии" });
  expect(main.aiName).toBe("Будущая");
});

test("цепочка испытания доходит до контакта", async ({ page }) => {
  const start = new Date("2081-01-01T00:00:00Z").getTime();
  await page.clock.install({ time: start });
  await page.clock.setFixedTime(start);
  await stubFonts(page);
  await page.goto("/");
  await tab(page, "system").click();

  await expect(page.locator(".narrative-title")).toHaveText("Сигнал без адресата");
  await choice(page, "listen").click();
  await expect(page.locator(".narrative-title")).toHaveText("Что делать со знанием");
  await choice(page, "analyze").click();
  await expect(page.locator(".narrative-wait")).toContainText("миссию");

  // Второй сол наступает через 15 минут реального времени.
  await page.clock.setFixedTime(start + 16 * 60_000);
  await expect(page.locator(".narrative-title")).toHaveText("Предложение с Земли");
  await choice(page, "refuse-corporate").click();
  await expect(page.locator(".narrative-wait")).toContainText("Внешний ретранслятор");

  await page.clock.setFixedTime(start + 62 * 60_000);
  await expect(page.locator(".narrative-title")).toHaveText("Испытание на право контакта");
  await choice(page, "open-contact").click();

  await expect(page.locator(".ai-identity")).toContainText("КАНАЛ ОТКРЫТ");
  await expect(page.locator(".narrative-wait")).toContainText("Сэндбокс продолжается");
  // Контакт не заканчивает игру: смена идёт, колония на пятом соле.
  await expect(page.locator("[data-time]")).toHaveText("5 / 1");
  await page.clock.setFixedTime(start + 62 * 60_000 + 2_000);
  await expect(page.locator("[data-shift-eta]")).toHaveText("02:58");
});

test.describe("landscape", () => {
  test("доки видны сразу и не перекрывают нижнюю панель", async ({ page }) => {
    await stubFonts(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto("/");

    await expect(page.locator("#colony-dock")).toBeVisible();
    await expect(page.locator("#action-dock")).toBeVisible();
    await expect(page.locator(".drawer-controls")).toBeHidden();
    await expect(page.locator(".drawer-close").first()).toBeHidden();
    await page.screenshot({ path: `${SHOTS}/landscape-1280x720.png` });

    // Телефон в горизонтальной ориентации.
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator("#colony-dock")).toBeVisible();
    await expect(page.locator("#action-dock")).toBeVisible();
    await expect(tab(page, "base")).toBeVisible();
    const boxes = await page.evaluate(() => {
      const rect = (selector: string) => {
        const box = document.querySelector(selector)!.getBoundingClientRect();
        return { top: box.top, bottom: box.bottom, left: box.left, right: box.right };
      };
      return {
        left: rect("#colony-dock"),
        right: rect("#action-dock"),
        bottom: rect(".hud-bottom"),
        viewport: { width: window.innerWidth, height: window.innerHeight },
      };
    });
    expect(boxes.left.bottom).toBeLessThanOrEqual(boxes.bottom.top + 1);
    expect(boxes.right.bottom).toBeLessThanOrEqual(boxes.bottom.top + 1);
    expect(boxes.left.right).toBeLessThan(boxes.right.left);
    expect(boxes.right.right).toBeLessThanOrEqual(boxes.viewport.width + 1);
    await page.screenshot({ path: `${SHOTS}/landscape-844x390.png` });
  });
});

test.describe("portrait", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });

  test("панели сворачиваются в выдвижные доки", async ({ page }) => {
    await stubFonts(page);
    await page.goto("/");

    const left = page.locator("#colony-dock");
    const right = page.locator("#action-dock");
    const backdrop = page.locator(".drawer-backdrop");
    const leftToggle = page.locator('[data-drawer="left"]');
    const rightToggle = page.locator('[data-drawer="right"]');

    await expect(page.locator(".drawer-controls")).toBeVisible();
    await expect(left).toBeHidden();
    await expect(right).toBeHidden();
    await expect(tab(page, "base")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    ).toBe(true);
    await page.screenshot({ path: `${SHOTS}/portrait-390x844.png` });

    await leftToggle.tap();
    await expect(left).toBeVisible();
    await expect(backdrop).toBeVisible();
    await expect(leftToggle).toHaveAttribute("aria-expanded", "true");
    await waitForDrawer(page, "#colony-dock");
    const leftBox = await left.boundingBox();
    expect(leftBox!.x).toBeGreaterThanOrEqual(0);
    expect(leftBox!.x + leftBox!.width).toBeLessThanOrEqual(390);
    await page.screenshot({ path: `${SHOTS}/portrait-colony-drawer.png` });

    // Тап по фону закрывает панель.
    await backdrop.tap({ position: { x: 6, y: 6 } });
    await expect(left).toBeHidden();
    await expect(backdrop).toBeHidden();
    await expect(leftToggle).toHaveAttribute("aria-expanded", "false");

    // Диалог с ИИ доступен и в портрете.
    await tab(page, "system").tap();
    await rightToggle.tap();
    await expect(right).toBeVisible();
    await page.locator("[data-ai-name-input]").fill("Нора");
    await page.locator('[data-action="name-ai"]').tap();
    await expect(page.locator(".ai-identity b")).toHaveText("Нора");
    await choice(page, "listen").tap();
    await expect(page.locator(".narrative-title")).toHaveText("Что делать со знанием");
    await page.screenshot({ path: `${SHOTS}/portrait-system-drawer.png` });

    // Кнопка закрытия возвращает фокус на переключатель.
    await right.locator(".drawer-close").tap();
    await expect(right).toBeHidden();
    await expect(rightToggle).toBeFocused();
  });
});
