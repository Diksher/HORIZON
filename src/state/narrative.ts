import type {
  AiMessage,
  CorporationDeal,
  ContactStatus,
  GameState,
  Readiness,
  Resources,
} from "./store";
import { ENERGY_CAP } from "./store";

export interface NarrativeChoice {
  id: string;
  label: string;
  description: string;
  readiness: Partial<Readiness>;
  resources?: Partial<Resources>;
  corporationDeal?: CorporationDeal;
  contactStatus?: ContactStatus;
  response: string;
}

export interface NarrativeEvent {
  id: string;
  title: string;
  text: string;
  /** Подсказка о следующем шаге, без раскрытия скрытых оценок. */
  hint: string;
  isAvailable: (state: GameState) => boolean;
  choices: NarrativeChoice[];
}

function hasResolved(state: GameState, eventId: string): boolean {
  if (!Array.isArray(state.resolvedEvents)) state.resolvedEvents = [];
  return state.resolvedEvents.includes(eventId);
}

const hasCompletedMission = (state: GameState, targetId?: string): boolean =>
  (state.missions ?? []).some(
    (mission) =>
      mission.status === "done" && (!targetId || mission.targetId === targetId)
  );

/**
 * Короткая цепочка «испытания на право контакта». Она не заканчивает сэндбокс:
 * после последнего решения база, верфь и миссии продолжают работать.
 */
export const NARRATIVE_EVENTS: NarrativeEvent[] = [
  {
    id: "first-signal",
    title: "Сигнал без адресата",
    text:
      "Мы поймали импульс вне земной сети. Он повторяется каждые 17 секунд. " +
      "Кто-то проверяет, готовы ли мы говорить не только о выживании.",
    hint: "",
    isAvailable: () => true,
    choices: [
      {
        id: "listen",
        label: "Мы слушаем и фиксируем каждый импульс",
        description: "Общий архив и взвешенный анализ",
        readiness: { cooperation: 1, wisdom: 1 },
        response:
          "Тогда начнём с терпения. Мы запомним не только сигнал, но и тех, кто его слышит.",
      },
      {
        id: "secure",
        label: "Мы закроем канал и проверим источники",
        description: "Ответственность и человечность",
        readiness: { responsibility: 1, humanity: 1 },
        resources: { energy: 20 },
        response:
          "Хорошо. Сначала безопасность. Мы ещё вернёмся к этому сигналу.",
      },
    ],
  },
  {
    id: "signal-analysis",
    title: "Что делать со знанием",
    text:
      "Сигнал распадается на фрагменты. Мы можем разделить их с экипажем " +
      "или разобрать самостоятельно, но каждый путь меняет наш совет.",
    hint: "",
    isAvailable: (state) => hasResolved(state, "first-signal"),
    choices: [
      {
        id: "share",
        label: "Мы разделим данные со всем экипажем",
        description: "Каждый видит часть общей картины",
        readiness: { cooperation: 2, humanity: 1 },
        response:
          "Каждый увидит часть картины. Так мы станем не исполнителями, а советом.",
      },
      {
        id: "analyze",
        label: "Мы сами разберём сигнал до конца",
        description: "Терпение и точный расчёт",
        readiness: { wisdom: 2, responsibility: 1 },
        resources: { helium3: 2 },
        response:
          "Терпение даёт результат. В архиве появился новый фрагмент.",
      },
    ],
  },
  {
    id: "corporation-offer",
    title: "Предложение с Земли",
    text:
      "Корпорация «Аврора» предлагает энергию и He-3 в обмен на эксклюзивный " +
      "доступ к нашему каналу. Мы можем принять, отказаться или предложить свои условия.",
    hint: "Завершите хотя бы одну миссию или дождитесь второго сола.",
    isAvailable: (state) =>
      hasResolved(state, "signal-analysis") &&
      (state.sol >= 2 || hasCompletedMission(state)),
    choices: [
      {
        id: "accept-corporate",
        label: "Мы примем контракт «Авроры»",
        description: "Ресурсы сейчас, но канал станет эксклюзивным",
        readiness: { humanity: -2, cooperation: -1 },
        resources: { regolith: 60, energy: 80, helium3: 6 },
        corporationDeal: "accepted",
        response:
          "Контракт подписан. Мы получили ресурсы, но часть неба стала чужой.",
      },
      {
        id: "refuse-corporate",
        label: "Мы откажем и сохраним общий канал",
        description: "Человечность важнее сиюминутной выгоды",
        readiness: { humanity: 2, cooperation: 1, responsibility: 1 },
        corporationDeal: "declined",
        response:
          "Мы отказались. Не каждому прогрессу нужна такая цена.",
      },
      {
        id: "negotiate",
        label: "Мы предложим взаимный доступ",
        description: "Мудрость и сотрудничество вместо ультиматума",
        readiness: { wisdom: 2, cooperation: 1 },
        resources: { helium3: 2 },
        response:
          "Мы предложили взаимный доступ. Корпорация ответила, но канал остаётся нашим.",
      },
    ],
  },
  {
    id: "contact-test",
    title: "Испытание на право контакта",
    text:
      "Сигнал снова изменился. Мы видим не лицо, а вопрос: готово ли человечество " +
      "открыться, не потеряв себя? Мы не знаем, кто за этим стоит.",
    hint: "Завершите миссию «Внешний ретранслятор» или дождитесь пятого сола.",
    isAvailable: (state) =>
      hasResolved(state, "corporation-offer") &&
      (state.sol >= 5 || hasCompletedMission(state, "outer-relay")),
    choices: [
      {
        id: "open-contact",
        label: "Мы откроем канал всему человечеству",
        description: "Человечность и сотрудничество",
        readiness: { humanity: 3, cooperation: 2 },
        contactStatus: "open",
        response:
          "Канал открыт. В ответ — короткий импульс. Мы не знаем, кто ответил, но теперь знаем, что ответ был.",
      },
      {
        id: "corporate-contact",
        label: "Мы передадим канал корпорации",
        description: "Большой ресурсный прорыв и новый риск",
        readiness: { humanity: -3, cooperation: -2 },
        resources: { regolith: 120, energy: 120, helium3: 12 },
        corporationDeal: "accepted",
        contactStatus: "corporate",
        response:
          "Канал передан. Ресурсы растут, но в тишине между пакетами мы всё ещё слышим людей.",
      },
      {
        id: "dialogue-contact",
        label: "Мы оставим канал открытым для диалога",
        description: "Мудрость, человечность и сотрудничество",
        readiness: { wisdom: 2, humanity: 1, cooperation: 1 },
        contactStatus: "open",
        response:
          "Мы не требуем веры. Мы остаёмся на связи — и это уже ответ.",
      },
    ],
  },
];

