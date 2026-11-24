import { FORMATIONS, POSITIONS, TACTICS, lineupCount, lineupShirtNumbers, playerShirtNumber } from "./squads.mjs";
import { FOOT_LABELS, getPlayerProfile, getPlayerSkills, getPreferredFoot } from "./player-profiles.mjs";
import { getStylePlayer } from "./custom-player.mjs";
import { canEditSquad, canManageTeam, getBenchLimit, isCustomPlayer, matchBench } from "./team-workspace.mjs";
import { positionFitRating } from "./simulation.mjs";
import { crest, escapeHtml as esc, pageHead, pitch, squadIdentity } from "./ui.mjs";

const addTeamActions = `<button class="btn primary" type="button" data-action="new-team">+ 새 팀 만들기</button>
  <button class="btn secondary" type="button" data-action="import-squad">클럽 명단 불러오기</button>`;

export function renderEmptyWorkspace(title) {
  return pageHead(title, "저장된 팀이 없어요. 새 팀을 만들거나 클럽 명단을 불러오세요.", addTeamActions);
}

export function rosterRows(squad, query = "", position = "", selectedId = "") {
  const editable = canEditSquad(squad);
  const numbers = lineupShirtNumbers(squad);
  const assigned = new Map(squad.lineup.filter(({ player }) => Boolean(player)).map((slot) => [slot.player.id, slot]));
  const benchIds = new Set(matchBench(squad).map(({ id }) => id));
  const roster = [...squad.lineup.map((slot) => slot.player).filter(Boolean), ...squad.reserve];
  if (!roster.length) return '<p class="empty-state">아직 등록한 선수가 없어요.</p>';
  const players = roster
    .filter((player) => player.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
      && (!position || player.position === position));
  if (!players.length) return '<p class="empty-state">조건에 맞는 선수가 없어요.</p>';
  return players.map((player) => {
    const slot = assigned.get(player.id);
    const number = slot ? numbers[slot.slotId] : playerShirtNumber(player);
    const shirt = number ? ` · ${number}번` : "";
    const role = slot ? "선발" : benchIds.has(player.id) ? "벤치" : "대기 명단";
    const mismatched = slot && slot.position !== player.position;
    const placement = mismatched ? ` · ${esc(slot.position)} 배치` : "";
    const rating = mismatched ? positionFitRating(player, slot.position) : player.rating;
    return `<button type="button" class="player-row${selectedId === player.id ? " selected" : ""}"
    data-action="choose-player" data-player="${esc(player.id)}" draggable="${editable}" aria-pressed="${selectedId === player.id}">
    <span class="position-tag">${esc(player.position)}</span><span class="player-row-name">${esc(player.name)}<small>${role}${placement}${shirt}</small></span>
    <strong${mismatched ? ' class="position-fit-rating" title="배치 능력치"' : ""}>${esc(rating)}</strong>
  </button>`;
  }).join("");
}

function playerTraits({ strengths, weaknesses }) {
  const groups = [
    { label: "강점", className: "trait-strength", traits: strengths },
    { label: "약점", className: "trait-weakness", traits: weaknesses },
  ];
  return `<section class="player-traits" aria-label="선수 특징">
    ${groups.map(({ label, className, traits }) => `<div class="${className}"><h3>${label}</h3><ul>
      ${traits.map((trait) => `<li><strong>${esc(trait.label)}</strong><span>${esc(trait.detail)}</span></li>`).join("")}
    </ul></div>`).join("")}
  </section>`;
}

