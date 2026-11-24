import { FORMATIONS, POSITIONS, TACTICS } from "./squads.mjs";
import { getPlayerSkills } from "./player-profiles.mjs";
import { crest, escapeHtml as esc, pageHead } from "./ui.mjs";

const defaultColor = "#4d9d73";
const minimumPlayers = 11;
const maximumPlayers = 40;

export function blankAdminPlayer(position = "CM") {
  const skills = Object.fromEntries(Object.keys(getPlayerSkills(position)).map((key) => [key, 70]));
  return { name: "", position, ...skills };
}

export function blankAdminDraft() {
  const formation = "4-3-3";
  return { name: "", short: "", league: "", formation, tactic: "balanced", color: defaultColor,
    players: FORMATIONS[formation].map(({ position }) => blankAdminPlayer(position)) };
}

export function readAdminDraft(form) {
  const fields = new FormData(form);
  const text = (key) => String(fields.get(key) ?? "").trim();
  const players = Array.from(form.querySelectorAll("[data-admin-position]"), (select) => {
    const prefix = `player.${select.dataset.adminPosition}`;
    const position = text(`${prefix}.position`);
    const values = Object.fromEntries(Object.keys(getPlayerSkills(position)).map((key) => {
      const raw = fields.get(`${prefix}.${key}`);
      return [key, raw === null ? 70 : raw === "" ? "" : Number(raw)];
    }));
    const shirt = text(`${prefix}.shirtNumber`);
    return { name: text(`${prefix}.name`), position, ...values, ...(shirt ? { shirtNumber: Number(shirt) } : {}) };
  });
  return {
    name: text("name"), short: text("short"), league: text("league"),
    formation: text("formation"), tactic: text("tactic"), color: text("color"), players,
  };
}

function options(entries, value) {
  return entries.map(([code, name]) => `<option value="${esc(code)}"${code === value ? " selected" : ""}>${esc(name)}</option>`).join("");
}

function messageMarkup(error, success) {
  if (error) return `<p class="admin-message admin-error" role="alert">${esc(error)}</p>`;
  if (success) return `<p class="admin-message admin-success" role="status">${esc(success)}</p>`;
  return "";
}

function playerFields(player, index) {
  const prefix = `player.${index}`;
  const playerNumber = index + 1;
  const positions = Object.entries(POSITIONS).map(([code, name]) => [code, `${code} · ${name}`]);
  const skillInputs = Object.entries(getPlayerSkills(player.position)).map(([key, label]) => (
    `<label class="admin-field">${label}<input name="${prefix}.${key}" type="number" min="1" max="99" value="${esc(player[key] ?? 70)}" aria-label="${playerNumber}번 선수 ${label}"></label>`
  )).join("");
  return `<li class="admin-player-row">
    <div class="admin-player-head">
      <label class="admin-field"><span>선수 ${playerNumber}</span><input name="${prefix}.name" maxlength="48" required value="${esc(player.name)}" placeholder="선수 이름"></label>
      <label class="admin-field">포지션<select name="${prefix}.position" data-admin-position="${index}" aria-label="${playerNumber}번 선수 포지션">${options(positions, player.position)}</select></label>
      <button class="btn quiet admin-remove" type="button" data-action="admin-remove-player" data-index="${index}" aria-label="${playerNumber}번 선수 줄 삭제">삭제</button>
    </div>
    <details class="admin-player-skills"><summary>능력치·등번호 설정</summary><div class="admin-skills-grid">${skillInputs}
      <label class="admin-field">등번호<input name="${prefix}.shirtNumber" type="number" min="1" max="99" step="1" value="${esc(player.shirtNumber)}" placeholder="자동 배정"></label>
    </div></details>
  </li>`;
}

function registeredTeams(teams) {
  return `<section class="panel admin-teams">
    <div class="panel-title"><h2>등록된 공용 팀</h2><span class="formation-chip">${teams.length}팀</span></div>
    ${teams.length ? `<ul>${teams.map((team) => `<li>${crest(team)}
      <div><strong>${esc(team.name)}</strong><small>${esc(team.league || "관리자 등록")} · 선수 ${team.players?.length ?? 0}명</small></div>
    </li>`).join("")}</ul>` : '<p class="admin-note">등록된 공용 팀이 없어요.</p>'}
  </section>`;
}

function footballFields(busy) {
  return `<section class="panel admin-provider">
    <div class="panel-title"><div><h2>축구 데이터로 초안 만들기</h2><p>Football-Data.org의 선수 명단을 불러온 뒤 검토할 수 있어요.</p></div></div>
    <div class="admin-provider-row">
      <label class="admin-field">Football-Data.org 팀 ID<input type="number" name="footballTeamId" min="1" step="1" inputmode="numeric" placeholder="숫자 ID"></label>
      <button class="btn secondary" type="button" data-action="admin-football-draft"${busy ? " disabled" : ""}>명단 불러오기</button>
    </div>
  </section>`;
}

