import type { GameState, Mode } from "../state/store";

const MODES: { id: Mode; label: string }[] = [
  { id: "base", label: "БАЗА" },
  { id: "shipyard", label: "ВЕРФЬ" },
  { id: "map", label: "КАРТА" },
  { id: "system", label: "СИСТЕМА" },
];

export interface HudHandle {
  update(s: GameState): void;
}

export function mountHud(
  root: HTMLElement,
  state: GameState,
  onMode: (m: Mode) => void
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
        <div class="stat"><span>СОЛ</span><b data-sol></b></div>
        <div class="stat"><span>СТАТУС</span><b>РАЗВЁРТЫВАНИЕ</b></div>
      </div>
    </div>

    <div class="hud-right">
      <div class="panel">
        <div class="panel-h">КОНТЕКСТ</div>
        <div class="hint">Режим «БАЗА» — осмотр поселения.<br/>Верфь и карта появятся в M2–M3.</div>
      </div>
    </div>

    <div class="ai-corner">
      <span class="ai-dot"></span>
      <span class="ai-label" data-ai>СИСТЕМА</span>
    </div>

    <div class="hud-bottom">
      <div class="tabs">
        ${MODES.map((m) => `<button class="tab" data-mode="${m.id}">${m.label}</button>`).join("")}
      </div>
      <div class="alerts">// СИГНАЛ ЛАКУНА: ожидание…</div>
    </div>
  `;

  const resEls = root.querySelectorAll<HTMLElement>("[data-res]");
  const solEl = root.querySelector<HTMLElement>("[data-sol]");
  const aiEl = root.querySelector<HTMLElement>("[data-ai]");
  const tabs = root.querySelectorAll<HTMLButtonElement>("[data-mode]");

  tabs.forEach((t) => {
    t.addEventListener("click", () => onMode(t.dataset.mode as Mode));
  });

  function update(s: GameState) {
    resEls.forEach((el) => {
      const k = el.dataset.res as keyof typeof s.resources;
      el.textContent = String(Math.floor(s.resources[k]));
    });
    if (solEl) solEl.textContent = String(s.sol);
    if (aiEl) aiEl.textContent = s.aiName ?? "СИСТЕМА";
    tabs.forEach((t) => {
      t.classList.toggle("active", t.dataset.mode === s.mode);
    });
  }

  update(state);
  return { update };
}