function detail(player, training, { role, number, editable, activeSlot }) {
  if (!player) return `<section class="panel detail-panel"><div class="panel-title"><h2>선수 상세</h2></div>
    <p class="empty-state">명단이나 피치에서 선수를 선택해 능력치를 확인하세요.</p></section>`;

  const history = training.filter((entry) => entry.playerId === player.id).slice(0, 3);
  const skills = getPlayerSkills(player.position);
  const foot = FOOT_LABELS[getPreferredFoot(player)] ?? "미등록";
  const reference = getStylePlayer(player.styleReference);
  const canEditPlayer = editable && isCustomPlayer(player);
  const assignedPosition = activeSlot?.position;
  const mismatched = assignedPosition && assignedPosition !== player.position;
  const rating = mismatched ? positionFitRating(player, assignedPosition) : player.rating;
  return `<section class="panel detail-panel">
    <div class="panel-title"><h2>선수 상세</h2></div>
    <div class="detail-heading"><span class="detail-avatar" aria-hidden="true">${esc(player.name.slice(0, 2))}</span>
      <div><h3>${esc(player.name)}</h3><p>${esc(POSITIONS[player.position] ?? player.position)} · ${role}${mismatched ? ` · ${esc(assignedPosition)} 배치` : ""}</p></div>
      <div class="detail-rating">${mismatched
        ? `<strong class="position-fit-rating"><span>배치</span> ${esc(rating)}</strong>` : `<strong>${esc(rating)}</strong>`}
        ${mismatched ? `<small>기본 ${esc(player.rating)}</small>` : ""}</div></div>
    <dl class="player-meta"><div><dt>주발</dt><dd>${esc(foot)}</dd></div>
      <div><dt>등번호</dt><dd>${number ?? "자동"}</dd></div>
      ${reference ? `<div><dt>스타일 참고</dt><dd>${esc(reference.name)}</dd></div>` : ""}</dl>
    ${mismatched ? `<p class="detail-skill-label">${esc(player.position)} 기본 능력치</p>` : ""}
    <div class="player-stats">
      ${Object.entries(skills).map(([key, name]) => `<div class="player-stat"><span>${name}</span>
        <span class="stat-track"><i style="width:${Number(player[key])}%"></i></span><strong>${esc(player[key])}</strong></div>`).join("")}
    </div>
    ${editable ? `<div class="detail-actions">
      ${canEditPlayer ? '<button class="btn primary" type="button" data-action="train-player">선수 훈련</button>' : ""}
      <button class="btn secondary" type="button" data-action="arm-player">포지션 배치</button>
      ${canEditPlayer ? '<button class="btn quiet" type="button" data-action="edit-shirt-number">등번호 설정</button>' : ""}</div>` : ""}
    ${canEditPlayer ? `<div class="record-actions player-record-actions" role="group" aria-label="커스텀 선수 관리">
      <button class="btn quiet" type="button" data-action="edit-custom-player">선수 수정</button>
      <button class="btn quiet record-delete" type="button" data-action="delete-custom-player">선수 삭제</button>
    </div>` : ""}
    ${playerTraits(getPlayerProfile(player))}
    ${history.length ? `<div class="training-log"><h3>최근 훈련</h3><ul>${history.map((entry) => `<li>${esc(skills[entry.skill] ?? "이전 능력치")} <strong>+${esc(entry.gain)}</strong></li>`).join("")}</ul></div>` : ""}
  </section>`;
}

function benchPanel(squad, bench, editable, selectedId) {
  return `<section class="bench-bar" aria-label="경기 벤치">
    <div class="bench-header"><h3>경기 벤치 <span>${bench.length}/${getBenchLimit(squad)}명</span></h3>
      ${editable ? '<button class="btn secondary" type="button" data-action="edit-bench">벤치 편집</button>' : ""}</div>
    <div class="bench-list">${bench.map((player) => `<button type="button"
      class="bench-player${selectedId === player.id ? " selected" : ""}" data-action="choose-player" data-player="${esc(player.id)}"
      draggable="${editable}" aria-pressed="${selectedId === player.id}">
      <span>${esc(player.position)}</span> ${esc(player.name)}</button>`).join("")
      || '<span class="empty-bench">경기 벤치에 등록된 선수가 없어요.</span>'}</div>
  </section>`;
}

