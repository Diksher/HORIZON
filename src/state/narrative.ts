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

export interface MissionOutcomeContext {
  targetId: string;
  /** Состояние корабля после износа миссии (0–100). */
  shipCondition: number;
  /** Сколько He-3 удержала корпорация с этого груза. */
  heliumTaxed?: number;
}

const DEEP_TARGETS: Record<string, string> = {
  "deep-relay": "первый выход за окололунное пространство",
  "kuiper-belt": "дальний выход к ледяным телам",
  titan: "исследование большого спутника",
  "outer-relay": "дальняя линия связи",
};

/** ИИ комментирует завершённую миссию, не требуя дополнительного клика. */
export function notifyMissionCompleted(
  state: GameState,
  targetName: string,
  shipName: string,
  context?: MissionOutcomeContext
): void {
  const tax = context?.heliumTaxed ?? 0;
  const condition = context?.shipCondition;
  const deepNote = context ? DEEP_TARGETS[context.targetId] : undefined;
  let text = `Данные с «${targetName}» получены. ${shipName} вернулся. Мы добавили их в общий архив.`;
  let tone: AiMessage["tone"] = "info";

  if (deepNote && state.contactStatus === "open") {
    text =
      `«${targetName}» — ${deepNote}. ${shipName} вернулся. ` +
      `Мы передали данные всем: пусть дальний космос остаётся общим.`;
    tone = "good";
  } else if (deepNote) {
    text =
      `«${targetName}» — ${deepNote}. ${shipName} вернулся. ` +
      `Так далеко мы ещё не заходили.`;
    tone = "good";
  } else if (condition !== undefined && condition < 40) {
    text =
      `«${targetName}» завершена, но ${shipName} вернулся изношенным ` +
      `(состояние около ${Math.round(condition)}%). Рекомендуем ремонт перед следующим выходом.`;
    tone = "warn";
  } else if (tax > 0) {
    text =
      `Груз с «${targetName}» принят. Доля «Авроры» удержана по контракту. ` +
      `Остальное — в общем архиве колонии.`;
    tone = "warn";
  } else if (state.contactStatus === "corporate") {
    text =
      `Данные с «${targetName}» получены. Канал принадлежит корпорации, ` +
      `но экипаж ${shipName} вернулся целым — и это тоже результат.`;
  } else if ((state.readiness?.cooperation ?? 0) >= 6) {
    text =
      `Слаженная работа: «${targetName}» завершена без лишних пауз. ` +
      `${shipName} вернулся по расчёту.`;
    tone = "good";
  }
  addAiMessage(state, text, "ai", tone);
}

/** ИИ отмечает завершение верфи: новый корабль или обслуженный борт. */
export function notifyShipyardCompleted(
  state: GameState,
  title: string,
  shipName: string
): void {
  const docked = (state.ships ?? []).filter((ship) => ship.status === "docked").length;
  const text =
    docked > 1
      ? `${title}: ${shipName} готов. У нас ${docked} готовых борта — карта ждёт следующего решения.`
      : `${title}: ${shipName} готов к выходу. Мы обновили расчёты маршрутов.`;
  addAiMessage(state, text, "ai", "good");
}

/**
 * Редкие предупреждения ИИ о перегрузке колонии: энергодефицит или
 * остановившийся модуль. Вызывается только на границах смен, не чаще
 * одного сообщения в сол, чтобы не забивать канал.
 */
export function notifyColonyStrain(state: GameState, reason: string): void {
  const recent = (state.aiMessages ?? []).slice(-6).reverse();
  const sameSolStrain = recent.some(
    (message) =>
      message.sol === state.sol &&
      (message.text.includes("энергодефицит") ||
        message.text.includes("модуль остановился") ||
        message.text.includes("Энергия на нуле"))
  );
  if (sameSolStrain) return;
  if (reason === "brownout") {
    addAiMessage(
      state,
      `Энергия на нуле. Работы встали, но экипаж цел. Мы держим свет на командном модуле и ждём запуска солнечной фермы.`,
      "ai",
      "warn"
    );
  } else {
    addAiMessage(
      state,
      `Один из модулей остановился: ${reason}. Мы рекомендуем осмотр и ТО — база должна дышать ровно.`,
      "ai",
      "warn"
    );
  }
}

