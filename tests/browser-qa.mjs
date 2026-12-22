// Реальный браузерный QA (Playwright + Chromium). Не входит в `npm test`.
// Запуск: npm run dev (отдельным терминалом), затем:
//   npm i -D playwright-core && npx playwright-core install chromium
//   node tests/browser-qa.mjs

import { chromium } from "playwright-core";

const URL = "http://127.0.0.1:5173/";
const errors = [];
const ok = (name, cond) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) errors.push(name);
};

const browser = await chromium.launch({ args: ["--no-sandbox"] });

// ---------- LANDSCAPE ----------
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
const consoleErrors = [];
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
page.on("pageerror", (e) => consoleErrors.push(String(e)));

await page.goto(URL, { waitUntil: "networkidle" });
await page.waitForSelector(".hud-top", { timeout: 15000 });
await page.waitForTimeout(1500);

ok("title HORIZON", (await page.title()).includes("HORIZON"));
ok("canvas 3D есть", await page.locator("#renderCanvas").count() === 1);
ok("ресурсы видны", (await page.locator('[data-res="regolith"]').textContent()) === "120");
ok("вкладки режимов", (await page.locator("[data-action='mode']").count()) === 4);
await page.screenshot({ path: "/tmp/pw/landscape.png" });

// Назначаем добычу реголита (цикл) + выработку энергии.
await page.click('[data-action="select"][data-facility="extractor"]');
await page.click('[data-action="order"][data-kind="extractRegolith"]');
await page.waitForTimeout(300);
ok("работа назначена", (await page.locator(".work-item").count()) >= 1);
await page.click('[data-action="select"][data-facility="solar"]');
await page.click('[data-action="order"][data-kind="generatePower"]');
await page.waitForTimeout(300);
ok("две активные работы", (await page.locator(".work-item").count()) === 2);

// Режим «Система»: называем ИИ и отвечаем на сигнал.
await page.click('[data-action="mode"][data-mode="system"]');
await page.waitForSelector("[data-ai-name-input]");
await page.fill("[data-ai-name-input]", "Нора");
await page.click('[data-action="name-ai"]');
await page.waitForTimeout(300);
ok("имя ИИ в шапке", (await page.locator("[data-ai]").textContent()) === "Нора");
const transcriptBefore = await page.locator(".ai-transcript").textContent();
await page.click('[data-action="ai-choice"][data-choice="listen"]');
await page.waitForTimeout(300);
const transcriptAfter = await page.locator(".ai-transcript").textContent();
ok("диалог вырос после решения", transcriptAfter.length > transcriptBefore.length);
ok("шкалы readiness не раскрыты", !/cooperation|responsibility|wisdom|humanity/i.test(transcriptAfter));
await page.screenshot({ path: "/tmp/pw/system.png" });

// Режим «Карта»: запускаем миссию на лунную орбиту.
await page.click('[data-action="mode"][data-mode="map"]');
await page.waitForSelector('[data-action="launch-mission"][data-target="lunar-orbit"]');
const launchBtn = page.locator('[data-action="launch-mission"][data-target="lunar-orbit"]');
ok("кнопка миссии активна", await launchBtn.isEnabled());
await launchBtn.click();
await page.waitForTimeout(300);
ok("миссия в ходу", (await page.locator(".space-order").count()) >= 1);
await page.screenshot({ path: "/tmp/pw/map.png" });

// ---------- ОФЛАЙН: закрыли на час → открыли ----------
// Честный сценарий: игра закрывается (pagehide сохраняет метку),
// время проходит, игра открывается. Метку подменяем на пустой
// странице того же origin, чтобы живая игра не перезаписала сейв.
const saved = await page.evaluate(async () => {
  return await new Promise((resolve, reject) => {
    const req = indexedDB.open("horizon", 1);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("state", "readonly");
      const get = tx.objectStore("state").get("game");
      get.onsuccess = () => { db.close(); resolve(get.result); };
      get.onerror = () => reject(get.error);
    };
    req.onerror = () => reject(req.error);
  });
});
ok("сейв в IndexedDB есть", !!saved && saved.version === 6);
const regolithBefore = saved.resources.regolith;
await page.close(); // «закрыли игру»: pagehide сохраняет состояние
const blank = await context.newPage();
await blank.route("**/blank.html", (route) =>
  route.fulfill({ contentType: "text/html", body: "<html><body></body></html>" })
);
await blank.goto("http://127.0.0.1:5173/blank.html");
await blank.evaluate(async (hourAgo) => {
  return await new Promise((resolve, reject) => {
    const req = indexedDB.open("horizon", 1);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("state", "readwrite");
      const get = tx.objectStore("state").get("game");
      get.onsuccess = () => {
        const s = get.result;
        s.lastSeenAt = hourAgo;
        tx.objectStore("state").put(s, "game");
      };
      tx.oncomplete = () => { db.close(); resolve(true); };
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  });
}, Date.now() - 60 * 60 * 1000);
await blank.close();
const page2 = await context.newPage();
await page2.goto(URL, { waitUntil: "networkidle" });
await page2.waitForSelector(".hud-top");
await page2.waitForTimeout(1500);
const regolithAfter = Number(await page2.locator('[data-res="regolith"]').textContent());
ok(`офлайн-прогресс: реголит ${Math.floor(regolithBefore)} → ${regolithAfter}`, regolithAfter > Math.floor(regolithBefore));
const logText = await page2.locator("[data-log]").textContent();
ok("сводка «Пока вас не было» в журнале", logText.includes("Пока вас не было"));
await page2.screenshot({ path: "/tmp/pw/offline.png" });

// ---------- PORTRAIT ----------
const portrait = await browser.newPage({ viewport: { width: 390, height: 844 } });
await portrait.goto(URL, { waitUntil: "networkidle" });
await portrait.waitForSelector(".hud-top");
await portrait.waitForTimeout(1200);
const toggleVisible = await portrait.locator('[data-action="drawer"][data-drawer="left"]').isVisible();
ok("portrait: кнопки drawers видны", toggleVisible);
await portrait.click('[data-action="drawer"][data-drawer="left"]');
await portrait.waitForTimeout(400);
ok("portrait: левая панель открыта", await portrait.locator("#colony-dock.drawer-open").count() === 1);
await portrait.screenshot({ path: "/tmp/pw/portrait-drawer.png" });
// Фон кликабелен справа от левой панели (как тапнет игрок).
await portrait.mouse.click(384, 420);
await portrait.waitForTimeout(300);
ok("portrait: закрытие по фону", (await portrait.locator("#colony-dock.drawer-open").count()) === 0);
await portrait.screenshot({ path: "/tmp/pw/portrait.png" });

console.log("\nconsole errors:", consoleErrors.length ? consoleErrors.slice(0, 5) : "нет");
ok("нет ошибок консоли", consoleErrors.length === 0);

await browser.close();
console.log(errors.length ? `\nИТОГО: провалов ${errors.length}` : "\nИТОГО: все проверки пройдены");
process.exit(errors.length ? 1 : 0);
