import { getTraitEffects } from "./custom-player.mjs";
import { FOOT_LABELS, getPlayerSkills } from "./player-profiles.mjs";
import { POSITIONS } from "./squads.mjs";
import { escapeHtml as esc } from "./ui.mjs";

const SIDES = { strength: "강점", weakness: "약점" };

export function renderCustomSkills(position, player) {
  return Object.entries(getPlayerSkills(position)).map(([key, label]) => `
    <label>${esc(label)}<input type="number" name="${esc(key)}" min="1" max="99" required value="${esc(player?.[key] ?? 70)}"></label>`).join("");
}

export function renderEffectOptions(position, selected = "") {
  return '<option value="">선수 상세에만 표시</option>' + Object.entries(getTraitEffects(position)).map(([key, label]) => (
    `<option value="${esc(key)}"${key === selected ? " selected" : ""}>${esc(label)}</option>`
  )).join("");
}

function traitField(side, position, trait) {
  const label = SIDES[side];
  return `<div class="custom-trait-field">
    <div class="custom-trait-title">
      <label for="custom-${side}">${label}</label>
      <button class="btn secondary" type="button" data-action="suggest-trait" data-side="${side}">${label} 추천</button>
    </div>
    <div class="custom-trait-inputs">
      <input id="custom-${side}" name="${side}" maxlength="60" placeholder="${label} 직접 입력" value="${esc(trait?.label)}">
      <label class="custom-trait-effect">경기에서 영향을 줄 항목
        <select name="${side}Effect" aria-label="${label}이 영향을 줄 경기 항목" aria-describedby="custom-trait-help">${renderEffectOptions(position, trait?.effect)}</select>
      </label>
    </div>
    <div class="custom-trait-suggestions" data-trait-suggestions="${side}" aria-live="polite"></div>
  </div>`;
}

export function renderStyleResults({ query = "", entries = [], selected } = {}) {
  const selectedPlayer = selected ? `<div class="custom-style-selected">
    <div><strong>${esc(selected.name)}</strong><span>${esc(selected.teamName)} · ${esc(selected.position)}</span></div>
    <button class="btn quiet" type="button" data-action="clear-style-player" aria-label="${esc(selected.name)} 선택 해제">선택 해제</button>
  </div>` : "";
  if (!query.trim()) return selectedPlayer;
  if (!entries.length) return `${selectedPlayer}<p class="custom-search-note" role="status">등록된 선수 중 검색 결과가 없어요.</p>`;

  return `${selectedPlayer}<p class="custom-visually-hidden" role="status">검색 결과 ${entries.length}명</p>
    <ul class="custom-style-list" aria-label="선수 검색 결과">${entries.map((entry) => `<li>
      <button type="button" data-action="select-style-player" data-id="${esc(entry.id)}" aria-pressed="${entry.id === selected?.id}">
        <span><strong>${esc(entry.name)}</strong><small>${esc(entry.teamName)}</small></span><span class="custom-position-tag">${esc(entry.position)}</span>
      </button>
    </li>`).join("")}</ul>`;
}

export function renderTraitSuggestions(side, suggestions = []) {
  if (!suggestions.length) return '<p class="custom-search-note">추천을 만들 수 없어요. 직접 입력할 수 있습니다.</p>';
  return suggestions.map(({ label, effect }) => `
    <button class="btn secondary" type="button" data-action="apply-trait-suggestion" data-side="${esc(side)}"
      data-label="${esc(label)}" data-effect="${esc(effect)}">${esc(label)}</button>`).join("");
}

export function renderCustomForm({ player, style } = {}) {
  const position = Object.hasOwn(POSITIONS, player?.position) ? player.position : "GK";
  const positionOptions = Object.entries(POSITIONS).map(([code, label]) => (
    `<option value="${esc(code)}"${code === position ? " selected" : ""}>${esc(code)} · ${esc(label)}</option>`
  )).join("");
  const footOptions = Object.entries(FOOT_LABELS).map(([key, label]) => (
    `<option value="${esc(key)}"${key === player?.preferredFoot ? " selected" : ""}>${esc(label)}</option>`
  )).join("");

  return `<div class="custom-player-form">
    <p class="custom-form-note">${player ? "선수 상세와 다음 경기 계산에 변경사항이 반영돼요." : "새 선수는 벤치에 추가됩니다. 피치에서 배치할 자리를 선택할 수 있어요."}</p>
    <div class="form-grid custom-player-basics">
      <label>이름<input name="name" maxlength="24" required autofocus placeholder="선수 이름" value="${esc(player?.name)}"></label>
      <label>주 포지션<select name="position" required>${positionOptions}</select></label>
      <label>주발<select name="preferredFoot"><option value="">미정</option>${footOptions}</select></label>
      <label>등번호 <small>선택</small><input type="number" min="1" max="99" step="1" name="shirtNumber" inputmode="numeric" placeholder="자동 배정" value="${esc(player?.shirtNumber)}"></label>
    </div>
    <div class="form-grid custom-skills" data-skill-group="${position === "GK" ? "keeper" : "outfield"}">${renderCustomSkills(position, player)}</div>
    <section class="custom-form-section" aria-labelledby="custom-style-title">
      <h3 id="custom-style-title">비슷한 플레이 스타일 <small>선택 사항</small></h3>
      <p id="custom-style-hint" class="custom-form-note">클럽 명단에서 직접 선택해요.</p>
      <label class="custom-search-label">선수 이름 검색<input name="styleSearch" type="search" autocomplete="off" placeholder="한글 또는 영문 이름" aria-describedby="custom-style-hint"></label>
      <input type="hidden" name="styleReference" value="${esc(style?.id ?? player?.styleReference)}">
      <div data-style-results>${renderStyleResults({ selected: style })}</div>
    </section>
    <section class="custom-form-section" aria-labelledby="custom-traits-title">
      <h3 id="custom-traits-title">강점과 약점 <small>선택 사항</small></h3>
      <p id="custom-trait-help" class="custom-form-note">기본값은 적은 내용을 선수 상세에 보여줘요. ‘선방’이나 ‘골 결정력’ 같은 항목을 고르면 경기 계산에도 반영돼요.</p>
      ${traitField("strength", position, player?.customTraits?.strength)}
      ${traitField("weakness", position, player?.customTraits?.weakness)}
    </section>
  </div>`;
}
