import type { GameState, Mode, OrderKind, Resources, ShipClass } from "../state/store";
import { SHIFT_DURATION_MS } from "../state/store";
import {
  canStartOrder,
  formatDuration,
  getActiveOrders,
  getAvailableCrew,
  getFacility,
  getOrderRemainingMs,
  getOrderTemplatesForFacility,
  getPowerDraw,
  getShiftRemainingMs,
  getTemplate,
  RESOURCE_LABELS,
} from "../state/simulation";
import { getReadinessModifiers } from "../state/narrative";
import { renderSpaceHud } from "./spaceHud";

const MODES: { id: Mode; label: string }[] = [
  { id: "base", label: "БАЗА" },
  { id: "shipyard", label: "ВЕРФЬ" },
  { id: "map", label: "КАРТА" },
  { id: "system", label: "СИСТЕМА" },
];

export interface HudActions {
  onMode(mode: Mode): void;
  onSelectFacility(id: string): void;
  onStartOrder(kind: OrderKind, facilityId: string, repeat: boolean): void;
  onCancelOrder(orderId: string): void;
  onBuildShip(shipClass: ShipClass): void;
  onLaunchMission(targetId: string): void;
  onCancelMission(missionId: string): void;
  onCancelBuild(orderId: string): void;
  onRepairShip(shipId: string): void;
  onUpgradeShip(shipId: string): void;
  onNameAi(name: string): void;
  onNarrativeChoice(choiceId: string): void;
}

export interface HudHandle {
  update(state: GameState): void;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const replacements: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;",
    };
    return replacements[character];
  });
}

function formatCost(cost: Partial<Resources>): string {
  const entries = (Object.keys(cost) as (keyof Resources)[]).filter(
    (key) => (cost[key] ?? 0) > 0
  );
  if (entries.length === 0) return "без расхода";
  return entries.map((key) => `${cost[key]} ${RESOURCE_LABELS[key]}`).join(" · ");
}

function statusLabel(status: string): string {
  if (status === "offline") return "ОСТАНОВЛЕН";
  if (status === "attention") return "ВНИМАНИЕ";
  return "НОРМА";
}

/** Потоки ресурсов за смену от активных работ минус расход базы. */
function flowPerShift(state: GameState): Partial<Record<keyof Resources, number>> {
  const flow: Partial<Record<keyof Resources, number>> = {};
  const yieldMultiplier = getReadinessModifiers(state).yieldMultiplier;
  for (const order of getActiveOrders(state)) {
    const template = getTemplate(order.kind);
    if (template?.yield) {
      flow[template.yield.resource] =
        (flow[template.yield.resource] ?? 0) + template.yield.perShift * yieldMultiplier;
    }
  }
  flow.energy = (flow.energy ?? 0) - getPowerDraw(state);
  return flow;
}

