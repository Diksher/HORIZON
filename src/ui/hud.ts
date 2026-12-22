import type { GameState, Mode, OrderKind, Resources } from "../state/store";
import {
  canStartOrder,
  getActiveOrders,
  getAvailableCrew,
  getFacility,
  getOrderTemplatesForFacility,
  getPowerDraw,
} from "../state/simulation";

const MODES: { id: Mode; label: string }[] = [
  { id: "base", label: "БАЗА" },
  { id: "shipyard", label: "ВЕРФЬ" },
  { id: "map", label: "КАРТА" },
  { id: "system", label: "СИСТЕМА" },
];

export interface HudActions {
  onMode(mode: Mode): void;
  onSelectFacility(id: string): void;
  onStartOrder(kind: OrderKind, facilityId: string): void;
  onAdvanceShift(): void;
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

const RESOURCE_LABELS: Record<keyof Resources, string> = {
  regolith: "реголит",
  ice: "лёд",
  helium3: "He-3",
  energy: "энергия",
};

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
        <div class="res"><span class="res-k">РЕГОЛИТ</span><span class="res-v" data-res="regolith"></span></div>
        <div class="res"><span class="res-k">ЛЁД</span><span class="res-v" data-res="ice"></span></div>
        <div class="res"><span class="res-k">He-3</span><span class="res-v" data-res="helium3"></span></div>
        <div class="res"><span class="res-k">ЭНЕРГИЯ</span><span class="res-v" data-res="energy"></span></div>
      </div>
    </div>

    <div class="hud-left">
      <div class="panel">
        <div class="panel-h">КОЛОНИЯ</div>
        <div class="stat"><span>СОЛ / СМЕНА</span><b data-time></b></div>
        <div class="stat"><span>СВОБОДНЫЙ ЭКИПАЖ</span><b data-crew></b></div>
        <div class="stat"><span>РАСХОД ЭНЕРГИИ</span><b data-power></b></div>
        <div class="stat"><span>СИМУЛЯЦИЯ</span><b>ПО ДЕЙСТВИЮ</b></div>
      </div>
      <div class="panel log-panel">
        <div class="panel-h">ЖУРНАЛ</div>
        <div class="log-list" data-log></div>
      </div>
    </div>

