// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { createInitialState, type GameState } from "../../src/state/store";
import { startOrder, tick } from "../../src/state/simulation";
import { mountHud, type HudActions } from "../../src/ui/hud";

function setup(state: GameState = createInitialState()) {
  document.body.innerHTML = '<div id="hud"></div>';
  const root = document.getElementById("hud")!;
  const calls: string[] = [];
  const actions: HudActions = {
    onMode: (mode) => calls.push(`mode:${mode}`),
    onSelectFacility: (id) => calls.push(`select:${id}`),
    onStartOrder: (kind, facilityId, repeat) =>
      calls.push(`order:${kind}:${facilityId}:${repeat}`),
    onCancelOrder: (id) => calls.push(`cancel:${id}`),
    onBuildShip: (shipClass) => calls.push(`build:${shipClass}`),
    onLaunchMission: (targetId) => calls.push(`launch:${targetId}`),
    onCancelMission: (id) => calls.push(`cancelMission:${id}`),
    onCancelBuild: (id) => calls.push(`cancelBuild:${id}`),
    onRepairShip: (id) => calls.push(`repair:${id}`),
    onUpgradeShip: (id) => calls.push(`upgrade:${id}`),
    onNameAi: (name) => calls.push(`name:${name}`),
    onNarrativeChoice: (choiceId) => calls.push(`choice:${choiceId}`),
  };
  const hud = mountHud(root, state, actions);
  return { root, state, hud, calls };
}

function click(root: HTMLElement, selector: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`Не найден элемент: ${selector}`);
  element.click();
  return element;
}

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("панель колонии", () => {
  it("показывает ресурсы, время и экипаж", () => {
    const { root } = setup();
    expect(root.querySelector('[data-res="regolith"]')!.textContent).toBe("120");
    expect(root.querySelector('[data-res="energy"]')!.textContent).toBe("100");
    expect(root.querySelector("[data-time]")!.textContent).toBe("1 / 1");
    expect(root.querySelector("[data-crew]")!.textContent).toBe("6 / 6");
    expect(root.querySelector("[data-power]")!.textContent).toBe("10 / смена");
    expect(root.querySelector("[data-alert]")!.textContent).toContain("АВТОНОМНО");
    expect(root.querySelector("[data-active]")!.textContent).toContain("Нет активных работ");
  });

  it("вкладки переключают панели", () => {
    const { root, state, hud, calls } = setup();
    click(root, '[data-mode="shipyard"]');
    expect(calls).toEqual(["mode:shipyard"]);

    state.mode = "shipyard";
    hud.update(state);
    expect(root.querySelector<HTMLElement>("[data-base-panel]")!.hidden).toBe(true);
    expect(root.querySelector("[data-space-panel]")!.textContent).toContain("ОРБИТАЛЬНАЯ ВЕРФЬ");
    expect(root.querySelector('[data-mode="shipyard"]')!.classList.contains("active")).toBe(true);

    state.mode = "base";
    hud.update(state);
    expect(root.querySelector<HTMLElement>("[data-base-panel]")!.hidden).toBe(false);
    expect(root.querySelector("[data-space-panel]")!.childNodes).toHaveLength(0);
  });

  it("назначение работы передаёт вид, модуль и признак цикла", () => {
    const { root, state, hud, calls } = setup();
    click(root, '[data-facility="extractor"]');
    expect(calls).toEqual(["select:extractor"]);

    state.selectedFacilityId = "extractor";
    hud.update(state);
    click(root, '[data-action="order"][data-kind="extractRegolith"]');
    expect(calls.at(-1)).toBe("order:extractRegolith:extractor:true");

    const repeat = root.querySelector<HTMLInputElement>("[data-repeat]")!;
    repeat.checked = false;
    repeat.dispatchEvent(new Event("change", { bubbles: true }));
    click(root, '[data-action="order"][data-kind="extractIce"]');
    expect(calls.at(-1)).toBe("order:extractIce:extractor:false");
  });

  it("отменяет работу из списка активных", () => {
    const { root, state, hud, calls } = setup();
    startOrder(state, "extractRegolith", "extractor");
    hud.update(state);

    click(root, ".work-cancel");
    expect(calls).toEqual([`cancel:${state.orders[0].id}`]);
  });

  it("блокирует недоступную работу и объясняет причину", () => {
    const { root, state, hud } = setup();
    state.selectedFacilityId = "extractor";
    state.resources.energy = 0;
    hud.update(state);

    const card = root.querySelector<HTMLButtonElement>(
      '[data-action="order"][data-kind="extractRegolith"]'
    )!;
    expect(card.disabled).toBe(true);
    expect(card.textContent).toContain("Не хватает ресурса: энергия");
    expect(root.querySelector("[data-alert]")!.classList.contains("danger")).toBe(true);
  });

  it("отмечает простой, но не для осмотра", () => {
    const { root, state, hud } = setup();
    startOrder(state, "extractRegolith", "extractor");
    startOrder(state, "inspect", "command");
    state.resources.energy = 0;
    state.facilities.find((facility) => facility.id === "extractor")!.status = "offline";
    hud.update(state);

    const items = root.querySelectorAll(".work-item");
    expect(items).toHaveLength(2);
    expect(items[0].classList.contains("stalled")).toBe(true);
    expect(items[0].textContent).toContain("ПРОСТОЙ");
    expect(items[1].classList.contains("stalled")).toBe(false);
  });

  it("верфь и карта передают команды", () => {
    const { root, state, hud, calls } = setup();
    state.mode = "shipyard";
    hud.update(state);
    click(root, '[data-action="build-ship"][data-ship-class="survey"]');
    expect(calls.at(-1)).toBe("build:survey");

    state.mode = "map";
    hud.update(state);
    click(root, '[data-action="launch-mission"][data-target="lunar-orbit"]');
    expect(calls.at(-1)).toBe("launch:lunar-orbit");
    expect(root.querySelector('[data-target="deep-relay"]')!.textContent).toContain("ЗАБЛОКИРОВАНО");
  });
});