export function renderBuilder(state, editor) {
  const { squad, training } = state;
  const team = squadIdentity(squad);
  const editable = canEditSquad(squad);
  const manageable = canManageTeam(squad);
  const bench = matchBench(squad);
  const assigned = lineupCount(squad);
  const allPlayers = [...squad.lineup.map((slot) => slot.player).filter(Boolean), ...squad.reserve];
  const selected = allPlayers.find((player) => player.id === editor.selectedId);
  const armed = editable && allPlayers.find((player) => player.id === editor.assignId);
  const activeSlot = selected && squad.lineup.find((slot) => slot.player?.id === selected.id);
  const number = activeSlot ? lineupShirtNumbers(squad)[activeSlot.slotId] : playerShirtNumber(selected);
  const role = activeSlot ? "선발" : bench.some(({ id }) => id === selected?.id) ? "벤치" : "대기 명단";
  const teamOptions = state.teams.map(({ squad: saved }) => `<option value="${esc(saved.id)}"${saved.id === squad.id ? " selected" : ""}>${esc(saved.name)}</option>`).join("");
  const formOptions = Object.keys(FORMATIONS).map((formation) => `<option ${formation === squad.formation ? "selected" : ""}>${formation}</option>`).join("");
  const tacticOptions = Object.entries(TACTICS).map(([key, tactic]) => `<option value="${key}" ${key === squad.tactic ? "selected" : ""}>${esc(tactic.name)}</option>`).join("");
  const lineupHint = !editable ? "피치에서 선수를 선택해 세부 정보를 볼 수 있어요."
    : armed ? `${esc(armed.name)} 선수를 놓을 자리를 선택하세요.`
      : allPlayers.length ? "선수를 선택하거나 피치로 드래그하세요." : "선수를 추가한 뒤 피치의 빈 자리에 배치하세요.";
  return `${pageHead("스쿼드", "팀을 선택하고 선발 11명을 구성하세요.",
    `${addTeamActions}
    ${state.canPublishTeam && editable ? '<button class="btn secondary" type="button" data-action="publish-current-team">이 팀 공용으로 등록</button>' : ""}
    ${assigned === 11 ? '<a class="btn secondary" href="#simulation">매치업 설정 <span aria-hidden="true">→</span></a>' : ""}`)}
    <section class="panel builder-tools" aria-label="스쿼드 설정">
      <div class="lineup-summary">${crest(team)}<div><strong>${esc(squad.name)}</strong><span>${state.accountName ? "변경 사항은 Google 계정에 저장돼요." : "게스트 변경 사항은 이 탭에서만 유지돼요."}</span></div></div>
      <div class="saved-team-control">
        <label>저장된 팀<select data-control="active-team">${teamOptions}</select></label>
        <div class="record-actions" role="group" aria-label="선택한 팀 관리">
          ${manageable ? '<button class="btn quiet" type="button" data-action="edit-saved-team">팀 수정</button>' : ""}
          <button class="btn quiet record-delete" type="button" data-action="delete-saved-team">저장 목록에서 삭제</button>
        </div>
      </div>
      <label>포메이션<select data-control="formation"${editable ? "" : " disabled"}>${formOptions}</select></label>
      <label>전술<select data-control="tactic"${editable ? "" : " disabled"}>${tacticOptions}</select></label>
    </section>
    <div class="builder-grid">
      <section class="panel roster-panel">
        <div class="panel-title"><div><h2>선수 명단</h2><p>등록 선수 ${allPlayers.length}명</p></div>
        ${editable ? '<button class="btn secondary" type="button" data-action="new-player">+ 선수 추가</button>' : ""}</div>
        <div class="searchbar">
          <input type="search" aria-label="선수 검색" placeholder="선수 이름 검색" data-control="player-search" value="${esc(editor.query)}">
          <select aria-label="포지션 필터" data-control="position-filter"><option value="">포지션 전체</option>
          ${Object.entries(POSITIONS).map(([key, label]) => `<option value="${key}" ${key === editor.position ? "selected" : ""}>${key} · ${esc(label)}</option>`).join("")}</select>
        </div>
        <div class="roster-list" id="roster-list">${rosterRows(squad, editor.query, editor.position, editor.selectedId)}</div>
      </section>
      <section class="panel pitch-panel">
        <div class="panel-title"><div><h2>선발 라인업</h2><p>${lineupHint}</p></div>
          <span class="formation-chip lineup-count">선발 ${assigned}/11명</span>
        </div>
        ${editable && !allPlayers.length ? '<button class="btn secondary lineup-action" type="button" data-action="new-player">첫 선수 추가</button>' : ""}
        ${armed ? '<button class="btn quiet lineup-action" type="button" data-action="cancel-assignment">배치 취소</button>' : ""}
        ${pitch(squad, { selectedId: editor.selectedId, editable })}
        ${benchPanel(squad, bench, editable, editor.selectedId)}
      </section>
      ${detail(selected, training, { role, number, editable, activeSlot })}
    </div>`;
}