    <div class="hud-right">
      <div class="panel">
        <div class="panel-h">МОДУЛИ БАЗЫ</div>
        <div class="facility-list" data-facilities></div>
      </div>
      <div class="panel">
        <div class="panel-h">НАЗНАЧЕНИЕ РАБОТЫ</div>
        <div data-facility></div>
        <div class="order-list" data-orders></div>
      </div>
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
      <div class="tabs">
        ${MODES.map(
          (mode) =>
            `<button class="tab" data-action="mode" data-mode="${mode.id}">${mode.label}</button>`
        ).join("")}
      </div>
      <div class="shift-controls">
        <div class="alerts" data-alert></div>
        <button class="advance" data-action="advance">ЗАВЕРШИТЬ СМЕНУ <span>→</span></button>
      </div>
    </div>
  `;

  const resEls = root.querySelectorAll<HTMLElement>("[data-res]");
  const timeEl = root.querySelector<HTMLElement>("[data-time]");
  const crewEl = root.querySelector<HTMLElement>("[data-crew]");
  const powerEl = root.querySelector<HTMLElement>("[data-power]");
  const aiEl = root.querySelector<HTMLElement>("[data-ai]");
  const tabs = root.querySelectorAll<HTMLButtonElement>("[data-action='mode']");
  const facilitiesEl = root.querySelector<HTMLElement>("[data-facilities]");
  const facilityEl = root.querySelector<HTMLElement>("[data-facility]");
  const ordersEl = root.querySelector<HTMLElement>("[data-orders]");
  const reportEl = root.querySelector<HTMLElement>("[data-report]");
  const logEl = root.querySelector<HTMLElement>("[data-log]");
  const alertEl = root.querySelector<HTMLElement>("[data-alert]");

  root.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>("button[data-action]");
    if (!button || !root.contains(button)) return;

    switch (button.dataset.action) {
      case "mode":
        if (button.dataset.mode) actions.onMode(button.dataset.mode as Mode);
        break;
      case "select":
        if (button.dataset.facility) actions.onSelectFacility(button.dataset.facility);
        break;
      case "order":
        if (button.dataset.kind && button.dataset.facility) {
          actions.onStartOrder(button.dataset.kind as OrderKind, button.dataset.facility);
        }
        break;
      case "advance":
        actions.onAdvanceShift();
        break;
    }
  });

  function update(s: GameState) {
    resEls.forEach((element) => {
      const key = element.dataset.res as keyof Resources;
      element.textContent = String(Math.floor(s.resources[key]));
    });
    if (timeEl) timeEl.textContent = `${s.sol} / ${s.shift}`;
    if (crewEl) crewEl.textContent = `${getAvailableCrew(s)} / ${s.crewTotal}`;
    if (powerEl) powerEl.textContent = `${getPowerDraw(s)} / смена`;
    if (aiEl) aiEl.textContent = s.aiName ?? "СИСТЕМА";
    tabs.forEach((tab) => tab.classList.toggle("active", tab.dataset.mode === s.mode));

    if (facilitiesEl) {
      facilitiesEl.innerHTML = s.facilities
        .map((facility) => {
          const selected = facility.id === s.selectedFacilityId ? " selected" : "";
          return `
            <button class="facility-card${selected}" data-action="select" data-facility="${facility.id}">
              <span class="facility-card-name">${escapeHtml(facility.name)}</span>
              <span class="facility-card-meta"><i class="status-dot ${facility.status}"></i>${statusLabel(facility.status)} · ${Math.round(facility.condition)}%</span>
            </button>`;
        })
        .join("");
    }

    const selected = getFacility(s, s.selectedFacilityId) ?? s.facilities[0];
    if (facilityEl && selected) {
      facilityEl.innerHTML = `
        <div class="selected-facility">
          <div class="facility-name">${escapeHtml(selected.name)}</div>
          <div class="condition-track"><span style="width:${Math.round(selected.condition)}%"></span></div>
          <div class="facility-meta">Состояние ${Math.round(selected.condition)}% · ${statusLabel(selected.status)}</div>
        </div>`;
    }

    if (ordersEl && selected) {
      const active = getActiveOrders(s).filter((order) => order.facilityId === selected.id);
      const activeHtml = active
        .map(
          (order) =>
            `<div class="active-order"><b>${escapeHtml(order.title)}</b><span>${order.shiftsLeft} смен(ы) · экипаж ${order.crew}</span></div>`
        )
        .join("");
      const templates = getOrderTemplatesForFacility(s, selected.id);
      const templatesHtml = templates
        .map((template) => {
          const check = canStartOrder(s, template.kind, selected.id);
          return `
            <button class="order-card" data-action="order" data-kind="${template.kind}" data-facility="${selected.id}" ${check.ok ? "" : "disabled"}>
              <span class="order-title">${escapeHtml(template.title)}</span>
              <span class="order-meta">${template.crew} экип. · ${template.shifts} смен(ы) · ${formatCost(template.cost)}</span>
              <span class="order-description">${escapeHtml(template.description)}</span>
              ${check.ok ? "" : `<span class="order-reason">${escapeHtml(check.reason)}</span>`}
            </button>`;
        })
        .join("");
      ordersEl.innerHTML = activeHtml + templatesHtml;
    }

    if (reportEl) reportEl.textContent = s.lastReport;
    if (logEl) {
      logEl.innerHTML = s.log
        .slice(-8)
        .reverse()
        .map(
          (entry) =>
            `<div class="log-entry ${entry.tone}"><span class="log-time">${entry.sol}.${entry.shift}</span>${escapeHtml(entry.text)}</div>`
        )
        .join("");
    }
    if (alertEl) {
      alertEl.textContent =
        s.resources.energy <= 20
          ? "ВНИМАНИЕ: низкая энергия · назначьте выработку"
          : "Симуляция остановлена · время идёт по вашему действию";
      alertEl.classList.toggle("warning", s.resources.energy <= 20);
    }
  }

  update(state);
  return { update };
}