export function mountHud(
  root: HTMLElement,
  state: GameState,
  actions: HudActions
): HudHandle {
  root.innerHTML = `
    <div class="hud-top">
      <div class="brand">
        <div class="brand-title">HORIZON</div>
        <div class="brand-sub">2081 · ЛУННАЯ ЭКСПАНСИЯ</div>
      </div>
      <div class="resources">
        <div class="res"><span class="res-k">РЕГОЛИТ</span><span class="res-v" data-res="regolith"></span><span class="res-flow" data-flow="regolith"></span></div>
        <div class="res"><span class="res-k">ЛЁД</span><span class="res-v" data-res="ice"></span><span class="res-flow" data-flow="ice"></span></div>
        <div class="res"><span class="res-k">He-3</span><span class="res-v" data-res="helium3"></span><span class="res-flow" data-flow="helium3"></span></div>
        <div class="res"><span class="res-k">ЭНЕРГИЯ</span><span class="res-v" data-res="energy"></span><span class="res-flow" data-flow="energy"></span></div>
      </div>
    </div>

    <div class="hud-left" id="colony-dock">
      <button type="button" class="drawer-close" data-action="close-drawer" aria-label="Закрыть панель колонии">×</button>
      <div class="panel">
        <div class="panel-h">КОЛОНИЯ</div>
        <div class="stat"><span>СОЛ / СМЕНА</span><b data-time></b></div>
        <div class="stat"><span>ДО КОНЦА СМЕНЫ</span><b data-shift-eta></b></div>
        <div class="stat"><span>СВОБОДНЫЙ ЭКИПАЖ</span><b data-crew></b></div>
        <div class="stat"><span>РАСХОД ЭНЕРГИИ</span><b data-power></b></div>
      </div>
      <div class="panel work-panel">
        <div class="panel-h">РАБОТЫ В ХОДЕ</div>
        <div class="work-list" data-active></div>
      </div>
      <div class="panel log-panel">
        <div class="panel-h">ЖУРНАЛ</div>
        <div class="log-list" data-log></div>
      </div>
    </div>

    <div class="hud-right" id="action-dock">
      <button type="button" class="drawer-close" data-action="close-drawer" aria-label="Закрыть рабочую панель">×</button>
      <div data-base-panel>
        <div class="panel">
          <div class="panel-h">МОДУЛИ БАЗЫ</div>
          <div class="facility-list" data-facilities></div>
        </div>
        <div class="panel">
          <div class="panel-h">НАЗНАЧЕНИЕ РАБОТЫ</div>
          <div data-facility></div>
          <label class="repeat-row">
            <input type="checkbox" data-repeat checked />
            <span>Цикл: повторять работу после завершения</span>
          </label>
          <div class="order-list" data-orders></div>
        </div>
      </div>
      <div data-space-panel hidden></div>
      <div class="panel report-panel">
        <div class="panel-h">СВОДКА</div>
        <div class="hint" data-report></div>
      </div>
    </div>

    <div class="ai-corner">
      <span class="ai-dot"></span>
      <span class="ai-label" data-ai>СИСТЕМА</span>
    </div>

    <div class="hud-bottom">
      <div class="drawer-controls" aria-label="Мобильные панели">
        <button type="button" class="drawer-toggle" data-action="drawer" data-drawer="left" aria-controls="colony-dock" aria-expanded="false">КОЛОНИЯ</button>
        <button type="button" class="drawer-toggle" data-action="drawer" data-drawer="right" aria-controls="action-dock" aria-expanded="false">ПАНЕЛЬ</button>
      </div>
      <div class="tabs">
        ${MODES.map(
          (mode) =>
            `<button class="tab" data-action="mode" data-mode="${mode.id}">${mode.label}</button>`
        ).join("")}
      </div>
      <div class="shift-clock">
        <div class="clock-line">
          <span class="clock-live" title="симуляция в реальном времени"></span>
          <span data-clock></span>
        </div>
        <div class="shift-bar"><span data-shift-bar></span></div>
        <div class="alerts" data-alert></div>
      </div>
    </div>
    <button type="button" class="drawer-backdrop" data-action="close-drawer" aria-label="Закрыть панель" tabindex="-1"></button>
  `;

  const basePanel = root.querySelector<HTMLElement>("[data-base-panel]");
  const spacePanel = root.querySelector<HTMLElement>("[data-space-panel]");
  const resEls = root.querySelectorAll<HTMLElement>("[data-res]");
  const flowEls = root.querySelectorAll<HTMLElement>("[data-flow]");
  const timeEl = root.querySelector<HTMLElement>("[data-time]");
  const shiftEtaEl = root.querySelector<HTMLElement>("[data-shift-eta]");
  const crewEl = root.querySelector<HTMLElement>("[data-crew]");
  const powerEl = root.querySelector<HTMLElement>("[data-power]");
  const aiEl = root.querySelector<HTMLElement>("[data-ai]");
  const tabs = root.querySelectorAll<HTMLButtonElement>("[data-action='mode']");
  const facilitiesEl = root.querySelector<HTMLElement>("[data-facilities]");
  const facilityEl = root.querySelector<HTMLElement>("[data-facility]");
  const ordersEl = root.querySelector<HTMLElement>("[data-orders]");
  const activeEl = root.querySelector<HTMLElement>("[data-active]");
  const reportEl = root.querySelector<HTMLElement>("[data-report]");
  const logEl = root.querySelector<HTMLElement>("[data-log]");
  const alertEl = root.querySelector<HTMLElement>("[data-alert]");
  const clockEl = root.querySelector<HTMLElement>("[data-clock]");
  const shiftBarEl = root.querySelector<HTMLElement>("[data-shift-bar]");
  const repeatEl = root.querySelector<HTMLInputElement>("[data-repeat]");
  const colonyDock = root.querySelector<HTMLElement>("#colony-dock");
  const actionDock = root.querySelector<HTMLElement>("#action-dock");
  const drawerToggles = root.querySelectorAll<HTMLButtonElement>(
    "[data-action='drawer']"
  );
  const drawerBackdrop = root.querySelector<HTMLButtonElement>(
    ".drawer-backdrop"
  );

  type Drawer = "left" | "right";
  let openDrawer: Drawer | null = null;
  const setDrawer = (drawer: Drawer | null) => {
    const previousDrawer = openDrawer;
    openDrawer = drawer;
    colonyDock?.classList.toggle("drawer-open", drawer === "left");
    actionDock?.classList.toggle("drawer-open", drawer === "right");
    drawerToggles.forEach((toggle) => {
      toggle.setAttribute(
        "aria-expanded",
        String(toggle.dataset.drawer === drawer)
      );
    });
    drawerBackdrop?.classList.toggle("visible", drawer !== null);
    if (drawer) {
      const dock = drawer === "left" ? colonyDock : actionDock;
      dock?.querySelector<HTMLButtonElement>(".drawer-close")?.focus();
    } else if (previousDrawer) {
      drawerToggles.forEach((toggle) => {
        if (toggle.dataset.drawer === previousDrawer) toggle.focus();
      });
    }
  };
  const closeDrawers = () => setDrawer(null);

  let currentState = state;
  // Панель обновляется каждый тик; черновик имени не должен исчезать при наборе.
  let aiNameDraft: string | null = null;
  setDrawer(null);

  // Секции перерисовываются только при изменении HTML: иначе кнопки
  // каждую секунду пересоздаются, теряют фокус и «отрываются» от DOM
  // в момент клика.
  const htmlCache = new Map<string, string>();
  const setHtml = (el: HTMLElement | null, key: string, html: string) => {
    if (!el || htmlCache.get(key) === html) return;
    el.innerHTML = html;
    htmlCache.set(key, html);
  };

  root.addEventListener("input", (event) => {
    if (
      event.target instanceof HTMLInputElement &&
      event.target.matches("[data-ai-name-input]")
    ) {
      aiNameDraft = event.target.value;
    }
  });

  root.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeDrawers();
      return;
    }
    if (
      event.key === "Enter" &&
      event.target instanceof HTMLInputElement &&
      event.target.matches("[data-ai-name-input]")
    ) {
      event.preventDefault();
      root.querySelector<HTMLButtonElement>("[data-action='name-ai']")?.click();
    }
  });

  root.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>("button[data-action]");
    if (!button || !root.contains(button)) return;

    switch (button.dataset.action) {
      case "drawer": {
        const drawer = button.dataset.drawer;
        if (drawer === "left" || drawer === "right") {
          setDrawer(openDrawer === drawer ? null : drawer);
        }
        break;
      }
      case "close-drawer":
        closeDrawers();
        break;
      case "mode":
        if (button.dataset.mode) actions.onMode(button.dataset.mode as Mode);
        break;
      case "select":
        if (button.dataset.facility) actions.onSelectFacility(button.dataset.facility);
        break;
      case "order":
        if (button.dataset.kind && button.dataset.facility) {
          actions.onStartOrder(
            button.dataset.kind as OrderKind,
            button.dataset.facility,
            repeatEl?.checked ?? false
          );
        }
        break;
      case "cancel":
        if (button.dataset.order) actions.onCancelOrder(button.dataset.order);
        break;
      case "build-ship":
        if (button.dataset.shipClass) {
          actions.onBuildShip(button.dataset.shipClass as ShipClass);
        }
        break;
      case "launch-mission":
        if (button.dataset.target) actions.onLaunchMission(button.dataset.target);
        break;
      case "cancel-mission":
        if (button.dataset.mission) actions.onCancelMission(button.dataset.mission);
        break;
      case "cancel-build":
        if (button.dataset.order) actions.onCancelBuild(button.dataset.order);
        break;
      case "repair-ship":
        if (button.dataset.ship) actions.onRepairShip(button.dataset.ship);
        break;
      case "upgrade-ship":
        if (button.dataset.ship) actions.onUpgradeShip(button.dataset.ship);
        break;
      case "name-ai": {
        const input = root.querySelector<HTMLInputElement>("[data-ai-name-input]");
        aiNameDraft = null;
        actions.onNameAi(input?.value ?? "");
        break;
      }
      case "ai-choice":
        if (button.dataset.choice) actions.onNarrativeChoice(button.dataset.choice);
        break;
    }
  });

  repeatEl?.addEventListener("change", () => update(currentState));

  function update(s: GameState) {
    currentState = s;
    const previousAiInput = spacePanel?.querySelector<HTMLInputElement>(
      "[data-ai-name-input]"
    );
    const aiInputFocused = previousAiInput === root.ownerDocument.activeElement;
    const aiSelectionStart = aiInputFocused
      ? previousAiInput?.selectionStart ?? null
      : null;
    const aiSelectionEnd = aiInputFocused
      ? previousAiInput?.selectionEnd ?? null
      : null;
    if (basePanel) basePanel.hidden = s.mode !== "base";
    if (spacePanel) {
      spacePanel.hidden = s.mode === "base";
      setHtml(spacePanel, "space", s.mode === "base" ? "" : renderSpaceHud(s));
      if (aiNameDraft !== null) {
        const input = spacePanel.querySelector<HTMLInputElement>(
          "[data-ai-name-input]"
        );
        if (input) input.value = aiNameDraft;
      }
      if (aiInputFocused) {
        const input = spacePanel.querySelector<HTMLInputElement>(
          "[data-ai-name-input]"
        );
        if (input) {
          input.focus();
          if (aiSelectionStart !== null && aiSelectionEnd !== null) {
            input.setSelectionRange(aiSelectionStart, aiSelectionEnd);
          }
        }
      }
    }
    resEls.forEach((element) => {
      const key = element.dataset.res as keyof Resources;
      element.textContent = String(Math.floor(s.resources[key]));
    });

    const flow = flowPerShift(s);
    flowEls.forEach((element) => {
      const key = element.dataset.flow as keyof Resources;
      const value = flow[key];
      if (value === undefined || Math.abs(value) < 0.5) {
        element.textContent = "";
        element.classList.remove("pos", "neg");
        return;
      }
      element.textContent = `${value > 0 ? "+" : ""}${Math.round(value)}/смена`;
      element.classList.toggle("pos", value > 0);
      element.classList.toggle("neg", value < 0);
    });

    if (timeEl) timeEl.textContent = `${s.sol} / ${s.shift}`;
    if (shiftEtaEl) shiftEtaEl.textContent = formatDuration(getShiftRemainingMs(s));
    if (crewEl) crewEl.textContent = `${getAvailableCrew(s)} / ${s.crewTotal}`;
    if (powerEl) powerEl.textContent = `${getPowerDraw(s)} / смена`;
    if (aiEl) aiEl.textContent = s.aiName ?? "СИСТЕМА";
    if (clockEl) {
      clockEl.textContent = `СОЛ ${s.sol} · СМЕНА ${s.shift} · ОСТАЛОСЬ ${formatDuration(getShiftRemainingMs(s))}`;
    }
    if (shiftBarEl) {
      shiftBarEl.style.width = `${Math.min(100, (s.shiftElapsedMs / SHIFT_DURATION_MS) * 100)}%`;
    }
    tabs.forEach((tab) => tab.classList.toggle("active", tab.dataset.mode === s.mode));

    if (facilitiesEl) {
      setHtml(
        facilitiesEl,
        "facilities",
        s.facilities
        .map((facility) => {
          const selected = facility.id === s.selectedFacilityId ? " selected" : "";
          return `
            <button class="facility-card${selected}" data-action="select" data-facility="${facility.id}">
              <span class="facility-card-name">${escapeHtml(facility.name)}</span>
              <span class="facility-card-meta"><i class="status-dot ${facility.status}"></i>${statusLabel(facility.status)} · ${Math.round(facility.condition)}%</span>
            </button>`;
        })
        .join("")
      );
    }

    const selected = getFacility(s, s.selectedFacilityId) ?? s.facilities[0];
    if (facilityEl && selected) {
      setHtml(
        facilityEl,
        "facility",
        `
        <div class="selected-facility">
          <div class="facility-name">${escapeHtml(selected.name)}</div>
          <div class="condition-track"><span style="width:${Math.round(selected.condition)}%"></span></div>
          <div class="facility-meta">Состояние ${Math.round(selected.condition)}% · ${statusLabel(selected.status)}</div>
        </div>`
      );
    }

    if (ordersEl && selected) {
      const templates = getOrderTemplatesForFacility(s, selected.id);
      const hasActive = getActiveOrders(s).some((order) => order.facilityId === selected.id);
      setHtml(
        ordersEl,
        "orders",
        hasActive
        ? `<div class="active-order"><b>Работа выполняется</b><span>Прогресс и отмена — в панели «РАБОТЫ В ХОДЕ». Новое назначение доступно после завершения.</span></div>`
        : templates
            .map((template) => {
              const check = canStartOrder(s, template.kind, selected.id);
              const repeatOn = repeatEl?.checked ?? false;
              const effectiveYield = template.yield
                ? Math.round(template.yield.perShift * getReadinessModifiers(s).yieldMultiplier)
                : 0;
              return `
                <button class="order-card" data-action="order" data-kind="${template.kind}" data-facility="${selected.id}" ${check.ok ? "" : "disabled"}>
                  <span class="order-title">${escapeHtml(template.title)}${repeatOn ? ' <em class="cycle-mark">∞</em>' : ""}</span>
                  <span class="order-meta">${template.crew} экип. · ~${formatDuration(template.shifts * SHIFT_DURATION_MS)}${template.yield ? ` · +${effectiveYield} ${RESOURCE_LABELS[template.yield.resource]}/смена` : ""}</span>
                  <span class="order-description">${escapeHtml(template.description)} Расход: ${formatCost(template.cost)}.</span>
                  ${check.ok ? "" : `<span class="order-reason">${escapeHtml(check.reason)}</span>`}
                </button>`;
            })
            .join("")
      );
    }

    if (activeEl) {
      const active = getActiveOrders(s);
      setHtml(
        activeEl,
        "active",
        active.length === 0
          ? `<div class="hint">Нет активных работ. Ресурсы не накапливаются — назначьте задания.</div>`
          : active
              .map((order) => {
                const facility = getFacility(s, order.facilityId);
                const totalMs = order.shiftsTotal * SHIFT_DURATION_MS;
                const remainingMs = getOrderRemainingMs(order);
                const percent = Math.max(0, Math.min(100, ((totalMs - remainingMs) / totalMs) * 100));
                const stalled =
                  (s.resources.energy <= 0 && order.kind !== "generatePower") ||
                  facility?.status === "offline";
                return `
                  <div class="work-item${stalled ? " stalled" : ""}">
                    <div class="work-line"><b>${escapeHtml(order.title)}${order.repeat ? ' <em class="cycle-mark">∞</em>' : ""}</b><button class="work-cancel" data-action="cancel" data-order="${order.id}">ОТМЕНИТЬ</button></div>
                    <div class="work-line sub"><span>${escapeHtml(facility?.name ?? "")}</span><span>${stalled ? "ПРОСТОЙ" : `ещё ${formatDuration(remainingMs)}`} · экип. ${order.crew} · ${Math.round(percent)}%</span></div>
                    <div class="work-bar"><span style="width:${percent}%"></span></div>
                  </div>`;
              })
              .join("")
      );
    }

    if (reportEl) reportEl.textContent = s.lastReport;
    if (logEl) {
      setHtml(
        logEl,
        "log",
        s.log
        .slice(-8)
        .reverse()
        .map(
          (entry) =>
            `<div class="log-entry ${entry.tone}"><span class="log-time">${entry.sol}.${entry.shift}</span>${escapeHtml(entry.text)}</div>`
        )
        .join("")
      );
    }
    if (alertEl) {
      const lowEnergy = s.resources.energy <= 20;
      alertEl.textContent =
        s.resources.energy <= 0
          ? "ЭНЕРГОДЕФИЦИТ: работы остановлены, назначьте выработку на солнечной ферме"
          : lowEnergy
            ? "ВНИМАНИЕ: низкая энергия · назначьте выработку"
            : "КОЛОНИЯ РАБОТАЕТ АВТОНОМНО · задания выполняются в реальном времени";
      alertEl.classList.toggle("warning", lowEnergy);
      alertEl.classList.toggle("danger", s.resources.energy <= 0);
    }
  }

  update(state);
  return { update };
}
