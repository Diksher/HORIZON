import type { GameState, Resources, Ship, ShipClass } from "../state/store";
import { SHIFT_DURATION_MS } from "../state/store";
import {
  SHIP_CLASSES,
  SPACE_TARGETS,
  canLaunchMission,
  canRepairShip,
  canStartShipyardOrder,
  canUpgradeShip,
  getActiveMissions,
  getActiveShipyardOrders,
  getMissionProgress,
  getRepairQuote,
  getShip,
  getShipUpgradeLevel,
  getShipyardOrderProgress,
  getUpgradeQuote,
} from "../state/space";
import { formatDuration, getAvailableCrew } from "../state/simulation";
import { getReadinessModifiers } from "../state/narrative";
import { renderSystemHud } from "./systemHud";

const RESOURCE_LABELS: Record<keyof Resources, string> = {
  regolith: "реголит",
  ice: "лёд",
  helium3: "He-3",
  energy: "энергия",
};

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

function formatReward(reward: Partial<Resources>): string {
  const entries = (Object.keys(reward) as (keyof Resources)[]).filter(
    (key) => (reward[key] ?? 0) > 0
  );
  if (entries.length === 0) return "без груза";
  return entries.map((key) => `+${reward[key]} ${RESOURCE_LABELS[key]}`).join(" · ");
}

function renderFleetRow(state: GameState, ship: Ship): string {
  const mission = getActiveMissions(state).find((item) => item.shipId === ship.id);
  const level = getShipUpgradeLevel(ship);
  const repairQuote = getRepairQuote(ship);
  const repairCheck = canRepairShip(state, ship.id);
  const upgradeQuote = getUpgradeQuote(ship);
  const upgradeCheck = canUpgradeShip(state, ship.id);
  const actions =
    ship.status === "docked"
      ? `<div class="fleet-actions">
          <button class="fleet-action" data-action="repair-ship" data-ship="${ship.id}" title="${escapeHtml(repairCheck.reason)}" ${repairCheck.ok ? "" : "disabled"}>РЕМОНТ · ${formatCost(repairQuote.cost)}</button>
          <button class="fleet-action" data-action="upgrade-ship" data-ship="${ship.id}" title="${escapeHtml(upgradeCheck.reason)}" ${upgradeCheck.ok ? "" : "disabled"}>УЛУЧШЕНИЕ ${level}/3${upgradeQuote ? ` · ${formatCost(upgradeQuote.cost)}` : ""}</button>
        </div>`
      : "";
  return `
    <div class="fleet-row">
      <div class="fleet-name"><b>${escapeHtml(ship.name)}</b><span>${SHIP_CLASSES[ship.class].name} · ${level}/3</span></div>
      <div class="fleet-meta">${ship.status === "mission" ? `в миссии${mission ? ` · ${escapeHtml(mission.title)}` : ""}` : ship.status === "shipyard" ? "обслуживание на верфи" : "готова к полёту"} · состояние ${Math.round(ship.condition)}%</div>
      ${actions}
    </div>`;
}

function renderShipyard(state: GameState): string {
  const active = getActiveShipyardOrders(state);
  const activeHtml = active.length
    ? active
        .map((order) => {
          const definition = SHIP_CLASSES[order.shipClass];
          const operation = order.operation ?? "build";
          const serviceShip = order.shipId ? getShip(state, order.shipId) : undefined;
          const title =
            operation === "build"
              ? definition.name
              : `${operation === "repair" ? "Ремонт" : "Улучшение"} · ${serviceShip?.name ?? "корабль"}`;
          const progress = Math.round(getShipyardOrderProgress(order) * 100);
          const stalled = state.resources.energy <= 0;
          return `
            <div class="space-order${stalled ? " stalled" : ""}">
              <div class="space-order-head"><b>${escapeHtml(title)}</b><span>${stalled ? "ОЖИДАЕТ ЭНЕРГИЮ" : formatDuration(order.remainingMs)}</span></div>
              <div class="space-progress"><span style="width:${progress}%"></span></div>
              <div class="space-meta">${progress}% · ${operation === "build" ? `постройка ${definition.buildShifts} смен(ы)` : "операция верфи"}</div>
              <button class="space-cancel" data-action="cancel-build" data-order="${order.id}">ОТМЕНИТЬ</button>
            </div>`;
        })
        .join("")
    : `<div class="hint">Верфь свободна. Выберите класс корабля.</div>`;

  const buildHtml = (Object.keys(SHIP_CLASSES) as ShipClass[])
    .map((shipClass) => {
      const definition = SHIP_CLASSES[shipClass];
      const check = canStartShipyardOrder(state, shipClass);
      return `
        <button class="space-card build-card" data-action="build-ship" data-ship-class="${shipClass}" ${check.ok ? "" : "disabled"}>
          <span class="space-card-title">${definition.name}</span>
          <span class="space-card-meta">${definition.buildShifts} смен(ы) · ${formatCost(definition.cost)}</span>
          <span class="space-card-description">${definition.description}</span>
          ${check.ok ? "" : `<span class="space-reason">${escapeHtml(check.reason)}</span>`}
        </button>`;
    })
    .join("");

  const fleetHtml = state.ships.length
    ? state.ships.map((ship) => renderFleetRow(state, ship)).join("")
    : `<div class="hint">Флот пуст. Постройте первый корабль.</div>`;

  return `
    <div class="panel">
      <div class="panel-h">ОРБИТАЛЬНАЯ ВЕРФЬ</div>
      <div class="hint space-intro">Постройка идёт в реальном времени. Можно закрыть игру.</div>
      <div class="space-list">${activeHtml}</div>
      <div class="space-list build-list">${buildHtml}</div>
    </div>
    <div class="panel">
      <div class="panel-h">ФЛОТ</div>
      <div class="fleet-list">${fleetHtml}</div>
    </div>`;
}

