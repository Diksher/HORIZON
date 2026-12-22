import { describe, expect, it } from "vitest";
import { ENERGY_CAP, createInitialState, type GameState } from "../src/state/store";
import {
  NARRATIVE_EVENTS,
  getAiRecommendation,
  getAiRewardMultiplier,
  getContactStatusLabel,
  getCurrentNarrativeEvent,
  getNextNarrativeHint,
  nameAi,
  notifyMissionCompleted,
  resolveNarrativeChoice,
} from "../src/state/narrative";

function state(): GameState {
  return createInitialState();
}

function completedMission(targetId: string) {
  return {
    id: `mission-${targetId}`,
    shipId: "ship-survey-1",
    targetId,
    title: targetId,
    crew: 1,
    durationMs: 1,
    remainingMs: 0,
    progressMs: 1,
    status: "done" as const,
  };
}

describe("имя канала ИИ", () => {
  it("принимает имя и приводит пробелы в порядок", () => {
    const s = state();
    expect(nameAi(s, "  Нора   Разум ")).toBe(true);
    expect(s.aiName).toBe("Нора Разум");
    expect(s.aiMessages.at(-1)).toMatchObject({ speaker: "system", tone: "good" });
    expect(s.aiMessages.at(-1)!.text).toContain("Нора Разум");
    expect(s.lastReport).toContain("Нора Разум");
  });

  it("повторное имя переименовывает канал", () => {
    const s = state();
    nameAi(s, "Нора");
    const before = s.aiMessages.length;
    expect(nameAi(s, "Ада")).toBe(true);
    expect(s.aiName).toBe("Ада");
    expect(s.aiMessages).toHaveLength(before + 1);
    expect(s.aiMessages.at(-1)!.text).toContain("теперь называется");
  });

  it("отклоняет пустое и слишком длинное имя", () => {
    const s = state();
    expect(nameAi(s, "   ")).toBe(false);
    expect(nameAi(s, "x".repeat(25))).toBe(false);
    expect(s.aiName).toBeNull();
    expect(s.lastReport).toContain("от 1 до 24");
    expect(nameAi(s, "x".repeat(24))).toBe(true);
  });

  it("журнал диалога ограничен тридцатью сообщениями", () => {
    const s = state();
    for (let i = 0; i < 40; i += 1) notifyMissionCompleted(s, `Цель ${i}`, "Горизонт-1");
    expect(s.aiMessages).toHaveLength(30);
    expect(s.aiMessages.at(-1)!.text).toContain("Цель 39");
  });
});