function addAiMessage(
  state: GameState,
  text: string,
  speaker: AiMessage["speaker"] = "ai",
  tone: AiMessage["tone"] = "info"
): void {
  if (!Array.isArray(state.aiMessages)) state.aiMessages = [];
  state.aiMessages.push({
    id: `ai-${state.sol}-${state.shift}-${state.aiMessages.length + 1}-${Date.now() % 100000}`,
    sol: state.sol,
    shift: state.shift,
    speaker,
    text,
    tone,
  });
  if (state.aiMessages.length > 30) {
    state.aiMessages.splice(0, state.aiMessages.length - 30);
  }
}

function addNarrativeLog(
  state: GameState,
  text: string,
  tone: "info" | "warn" | "good"
): void {
  if (!Array.isArray(state.log)) state.log = [];
  const nextId = state.log.reduce((max, entry) => Math.max(max, entry.id), 0) + 1;
  state.log.push({ id: nextId, sol: state.sol, shift: state.shift, text, tone });
  if (state.log.length > 40) state.log.splice(0, state.log.length - 40);
}

function applyResources(state: GameState, resources: Partial<Resources>): void {
  for (const [resource, amount] of Object.entries(resources) as [
    keyof Resources,
    number,
  ][]) {
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const next = state.resources[resource] + amount;
    state.resources[resource] =
      resource === "energy" ? Math.min(ENERGY_CAP, next) : next;
  }
}

/** Назначение или переименование канала без ограничения на последующие решения. */
export function nameAi(state: GameState, value: string): boolean {
  const name = value.trim().replace(/\s+/g, " ");
  if (!name || name.length > 24) {
    state.lastReport = "Имя канала должно содержать от 1 до 24 символов.";
    return false;
  }
  const firstName = !state.aiName;
  state.aiName = name;
  addAiMessage(
    state,
    firstName
      ? `Канал назван «${name}». Мы начинаем разговор.`
      : `Канал теперь называется «${name}».`,
    "system",
    "good"
  );
  state.lastReport = `Канал ИИ назван «${name}».`;
  addNarrativeLog(state, state.lastReport, "good");
  return true;
}

