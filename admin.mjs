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

function registeredTeams(teams, { busy, editingTacticsId, editingDetailsId }) {
  return `<section class="panel admin-teams">
    <div class="panel-title"><h2>등록된 공용 팀</h2><span class="formation-chip">${teams.length}팀</span></div>
    ${teams.length ? `<ul>${teams.map((team) => `<li>${crest(team)}
      <div class="admin-team-identity"><strong>${esc(team.name)}</strong><small>${esc(team.league || "관리자 등록")} · ${esc(team.formation)} · ${esc(TACTICS[team.tactic]?.name)}</small></div>
      <div class="admin-team-actions">
        <button class="btn quiet" type="button" data-action="admin-edit-details" data-id="${esc(team.id)}" aria-label="${esc(team.name)} 색상·선수 이름 수정" aria-pressed="${team.id === editingDetailsId}"${busy ? " disabled" : ""}>색상·선수 이름</button>
        <button class="btn quiet" type="button" data-action="admin-edit-tactics" data-id="${esc(team.id)}" aria-label="${esc(team.name)} 전술 수정" aria-pressed="${team.id === editingTacticsId}"${busy ? " disabled" : ""}>전술 수정</button>
      </div>
    </li>`).join("")}</ul>` : '<p class="admin-note">등록된 공용 팀이 없어요.</p>'}
  </section>`;
}

function detailsForm(team, busy, draft) {
  const changes = draft?.id === team.id ? draft : undefined;
  const draftNames = new Map((changes?.players ?? []).map(({ id, name }) => [id, name]));
  const draftColor = changes?.color ?? team.color;
  const color = /^#[\da-f]{6}$/i.test(draftColor) ? draftColor : defaultColor;
  return `<section class="panel admin-details" id="admin-details-panel" aria-labelledby="admin-details-title">
    <div class="panel-title">
      ${crest(team)}
      <div><h2 id="admin-details-title">${esc(team.name)} 명단 수정</h2><p>공용 팀의 대표 색상과 선수 이름을 수정해요.</p></div>
    </div>
    <form data-form="admin-details" data-id="${esc(team.id)}">
      <fieldset class="admin-fieldset"${busy ? " disabled" : ""}>
        <label class="admin-field admin-details-color">팀 색상<input type="color" name="color" value="${color}"></label>
        <div class="admin-details-roster">
          <h3>선수 이름</h3>
          <ul class="admin-details-list">
            ${team.players.map((player, index) => {
              const label = [player.shirtNumber ? `${player.shirtNumber}번` : "", player.position].filter(Boolean).join(" · ");
              return `<li><label class="admin-details-player">
                <span>${esc(label || `선수 ${index + 1}`)}</span>
                <input name="playerName" data-player-id="${esc(player.id)}" aria-label="${esc(`${index + 1}번째 선수, ${player.name} 이름`)}" maxlength="48" autocomplete="off" required value="${esc(draftNames.get(player.id) ?? player.name)}">
              </label></li>`;
            }).join("")}
          </ul>
        </div>
        <div class="admin-tactics-actions">
          <button class="btn quiet" type="button" data-action="admin-cancel-details">닫기</button>
          <button class="btn primary" type="submit">${busy ? "저장 중…" : "명단 저장"}</button>
        </div>
      </fieldset>
    </form>
  </section>`;
}

function tacticsForm(team, busy) {
  const formation = Object.keys(FORMATIONS).map((name) => [name, name]);
  const tactics = Object.entries(TACTICS).map(([code, { name }]) => [code, name]);
  const sources = [...(team.tacticsSource?.formation ?? []), ...(team.tacticsSource?.style ?? [])];
  return `<section class="panel" id="admin-tactics-panel">
    <div class="panel-title"><div><h2>${esc(team.name)} 전술 수정</h2><p>이 팀을 상대할 때 적용되는 기본 포메이션과 전술이에요.</p></div></div>
    ${sources.length ? `<ul class="admin-tactics-sources">${[...new Map(sources.map((source) => [source.url, source])).values()].map(({ url, label, date }) =>
      `<li><a class="text-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(date)} · ${esc(label)}</a></li>`).join("")}</ul>` : ""}
    <form data-form="admin-tactics" data-id="${esc(team.id)}">
      <fieldset class="admin-fieldset"${busy ? " disabled" : ""}>
        <div class="admin-meta-grid">
          <label class="admin-field">포메이션<select name="formation">${options(formation, team.formation)}</select></label>
          <label class="admin-field">전술<select name="tactic">${options(tactics, team.tactic)}</select></label>
        </div>
        <label class="admin-field">전술 분석 메모<textarea name="tacticalNote" rows="3" maxlength="380">${esc(team.tacticalNote ?? "")}</textarea></label>
        <div class="admin-tactics-actions">
          <button class="btn quiet" type="button" data-action="admin-cancel-tactics">닫기</button>
          <button class="btn primary" type="submit">전술 저장</button>
        </div>
      </fieldset>
    </form>
  </section>`;
}