function renderMap(state: GameState): string {
  const modifiers = getReadinessModifiers(state);
  const cohesionNote =
    modifiers.missionTimeMultiplier < 0.99
      ? `<div class="hint space-intro">Экипаж слажен: выходы идут быстрее расчётного.</div>`
      : modifiers.missionTimeMultiplier > 1.01
        ? `<div class="hint space-intro">В экипаже разлад: выходы занимают больше времени.</div>`
        : ``;
  const taxNote =
    modifiers.heliumTaxRate > 0
      ? `<div class="hint space-intro">Контракт «Авроры»: часть He-3 с каждого груза удерживается корпорацией.</div>`
      : ``;
  const targetsHtml = SPACE_TARGETS.map((target) => {
    const check = canLaunchMission(state, target.id);
    const locked = Boolean(target.unlockSol && state.sol < target.unlockSol);
    const shipNames = target.allowedShips
      .map((shipClass) => SHIP_CLASSES[shipClass].name)
      .join(", ");
    const conditionRequirement = target.minCondition
      ? ` · состояние ≥${target.minCondition}%`
      : "";
    return `
      <div class="space-card target-card${locked ? " locked" : ""}">
        <div class="space-card-title">${escapeHtml(target.name)}</div>
        <div class="space-card-meta">${formatDuration(target.durationShifts * SHIFT_DURATION_MS)} · экипаж ${target.crew} · ${shipNames}${conditionRequirement}</div>
        <div class="space-card-description">${escapeHtml(target.description)}</div>
        <div class="space-reward">Базовый груз: ${formatReward(target.reward)} · расход: ${formatCost(target.cost)}</div>
        <button class="space-launch" data-action="launch-mission" data-target="${target.id}" ${check.ok ? "" : "disabled"}>${locked ? "ЗАБЛОКИРОВАНО" : "ЗАПУСТИТЬ"}</button>
        ${!check.ok && !locked ? `<div class="space-reason">${escapeHtml(check.reason)}</div>` : ""}
      </div>`;
  }).join("");

  const active = getActiveMissions(state);
  const missionsHtml = active.length
    ? active
        .map((mission) => {
          const ship = getShip(state, mission.shipId);
          const progress = Math.round(getMissionProgress(mission) * 100);
          return `
            <div class="space-order">
              <div class="space-order-head"><b>${escapeHtml(mission.title)}</b><span>${formatDuration(mission.remainingMs)}</span></div>
              <div class="space-progress"><span style="width:${progress}%"></span></div>
              <div class="space-meta">${escapeHtml(ship?.name ?? "Корабль")} · ${progress}% · экипаж ${mission.crew}</div>
              <button class="space-cancel" data-action="cancel-mission" data-mission="${mission.id}">ОТМЕНИТЬ</button>
            </div>`;
        })
        .join("")
    : `<div class="hint">Нет активных миссий. Выберите цель на карте.</div>`;

  return `
    <div class="panel">
      <div class="panel-h">КОСМИЧЕСКАЯ КАРТА</div>
      <div class="hint space-intro">Улучшенные корабли приносят больше груза и получают меньше износа. Диалог с ИИ помогает оптимизировать маршрут.</div>
      ${cohesionNote}
      ${taxNote}
      <div class="space-summary">Свободный экипаж: ${getAvailableCrew(state)} / ${state.crewTotal}</div>
      <div class="space-list">${targetsHtml}</div>
    </div>
    <div class="panel">
      <div class="panel-h">МИССИИ В ХОДЕ</div>
      <div class="space-list">${missionsHtml}</div>
    </div>`;
}

function renderSystem(state: GameState): string {
  return renderSystemHud(state);
}

export function renderSpaceHud(state: GameState): string {
  if (state.mode === "shipyard") return renderShipyard(state);
  if (state.mode === "map") return renderMap(state);
  if (state.mode === "system") return renderSystem(state);
  return "";
}