function teamForm(draft, { busy, aiAvailable, review }) {
  const players = draft.players;
  const formationEntries = Object.keys(FORMATIONS).map((value) => [value, value]);
  const tactics = Object.entries(TACTICS).map(([value, tactic]) => [value, tactic.name]);
  const color = /^#[\da-f]{6}$/i.test(draft.color) ? draft.color : defaultColor;
  return `<form class="admin-team-form" data-form="admin-team">
    <fieldset class="admin-fieldset"${busy ? " disabled" : ""}>
      <section class="panel">
        <div class="panel-title"><h2>팀 정보</h2></div>
        <div class="admin-meta-grid">
          <label class="admin-field admin-team-name">팀 이름<input name="name" maxlength="60" required value="${esc(draft.name)}" placeholder="예: 한강 FC"></label>
          <label class="admin-field">팀 약칭<input name="short" maxlength="6" value="${esc(draft.short)}" placeholder="예: HFC"></label>
          <label class="admin-field">리그<input name="league" maxlength="48" value="${esc(draft.league)}" placeholder="리그 이름"></label>
          <label class="admin-field">포메이션<select name="formation">${options(formationEntries, draft.formation)}</select></label>
          <label class="admin-field">전술<select name="tactic">${options(tactics, draft.tactic)}</select></label>
          <label class="admin-field">팀 색상<input type="color" name="color" value="${color}"></label>
        </div>
      </section>
      <section class="panel">
        <div class="panel-title"><div><h2>선수 명단</h2><p>골키퍼 1명과 필드 선수 10명 이상을 입력하세요. 능력치는 선수별로 조정할 수 있어요.</p></div><span class="formation-chip">${players.length}자리</span></div>
        <ol class="admin-player-list">${players.map(playerFields).join("")}</ol>
        <button class="btn secondary admin-add" type="button" data-action="admin-add-player"${players.length >= maximumPlayers ? " disabled" : ""}>선수 추가</button>
      </section>
      ${review ? `<section class="panel admin-review" role="status"><h2>AI 구성 점검</h2><p>${esc(review)}</p></section>` : ""}
      <div class="admin-submit">
        ${aiAvailable ? `<button type="button" class="btn secondary" data-action="admin-ai-review"${players.length < minimumPlayers ? " disabled" : ""}>AI 구성 점검</button>` : ""}
        <button type="submit" class="btn primary"${players.length < minimumPlayers ? " disabled" : ""}>${busy ? "처리 중…" : "공용 팀 등록"}</button>
      </div>
    </fieldset>
  </form>`;
}

function savedSquads(savedTeams, activeTeamId, busy) {
  if (!savedTeams.length) return "";
  const entries = savedTeams.map(({ squad }) => [squad.id, squad.name]);
  return `<section class="panel admin-provider">
    <div class="panel-title"><div><h2>내 스쿼드에서 가져오기</h2><p>만들어 둔 팀을 불러와 공용 명단으로 등록할 수 있어요.</p></div></div>
    <div class="admin-provider-row">
      <label class="admin-field">저장된 팀<select name="savedTeamId">${options(entries, activeTeamId)}</select></label>
      <button class="btn secondary" type="button" data-action="admin-use-saved-team"${busy ? " disabled" : ""}>팀 가져오기</button>
    </div>
  </section>`;
}

export function renderAdmin({ connected, authenticated, busy, error, success, footballAvailable, aiAvailable, review, draft, teams = [], savedTeams = [], activeTeamId }) {
  const actions = authenticated
    ? '<a class="btn secondary" href="#squad">스쿼드에서 팀 만들기</a><button class="btn quiet" type="button" data-action="admin-logout">관리 종료</button>'
    : "";
  const header = pageHead("팀 명단 관리", "공용 팀을 등록하면 상대 선택과 클럽 명단 불러오기에 함께 표시돼요.", actions);
  const message = messageMarkup(error, success);
  if (!connected) {
    return `${header}<section class="panel admin-access">
      <div class="panel-title"><h2>서버에서 팀 관리</h2></div>
      ${message}<p class="admin-note">${busy ? "관리자 화면을 여는 중이에요." : "프로젝트 폴더의 <code>start-admin.cmd</code>를 실행하면 관리자 화면이 열려요."}</p>
    </section>`;
  }
  if (!authenticated) {
    return `${header}<section class="panel admin-access">
      <div class="panel-title"><h2>관리자 확인</h2></div>
      ${message}<form data-form="admin-auth" class="admin-auth">
        <label class="admin-field">관리자 코드<input name="token" type="password" autocomplete="off" spellcheck="false" required></label>
        <button type="submit" class="btn primary"${busy ? " disabled" : ""}>${busy ? "확인 중…" : "관리 시작"}</button>
      </form>
    </section>`;
  }
  return `${header}${message}<div class="admin-layout">
    <div class="admin-editor">${savedTeams.length ? savedSquads(savedTeams, activeTeamId, busy) : ""}${footballAvailable ? footballFields(busy) : ""}
      ${teamForm(draft ?? blankAdminDraft(), { busy, aiAvailable, review })}</div>
    ${registeredTeams(teams)}
  </div>`;
}