describe("перерисовка каждую секунду", () => {
  it("сохраняет кнопки при обновлении таймеров", () => {
    const { root, state, hud } = setup();
    state.selectedFacilityId = "habitat";
    startOrder(state, "extractRegolith", "extractor");
    hud.update(state);

    const cancel = root.querySelector(".work-cancel")!;
    const maintainCard = root.querySelector('[data-action="order"][data-kind="maintain"]')!;
    const facilityCard = root.querySelector('[data-facility="extractor"]')!;
    const bar = root.querySelector<HTMLElement>(".work-bar span")!;
    const before = root.querySelector(".work-line.sub")!.textContent;

    for (let i = 0; i < 5; i += 1) {
      tick(state, 1000);
      hud.update(state);
    }

    expect(root.querySelector(".work-cancel")).toBe(cancel);
    expect(root.querySelector('[data-action="order"][data-kind="maintain"]')).toBe(maintainCard);
    expect(root.querySelector('[data-facility="extractor"]')).toBe(facilityCard);
    expect(root.querySelector(".work-line.sub")!.textContent).not.toBe(before);
    expect(root.querySelector<HTMLElement>(".work-bar span")).toBe(bar);
    expect(parseFloat(bar.style.width)).toBeGreaterThan(0);
  });

  it("переносит оставшуюся работу при удалении первой", () => {
    const { root, state, hud } = setup();
    startOrder(state, "extractRegolith", "extractor");
    startOrder(state, "inspect", "command");
    hud.update(state);

    const buttons = root.querySelectorAll(".work-cancel");
    const second = buttons[1];
    state.orders.splice(0, 1);
    hud.update(state);

    const after = root.querySelectorAll(".work-cancel");
    expect(after).toHaveLength(1);
    expect(after[0]).toBe(second);
  });

  it("не сбрасывает фокус и выделение в поле имени", () => {
    const { root, state, hud } = setup();
    state.mode = "system";
    hud.update(state);

    const input = root.querySelector<HTMLInputElement>("[data-ai-name-input]")!;
    input.focus();
    input.value = "Нора";
    input.setSelectionRange(1, 3);
    input.dispatchEvent(new Event("input", { bubbles: true }));

    for (let i = 0; i < 3; i += 1) {
      tick(state, 1000);
      hud.update(state);
    }

    const current = root.querySelector<HTMLInputElement>("[data-ai-name-input]")!;
    expect(current).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(current.value).toBe("Нора");
    expect(current.selectionStart).toBe(1);
    expect(current.selectionEnd).toBe(3);
  });
});