export function getContactStatusLabel(state: GameState): string {
  if (state.contactStatus === "open") return "КАНАЛ ОТКРЫТ";
  if (state.contactStatus === "corporate") return "КАНАЛ ПЕРЕДАН";
  return "КОНТАКТ НЕ УСТАНОВЛЕН";
}

export interface ReadinessModifiers {
  /** Множитель груза миссий (помощь ИИ в расчёте маршрута). */
  rewardMultiplier: number;
  /** Множитель длительности миссий (слаженность экипажа). <1 — быстрее. */
  missionTimeMultiplier: number;
  /** Множитель длительности работ верфи (логистика и опыт). <1 — быстрее. */
  shipyardTimeMultiplier: number;
  /** Множитель износа модулей базы (забота и дисциплина). <1 — медленнее. */
  wearMultiplier: number;
  /** Множитель базовой добычи и выработки (вдохновение экипажа). */
  yieldMultiplier: number;
  /** Снижение износа корабля за миссию в пунктах состояния (предвидение). */
  shipWearReduction: number;
  /** Доля He-3 с каждого груза, удерживаемая корпорацией (0–1). */
  heliumTaxRate: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * M6: скрытые шкалы дают длительные качественные последствия.
 * Числа не выводятся в интерфейс; UI показывает только качественные строки.
 */
export function getReadinessModifiers(state: GameState): ReadinessModifiers {
  const readiness = state.readiness ?? {
    cooperation: 0,
    responsibility: 0,
    wisdom: 0,
    humanity: 0,
  };
  const cooperation = readiness.cooperation ?? 0;
  const responsibility = readiness.responsibility ?? 0;
  const wisdom = readiness.wisdom ?? 0;
  const humanity = readiness.humanity ?? 0;

  const rewardBonus = (() => {
    const positive =
      Math.max(0, cooperation) +
      Math.max(0, responsibility) +
      Math.max(0, wisdom) +
      Math.max(0, humanity);
    const base = Math.min(0.15, positive * 0.005);
    if (state.contactStatus === "corporate") return 0;
    if (state.corporationDeal === "accepted") return base * 0.5;
    return base;
  })();

  const missionTimeMultiplier =
    1 -
    Math.min(0.15, Math.max(0, cooperation) * 0.015) +
    (cooperation < 0 ? Math.min(0.1, -cooperation * 0.01) : 0);
  const shipyardTimeMultiplier =
    (state.corporationDeal === "accepted" || state.contactStatus === "corporate"
      ? 0.9
      : 1) *
    (1 -
      Math.min(0.1, Math.max(0, cooperation) * 0.01) +
      (cooperation < 0 ? Math.min(0.08, -cooperation * 0.008) : 0));
  const wearMultiplier =
    1 -
    Math.min(0.3, Math.max(0, responsibility) * 0.03) +
    (responsibility < 0 ? Math.min(0.2, -responsibility * 0.02) : 0);
  const yieldMultiplier =
    1 +
    Math.min(0.2, Math.max(0, humanity) * 0.02) -
    (humanity < 0 ? Math.min(0.15, -humanity * 0.015) : 0);
  const shipWearReduction = Math.min(
    4,
    Math.floor(Math.max(0, wisdom) / 2)
  );
  const heliumTaxRate =
    state.contactStatus === "corporate"
      ? 0.25
      : state.corporationDeal === "accepted"
        ? 0.15
        : 0;

  return {
    rewardMultiplier: 1 + rewardBonus,
    missionTimeMultiplier: clamp(missionTimeMultiplier, 0.8, 1.2),
    shipyardTimeMultiplier: clamp(shipyardTimeMultiplier, 0.8, 1.2),
    wearMultiplier: clamp(wearMultiplier, 0.6, 1.3),
    yieldMultiplier: clamp(yieldMultiplier, 0.85, 1.25),
    shipWearReduction,
    heliumTaxRate,
  };
}

/** Качественные строки последствий для панели «Система» (без чисел). */
export function getConsequenceLines(state: GameState): string[] {
  const modifiers = getReadinessModifiers(state);
  const lines: string[] = [];
  const readiness = state.readiness ?? {
    cooperation: 0,
    responsibility: 0,
    wisdom: 0,
    humanity: 0,
  };
  if ((readiness.cooperation ?? 0) >= 4) {
    lines.push("Экипаж слажен: миссии и верфь работают быстрее.");
  } else if ((readiness.cooperation ?? 0) <= -2) {
    lines.push("В экипаже разлад: сроки выходов растягиваются.");
  }
  if ((readiness.responsibility ?? 0) >= 4) {
    lines.push("Забота о базе: модули изнашиваются медленнее.");
  } else if ((readiness.responsibility ?? 0) <= -2) {
    lines.push("Дисциплина хромает: износ базы ускорен.");
  }
  if ((readiness.wisdom ?? 0) >= 4) {
    lines.push("Прогноз точен: корабли возвращаются целее.");
  }
  if ((readiness.humanity ?? 0) >= 4) {
    lines.push("Экипаж вдохновлён: добыча и выработка повышены.");
  } else if ((readiness.humanity ?? 0) <= -2) {
    lines.push("Люди устали: отдача базовых работ снижена.");
  }
  if (modifiers.heliumTaxRate > 0) {
    const share =
      state.contactStatus === "corporate"
        ? "четверть He-3 с каждого груза"
        : "часть He-3 с каждого груза";
    const paid = Math.floor(state.corporateTributePaid ?? 0);
    lines.push(
      paid > 0
        ? `Контракт «Авроры»: корпорация удерживает ${share}. Уже передано: ${paid} He-3.`
        : `Контракт «Авроры»: корпорация будет удерживать ${share}.`
    );
  } else if (state.corporationDeal === "declined") {
    lines.push("Канал остаётся общим: корпоративной доли нет.");
  }
  if (state.contactStatus === "open") {
    lines.push("Контакт открыт: дальние цели отвечают чаще и точнее.");
  } else if (state.contactStatus === "corporate") {
    lines.push("Канал передан: помощь ИИ почти не чувствуется, но логистика корпорации ускоряет верфь.");
  }
  if (lines.length === 0) {
    lines.push("Последствия решений ещё не проявились. Колония наблюдает.");
  }
  return lines;
}

/** Практический совет colony без автоматического выполнения действий. */
export function getAiRecommendation(state: GameState): string {
  if (state.resources.energy <= 20) {
    return "Рекомендуем запустить выработку энергии на солнечной ферме, пока не начался простой.";
  }
  const offlineFacility = (state.facilities ?? []).find(
    (facility) => facility.status === "offline"
  );
  if (offlineFacility) {
    return `Модуль «${offlineFacility.name}» остановился. Рекомендуем осмотр, затем ТО — база должна дышать ровно.`;
  }
  const attentionFacility = (state.facilities ?? []).find(
    (facility) => facility.status === "attention" && facility.condition < 55
  );
  const ships = state.ships ?? [];
  const orders = state.orders ?? [];
  const missions = state.missions ?? [];
  const damagedShip = ships.find(
    (ship) => ship.status === "docked" && ship.condition < 60
  );
  if (damagedShip) {
    return `Рекомендуем ремонт ${damagedShip.name} на орбитальной верфи перед дальним выходом.`;
  }
  if (attentionFacility && (state.readiness?.responsibility ?? 0) < 4) {
    return `Модуль «${attentionFacility.name}» требует внимания. Плановое ТО сейчас дешевле аварийного позже.`;
  }
  if (
    state.corporationDeal === "accepted" &&
    getReadinessModifiers(state).heliumTaxRate > 0
  ) {
    const activeDeep = missions.some((mission) => mission.status === "active");
    if (!activeDeep && ships.some((ship) => ship.status === "docked")) {
      return "Учитывайте долю «Авроры» в He-3 при планировании дальних рейсов: короткие выходы дают чище результат.";
    }
  }
  if (state.contactStatus === "open") {
    const doneCount = missions.filter((mission) => mission.status === "done").length;
    if (doneCount > 0 && ships.some((ship) => ship.status === "docked")) {
      return "Канал открыт всему человечеству. Дальние ретрансляторы отвечают — можно готовить следующий выход.";
    }
  }
  if (state.contactStatus === "corporate") {
    return "Канал передан, но база остаётся нашей. Держите энергию и состояние модулей — автономность теперь важнее.";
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
 * помощь в расчёте миссий. Контракт с корпорацией глушит помощь.
 * Точные значения readiness в интерфейс не выводятся.
 */
export function getAiRewardMultiplier(state: GameState): number {
  return getReadinessModifiers(state).rewardMultiplier;
}
