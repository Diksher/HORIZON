import {
  ENERGY_CAP,
  SHIFT_MS,
  type GameState,
  type Mode,
  type OrderKind,
  type Resources,
} from "../state/store";
import {
  canStartOrder,
  getActiveOrders,
  getAvailableCrew,
  getFacility,
  getOrderTemplatesForFacility,
  getPowerDraw,
  getPowerOutput,
  getShiftProgress,
} from "../state/simulation";

const MODES: { id: Mode; label: string }[] = [
  { id: "base", label: "БАЗА" },
  { id: "shipyard", label: "ВЕРФЬ" },
  { id: "map", label: "КАРТА" },
  { id: "system", label: "СИСТЕМА" },
];

const RESOURCE_LABELS: Record<keyof Resources, string> = {
  regolith: "реголит",
  ice: "лёд",
  helium3: "He-3",
  energy: "энергия",
};

export interface HudActions {
  onMode(mode: Mode): void;
  onSelectFacility(id: string): void;
  onStartOrder(kind: OrderKind, facilityId: string): void;
}

export interface HudHandle {
  /** Полная перерисовка (смена, назначение работы, выбор модуля). */
  update(state: GameState): void;
  /** Дешёвое обновление живых шкал раз в секунду. */
  tick(state: GameState, now: number): void;
  /** Баннер «пока вас не было» после офлайн-досчёта. */
  showAway(text: string): void;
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

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  if (minutes >= 60) {
    return `${Math.floor(minutes / 60)} ч ${pad(minutes % 60)} мин`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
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

    <div class="away-banner" data-away hidden>
      <div class="away-title">ПОКА ВАС НЕ БЫЛО</div>
      <div class="away-text" data-away-text></div>
      <button class="away-close" data-action="dismiss-away">ПРИНЯТО</button>
    </div>

    <div class="hud-left">
      <div class="panel">
        <div class="panel-h">КОЛОНИЯ</div>
        <div class="stat"><span>СОЛ / СМЕНА</span><b data-time></b></div>
        <div class="stat"><span>СВОБОДНЫЙ ЭКИПАЖ</span><b data-crew></b></div>
        <div class="stat"><span>ЭНЕРГОБАЛАНС</span><b data-balance></b></div>
        <div class="stat"><span>ЗАПАС ЭНЕРГИИ</span><b data-energy></b></div>
        <div class="stat"><span>В СМЕНЕ</span><b data-active></b></div>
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
      <div class="clock-pill">
        <div class="clock-row">
          <span class="clock-sol" data-clock-sol></span>
          <span class="clock-next">до смены <b data-clock-next></b></span>
        </div>
        <div class="clock-track"><span data-clock-fill></span></div>
        <div class="clock-note" data-clock-note>время идёт, пока вы в игре и вне её</div>
      </div>
    </div>
  `;

  const resEls = root.querySelectorAll<HTMLElement>("[data-res]");
  const timeEl = root.querySelector<HTMLElement>("[data-time]");
  const crewEl = root.querySelector<HTMLElement>("[data-crew]");
  const balanceEl = root.querySelector<HTMLElement>("[data-balance]");
  const energyEl = root.querySelector<HTMLElement>("[data-energy]");
  const activeEl = root.querySelector<HTMLElement>("[data-active]");
  const aiEl = root.querySelector<HTMLElement>("[data-ai]");
  const tabs = root.querySelectorAll<HTMLButtonElement>("[data-action='mode']");
  const facilitiesEl = root.querySelector<HTMLElement>("[data-facilities]");
  const facilityEl = root.querySelector<HTMLElement>("[data-facility]");
  const ordersEl = root.querySelector<HTMLElement>("[data-orders]");
  const reportEl = root.querySelector<HTMLElement>("[data-report]");
  const logEl = root.querySelector<HTMLElement>("[data-log]");
  const clockSolEl = root.querySelector<HTMLElement>("[data-clock-sol]");
  const clockNextEl = root.querySelector<HTMLElement>("[data-clock-next]");
  const clockFillEl = root.querySelector<HTMLElement>("[data-clock-fill]");
  const clockNoteEl = root.querySelector<HTMLElement>("[data-clock-note]");
  const awayEl = root.querySelector<HTMLElement>("[data-away]");
  const awayTextEl = root.querySelector<HTMLElement>("[data-away-text]");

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
      case "dismiss-away":
        if (awayEl) awayEl.hidden = true;
        break;
    }
  });

  function tick(s: GameState, now: number) {
    const { fraction, remainingMs } = getShiftProgress(s, now);
    if (clockSolEl) clockSolEl.textContent = `СОЛ ${s.sol} · СМЕНА ${s.shift}`;
    if (clockNextEl) clockNextEl.textContent = formatDuration(remainingMs);
    if (clockFillEl) clockFillEl.style.width = `${Math.round(fraction * 100)}%`;
    if (clockNoteEl) {
      const active = getActiveOrders(s);
      clockNoteEl.textContent =
        active.length > 0
          ? `в работе: ${active.map((order) => order.title).join(", ")}`
          : "экипаж свободен — назначьте работу";
      clockNoteEl.classList.toggle("idle", active.length === 0);
    }

    // Живые шкалы активных работ.
    root.querySelectorAll<HTMLElement>("[data-order-fill]").forEach((fill) => {
      const total = Number(fill.dataset.total || "1");
      const left = Number(fill.dataset.left || "0");
      const progress = Math.max(
        0,
        Math.min(1, (total - left + fraction) / total)
      );
      fill.style.width = `${Math.round(progress * 100)}%`;
    });
    root.querySelectorAll<HTMLElement>("[data-order-eta]").forEach((eta) => {
      const left = Number(eta.dataset.left || "0");
      const remain = Math.max(0, left * SHIFT_MS - fraction * SHIFT_MS);
      eta.textContent = `~${formatDuration(remain)}`;
    });
  }

  function update(s: GameState) {
    resEls.forEach((element) => {
      const key = element.dataset.res as keyof Resources;
      element.textContent = String(Math.floor(s.resources[key]));
    });
    if (timeEl) timeEl.textContent = `${s.sol} / ${s.shift}`;
    if (crewEl) crewEl.textContent = `${getAvailableCrew(s)} / ${s.crewTotal}`;
    if (balanceEl) {
      balanceEl.textContent = `+${getPowerOutput(s)} / −${getPowerDraw(s)}`;
    }
    if (energyEl) energyEl.textContent = `${Math.floor(s.resources.energy)} / ${ENERGY_CAP}`;
    if (activeEl) activeEl.textContent = String(getActiveOrders(s).length);
    if (aiEl) aiEl.textContent = s.aiName ?? "СИСТЕМА";
    tabs.forEach((tab) => tab.classList.toggle("active", tab.dataset.mode === s.mode));

    const now = Date.now();
    const { fraction } = getShiftProgress(s, now);

    if (facilitiesEl) {
      facilitiesEl.innerHTML = s.facilities
        .map((facility) => {
          const selected = facility.id === s.selectedFacilityId ? " selected" : "";
          const busy = getActiveOrders(s).find((order) => order.facilityId === facility.id);
          return `
            <button class="facility-card${selected}" data-action="select" data-facility="${facility.id}">
              <span class="facility-card-name">${escapeHtml(facility.name)}</span>
              <span class="facility-card-meta"><i class="status-dot ${facility.status}"></i>${statusLabel(facility.status)} · ${Math.round(facility.condition)}%${busy ? " · в работе" : ""}</span>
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
        .map((order) => {
          const total = Math.max(1, order.shiftsTotal);
          const progress = Math.max(
            0,
            Math.min(1, (order.shiftsTotal - order.shiftsLeft + fraction) / total)
          );
          return `
            <div class="active-order">
              <div class="active-order-row"><b>${escapeHtml(order.title)}</b><span data-order-eta data-left="${order.shiftsLeft}"></span></div>
              <div class="order-progress"><span data-order-fill data-total="${order.shiftsTotal}" data-left="${order.shiftsLeft}" style="width:${Math.round(progress * 100)}%"></span></div>
              <span>экипаж ${order.crew} · осталось смен: ${order.shiftsLeft} из ${order.shiftsTotal}</span>
            </div>`;
        })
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
        .slice(-10)
        .reverse()
        .map(
          (entry) =>
            `<div class="log-entry ${entry.tone}"><span class="log-time">${entry.sol}.${entry.shift}</span>${escapeHtml(entry.text)}</div>`
        )
        .join("");
    }
    tick(s, now);
  }

  function showAway(text: string) {
    if (!awayEl || !awayTextEl) return;
    awayTextEl.textContent = text;
    awayEl.hidden = false;
  }

  update(state);
  return { update, tick, showAway };
}