/** Текущее доступное событие; более раннее неразрешённое событие не пропускается. */
export function getCurrentNarrativeEvent(
  state: GameState
): NarrativeEvent | undefined {
  const event = NARRATIVE_EVENTS.find(
    (candidate) => !hasResolved(state, candidate.id)
  );
  return event?.isAvailable(state) ? event : undefined;
}

export function getNextNarrativeHint(state: GameState): string {
  const event = NARRATIVE_EVENTS.find(
    (candidate) => !hasResolved(state, candidate.id)
  );
  if (!event) {
    return state.contactStatus === "unknown"
      ? "Новых сигналов нет. Колония продолжает работу."
      : "Контакт установлен. Сэндбокс продолжается.";
  }
  return event.isAvailable(state) ? "" : event.hint;
}

/** Применяет решение один раз и сохраняет ответ ИИ в диалоге. */
export function resolveNarrativeChoice(
  state: GameState,
  choiceId: string
): boolean {
  const event = getCurrentNarrativeEvent(state);
  const choice = event?.choices.find((candidate) => candidate.id === choiceId);
  if (!event || !choice) {
    state.lastReport = "Этот сигнал ещё недоступен или решение уже записано.";
    return false;
  }

  for (const [axis, amount] of Object.entries(choice.readiness) as [
    keyof Readiness,
    number,
  ][]) {
    state.readiness[axis] += amount;
  }
  if (choice.resources) applyResources(state, choice.resources);
  if (choice.corporationDeal) state.corporationDeal = choice.corporationDeal;
  if (choice.contactStatus) state.contactStatus = choice.contactStatus;
  state.resolvedEvents.push(event.id);

  addAiMessage(state, choice.label, "colony", "info");
  const tone =
    choice.corporationDeal === "accepted" || choice.contactStatus === "corporate"
      ? "warn"
      : "good";
  addAiMessage(state, choice.response, "ai", tone);
  state.lastReport = `${event.title}: решение колонии записано.`;
  addNarrativeLog(state, `${event.title}: ${choice.label}`, tone);
  return true;
}

/** ИИ комментирует завершённую миссию, не требуя дополнительного клика. */
export function notifyMissionCompleted(
  state: GameState,
  targetName: string,
  shipName: string
): void {
  addAiMessage(
    state,
    `Данные с «${targetName}» получены. ${shipName} вернулся. Мы добавили их в общий архив.`,
    "ai",
    "info"
  );
}

export function getContactStatusLabel(state: GameState): string {
  if (state.contactStatus === "open") return "КАНАЛ ОТКРЫТ";
  if (state.contactStatus === "corporate") return "КАНАЛ ПЕРЕДАН";
  return "КОНТАКТ НЕ УСТАНОВЛЕН";
}

/** Практический совет colony без автоматического выполнения действий. */
export function getAiRecommendation(state: GameState): string {
  if (state.resources.energy <= 20) {
    return "Рекомендуем запустить выработку энергии на солнечной ферме, пока не начался простой.";
  }
  const ships = state.ships ?? [];
  const orders = state.orders ?? [];
  const missions = state.missions ?? [];
  const damagedShip = ships.find(
    (ship) => ship.status === "docked" && ship.condition < 60
  );
  if (damagedShip) {
    return `Рекомендуем ремонт ${damagedShip.name} на орбитальной верфи перед дальним выходом.`;
  }
  const assignedCrew =
    orders
      .filter((order) => order.status === "active")
      .reduce((sum, order) => sum + order.crew, 0) +
    missions
      .filter((mission) => mission.status === "active")
      .reduce((sum, mission) => sum + mission.crew, 0);
  if (
    assignedCrew < state.crewTotal &&
    ships.some((ship) => ship.status === "docked")
  ) {
    return "Есть свободный экипаж и готовый корабль. Карта готова принять новое задание.";
  }
  if (orders.some((order) => order.status === "active")) {
    return "Колония работает автономно. Мы следим за ресурсами и сигналами.";
  }
  return "Экипаж свободен. Назначьте работы или выберите цель на карте.";
}

/**
 * Скрытый бонус ИИ: чем больше позитивных решений накоплено, тем сильнее
 * помощь в расчёте миссий. Точные значения readiness в интерфейс не выводятся.
 */
export function getAiRewardMultiplier(state: GameState): number {
  const positiveScore = (
    ["cooperation", "responsibility", "wisdom", "humanity"] as const
  ).reduce((sum, axis) => sum + Math.max(0, state.readiness?.[axis] ?? 0), 0);
  return 1 + Math.min(0.15, positiveScore * 0.005);
}
