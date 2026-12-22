import type { GameState } from "../state/store";
import {
  getAiRecommendation,
  getConsequenceLines,
  getContactStatusLabel,
  getCurrentNarrativeEvent,
  getNextNarrativeHint,
} from "../state/narrative";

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

function renderTranscript(state: GameState): string {
  const messages = state.aiMessages ?? [];
  if (messages.length === 0) {
    return `<div class="hint">Канал ожидает первого сообщения.</div>`;
  }
  return messages
    .slice(-8)
    .map((message) => {
      const speaker =
        message.speaker === "colony"
          ? "МЫ"
          : message.speaker === "system"
            ? "КАНАЛ"
            : state.aiName ?? "ИИ";
      return `
        <div class="ai-message-row ${message.tone}">
          <span class="ai-speaker">${escapeHtml(speaker)}</span>
          <span class="ai-message-text">${escapeHtml(message.text)}</span>
        </div>`;
    })
    .join("");
}

export function renderSystemHud(state: GameState): string {
  const event = getCurrentNarrativeEvent(state);
  const nextHint = getNextNarrativeHint(state);
  const choices = event
    ? `
      <div class="narrative-event">
        <div class="narrative-kicker">ВХОДЯЩИЙ СИГНАЛ</div>
        <div class="narrative-title">${escapeHtml(event.title)}</div>
        <div class="narrative-text">${escapeHtml(event.text)}</div>
        <div class="narrative-choices">
          ${event.choices
            .map(
              (choice) => `
                <button class="narrative-choice" data-action="ai-choice" data-choice="${choice.id}">
                  <span class="narrative-choice-label">${escapeHtml(choice.label)}</span>
                  <span class="narrative-choice-description">${escapeHtml(choice.description)}</span>
                </button>`
            )
            .join("")}
        </div>
      </div>`
    : `<div class="narrative-wait">${escapeHtml(nextHint)}</div>`;

  return `
    <div class="panel system-panel">
      <div class="panel-h">КАНАЛ СВЯЗИ</div>
      <div class="ai-identity">
        <span class="ai-dot"></span>
        <b>${escapeHtml(state.aiName ?? "СИСТЕМА")}</b>
        <span>${escapeHtml(getContactStatusLabel(state))}</span>
      </div>
      <label class="ai-name-label">
        ИМЯ ИИ
        <span class="ai-name-form">
          <input class="ai-name-input" data-ai-name-input maxlength="24" autocomplete="off" spellcheck="false" value="${escapeHtml(state.aiName ?? "")}" placeholder="Назовите канал" aria-label="Имя ИИ" />
          <button class="ai-name-button" data-action="name-ai">${state.aiName ? "СОХРАНИТЬ" : "ПОДКЛЮЧИТЬ"}</button>
        </span>
      </label>
      <div class="ai-transcript">${renderTranscript(state)}</div>
      <div class="ai-recommendation">
        <span>СОВЕТ КОЛОНИИ</span>
        <p>${escapeHtml(getAiRecommendation(state))}</p>
      </div>
      <div class="ai-consequences">
        <span>ПОСЛЕДСТВИЯ РЕШЕНИЙ</span>
        <ul>
          ${getConsequenceLines(state)
            .map((line) => `<li>${escapeHtml(line)}</li>`)
            .join("")}
        </ul>
      </div>
      ${choices}
      <div class="hint ai-privacy">Оценки готовности скрыты. Важны наши решения, а не цифры.</div>
    </div>`;
}
