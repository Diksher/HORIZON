import { expect, type Page } from "@playwright/test";
import type { GameState } from "../../src/state/store";
import { JOURNAL_KEY } from "../../src/state/save";

export type SavedState = GameState & { futureField?: unknown };

export const SHOTS = "qa";
const BLANK_PATH = "/__blank";

/** Шрифты не влияют на логику: отдаём пустой CSS, чтобы тесты были офлайн-герметичны. */
export async function stubFonts(page: Page): Promise<void> {
  await page.route("https://fonts.googleapis.com/**", (route) =>
    route.fulfill({ contentType: "text/css", body: "" })
  );
  await page.route("https://fonts.gstatic.com/**", (route) =>
    route.fulfill({ status: 204, body: "" })
  );
}

export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  return errors;
}

export const facility = (page: Page, id: string) =>
  page.locator(`.facility-card[data-facility="${id}"]`);
export const orderCard = (page: Page, kind: string) =>
  page.locator(`.order-card[data-kind="${kind}"]`);
export const tab = (page: Page, mode: string) => page.locator(`.tab[data-mode="${mode}"]`);
export const choice = (page: Page, id: string) =>
  page.locator(`.narrative-choice[data-choice="${id}"]`);

/** Пустая страница того же origin: игра на ней не запущена и не перезапишет сейв. */
export async function openBlank(page: Page): Promise<void> {
  await page.route(`**${BLANK_PATH}`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>blank</title>",
    })
  );
  await page.goto(BLANK_PATH);
}

export async function closeBlank(page: Page): Promise<void> {
  await page.unroute(`**${BLANK_PATH}`);
}

export async function readSave(page: Page, key = "game"): Promise<SavedState | null> {
  return page.evaluate<SavedState | null, string>(
    (recordKey) =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("horizon", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("state");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const get = db.transaction("state", "readonly").objectStore("state").get(recordKey);
          get.onsuccess = () => {
            db.close();
            resolve((get.result as SavedState | undefined) ?? null);
          };
          get.onerror = () => {
            db.close();
            reject(get.error);
          };
        };
      }),
    key
  );
}

export async function writeSave(page: Page, value: SavedState, key = "game"): Promise<void> {
  await page.evaluate<void, { recordKey: string; value: SavedState }>(
    ({ recordKey, value: record }) =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("horizon", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("state");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("state", "readwrite");
          tx.objectStore("state").put(record, recordKey);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            reject(tx.error);
          };
        };
      }),
    { recordKey: key, value }
  );
}

/**
 * Ждёт, пока выдвижной док доедет до конечного положения (10px от краёв).
 * Проверять координаты в середине анимации нельзя: при медленных кадрах
 * панель ещё сдвинута за экран.
 */
export async function waitForDrawer(page: Page, selector: string): Promise<void> {
  const viewport = page.viewportSize();
  if (!viewport) throw new Error("Размер экрана не задан");
  await expect
    .poll(
      async () => {
        const box = await page.locator(selector).boundingBox();
        if (!box) return false;
        return (
          Math.abs(box.x - 10) < 1 &&
          Math.abs(box.x + box.width - (viewport.width - 10)) < 1
        );
      },
      { timeout: 10_000 }
    )
    .toBe(true);
}

/** Журнал закрытия вкладки, который игра пишет синхронно в localStorage. */
export async function readJournal(page: Page): Promise<SavedState | null> {
  return page.evaluate<SavedState | null, string>((key) => {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as SavedState) : null;
  }, JOURNAL_KEY);
}

export async function removeJournal(page: Page): Promise<void> {
  await page.evaluate((key) => localStorage.removeItem(key), JOURNAL_KEY);
}

/** Долгое нажатие: кнопка удерживается дольше тика перерисовки. */
export async function longPress(page: Page, selector: string): Promise<void> {
  const target = page.locator(selector);
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error(`Элемент не на экране: ${selector}`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1600);
  await page.mouse.up();
}

export interface LayoutReport {
  problems: string[];
  minFontSize: number;
  minFontSelector: string;
}

const DEFAULT_PAIRS: [string, string][] = [
  [".brand", ".resources"],
  [".brand", ".ai-corner"],
  [".resources", ".ai-corner"],
  [".hud-top", "#colony-dock"],
  [".hud-top", "#action-dock"],
  ["#colony-dock", "#action-dock"],
  ["#colony-dock", ".hud-bottom"],
  ["#action-dock", ".hud-bottom"],
  [".tabs", ".shift-clock"],
  [".drawer-controls", ".tabs"],
  [".drawer-controls", ".shift-clock"],
];

const TEXT_SELECTORS = [
  ".brand-title",
  ".brand-sub",
  ".res-k",
  ".res-v",
  ".res-flow",
  ".tab",
  ".drawer-toggle",
  ".clock-line",
  ".alerts",
  ".stat span",
  ".stat b",
  ".panel-h",
  ".facility-card-name",
  ".facility-card-meta",
  ".order-title",
  ".order-meta",
  ".space-card-title",
  ".space-card-meta",
  ".fleet-name b",
  ".fleet-meta",
  ".narrative-title",
  ".narrative-choice-label",
  ".ai-identity b",
];