function adminSignIn({ access, busy, googleConfigured }) {
  if (!access?.pinAvailable) return `<form data-form="admin-auth" class="admin-auth">
    <label class="admin-field">관리자 코드<input name="token" type="password" autocomplete="off" spellcheck="false" required></label>
    <button type="submit" class="btn primary"${busy ? " disabled" : ""}>관리 시작</button></form>`;
  if (!access.signedIn) return googleConfigured
    ? '<p class="admin-note">관리자 Google 계정으로 로그인한 뒤 PIN을 입력하세요.</p><a class="btn primary" href="/api/auth/google/start?returnTo=%23admin">Google로 로그인</a>'
    : '<p class="admin-note">Google 로그인을 연결하면 관리자 PIN을 사용할 수 있어요.</p>';
  if (!access.owner && !access.canSetup) return '<p class="admin-note">이 Google 계정에는 관리자 권한이 없어요.</p>';
  return `<form data-form="${access.owner ? "admin-pin" : "admin-pin-setup"}" class="admin-auth">
    ${access.owner ? "" : '<p class="admin-note">처음 한 번은 Render 관리자 코드로 이 Google 계정을 연결하세요.</p><label class="admin-field">기존 Render 관리자 코드<input name="token" type="password" autocomplete="off" required></label>'}
    <label class="admin-field">관리자 PIN<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" required></label>
    <button type="submit" class="btn primary"${busy ? " disabled" : ""}>${access.owner ? "관리 시작" : "관리자 계정 연결"}</button></form>`;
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

const bulkPageSize = 20;

export function adminBulkPage({ groups = [], query = "", page = 0 } = {}) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matching = groups.filter(({ team }) => {
    const text = `${team.name} ${team.league} ${team.season ?? ""}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const pages = Math.max(1, Math.ceil(matching.length / bulkPageSize));
  const current = Math.max(0, Math.min(page, pages - 1));
  return { groups: matching.slice(current * bulkPageSize, (current + 1) * bulkPageSize), page: current, total: matching.length, pages };
}

function bulkSelection(bulk, groups) {
  const selected = new Set(bulk.selectedIds);
  const full = selected.size >= bulk.limit;
  return { selected, full, canSelectPage: !full && groups.some(({ id, errors }) => !errors.length && !selected.has(id)) };
}

export function syncAdminBulkSelection(container, bulk) {
  const section = container.querySelector(".admin-bulk-import");
  if (!section) return;
  const { selected, full, canSelectPage } = bulkSelection(bulk, adminBulkPage(bulk).groups);
  for (const input of section.querySelectorAll('[data-control="admin-bulk-team"]')) {
    input.checked = selected.has(input.value);
    input.disabled = input.hasAttribute("data-bulk-invalid") || (full && !input.checked);
  }
  const count = section.querySelector("[data-bulk-count]");
  if (count) count.textContent = `선택 ${selected.size}/${bulk.limit}팀`;
  const selectPage = section.querySelector('[data-action="admin-bulk-select-all"]');
  if (selectPage) selectPage.disabled = !canSelectPage;
  for (const button of section.querySelectorAll('[data-action="admin-bulk-clear"], [data-action="admin-bulk-submit"]')) {
    button.disabled = !selected.size;
  }
}

function bulkTeamRow({ id, team, warnings = [], errors = [], registered }, { selected, full, opened, positions }) {
  const checked = selected.has(id);
  const invalid = errors.length > 0;
  return `<li class="admin-bulk-team">
    <label class="admin-bulk-team-choice"><input type="checkbox" data-control="admin-bulk-team" value="${esc(id)}"
      ${checked ? "checked" : ""}${invalid ? " data-bulk-invalid" : ""}${invalid || (full && !checked) ? " disabled" : ""}>
      <span><strong>${esc(team.name)}</strong><small>${esc(team.league)} · 선수 ${team.players.length}명</small></span>
    </label>
    ${invalid || warnings.length ? `<ul class="admin-bulk-notes">
      ${errors.map((issue) => `<li class="admin-bulk-issue">${esc(issue)}</li>`).join("")}
      ${warnings.map((issue) => `<li>${esc(issue)}</li>`).join("")}
    </ul>` : ""}
    ${team.players.length ? `<details class="admin-bulk-preview" data-bulk-team-id="${esc(id)}"${opened.has(id) ? " open" : ""}>
      <summary>선수 명단 보기</summary>
      <ul>${team.players.map((player, index) => `<li><span class="admin-bulk-shirt" aria-label="${player.shirtNumber ? `등번호 ${esc(player.shirtNumber)}번` : "등번호 자동 배정"}">${esc(player.shirtNumber ?? "자동")}</span>
        <span>${esc(player.name)}</span>
        <select data-control="admin-bulk-position" data-id="${esc(id)}" data-index="${index}"
          aria-label="${esc(player.name)} 포지션"${registered ? " disabled" : ""}>${options(positions, player.position)}</select></li>`).join("")}</ul>
    </details>` : ""}
  </li>`;
}

function bulkRosterForm(bulk, busy) {
  const { groups, page, total, pages } = adminBulkPage(bulk);
  const { selected, full, canSelectPage } = bulkSelection(bulk, groups);
  const opened = new Set(bulk.openIds);
  const positions = Object.entries(POSITIONS).map(([code, name]) => [code, `${code} · ${name}`]);
  return `<section class="panel admin-bulk-import" aria-labelledby="admin-bulk-title">
    <div class="panel-title"><h2 id="admin-bulk-title">명단 일괄 불러오기</h2></div>
    <fieldset class="admin-fieldset"${busy ? " disabled" : ""}>
      <label class="admin-field">시즌 명단 CSV<input type="file" name="rosterCsv" accept=".csv,text/csv" data-control="admin-bulk-file" aria-describedby="admin-bulk-help"></label>
      <p id="admin-bulk-help" class="admin-note">공용 팀 명단 CSV를 선택한 뒤 등록할 팀을 고르세요.</p>
      ${bulk.fileName ? `<div class="admin-bulk-file-name">불러온 파일 <strong>${esc(bulk.fileName)}</strong></div>
        ${bulk.groups.length ? `<label class="admin-field">팀·리그 검색<input type="search" data-control="admin-bulk-query" value="${esc(bulk.query)}" placeholder="예: Arsenal, Premier League" autocomplete="off" maxlength="120"></label>
          <div class="admin-bulk-toolbar"><span class="admin-note" role="status">${total}팀 표시</span>
            <div><button class="btn quiet" type="button" data-action="admin-bulk-select-all"${canSelectPage ? "" : " disabled"}>이 페이지 선택</button>
              <button class="btn quiet" type="button" data-action="admin-bulk-clear"${selected.size ? "" : " disabled"}>선택 해제</button></div></div>
          ${groups.length ? `<ul class="admin-bulk-groups" aria-label="불러온 팀 명단">${groups.map((group) => bulkTeamRow(group, { selected, full, opened, positions })).join("")}</ul>`
            : '<p class="admin-note">검색 조건에 맞는 팀이 없어요.</p>'}
          ${pages > 1 ? `<nav class="admin-bulk-pages" aria-label="명단 페이지 이동">
            <button class="btn quiet" type="button" data-action="admin-bulk-prev-page"${page === 0 ? " disabled" : ""}>이전</button>
            <span class="admin-note">${page + 1} / ${pages} 페이지</span>
            <button class="btn quiet" type="button" data-action="admin-bulk-next-page"${page === pages - 1 ? " disabled" : ""}>다음</button></nav>` : ""}
          <div class="admin-bulk-footer"><span class="admin-note" data-bulk-count role="status">선택 ${selected.size}/${bulk.limit}팀</span>
            <button class="btn primary" type="button" data-action="admin-bulk-submit"${selected.size ? "" : " disabled"}>선택한 팀 등록</button></div>`
          : '<p class="admin-note">이 파일에서 더 등록할 팀이 없어요.</p>'}` : ""}
    </fieldset>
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

export function renderAdmin({ connected, authenticated, busy, error, success, footballAvailable, aiAvailable, review, draft, teams = [], savedTeams = [], activeTeamId, bulk, access, editingTacticsId, editingDetailsId, detailsDraft, googleConfigured }) {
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
      ${message}${adminSignIn({ access, busy, googleConfigured })}
    </section>`;
  }
  const editingTeam = teams.find(({ id }) => id === editingTacticsId);
  const detailsTeam = teams.find(({ id }) => id === editingDetailsId);
  return `${header}${message}<div class="admin-layout">
    <div class="admin-editor">${detailsTeam ? detailsForm(detailsTeam, busy, detailsDraft) : ""}${editingTeam ? tacticsForm(editingTeam, busy) : ""}${bulk ? bulkRosterForm(bulk, busy) : ""}${savedTeams.length ? savedSquads(savedTeams, activeTeamId, busy) : ""}${footballAvailable ? footballFields(busy) : ""}
      ${teamForm(draft ?? blankAdminDraft(), { busy, aiAvailable, review })}</div>
    ${registeredTeams(teams, { busy, editingTacticsId, editingDetailsId })}
  </div>`;
}
