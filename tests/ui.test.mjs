// Повторяемые DOM-тесты интерфейса: drawers (portrait), режимы, диалог ИИ.
// Запуск: npm test (jsdom — devDependency).
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body><div id=\"hud\"></div></body></html>", {
  url: "http://localhost/",
});
const { window } = dom;
for (const key of ["window", "document", "Element", "HTMLElement", "HTMLInputElement", "HTMLButtonElement", "MouseEvent", "KeyboardEvent", "Event", "Node"]) {
  globalThis[key] = key === "window" ? window : key === "document" ? window.document : window[key];
}

const { createInitialState, SHIFT_DURATION_MS } = await import("./.build/state/store.js");
const { mountHud } = await import("./.build/ui/hud.js");
const { startOrder } = await import("./.build/state/simulation.js");

function makeActions(calls) {
  return {
    onMode: (mode) => calls.push(["mode", mode]),
    onSelectFacility: () => {},
    onStartOrder: (kind, facilityId, repeat) => calls.push(["order", kind, facilityId, repeat]),
    onCancelOrder: () => {},
    onBuildShip: () => {},
    onLaunchMission: (targetId) => calls.push(["launch-mission", targetId]),
    onCancelMission: () => {},
    onCancelBuild: () => {},
    onRepairShip: () => {},
    onUpgradeShip: () => {},
    onNameAi: (name) => calls.push(["name", name]),
    onNarrativeChoice: (choice) => calls.push(["choice", choice]),
  };
}

function click(el) {
  el.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
}

let root, state, calls, hud;

beforeEach(() => {
  root = document.getElementById("hud");
  root.innerHTML = "";
  state = createInitialState();
  calls = [];
  hud = mountHud(root, state, makeActions(calls));
});

describe("HUD: базовая отрисовка", () => {
  it("показывает ресурсы, время и вкладки режимов", () => {
    assert.equal(root.querySelector('[data-res="regolith"]').textContent, "120");
    assert.equal(root.querySelector("[data-time]").textContent, "1 / 1");
    const tabs = [...root.querySelectorAll("[data-action='mode']")].map((t) => t.dataset.mode);
    assert.deepEqual(tabs, ["base", "shipyard", "map", "system"]);
    assert.ok(root.querySelector(".tab.active"), "активная вкладка подсвечена");
  });

  it("клик по вкладке переключает режим через action", () => {
    click(root.querySelector('[data-action="mode"][data-mode="system"]'));
    assert.deepEqual(calls.at(-1), ["mode", "system"]);
  });

  it("назначение работы вызывает action с выбранным модулем", () => {
    // Выбираем добывающий комплекс и назначаем добычу реголита.
    click(root.querySelector('[data-action="select"][data-facility="extractor"]'));
    state.selectedFacilityId = "extractor";
    hud.update(state);
    const orderBtn = root.querySelector('[data-action="order"][data-kind="extractRegolith"]');
    assert.ok(orderBtn, "кнопка работы существует");
    assert.equal(orderBtn.disabled, false, "работа доступна");
    click(orderBtn);
    assert.deepEqual(calls.at(-1), ["order", "extractRegolith", "extractor", true]);
  });

  it("активная работа видна в панели «РАБОТЫ В ХОДЕ» с прогрессом", () => {
    startOrder(state, "extractRegolith", "extractor", { repeat: true });
    hud.update(state);
    const item = root.querySelector(".work-item");
    assert.ok(item, "работа в списке");
    assert.match(item.textContent, /Добыча реголита/);
    assert.match(item.textContent, /%/);
  });
});