/**
 * Программная проверка вёрстки: элементы на экране, не перекрываются,
 * текст не обрезан. Заменяет визуальный осмотр скриншотов.
 */
export async function auditLayout(
  page: Page,
  options: { visible?: string[]; hidden?: string[]; pairs?: [string, string][] } = {}
): Promise<LayoutReport> {
  return page.evaluate(
    ({ visible, hidden, pairs, textSelectors }) => {
      const problems: string[] = [];
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;

      const isShown = (element: Element) => {
        const style = getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden") return false;
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      };
      const rectOf = (selector: string) => {
        const element = document.querySelector(selector);
        if (!element || !isShown(element)) return null;
        const rect = element.getBoundingClientRect();
        return {
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
        };
      };
      const describe = (rect: { left: number; top: number; right: number; bottom: number }) =>
        `(${Math.round(rect.left)},${Math.round(rect.top)} → ${Math.round(rect.right)},${Math.round(rect.bottom)})`;
      const overlaps = (
        a: { left: number; top: number; right: number; bottom: number },
        b: { left: number; top: number; right: number; bottom: number }
      ) =>
        a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;

      for (const selector of visible ?? []) {
        const rect = rectOf(selector);
        if (!rect) {
          problems.push(`${selector}: не виден`);
          continue;
        }
        if (
          rect.left < -1 ||
          rect.top < -1 ||
          rect.right > viewportWidth + 1 ||
          rect.bottom > viewportHeight + 1
        ) {
          problems.push(`${selector}: выходит за экран ${describe(rect)}`);
        }
      }
      for (const selector of hidden ?? []) {
        if (rectOf(selector)) problems.push(`${selector}: должен быть скрыт`);
      }
      for (const [first, second] of pairs) {
        const a = rectOf(first);
        const b = rectOf(second);
        if (a && b && overlaps(a, b)) {
          problems.push(`${first} ${describe(a)} перекрывает ${second} ${describe(b)}`);
        }
      }

      // Текст не должен вылезать за свой блок.
      for (const selector of textSelectors) {
        for (const element of document.querySelectorAll(selector)) {
          if (!isShown(element)) continue;
          const range = document.createRange();
          range.selectNodeContents(element);
          const text = range.getBoundingClientRect();
          if (text.width === 0) continue;
          let block: Element | null = element;
          while (block && getComputedStyle(block).display === "inline") {
            block = block.parentElement;
          }
          if (!block) continue;
          const box = block.getBoundingClientRect();
          const style = getComputedStyle(block);
          const innerLeft =
            box.left + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth);
          const innerRight =
            box.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
          if (text.left < innerLeft - 1 || text.right > innerRight + 1) {
            problems.push(
              `${selector}: текст шире блока (${Math.round(text.width)}px в ${Math.round(innerRight - innerLeft)}px)`
            );
          }
        }
      }
      // В строках статистики подпись и значение не наезжают друг на друга.
      for (const row of document.querySelectorAll(".stat")) {
        if (!isShown(row)) continue;
        const first = row.firstElementChild?.getBoundingClientRect();
        const last = row.lastElementChild?.getBoundingClientRect();
        if (first && last && first.right > last.left + 1) {
          problems.push(`.stat: подпись и значение пересекаются (${row.textContent?.trim()})`);
        }
      }

      if (document.documentElement.scrollWidth > viewportWidth + 1) {
        problems.push(
          `горизонтальная прокрутка: ${document.documentElement.scrollWidth} > ${viewportWidth}`
        );
      }

      let minFontSize = Infinity;
      let minFontSelector = "";
      const walker = document.createTreeWalker(document.getElementById("hud")!, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode as Text;
        if (!node.textContent?.trim()) continue;
        const element = node.parentElement;
        if (!element || !isShown(element)) continue;
        const size = parseFloat(getComputedStyle(element).fontSize);
        if (size < minFontSize) {
          minFontSize = size;
          minFontSelector = `${element.tagName.toLowerCase()}.${element.className}`;
        }
      }

      return { problems, minFontSize, minFontSelector };
    },
    {
      visible: options.visible ?? [],
      hidden: options.hidden ?? [],
      pairs: options.pairs ?? DEFAULT_PAIRS,
      textSelectors: TEXT_SELECTORS,
    }
  );
}

/** Дожидается загрузки веб-шрифтов: без них размеры текста другие. */
export async function waitForFonts(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const faces = [
      '500 12px "Orbitron"',
      '700 12px "Orbitron"',
      '400 12px "Rajdhani"',
      '500 12px "Rajdhani"',
      '600 12px "Rajdhani"',
      '400 12px "Inter"',
      '500 12px "Inter"',
    ];
    await Promise.race([
      Promise.all(faces.map((face) => document.fonts.load(face))).then(() => document.fonts.ready),
      new Promise((resolve) => setTimeout(resolve, 8000)),
    ]);
  });
}