describe("мобильные панели", () => {
  it("открываются кнопкой и закрываются фоном", () => {
    const { root } = setup();
    const leftToggle = root.querySelector<HTMLButtonElement>('[data-drawer="left"]')!;
    const rightToggle = root.querySelector<HTMLButtonElement>('[data-drawer="right"]')!;
    const leftDock = root.querySelector("#colony-dock")!;
    const rightDock = root.querySelector("#action-dock")!;
    const backdrop = root.querySelector<HTMLButtonElement>(".drawer-backdrop")!;

    expect(leftDock.classList.contains("drawer-open")).toBe(false);
    expect(leftToggle.getAttribute("aria-expanded")).toBe("false");

    leftToggle.click();
    expect(leftDock.classList.contains("drawer-open")).toBe(true);
    expect(backdrop.classList.contains("visible")).toBe(true);
    expect(leftToggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(leftDock.querySelector(".drawer-close"));

    rightToggle.click();
    expect(leftDock.classList.contains("drawer-open")).toBe(false);
    expect(rightDock.classList.contains("drawer-open")).toBe(true);
    expect(leftToggle.getAttribute("aria-expanded")).toBe("false");
    expect(rightToggle.getAttribute("aria-expanded")).toBe("true");

    backdrop.click();
    expect(rightDock.classList.contains("drawer-open")).toBe(false);
    expect(backdrop.classList.contains("visible")).toBe(false);
    expect(document.activeElement).toBe(rightToggle);
  });

  it("закрываются по Escape и кнопке закрытия", () => {
    const { root } = setup();
    const toggle = root.querySelector<HTMLButtonElement>('[data-drawer="left"]')!;
    const dock = root.querySelector("#colony-dock")!;

    toggle.click();
    dock.querySelector<HTMLButtonElement>(".drawer-close")!.click();
    expect(dock.classList.contains("drawer-open")).toBe(false);
    expect(document.activeElement).toBe(toggle);

    toggle.click();
    root.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(dock.classList.contains("drawer-open")).toBe(false);

    // Повторное нажатие той же кнопки закрывает панель.
    toggle.click();
    toggle.click();
    expect(dock.classList.contains("drawer-open")).toBe(false);
  });
});

describe("панель Системы", () => {
  it("сохраняет черновик имени и отправляет его", () => {
    const { root, state, hud, calls } = setup();
    state.mode = "system";
    hud.update(state);

    const input = root.querySelector<HTMLInputElement>("[data-ai-name-input]")!;
    input.value = "  Нора  ";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    hud.update(state);
    expect(root.querySelector<HTMLInputElement>("[data-ai-name-input]")!.value).toBe("  Нора  ");

    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(calls).toEqual(["name:  Нора  "]);

    state.aiName = "Нора";
    hud.update(state);
    expect(root.querySelector('[data-action="name-ai"]')!.textContent).toBe("СОХРАНИТЬ");
    expect(root.querySelector("[data-ai]")!.textContent).toBe("Нора");
    expect(root.querySelector(".ai-identity b")!.textContent).toBe("Нора");
  });

  it("показывает событие и передаёт выбор, не раскрывая оценки", () => {
    const { root, state, hud, calls } = setup();
    state.mode = "system";
    hud.update(state);

    const panel = root.querySelector(".system-panel")!;
    expect(panel.textContent).toContain("Сигнал без адресата");
    expect(panel.textContent).toContain("Оценки готовности скрыты");
    expect(panel.textContent).not.toMatch(/cooperation|responsibility|wisdom|humanity/i);

    click(root, '[data-choice="listen"]');
    expect(calls).toEqual(["choice:listen"]);

    state.resolvedEvents.push("first-signal");
    hud.update(state);
    expect(root.querySelector(".narrative-title")!.textContent).toBe("Что делать со знанием");
  });

  it("экранирует имя канала и сообщения", () => {
    const { root, state, hud } = setup();
    const attack = '<img src=x onerror="alert(1)">';
    state.mode = "system";
    state.aiName = attack;
    state.aiMessages.push({
      id: "ai-x",
      sol: 1,
      shift: 1,
      speaker: "ai",
      text: "<script>alert(2)</script>",
      tone: "info",
    });
    hud.update(state);

    expect(root.querySelector("img")).toBeNull();
    expect(root.querySelector("script")).toBeNull();
    expect(root.querySelector(".ai-identity b")!.textContent).toBe(attack);
    const messages = root.querySelectorAll(".ai-message-text");
    expect(messages).toHaveLength(2);
    expect(messages[1].textContent).toBe("<script>alert(2)</script>");
  });

  it("показывает подсказку, когда следующий сигнал ещё недоступен", () => {
    const { root, state, hud } = setup();
    state.mode = "system";
    state.resolvedEvents.push("first-signal", "signal-analysis");
    hud.update(state);
    expect(root.querySelector(".narrative-wait")!.textContent).toContain("миссию");
    expect(root.querySelector(".narrative-choice")).toBeNull();
  });
});