describe("HUD: portrait drawers", () => {
  it("открытие и закрытие левой панели через toggle и фон", () => {
    const toggle = root.querySelector('[data-action="drawer"][data-drawer="left"]');
    const dock = root.querySelector("#colony-dock");
    const backdrop = root.querySelector(".drawer-backdrop");
    assert.ok(toggle && dock && backdrop);
    assert.equal(toggle.getAttribute("aria-expanded"), "false");
    click(toggle);
    assert.ok(dock.classList.contains("drawer-open"));
    assert.ok(backdrop.classList.contains("visible"));
    assert.equal(toggle.getAttribute("aria-expanded"), "true");
    click(backdrop);
    assert.ok(!dock.classList.contains("drawer-open"));
    assert.ok(!backdrop.classList.contains("visible"));
    assert.equal(toggle.getAttribute("aria-expanded"), "false");
  });

  it("правая панель открывается отдельно, Escape закрывает", () => {
    const toggle = root.querySelector('[data-action="drawer"][data-drawer="right"]');
    const dock = root.querySelector("#action-dock");
    click(toggle);
    assert.ok(dock.classList.contains("drawer-open"));
    root.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert.ok(!dock.classList.contains("drawer-open"));
  });

  it("CSS: drawers только в portrait, в landscape доки видимы", () => {
    const css = readFileSync(new URL("../src/ui/styles.css", import.meta.url), "utf8");
    assert.match(css, /@media \(orientation: portrait\)/);
    assert.match(css, /\.drawer-controls,\s*\.drawer-close,\s*\.drawer-backdrop \{\s*display: none/);
    assert.match(css, /\.hud-left\.drawer-open/);
  });
});

describe("HUD: диалог с ИИ (режим «Система»)", () => {
  it("поле имени, черновик не теряется при обновлении, сохранение работает", () => {
    state.mode = "system";
    hud.update(state);
    const input = root.querySelector("[data-ai-name-input]");
    assert.ok(input, "поле имени ИИ есть");
    input.value = "Нора";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    hud.update(state); // тик не должен сбрасывать ввод
    assert.equal(root.querySelector("[data-ai-name-input]").value, "Нора");
    click(root.querySelector('[data-action="name-ai"]'));
    assert.deepEqual(calls.at(-1), ["name", "Нора"]);
  });

  it("нарративные кнопки вызывают action и не раскрывают шкалы", () => {
    state.mode = "system";
    hud.update(state);
    const choice = root.querySelector('[data-action="ai-choice"]');
    assert.ok(choice, "кнопка решения есть");
    assert.doesNotMatch(root.textContent, /cooperation|responsibility|wisdom|humanity/i);
    click(choice);
    assert.deepEqual(calls.at(-1), ["choice", "listen"]);
  });

  it("транскрипт показывает сообщения ИИ", () => {
    state.mode = "system";
    hud.update(state);
    assert.match(root.querySelector(".ai-transcript").textContent, /Сигнал принят/);
  });

  it("Enter в поле имени подтверждает имя", () => {
    state.mode = "system";
    hud.update(state);
    const input = root.querySelector("[data-ai-name-input]");
    input.value = "Астра";
    input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    assert.deepEqual(calls.at(-1), ["name", "Астра"]);
  });
});

describe("HUD: верфь и карта", () => {
  it("режим верфи показывает классы кораблей и флот", () => {
    state.mode = "shipyard";
    hud.update(state);
    assert.match(root.textContent, /ОРБИТАЛЬНАЯ ВЕРФЬ/);
    assert.match(root.textContent, /Разведчик/);
    assert.match(root.textContent, /Горизонт-1/);
  });

  it("режим карты показывает семь целей", () => {
    state.mode = "map";
    hud.update(state);
    assert.match(root.textContent, /КОСМИЧЕСКАЯ КАРТА/);
    for (const name of ["Лунная орбита", "Лагранжа", "Астероид", "Дальний ретранслятор", "Койпера", "Титан", "Внешний ретранслятор"]) {
      assert.ok(root.textContent.includes(name), `цель: ${name}`);
    }
  });

  it("запуск миссии вызывает action", () => {
    state.mode = "map";
    state.resources.energy = 200;
    hud.update(state);
    const btn = root.querySelector('[data-action="launch-mission"][data-target="lunar-orbit"]');
    assert.ok(btn);
    assert.equal(btn.disabled, false);
    click(btn);
    assert.deepEqual(calls.at(-1), ["launch-mission", "lunar-orbit"]);
  });
});