describe("цепочка испытания на право контакта", () => {
  it("события идут строго по порядку", () => {
    const s = state();
    expect(getCurrentNarrativeEvent(s)?.id).toBe("first-signal");

    expect(resolveNarrativeChoice(s, "listen")).toBe(true);
    expect(getCurrentNarrativeEvent(s)?.id).toBe("signal-analysis");
    expect(resolveNarrativeChoice(s, "share")).toBe(true);

    // Корпорация ждёт второго сола или первой миссии.
    expect(getCurrentNarrativeEvent(s)).toBeUndefined();
    expect(getNextNarrativeHint(s)).toContain("миссию");

    s.sol = 2;
    expect(getCurrentNarrativeEvent(s)?.id).toBe("corporation-offer");
    expect(resolveNarrativeChoice(s, "refuse-corporate")).toBe(true);

    // Контакт — после пятого сола или дальнего ретранслятора.
    expect(getCurrentNarrativeEvent(s)).toBeUndefined();
    expect(getNextNarrativeHint(s)).toContain("Внешний ретранслятор");
    s.missions.push(completedMission("outer-relay"));
    expect(getCurrentNarrativeEvent(s)?.id).toBe("contact-test");
  });

  it("миссия открывает предложение корпорации раньше второго сола", () => {
    const s = state();
    resolveNarrativeChoice(s, "secure");
    resolveNarrativeChoice(s, "analyze");
    expect(getCurrentNarrativeEvent(s)).toBeUndefined();
    s.missions.push(completedMission("lunar-orbit"));
    expect(getCurrentNarrativeEvent(s)?.id).toBe("corporation-offer");
  });

  it("решение применяется один раз и не принимает чужие варианты", () => {
    const s = state();
    expect(resolveNarrativeChoice(s, "share")).toBe(false);
    expect(resolveNarrativeChoice(s, "unknown")).toBe(false);
    expect(s.resolvedEvents).toHaveLength(0);

    expect(resolveNarrativeChoice(s, "listen")).toBe(true);
    expect(s.resolvedEvents).toEqual(["first-signal"]);
    expect(s.readiness).toEqual({
      cooperation: 1,
      responsibility: 0,
      wisdom: 1,
      humanity: 0,
    });
    expect(resolveNarrativeChoice(s, "listen")).toBe(false);
    expect(s.readiness.cooperation).toBe(1);
    expect(s.lastReport).toContain("недоступен");
  });

  it("записывает в диалог выбор колонии и ответ ИИ", () => {
    const s = state();
    const before = s.aiMessages.length;
    resolveNarrativeChoice(s, "listen");
    expect(s.aiMessages).toHaveLength(before + 2);
    expect(s.aiMessages.at(-2)).toMatchObject({ speaker: "colony", tone: "info" });
    expect(s.aiMessages.at(-1)!.speaker).toBe("ai");
    expect(s.aiMessages.at(-1)!.tone).toBe("good");
    expect(s.log.at(-1)!.text).toContain("Сигнал без адресата");
  });

  it("ресурсные последствия решений ограничены пределом энергии", () => {
    const s = state();
    s.resources.energy = ENERGY_CAP - 5;
    resolveNarrativeChoice(s, "secure");
    expect(s.resources.energy).toBe(ENERGY_CAP);
    expect(s.readiness).toMatchObject({ responsibility: 1, humanity: 1 });
  });

  it("корпоративный контракт даёт ресурсы и меняет статус", () => {
    const s = state();
    resolveNarrativeChoice(s, "listen");
    resolveNarrativeChoice(s, "share");
    s.sol = 2;
    const regolith = s.resources.regolith;
    expect(resolveNarrativeChoice(s, "accept-corporate")).toBe(true);
    expect(s.corporationDeal).toBe("accepted");
    expect(s.resources.regolith).toBe(regolith + 60);
    expect(s.resources.helium3).toBe(14);
    expect(s.readiness).toMatchObject({ humanity: -1, cooperation: 2 });
    expect(s.aiMessages.at(-1)!.tone).toBe("warn");
  });

  it("контакт можно открыть, оставить для диалога или передать", () => {
    const open = state();
    resolveNarrativeChoice(open, "listen");
    resolveNarrativeChoice(open, "analyze");
    open.sol = 2;
    resolveNarrativeChoice(open, "negotiate");
    open.sol = 5;
    expect(resolveNarrativeChoice(open, "open-contact")).toBe(true);
    expect(open.contactStatus).toBe("open");
    expect(getContactStatusLabel(open)).toBe("КАНАЛ ОТКРЫТ");
    expect(getCurrentNarrativeEvent(open)).toBeUndefined();
    expect(getNextNarrativeHint(open)).toContain("Сэндбокс продолжается");

    const corporate = state();
    resolveNarrativeChoice(corporate, "listen");
    resolveNarrativeChoice(corporate, "analyze");
    corporate.sol = 2;
    resolveNarrativeChoice(corporate, "accept-corporate");
    corporate.sol = 5;
    expect(resolveNarrativeChoice(corporate, "corporate-contact")).toBe(true);
    expect(corporate.contactStatus).toBe("corporate");
    expect(corporate.corporationDeal).toBe("accepted");
    expect(getContactStatusLabel(corporate)).toBe("КАНАЛ ПЕРЕДАН");
    expect(getNextNarrativeHint(corporate)).toContain("Сэндбокс продолжается");
  });

  it("после цепочки новых сигналов нет", () => {
    const s = state();
    s.resolvedEvents = NARRATIVE_EVENTS.map((event) => event.id);
    expect(getCurrentNarrativeEvent(s)).toBeUndefined();
    expect(getNextNarrativeHint(s)).toBe("Новых сигналов нет. Колония продолжает работу.");
    expect(resolveNarrativeChoice(s, "listen")).toBe(false);
  });
});

describe("скрытая помощь ИИ", () => {
  it("растёт от позитивных решений и ограничена 15%", () => {
    const s = state();
    expect(getAiRewardMultiplier(s)).toBe(1);
    s.readiness = { cooperation: 4, responsibility: 6, wisdom: 0, humanity: 0 };
    expect(getAiRewardMultiplier(s)).toBeCloseTo(1.05, 10);
    s.readiness = { cooperation: 100, responsibility: 0, wisdom: 0, humanity: 0 };
    expect(getAiRewardMultiplier(s)).toBe(1.15);
    s.readiness = { cooperation: -10, responsibility: -3, wisdom: 0, humanity: 0 };
    expect(getAiRewardMultiplier(s)).toBe(1);
  });

  it("совет зависит от состояния колонии", () => {
    const s = state();
    s.resources.energy = 10;
    expect(getAiRecommendation(s)).toContain("выработку энергии");

    const calm = state();
    calm.ships[0].condition = 40;
    expect(getAiRecommendation(calm)).toContain("ремонт");

    const idle = state();
    expect(getAiRecommendation(idle)).toContain("Карта готова");

    idle.orders.push({
      id: "order-1",
      facilityId: "extractor",
      kind: "extractRegolith",
      title: "Добыча реголита",
      crew: 6,
      shiftsTotal: 2,
      shiftsLeft: 2,
      progressMs: 0,
      produced: 0,
      repeat: true,
      status: "active",
    });
    expect(getAiRecommendation(idle)).toContain("автономно");
  });
});
