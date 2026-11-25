import { FORMATIONS, POSITIONS, TACTICS, createEmptySquad, createSquad, getTeam, getTeamCatalog, lineupCount, lineupShirtNumbers, playerShirtNumber, reformSquad, setManagedTeams } from "./squads.mjs";
import { MAX_BENCH, addTeam, canEditSquad, canManageTeam, deleteOwnedPlayer, deleteSavedTeam, getActiveTeam, getBenchLimit, isCustomPlayer, isSubstitutionMinute, matchBench, maxPlannedSubstitutions, normalizeBench, reconcileSubstitutions, restoreWorkspace, setMatchBench, switchTeam } from "./team-workspace.mjs";
import { renderBuilder, renderEmptyWorkspace, rosterRows } from "./builder.mjs";
import { FOOT_LABELS, getPlayerSkills } from "./player-profiles.mjs";
import { findStylePlayers, getStylePlayer, getTraitEffects, getTraitSuggestions } from "./custom-player.mjs";
import { renderCustomForm, renderCustomSkills, renderEffectOptions, renderStyleResults, renderTraitSuggestions } from "./custom-form.mjs";
import { renderHome, renderSimulation, renderData, renderTacticalFeedback, renderOpponentGroups } from "./views.mjs";
import { parseTacticalNote } from "./tactics-note.mjs";
import { simulateMatch } from "./simulation.mjs";
import { renderReport } from "./report.mjs";
import { captureReplay, createMatchTimeline, finalizeMatchOutcome, renderMatchcast, restoreReplay } from "./matchcast.mjs";
import { adminBulkPage, blankAdminDraft, blankAdminPlayer, readAdminDraft, renderAdmin, syncAdminBulkSelection } from "./admin.mjs";
import { MAX_BULK_REGISTRATION, MAX_ROSTER_CSV_BYTES, readRosterCsv, rosterDraftErrors } from "./roster-import.mjs";
import { escapeHtml as esc, pageHead, squadIdentity } from "./ui.mjs";

const matchInterval = { normal: 3200, fast: 950 };
const serverMode = ["http:", "https:"].includes(location.protocol);
const main = document.querySelector("#main");
const dialog = document.querySelector("#dialog");
const toast = document.querySelector("#toast");
const matchAnnouncer = document.querySelector("#match-announcer");
const accountMenu = document.querySelector("#account-menu");
const editor = { selectedId: "", assignId: "", query: "", position: "" };
const pages = { home: "대시보드", squad: "스쿼드", simulation: "시뮬레이션", match: "경기 진행",
  report: "전술 리포트", data: "데이터 및 저장", admin: "공용 팀 관리" };
const state = restoreWorkspace(null);
let opponentQuery = "";
const opponentOpenLeagues = new Set();
const account = { user: null, googleConfigured: false, loading: serverMode, workspaceReady: false,
  revision: 0, error: "", conflict: false, busy: false };
let workspaceChange = 0;
let workspaceSaved = 0;
let workspaceTimer;
let workspaceRequest;
let playback = null;
let matchTimer;
const launchTicket = ["http:", "https:"].includes(location.protocol)
  ? /^#admin-launch=([a-z\d_-]{32})$/i.exec(location.hash)?.[1] : undefined;
let currentPage = launchTicket ? "admin" : pageFromHash();
let reportId = state.reports[0]?.id;
let reportTab = "analysis";
let draggedPlayer = "";
let toastTimer;
let catalogRequest;
let catalogSignature = "";
let matchReportRequest;
let matchStarting = false;
let matchAiAvailable = false;
const finishingMatches = new Map();
let adminToken = "";
const emptyBulk = () => ({ fileName: "", groups: [], selectedIds: [], openIds: [], query: "", page: 0, limit: MAX_BULK_REGISTRATION });
const admin = {
  connected: false, authenticated: false, busy: false, error: "", success: "", review: "",
  access: null, editingTacticsId: "", editingDetailsId: "", detailsDraft: null, detailsBaseline: null,
  footballAvailable: false, aiAvailable: false, draft: blankAdminDraft(), teams: [], bulk: emptyBulk(),
};

function save() {
  if (!account.user || !account.workspaceReady) return;
  workspaceChange += 1;
  if (account.conflict) return;
  clearTimeout(workspaceTimer);
  workspaceTimer = setTimeout(() => void flushWorkspace(), 350);
}

function announce(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 4000);
}

function pageFromHash(hash = location.hash) {
  const name = hash.slice(1);
  if (name === "match" && !playback) return "simulation";
  return Object.hasOwn(pages, name) ? name : "home";
}

function showPage(page) {
  if (page === "match" && !playback) page = "simulation";
  currentPage = page;
  render();
  window.scrollTo(0, 0);
  main.focus({ preventScroll: true });
  schedulePlayback();
  if (["squad", "simulation", "admin"].includes(page)) void refreshSharedCatalog();
  if (page === "admin") void refreshAdminAccess();
  if (!account.loading && ["home", "simulation", "report"].includes(page)) void refreshMatchReports();
}

function go(page) {
  const hash = `#${page}`;
  if (page !== currentPage && location.hash !== hash) {
    try {
      window.history.pushState(null, "", hash);
    } catch {
      // Some local file viewers restrict history. Menu clicks still render.
    }
  }
  showPage(page);
}

function newId() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function activeReport() {
  return state.reports.find((report) => report.id === reportId) ?? state.reports[0];
}

function renderReportPage() {
  const report = activeReport();
  const replay = report ? '<button class="btn primary" type="button" data-action="replay-match">경기 진행 다시 보기</button>' : "";
  const description = report?.flowSource === "played" ? "최종 스코어와 경기 흐름을 확인하세요." : "양 팀의 전술 상성과 경기 기록을 확인하세요.";
  const history = state.reports.length > 1 ? `<div class="report-history-picker"><label>경기 기록
    <select data-control="history-report">${state.reports.map((entry) => {
      const date = new Date(entry.createdAt);
      const label = `${Number.isNaN(date.getTime()) ? "" : `${date.toLocaleString("ko-KR", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })} · `}${entry.squadName} ${entry.score.join("–")} ${entry.opponentName}`;
      return `<option value="${esc(entry.id)}"${entry.id === report?.id ? " selected" : ""}>${esc(label)}</option>`;
    }).join("")}</select></label></div>` : "";
  return `${pageHead("전술 리포트", description,
    `${replay}<a class="btn secondary" href="#simulation">새 매치업</a>`)}${history}${renderReport(report, { tab: reportTab })}`;
}

function renderAccountMenu() {
  if (!accountMenu) return;
  if (account.user) {
    accountMenu.innerHTML = `<span class="account-name" title="${esc(account.user.name)}">${esc(account.user.name)}</span>
      <button class="btn quiet account-button" type="button" data-action="sign-out"${account.busy ? " disabled" : ""}>로그아웃</button>`;
    return;
  }
  const returnTo = ["match", "admin"].includes(currentPage) ? "home" : currentPage;
  accountMenu.innerHTML = account.googleConfigured
    ? `<a class="btn secondary account-button" href="/api/auth/google/start?returnTo=${encodeURIComponent(`#${returnTo}`)}">Google로 로그인</a>`
    : '<a class="account-guest" href="#data" aria-label="게스트 저장 방식 보기">게스트</a>';
}

function planFor(squad) {
  return parseTacticalNote(squad.tacticalNote, squad, lineupShirtNumbers(squad));
}

function render() {
  const view = currentPage;
  const active = getActiveTeam(state);
  const viewState = { ...state, ...active, canPublishTeam: admin.authenticated,
    tacticalPlan: view === "simulation" && active ? planFor(active.squad) : undefined,
    matchInProgress: Boolean(playback && !matchFinished()), serverMode, matchStarting, matchAiAvailable,
    opponentQuery, opponentOpenLeagues,
    accountName: account.user?.name, accountError: account.error, accountConflict: account.conflict,
    accountWorkspaceReady: account.workspaceReady, canGoogleSignIn: account.googleConfigured };
  const previous = document.activeElement;
  const previousControl = main.contains(previous) ? previous.dataset.control : "";
  const previousIndex = previousControl ? previous.dataset.index : undefined;
  const previousMatchAction = view === "match" && main.contains(previous) ? previous.dataset.action : "";
  document.title = `Pocket Tactician · ${pages[view]}`;
  renderAccountMenu();
  document.querySelector("#current-page").textContent = pages[view];
  for (const link of document.querySelectorAll("[data-nav]")) {
    if (link.dataset.nav === (view === "match" ? "simulation" : view)) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  const views = {
    home: () => active ? renderHome(viewState) : renderEmptyWorkspace(pages.home),
    squad: () => active ? renderBuilder(viewState, editor) : renderEmptyWorkspace(pages.squad),
    simulation: () => active ? renderSimulation(viewState) : renderEmptyWorkspace("매치업 설정"),
    match: () => renderMatchcast(playback.match, playback),
    data: () => renderData(viewState),
    admin: () => renderAdmin({ ...admin, savedTeams: state.teams, activeTeamId: state.activeTeamId, googleConfigured: account.googleConfigured }),
    report: renderReportPage,
  };
  const waiting = !["admin", "data", "match"].includes(view) && (account.loading || (account.user && !account.workspaceReady));
  main.innerHTML = waiting ? pageHead(pages[view], account.loading ? "계정과 저장 기록을 확인 중이에요."
    : "계정의 저장 기록을 불러오지 못했어요.", account.loading ? "" : '<button type="button" class="btn primary" data-action="retry-account">다시 시도</button>') : views[view]();
  if (previousControl) {
    const index = previousIndex === undefined ? "" : `[data-index="${previousIndex}"]`;
    main.querySelector(`[data-control="${previousControl}"]${index}`)?.focus({ preventScroll: true });
  }
  if (previousMatchAction) main.querySelector(`[data-action="${previousMatchAction}"]`)?.focus({ preventScroll: true });
}

function roster() {
  const squad = getActiveTeam(state)?.squad;
  if (!squad) return [];
  return [...squad.lineup.map((slot) => slot.player).filter(Boolean), ...squad.reserve];
}

function selectedCustomPlayer() {
  if (!canEditSquad(getActiveTeam(state)?.squad)) return;
  const player = roster().find(({ id }) => id === editor.selectedId);
  return isCustomPlayer(player) ? player : undefined;
}

function assign(playerId, slotId) {
  const team = getActiveTeam(state);
  if (!canEditSquad(team?.squad)) return;
  const { lineup, reserve } = team.squad;
  const target = lineup.find((slot) => slot.slotId === slotId);
  const source = lineup.find((slot) => slot.player?.id === playerId);
  const benchIndex = reserve.findIndex((player) => player.id === playerId);
  const player = source?.player ?? reserve[benchIndex];
  if (!target || !player) return;
  if (target !== source) {
    const previousLineup = lineup.map((entry) => ({ ...entry }));
    const displaced = target.player;
    const bench = matchBench(team.squad).map((entry) => entry.id);
    if (source) source.player = target.player;
    else if (target.player) reserve[benchIndex] = target.player;
    else reserve.splice(benchIndex, 1);
    target.player = player;
    if (!source) {
      const updatedBench = bench.flatMap((id) => id === playerId ? (displaced ? [displaced.id] : []) : [id]);
      setMatchBench(team.squad, getBenchLimit(team.squad), updatedBench);
    }
    reconcileSubstitutions(team, previousLineup);
    save();
  }
  editor.selectedId = playerId;
  editor.assignId = "";
  render();
  announce(`${player.name} · ${target.position} 배치 완료`);
}

function openForm(title, content, action, submitText = "확인") {
  dialog.innerHTML = `<form data-form="${action}"><div class="dialog-header">
    <h2 id="dialog-title">${title}</h2><button class="btn quiet" type="button" data-action="close-dialog" aria-label="닫기">×</button></div>
    ${content}<div class="dialog-actions"><button class="btn secondary" type="button" data-action="close-dialog">취소</button>
    <button class="btn ${action.startsWith("delete-") ? "danger" : "primary"}" type="submit">${submitText}</button></div></form>`;
  dialog.showModal();
}

function catalogOptions() {
  return getTeamCatalog().map((team) => `<option value="${esc(team.id)}">${esc(team.name)}</option>`).join("");
}

function importDialog() {
  openForm("클럽 명단 불러오기", `<p>클럽 명단을 별도의 팀으로 내 팀 목록에 저장해요.</p>
    <label>클럽<select name="team" required>${catalogOptions()}</select></label>`, "import", "불러와 저장");
  void refreshSharedCatalog();
}

function newTeamDialog() {
  const options = Object.keys(FORMATIONS).map((formation) => `<option value="${formation}">${formation}</option>`).join("");
  openForm("새 팀 만들기", `<p>선수가 없는 팀을 만든 뒤, 직접 추가한 선수로 라인업을 채울 수 있어요.</p>
    <div class="form-grid"><label>팀 이름<input name="name" maxlength="32" required autofocus placeholder="팀 이름 입력"></label>
    <label>포메이션<select name="formation" required>${options}</select></label></div>`, "new-team", "팀 만들기");
}

function editTeamDialog() {
  const squad = getActiveTeam(state)?.squad;
  if (!canManageTeam(squad)) return;
  openForm("팀 정보 수정", `<input type="hidden" name="id" value="${esc(squad.id)}">
    <label>팀 이름<input name="name" maxlength="32" required value="${esc(squad.name)}" autofocus></label>
    <label class="tactical-note">세부 전술 메모<textarea name="tacticalNote" maxlength="380" rows="3">${esc(squad.tacticalNote)}</textarea></label>`,
    "edit-team", "저장");
}

function deleteTeamDialog() {
  const squad = getActiveTeam(state)?.squad;
  if (!squad) return;
  openForm("저장된 팀 삭제", `<p><strong>${esc(squad.name)}</strong> 팀을 이 브라우저의 저장 목록에서 삭제할까요?</p>
    <p>이 스쿼드의 선수 명단과 교체 계획이 함께 삭제돼요. 기존 전술 리포트는 계속 볼 수 있어요.</p>
    ${squad.teamId ? "<p>클럽 원본은 ‘클럽 명단 불러오기’에서 다시 가져올 수 있어요.</p>" : ""}
    <input type="hidden" name="id" value="${esc(squad.id)}">`, "delete-team", "저장 목록에서 삭제");
}

function resetEditor() {
  Object.assign(editor, { selectedId: "", assignId: "", query: "", position: "" });
}

function importedTeamName(name) {
  const existing = new Set(state.teams.map(({ squad }) => squad.name));
  let label = name;
  for (let copy = 2; existing.has(label); copy += 1) label = `${name} (${copy})`;
  return label;
}

function customDialog() {
  if (!canEditSquad(getActiveTeam(state)?.squad)) return;
  openForm("커스텀 선수 추가", renderCustomForm(), "custom", "선수 추가");
}

function editPlayerDialog() {
  const player = selectedCustomPlayer();
  if (!player) return;
  openForm("커스텀 선수 수정", `<input type="hidden" name="id" value="${esc(player.id)}">
    ${renderCustomForm({ player, style: getStylePlayer(player.styleReference) })}`, "custom", "변경 저장");
}

function deletePlayerDialog() {
  const player = selectedCustomPlayer();
  if (!player) return;
  openForm("커스텀 선수 삭제", `<p><strong>${esc(player.name)}</strong> 선수를 현재 팀에서 삭제해요.</p>
    <input type="hidden" name="id" value="${esc(player.id)}">`, "delete-player", "선수 삭제");
}

function shirtNumberDialog() {
  const player = selectedCustomPlayer();
  if (!player) return;
  openForm("등번호 설정", `<p>${esc(player.name)}의 등번호를 지정하세요. 비워두면 기본 번호를 사용해요.</p>
    <input type="hidden" name="id" value="${esc(player.id)}">
    <label>등번호<input name="shirtNumber" type="number" min="1" max="99" step="1" inputmode="numeric" value="${esc(playerShirtNumber(player))}"></label>`,
    "shirt", "저장");
}

function editBenchDialog() {
  const squad = getActiveTeam(state)?.squad;
  if (!canEditSquad(squad)) return;
  const limit = getBenchLimit(squad);
  const selected = new Set(matchBench(squad).map(({ id }) => id));
  const limits = Array.from({ length: MAX_BENCH + 1 }, (_, count) =>
    `<option value="${count}"${count === limit ? " selected" : ""}>${count}명</option>`).join("");
  const choices = squad.reserve.map((player) => {
    const number = playerShirtNumber(player);
    return `<label class="bench-editor-choice">
      <input type="checkbox" name="benchPlayer" value="${esc(player.id)}"${selected.has(player.id) ? " checked" : ""}>
      <span>${number ? `${number}번 · ` : ""}${esc(player.name)}</span>
      <small>${esc(POSITIONS[player.position] ?? player.position)}</small>
    </label>`;
  }).join("");
  openForm("벤치 편집", `<label>벤치 정원 (최대 ${MAX_BENCH}명)<select name="benchLimit">${limits}</select></label>
    <p class="bench-editor-status" data-bench-status role="status">선택 ${selected.size}/${limit}명</p>
    ${choices ? `<fieldset class="bench-editor-list"><legend>벤치 멤버</legend>${choices}</fieldset>`
      : '<p>선발 외 선수 명단에 선수를 추가하면 여기에 표시돼요.</p>'}`,
    "bench", "벤치 저장");
}

function updateBenchStatus(form) {
  const fields = new FormData(form);
  const count = fields.getAll("benchPlayer").length;
  const limit = Number(fields.get("benchLimit"));
  const full = count > limit;
  form.querySelector("[data-bench-status]").textContent = full
    ? `선택 ${count}/${limit}명 · ${count - limit}명의 선택을 해제해 주세요.` : `선택 ${count}/${limit}명`;
  form.querySelector('[type="submit"]').disabled = full;
}

function readShirtNumber(form, value, skipId) {
  if (value === "" || value === null) return null;
  const number = Number(value);
  const available = Number.isInteger(number) && number >= 1 && number <= 99;
  const duplicate = roster().some((player) => player.id !== skipId && playerShirtNumber(player) === number);
  if (available && !duplicate) return number;
  const input = form.elements.namedItem("shirtNumber");
  input.setCustomValidity(duplicate ? "이 스쿼드에서 이미 사용 중인 등번호예요." : "1부터 99까지의 번호를 입력해 주세요.");
  input.reportValidity();
  return NaN;
}

function customStats(fields, position) {
  return Object.fromEntries(Object.keys(getPlayerSkills(position)).map((key) => [key, Number(fields.get(key))]));
}

function readCustomTrait(fields, side, effects) {
  const label = String(fields.get(side) ?? "").trim().slice(0, 60);
  const effect = fields.get(`${side}Effect`);
  return label ? { label, effect: Object.hasOwn(effects, effect) ? effect : "" } : null;
}

function refreshStyleResults(form) {
  const query = form.elements.namedItem("styleSearch").value;
  const selected = getStylePlayer(form.elements.namedItem("styleReference").value);
  form.querySelector("[data-style-results]").innerHTML = renderStyleResults({ query, entries: findStylePlayers(query), selected });
}

function clearTraitSuggestions(form) {
  form.querySelectorAll("[data-trait-suggestions]").forEach((target) => { target.innerHTML = ""; });
}

function setStyleReference(button, id = "") {
  const form = button.closest('form[data-form="custom"]');
  if (!form || (id && !getStylePlayer(id))) return;
  form.elements.namedItem("styleReference").value = id;
  const search = form.elements.namedItem("styleSearch");
  search.value = "";
  refreshStyleResults(form);
  clearTraitSuggestions(form);
  search.focus({ preventScroll: true });
}

function suggestTrait(button) {
  const form = button.closest('form[data-form="custom"]');
  const { side } = button.dataset;
  const fields = new FormData(form);
  const position = fields.get("position");
  const candidate = { position, ...customStats(fields, position) };
  const suggestions = getTraitSuggestions(candidate, side, fields.get("styleReference"));
  form.querySelector(`[data-trait-suggestions="${side}"]`).innerHTML = renderTraitSuggestions(side, suggestions);
}

function applyTraitSuggestion(button) {
  const form = button.closest('form[data-form="custom"]');
  const { side, label, effect } = button.dataset;
  const input = form.elements.namedItem(side);
  input.value = label;
  form.elements.namedItem(`${side}Effect`).value = effect;
  form.querySelector(`[data-trait-suggestions="${side}"]`).innerHTML = "";
  input.focus({ preventScroll: true });
}

function readName(form, fields, kind, limit) {
  const name = String(fields.get("name") ?? "").trim().slice(0, limit);
  if (!name) {
    const input = form.elements.namedItem("name");
    input.setCustomValidity(`공백을 제외한 ${kind} 이름을 입력해 주세요.`);
    input.reportValidity();
  }
  return name;
}

function averageStats(values) {
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function saveCustomPlayer(form, fields, record) {
  const id = fields.get("id");
  const existing = id ? roster().find((player) => player.id === id) : undefined;
  if (id && !isCustomPlayer(existing)) return;
  const name = readName(form, fields, "선수", 24);
  const position = fields.get("position");
  if (!name || !Object.hasOwn(POSITIONS, position)) return;
  const stats = customStats(fields, position);
  if (Object.values(stats).some((stat) => !Number.isInteger(stat) || stat < 1 || stat > 99)) return;
  const shirtNumber = readShirtNumber(form, fields.get("shirtNumber"), id);
  if (Number.isNaN(shirtNumber)) return;
  const foot = fields.get("preferredFoot");
  const style = fields.get("styleReference");
  const effects = getTraitEffects(position);
  const base = averageStats(Object.values(stats));
  const sameSkillGroup = existing && (existing.position === "GK") === (position === "GK");
  const ratingOffset = sameSkillGroup
    ? existing.rating - averageStats(Object.keys(stats).map((key) => existing[key])) : 0;
  const rating = Math.min(99, Math.max(1, base + (Number.isFinite(ratingOffset) ? ratingOffset : 0)));
  const player = {
    name, position, rating, id: existing?.id ?? newId(), ...stats, shirtNumber, isCustom: true,
    preferredFoot: Object.hasOwn(FOOT_LABELS, foot) ? foot : "",
    styleReference: getStylePlayer(style)?.id ?? (style && style === existing?.styleReference ? style : ""),
    customTraits: {
      strength: readCustomTrait(fields, "strength", effects),
      weakness: readCustomTrait(fields, "weakness", effects),
    },
  };
  if (existing) {
    const slot = record.squad.lineup.find((entry) => entry.player?.id === id);
    if (slot) slot.player = player;
    else record.squad.reserve[record.squad.reserve.findIndex((entry) => entry.id === id)] = player;
    return `${name} 선수의 변경 사항을 저장했어요.`;
  }
  const bench = matchBench(record.squad).map(({ id: memberId }) => memberId);
  const limit = getBenchLimit(record.squad);
  record.squad.reserve.push(player);
  Object.assign(editor, { selectedId: player.id, assignId: player.id, query: "", position: "" });
  if (bench.length < limit) {
    setMatchBench(record.squad, limit, [...bench, player.id]);
    return `${name} 선수를 벤치에 추가했어요.`;
  }
  return `${name} 선수를 대기 명단에 추가했어요.`;
}

function submitForm(event) {
  const form = event.target.closest("form[data-form]");
  if (!form) return;
  event.preventDefault();
  if (form.dataset.form === "reload-workspace" || form.dataset.form === "logout-unsaved") {
    dialog.close();
    if (form.dataset.form === "reload-workspace") void loadAccount();
    else void signOut(true);
    return;
  }
  const fields = new FormData(form);
  const active = getActiveTeam(state);
  if (!active && !["import", "new-team"].includes(form.dataset.form)) return;
  const squadForms = ["delete-player", "custom", "shirt", "bench"];
  if (squadForms.includes(form.dataset.form) && !canEditSquad(active.squad)) return;
  let message;
  if (form.dataset.form === "import") {
    const team = getTeam(fields.get("team"));
    if (!team) return;
    const squad = { ...createSquad(team), id: newId(), name: importedTeamName(team.name) };
    if (!addTeam(state, squad)) return;
    resetEditor();
    message = `${squad.name} 팀을 불러와 저장했어요.`;
  } else if (form.dataset.form === "new-team") {
    const name = readName(form, fields, "팀", 32);
    const formation = fields.get("formation") || "4-3-3";
    if (!name || !Object.hasOwn(FORMATIONS, formation)) return;
    if (!addTeam(state, createEmptySquad({ id: newId(), name, formation }))) return;
    resetEditor();
    message = `${name} 팀을 저장했어요. 선수를 추가해 보세요.`;
  } else if (form.dataset.form === "edit-team") {
    if (!canManageTeam(active.squad) || fields.get("id") !== active.squad.id) return;
    const name = readName(form, fields, "팀", 32);
    if (!name) return;
    active.squad.name = name;
    active.squad.tacticalNote = String(fields.get("tacticalNote") ?? "").slice(0, 380);
    message = `${name}의 팀 정보를 저장했어요.`;
  } else if (form.dataset.form === "delete-team") {
    const name = active.squad.name;
    if (!dialog.open || fields.get("id") !== active.squad.id || !deleteSavedTeam(state, active.squad.id)) return;
    resetEditor();
    message = `${name} 팀을 저장 목록에서 삭제했어요.`;
  } else if (form.dataset.form === "delete-player") {
    const id = fields.get("id");
    const player = roster().find((entry) => entry.id === id);
    if (!deleteOwnedPlayer(active, id)) return;
    if (editor.selectedId === id) editor.selectedId = "";
    if (editor.assignId === id) editor.assignId = "";
    message = `${player.name} 선수를 삭제했어요.`;
  } else if (form.dataset.form === "bench") {
    const rawLimit = fields.get("benchLimit");
    const limit = rawLimit === null || rawLimit === "" ? NaN : Number(rawLimit);
    const chosen = fields.getAll("benchPlayer");
    if (!setMatchBench(active.squad, limit, chosen)) {
      announce("정원에 맞게 벤치 멤버를 선택해 주세요.");
      return;
    }
    reconcileSubstitutions(active);
    message = `벤치 멤버 ${chosen.length}명을 저장했어요.`;
  } else if (form.dataset.form === "custom") {
    message = saveCustomPlayer(form, fields, active);
    if (!message) return;
  } else if (form.dataset.form === "shirt") {
    const player = roster().find((item) => item.id === fields.get("id"));
    if (!isCustomPlayer(player)) return;
    const shirtNumber = readShirtNumber(form, fields.get("shirtNumber"), player.id);
    if (Number.isNaN(shirtNumber)) return;
    player.shirtNumber = shirtNumber;
    message = `${player.name}의 등번호 설정을 저장했어요.`;
  } else {
    return;
  }
  dialog.close();
  save();
  if (active) render();
  else go("squad");
  if (form.dataset.form === "delete-team") {
    const target = state.activeTeamId ? '[data-control="active-team"]' : '[data-action="new-team"]';
    main.querySelector(target)?.focus();
  }
  announce(message);
}

function runSimulation(button) {
  const active = getActiveTeam(state);
  if (!active) return;
  const { squad, substitutions: plans } = active;
  if (lineupCount(squad) !== 11) {
    announce("선발 11명을 배치한 뒤 시뮬레이션을 실행할 수 있어요.");
    return;
  }
  const opponent = getTeam(state.opponentId) ?? getTeam("liverpool");
  const bench = matchBench(squad);
  const substitutions = [];
  for (const [index, plan] of plans.entries()) {
    if (!plan.slotId && !plan.playerId) continue;
    const selected = bench.find((player) => player.id === plan.playerId);
    if (!plan.slotId || !selected || !isSubstitutionMinute(plan.minute)) {
      announce(`${index + 1}번째 교체 계획에서 나갈 선수, 들어올 선수, 1–89분 사이의 시간을 모두 선택해 주세요.`);
      const field = !plan.slotId ? "sub-out" : !selected ? "sub-in" : "sub-minute";
      main.querySelector(`[data-control="${field}"][data-index="${index}"]`)?.focus();
      return;
    }
    substitutions.push({ slotId: plan.slotId, minute: plan.minute, player: selected });
  }
  button.disabled = true;
  button.textContent = "경기 준비 중…";
  if (serverMode) {
    const mode = button.dataset.mode === "ai" ? "ai" : "standard";
    void runServerSimulation(squad, opponent, bench, substitutions, mode);
    return;
  }
  requestAnimationFrame(() => setTimeout(() => {
    try {
      const home = structuredClone({ ...squad, reserve: bench });
      const away = createSquad(opponent);
      away.reserve = matchBench(away);
      const tacticalPlan = planFor(home);
      const shirtNumbers = { home: lineupShirtNumbers(home), away: lineupShirtNumbers(away) };
      const outcome = simulateMatch({ squad: home, opponent: away, substitutions, tacticalPlan });
      const events = createMatchTimeline({ squad: home, opponent: away, outcome, substitutions, tacticalPlan, shirtNumbers });
      startPlayback({ squad: home, opponent: away, outcome: finalizeMatchOutcome(outcome, events), events, shirtNumbers,
        homeColor: squadIdentity(home).color, awayColor: opponent.color });
    } catch (error) {
      console.error(error);
      announce("시뮬레이션을 완료하지 못했어요. 라인업과 교체 설정을 확인해 주세요.");
      render();
    }
  }, 0));
}

async function runServerSimulation(squad, opponent, bench, substitutions, mode) {
  if (matchStarting) return;
  const userId = account.user?.id;
  matchStarting = true;
  render();
  try {
    const { report, persistent } = await apiRequest("/api/matches", { accountId: userId ?? "guest", body: {
      squad: { ...squad, reserve: bench }, opponentId: opponent.id, mode,
      substitutions: substitutions.map(({ slotId, minute, player }) => ({ slotId, minute, playerId: player.id })),
    } });
    if (userId !== account.user?.id) return;
    const match = restoreReplay(report);
    if (!match || match.reconstructed) throw new Error("서버에서 받은 경기 기록을 읽을 수 없어요.");
    startPlayback({ ...match, serverReport: report, serverPersistent: Boolean(persistent) });
    if (userId && !persistent) announce("로그인 세션이 만료됐어요. 이번 경기는 이 화면에서만 볼 수 있어요.");
  } catch (error) {
    announce(error.message || "서버에서 경기를 준비하지 못했어요.");
    if (error.status === 401 && !account.loading && !account.busy) void loadAccount();
  } finally {
    matchStarting = false;
    if (currentPage === "simulation") render();
  }
}

function addSubstitution() {
  const active = getActiveTeam(state);
  if (!active) return;
  const { squad, substitutions } = active;
  if (substitutions.length >= maxPlannedSubstitutions(squad)) return;
  const index = substitutions.length;
  substitutions.push({ slotId: "", playerId: "", minute: 65 });
  save();
  render();
  main.querySelector(`[data-control="sub-out"][data-index="${index}"]`)?.focus();
}

function removeSubstitution(index) {
  const substitutions = getActiveTeam(state)?.substitutions;
  if (!substitutions || !Object.hasOwn(substitutions, index)) return;
  substitutions.splice(index, 1);
  save();
  render();
  const next = Math.min(index, substitutions.length - 1);
  const target = main.querySelector(`[data-control="sub-out"][data-index="${next}"]`)
    ?? main.querySelector('[data-action="add-substitution"]');
  target?.focus();
}

function updateSubstitution({ squad, substitutions }, { control, index }, value) {
  const row = substitutions[Number(index)];
  if (!row) return;
  if (control === "sub-minute") {
    row.minute = value === "" ? null : Number(value);
    save();
    return;
  }
  const outgoing = control === "sub-out";
  const field = outgoing ? "slotId" : "playerId";
  const eligible = outgoing
    ? squad.lineup.some(({ slotId, player }) => slotId === value && player)
    : matchBench(squad).some(({ id }) => id === value);
  if (value && (!eligible || substitutions.some((other) => other !== row && other[field] === value))) return;
  row[field] = value;
  save();
  render();
}

function startPlayback(match, report = null, returnTab = report ? reportTab : "analysis") {
  playback = { cursor: 0, playing: true, fast: false, report, match,
    replaying: Boolean(report), returnTab, view: "animation" };
  if (matchAnnouncer) matchAnnouncer.textContent = match.events[0].text;
  go("match");
}

function replayMatch() {
  const report = activeReport();
  if (!report) return;
  const match = restoreReplay(report);
  if (match) startPlayback(match, report);
  else announce("이 리포트의 경기 기록을 읽을 수 없어요.");
}

function restartMatch() {
  if (!playback?.report || !matchFinished()) return;
  const { match, report, returnTab } = playback;
  startPlayback(match, report, returnTab);
}

function matchFinished() {
  return playback.cursor >= playback.match.events.length - 1;
}

function schedulePlayback() {
  clearTimeout(matchTimer);
  if (currentPage !== "match" || !playback?.playing || matchFinished()) return;
  matchTimer = setTimeout(() => revealMatch(playback.cursor + 1), playback.fast ? matchInterval.fast : matchInterval.normal);
}

function saveMatchReport() {
  const { squad, opponent, outcome, homeColor, awayColor, serverReport, serverPersistent } = playback.match;
  const report = serverReport ? { ...serverReport, ...(serverPersistent ? { awaitingServer: true } : {}) }
    : { ...outcome, id: newId(), createdAt: new Date().toISOString(),
    squadId: squad.id, squadName: squad.name, opponentName: opponent.name, homeColor, awayColor,
    replay: captureReplay(playback.match) };
  playback.report = report;
  state.reports = [report, ...state.reports].slice(0, 60);
  reportId = report.id;
  reportTab = "analysis";
  if (serverPersistent) void confirmMatchReport(report);
}

function revealMatch(cursor) {
  if (!playback || matchFinished()) return;
  playback.cursor = Math.min(cursor, playback.match.events.length - 1);
  if (matchAnnouncer) matchAnnouncer.textContent = playback.match.events[playback.cursor].text;
  if (matchFinished()) {
    playback.playing = false;
    if (!playback.report) saveMatchReport();
  }
  render();
  schedulePlayback();
}

function togglePlayback(key) {
  if (!playback || matchFinished()) return;
  playback[key] = !playback[key];
  render();
  schedulePlayback();
}

function toggleMatchView() {
  if (!playback) return;
  playback.view = playback.view === "animation" ? "commentary" : "animation";
  render();
}

function showMatchReport() {
  if (!playback?.report || !matchFinished()) return;
  reportId = playback.report.id;
  reportTab = playback.returnTab;
  go("report");
}

async function apiRequest(path, { token = "", body, accountId } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (accountId) headers["X-Pocket-Account"] = accountId;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST", headers,
    body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const error = new Error(data?.error || "서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.");
    error.status = response.status;
    throw error;
  }
  return data;
}

function resetAccountWorkspace() {
  Object.assign(state, restoreWorkspace(null));
  clearTimeout(workspaceTimer);
  workspaceChange = workspaceSaved = 0;
  account.revision = 0;
  account.workspaceReady = false;
  account.conflict = false;
  reportId = undefined;
  playback = null;
  clearTimeout(matchTimer);
  if (currentPage === "match") currentPage = "simulation";
  resetEditor();
}

async function loadAccount() {
  if (!serverMode) return;
  account.loading = true;
  account.error = "";
  render();
  try {
    const { user, googleConfigured } = await apiRequest("/api/auth/me");
    if (user?.id !== account.user?.id) {
      resetAccountWorkspace();
      if (admin.access?.pinAvailable) resetAdminSession();
    }
    account.user = user ?? null;
    account.googleConfigured = Boolean(googleConfigured);
    if (account.user) {
      const { workspace, revision } = await apiRequest("/api/workspace", { accountId: account.user.id });
      const reports = state.reports;
      Object.assign(state, restoreWorkspace(workspace), { reports });
      syncCatalogPlayerNames();
      account.revision = revision;
      account.workspaceReady = true;
      account.conflict = false;
      workspaceChange = workspaceSaved = 0;
      resetEditor();
    }
  } catch (error) {
    account.error = error.message || "계정과 서버 저장 상태를 확인하지 못했어요.";
  } finally {
    account.loading = false;
    render();
    void refreshMatchReports();
    if (currentPage === "admin") void refreshAdminAccess();
  }
}

function flushWorkspace() {
  clearTimeout(workspaceTimer);
  if (workspaceRequest) return workspaceRequest;
  if (!account.user || !account.workspaceReady || account.conflict || workspaceSaved === workspaceChange) return Promise.resolve();
  const userId = account.user.id;
  workspaceRequest = (async () => {
    while (account.user?.id === userId && workspaceSaved !== workspaceChange) {
      const version = workspaceChange;
      const { reports, ...workspace } = state;
      try {
        const { revision } = await apiRequest("/api/workspace", { accountId: userId, body: { revision: account.revision, workspace } });
        if (account.user?.id !== userId) break;
        account.revision = revision;
        workspaceSaved = version;
        account.error = "";
      } catch (error) {
        if (account.user?.id !== userId) break;
        if (error.status === 401) account.workspaceReady = false;
        account.conflict = error.status === 409;
        account.error = account.conflict ? "다른 탭이나 기기에서 저장본을 수정했어요. 팀 데이터에서 서버 저장본을 불러오세요."
          : error.message || "계정에 저장하지 못했어요. 팀 데이터에서 다시 시도할 수 있어요.";
        announce(account.error);
        break;
      }
    }
  })().finally(() => {
    workspaceRequest = undefined;
    if (currentPage === "data") render();
  });
  return workspaceRequest;
}

function retryAccount() {
  if (account.loading || account.busy) return;
  if (account.conflict) {
    openForm("서버 저장본 불러오기", "<p>이 탭의 저장되지 않은 스쿼드 변경을 지우고 다른 기기에서 저장한 내용을 불러와요.</p>",
      "reload-workspace", "불러오기");
  } else if (account.user && account.workspaceReady && workspaceSaved !== workspaceChange) {
    void flushWorkspace();
  } else {
    void loadAccount();
  }
}

async function signOut(discardChanges = false) {
  if (account.busy || !account.user) return;
  account.busy = true;
  renderAccountMenu();
  try {
    await flushWorkspace();
    await Promise.all(state.reports.filter(({ awaitingServer }) => awaitingServer).map(confirmMatchReport));
    if (!discardChanges && (workspaceSaved !== workspaceChange || state.reports.some(({ awaitingServer }) => awaitingServer))) {
      openForm("로그아웃", "<p>아직 서버에 저장되지 않은 변경이나 경기가 있어요. 지금 로그아웃하면 이 탭의 미저장 기록이 사라져요.</p>",
        "logout-unsaved", "로그아웃");
      return;
    }
    await apiRequest("/api/auth/logout", { accountId: account.user.id, body: {} });
    account.user = null;
    account.error = "";
    resetAccountWorkspace();
    resetAdminSession();
    admin.draft = blankAdminDraft();
    if (currentPage === "admin") void refreshAdminAccess();
    announce("로그아웃했어요. 이제 게스트로 플레이해요.");
  } catch (error) {
    announce(error.message);
    if (error.status === 401) void loadAccount();
  } finally {
    account.busy = false;
    if (dialog.open) renderAccountMenu();
    else render();
  }
}

function confirmMatchReport(report) {
  const userId = account.user?.id;
  if (!userId || !report.awaitingServer) return Promise.resolve();
  if (!finishingMatches.has(report.id)) {
    const request = apiRequest(`/api/matches/${encodeURIComponent(report.id)}/finish`, { accountId: userId, body: {} })
      .then(({ report: completed }) => {
        if (completed?.id !== report.id || userId !== account.user?.id) return;
        state.reports = state.reports.map((saved) => saved.id === completed.id ? completed : saved);
      })
      .catch(() => {}) // Keep the current tab's replay and retry on the history screen or on reconnect.
      .finally(() => finishingMatches.delete(report.id));
    finishingMatches.set(report.id, request);
  }
  return finishingMatches.get(report.id);
}

function refreshMatchReports() {
  if (!serverMode || typeof fetch !== "function") return;
  if (!matchReportRequest) {
    const userId = account.user?.id;
    matchReportRequest = apiRequest("/api/matches", { accountId: userId ?? "guest" })
      .then(({ reports, aiAvailable }) => {
        if (userId !== account.user?.id || !Array.isArray(reports)) return;
        const updateAvailability = matchAiAvailable !== Boolean(aiAvailable);
        matchAiAvailable = Boolean(aiAvailable);
        const merged = new Map(state.reports.map((report) => [report.id, report]));
        if (userId) for (const report of reports) if (typeof report?.id === "string") merged.set(report.id, report);
        const ordered = [...merged.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 60);
        const updateReports = ordered.some((report, index) => report.id !== state.reports[index]?.id
          || (state.reports[index].awaitingServer && !report.awaitingServer));
        if (updateReports) state.reports = ordered;
        if (!dialog.open && ((updateAvailability && currentPage === "simulation")
            || (updateReports && ["home", "report", "data"].includes(currentPage)))) render();
        for (const report of state.reports) if (report.awaitingServer) void confirmMatchReport(report);
      })
      .catch((error) => {
        if (error.status === 401 && !account.loading && !account.busy && (account.user || !account.error)) void loadAccount();
      })
      .finally(() => { matchReportRequest = undefined; });
  }
  return matchReportRequest;
}

function updateCatalog(teams) {
  const signature = JSON.stringify(teams);
  const changed = !admin.connected || signature !== catalogSignature;
  if (!changed) return;
  catalogSignature = signature;
  setManagedTeams(teams);
  syncCatalogPlayerNames();
  admin.connected = true;
  admin.teams = getTeamCatalog().filter((team) => team.id.startsWith("managed-"));
  const importSelect = dialog.querySelector('form[data-form="import"] select[name="team"]');
  if (dialog.open && importSelect) {
    const selected = importSelect.value;
    importSelect.innerHTML = catalogOptions();
    importSelect.value = selected;
  }
  if (!dialog.open && ["home", "squad", "simulation", "data"].includes(currentPage)) render();
  else if (currentPage === "admin" && !admin.authenticated && !admin.busy) render();
}

function syncCatalogPlayerNames() {
  for (const { squad } of state.teams) {
    const club = getTeam(squad.teamId);
    if (!club?.id.startsWith("managed-")) continue;
    const names = new Map(club.players.map(({ id, name }) => [id, name]));
    for (const player of [...squad.lineup.map((slot) => slot.player), ...squad.reserve]) {
      if (player && names.has(player.id)) player.name = names.get(player.id);
    }
  }
}

function refreshSharedCatalog() {
  if (!["http:", "https:"].includes(location.protocol) || typeof fetch !== "function") return;
  if (!catalogRequest) {
    catalogRequest = apiRequest("/api/teams")
      .then(({ teams }) => { if (Array.isArray(teams)) updateCatalog(teams); })
      .catch(() => {})
      .finally(() => { catalogRequest = undefined; });
  }
  return catalogRequest;
}

async function refreshAdminAccess() {
  if (!serverMode) return;
  try {
    const access = await apiRequest("/api/admin/access");
    if (JSON.stringify(admin.access) === JSON.stringify(access)) return;
    admin.access = access;
    if (currentPage === "admin" && !admin.busy) render();
  } catch {
    // Older local servers still support administrator codes.
  }
}

function resetAdminSession() {
  adminToken = "";
  Object.assign(admin, { authenticated: false, footballAvailable: false, aiAvailable: false, error: "", success: "", review: "", bulk: emptyBulk(),
    editingTacticsId: "", editingDetailsId: "", detailsDraft: null, detailsBaseline: null });
}

function setAdminSession(token, settings) {
  if (typeof token !== "string" || !token) throw new Error("관리자 세션을 열지 못했어요.");
  adminToken = token;
  admin.connected = true;
  admin.authenticated = true;
  admin.footballAvailable = Boolean(settings.footballAvailable);
  admin.aiAvailable = Boolean(settings.aiAvailable);
}

async function runAdminTask(task) {
  if (admin.busy) return;
  Object.assign(admin, { busy: true, error: "", success: "" });
  if (currentPage === "admin") render();
  try {
    await task();
  } catch (error) {
    if (error.status === 401) resetAdminSession();
    admin.error = error.message;
  } finally {
    admin.busy = false;
    if (currentPage === "admin") render();
  }
}

function claimAdminLaunch(ticket) {
  try {
    window.history.replaceState(null, "", "#admin");
  } catch {
    // The ticket expires and can be used at most once.
  }
  void runAdminTask(async () => {
    const settings = await apiRequest("/api/admin/claim", { body: { ticket } });
    setAdminSession(settings.token, settings);
    await refreshSharedCatalog();
  });
}

function submitAdminForm(event) {
  const form = event.target;
  switch (form.dataset.form) {
    case "admin-pin-setup":
    case "admin-pin": {
      event.preventDefault();
      if (admin.busy || !admin.access?.signedIn) return;
      const fields = new FormData(form);
      const pin = String(fields.get("pin") ?? "");
      const setup = form.dataset.form === "admin-pin-setup";
      const token = setup ? String(fields.get("token") ?? "").trim() : undefined;
      void runAdminTask(async () => {
        const settings = await apiRequest(setup ? "/api/admin/pin/setup" : "/api/admin/pin", { body: { pin, token } });
        setAdminSession(settings.token, settings);
        await refreshAdminAccess();
      });
      break;
    }
    case "admin-tactics": {
      event.preventDefault();
      if (!admin.authenticated || admin.busy) return;
      const fields = new FormData(form);
      const id = form.dataset.id;
      const team = admin.teams.find((entry) => entry.id === id);
      if (!team) return;
      const formation = fields.get("formation");
      const tactic = fields.get("tactic");
      const tacticalNote = String(fields.get("tacticalNote") ?? "").trim();
      const changes = formation !== team.formation || tactic !== team.tactic || tacticalNote !== (team.tacticalNote ?? "");
      if (!changes) return;
      const tacticsSource = team.tacticsSource ? {
        lastMatchDate: team.tacticsSource.lastMatchDate,
        formation: formation === team.formation ? team.tacticsSource.formation : [],
        style: tactic === team.tactic && tacticalNote === (team.tacticalNote ?? "") ? team.tacticsSource.style : [],
      } : undefined;
      rememberManualAdminDraft();
      void runAdminTask(async () => {
        const { teams } = await apiRequest("/api/admin/teams/tactics", { token: adminToken, body: { teams: [{ id, formation, tactic, tacticalNote, tacticsSource }] } });
        const savedTeam = teams[0];
        updateCatalog(admin.teams.map((entry) => entry.id === id ? savedTeam : entry));
        admin.success = `${savedTeam.name}의 전술을 저장했어요.`;
      });
      break;
    }
    case "admin-details": {
      event.preventDefault();
      if (!admin.authenticated || admin.busy) return;
      const team = admin.detailsBaseline;
      if (team?.id !== form.dataset.id) return;
      const draft = readAdminDetails(form);
      admin.detailsDraft = draft;
      const previousNames = new Map(team.players.map(({ id, name }) => [id, name]));
      const players = draft.players.map(({ id, name }) => ({ id, name: name.trim() }))
        .filter(({ id, name }) => name !== previousNames.get(id));
      const changedColor = draft.color.toLowerCase() !== team.color.toLowerCase();
      if (!changedColor && !players.length) {
        announce("변경한 내용이 없어요.");
        return;
      }
      rememberManualAdminDraft();
      void runAdminTask(async () => {
        const { team: savedTeam } = await apiRequest("/api/admin/teams/details", { token: adminToken, body: {
          id: draft.id, ...(changedColor ? { color: draft.color } : {}), ...(players.length ? { players } : {}),
        } });
        await catalogRequest;
        updateCatalog(admin.teams.map((entry) => entry.id === savedTeam.id ? savedTeam : entry));
        admin.detailsDraft = null;
        admin.detailsBaseline = null;
        admin.editingDetailsId = "";
        admin.success = `${savedTeam.name}의 팀 정보를 저장했어요.`;
        if (currentPage === "admin") announce(admin.success);
      });
      break;
    }
    case "admin-auth": {
      event.preventDefault();
      const token = String(new FormData(form).get("token") || "").trim();
      if (!token || !admin.connected) return;
      void runAdminTask(async () => {
        const settings = await apiRequest("/api/admin/status", { token });
        setAdminSession(token, settings);
      });
      break;
    }
    case "admin-team": {
      event.preventDefault();
      if (!admin.authenticated || admin.busy) return;
      admin.draft = readAdminDraft(form);
      void runAdminTask(async () => {
        const { team } = await apiRequest("/api/admin/teams", { token: adminToken, body: admin.draft });
        await catalogRequest;
        updateCatalog([...admin.teams.filter((item) => item.id !== team.id), team]);
        admin.success = `공용 팀 ‘${team.name}’ 등록을 완료했어요. 상대 선택과 클럽 불러오기에 표시돼요.`;
        admin.review = "";
        admin.draft = blankAdminDraft();
      });
      break;
    }
  }
}

function copySavedTeamToAdmin(id) {
  if (!admin.authenticated || admin.busy) return;
  const squad = state.teams.find((record) => record.squad.id === id)?.squad;
  if (!squad) return;
  const source = getTeam(squad.teamId);
  const fromPlayer = (player) => ({
    ...player, shirtNumber: playerShirtNumber(player),
  });
  admin.draft = {
    ...blankAdminDraft(), name: squad.name, short: source?.short ?? "", league: source?.league ?? "",
    formation: squad.formation, tactic: squad.tactic, color: squadIdentity(squad).color,
    players: [
      ...squad.lineup.map(({ position, player }) => player ? fromPlayer(player) : blankAdminPlayer(position)),
      ...squad.reserve.map(fromPlayer),
    ],
  };
  admin.error = "";
  admin.review = "";
  admin.success = `${squad.name}의 명단을 불러왔어요. 선수와 포지션을 검토한 뒤 공용 팀으로 등록할 수 있어요.`;
  go("admin");
}

function updateAdminRoster(form, change) {
  if (!admin.authenticated || admin.busy || !form) return;
  admin.draft = readAdminDraft(form);
  change(admin.draft);
  admin.error = "";
  admin.success = "";
  admin.review = "";
  render();
}

function fetchAdminRoster() {
  if (!admin.authenticated || !admin.footballAvailable || admin.busy) return;
  const idInput = main.querySelector('[name="footballTeamId"]');
  const teamId = Number(idInput?.value);
  if (!Number.isSafeInteger(teamId) || teamId < 1) {
    announce("Football-Data.org 팀 ID를 숫자로 입력해 주세요.");
    idInput?.focus();
    return;
  }
  const form = main.querySelector('form[data-form="admin-team"]');
  if (form) admin.draft = readAdminDraft(form);
  void runAdminTask(async () => {
    const { draft } = await apiRequest("/api/admin/football-draft", { token: adminToken, body: { teamId } });
    admin.draft = draft;
    admin.review = "";
    admin.success = "명단을 불러왔어요. 선수 포지션과 시연용 능력치를 확인한 뒤 등록해 주세요.";
  });
}

function reviewAdminRoster(form) {
  if (!admin.authenticated || !admin.aiAvailable || admin.busy || !form) return;
  admin.draft = readAdminDraft(form);
  admin.review = "";
  void runAdminTask(async () => {
    const { review } = await apiRequest("/api/admin/ai-review", { token: adminToken, body: { draft: admin.draft } });
    admin.review = review;
  });
}

function rememberManualAdminDraft() {
  const form = main.querySelector('form[data-form="admin-team"]');
  if (form) admin.draft = readAdminDraft(form);
}

function readAdminDetails(form) {
  return {
    id: form.dataset.id,
    color: form.elements.color.value,
    players: [...form.querySelectorAll('[name="playerName"]')].map((field) => ({ id: field.dataset.playerId, name: field.value })),
  };
}

function redrawAdminBulk(focusSelector, { caret, preserveScroll } = {}) {
  rememberManualAdminDraft();
  const scrollTop = preserveScroll ? main.querySelector(".admin-bulk-groups")?.scrollTop : 0;
  const opened = new Set(admin.bulk.openIds);
  for (const details of main.querySelectorAll("details[data-bulk-team-id]")) {
    if (details.open) opened.add(details.dataset.bulkTeamId);
    else opened.delete(details.dataset.bulkTeamId);
  }
  admin.bulk.openIds = [...opened];
  render();
  const groups = main.querySelector(".admin-bulk-groups");
  if (groups && scrollTop) groups.scrollTop = scrollTop;
  const focus = focusSelector && main.querySelector(focusSelector);
  focus?.focus({ preventScroll: true });
  if (Number.isInteger(caret)) focus?.setSelectionRange(caret, caret);
}

function moveAdminBulkPage(offset) {
  if (!admin.authenticated || admin.busy) return;
  const { page, pages } = adminBulkPage(admin.bulk);
  admin.bulk.page = Math.max(0, Math.min(pages - 1, page + offset));
  redrawAdminBulk('[data-control="admin-bulk-query"]');
}

function selectAdminBulkPage() {
  if (!admin.authenticated || admin.busy) return;
  const selected = new Set(admin.bulk.selectedIds);
  for (const { id, errors } of adminBulkPage(admin.bulk).groups) {
    if (!errors.length && selected.size < MAX_BULK_REGISTRATION) selected.add(id);
  }
  admin.bulk.selectedIds = [...selected];
  syncAdminBulkSelection(main, admin.bulk);
  main.querySelector('[data-action="admin-bulk-clear"]')?.focus({ preventScroll: true });
}

function clearAdminBulkSelection() {
  if (!admin.authenticated || admin.busy) return;
  admin.bulk.selectedIds = [];
  syncAdminBulkSelection(main, admin.bulk);
  main.querySelector('[data-action="admin-bulk-select-all"]:enabled, [data-control="admin-bulk-query"]')?.focus({ preventScroll: true });
}

function changeAdminBulkTeam(id, checked) {
  if (!admin.authenticated || admin.busy) return;
  const group = admin.bulk.groups.find((entry) => entry.id === id);
  if (!group || group.errors.length) return;
  const selected = new Set(admin.bulk.selectedIds);
  if (!checked) selected.delete(id);
  else if (selected.size < MAX_BULK_REGISTRATION) selected.add(id);
  else announce(`한 번에 ${MAX_BULK_REGISTRATION}팀까지 등록할 수 있어요.`);
  admin.bulk.selectedIds = [...selected];
  syncAdminBulkSelection(main, admin.bulk);
}

function changeAdminBulkPosition(id, index, position) {
  if (!admin.authenticated || admin.busy || !Object.hasOwn(POSITIONS, position)) return;
  const group = admin.bulk.groups.find((entry) => entry.id === id);
  const player = group?.team.players[index];
  if (!player || group.registered) return;
  const { name, shirtNumber } = player;
  group.team.players[index] = { ...blankAdminPlayer(position), name, shirtNumber };
  group.errors = rosterDraftErrors(group.team);
  if (group.errors.length) admin.bulk.selectedIds = admin.bulk.selectedIds.filter((value) => value !== group.id);
  redrawAdminBulk(`[data-control="admin-bulk-position"][data-id="${group.id}"][data-index="${index}"]`, { preserveScroll: true });
}

function searchAdminBulk(input) {
  if (input.dataset.control !== "admin-bulk-query" || !admin.authenticated || admin.busy) return;
  const query = input.value.slice(0, 120);
  if (admin.bulk.query === query) return;
  admin.bulk.query = query;
  admin.bulk.page = 0;
  redrawAdminBulk('[data-control="admin-bulk-query"]', { caret: input.selectionStart });
}

function loadAdminRosterCsv(file) {
  if (!admin.authenticated || admin.busy || !file) return;
  rememberManualAdminDraft();
  void runAdminTask(async () => {
    admin.bulk = emptyBulk();
    if (!file.size || file.size > MAX_ROSTER_CSV_BYTES) throw new Error("8MB 이하의 명단 CSV 파일을 선택해 주세요.");
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    } catch {
      throw new Error("UTF-8 형식의 CSV 파일을 선택해 주세요.");
    }
    const groups = readRosterCsv(text);
    const registered = new Set(admin.teams.filter(({ rosterSource }) => rosterSource?.season).map(({ name }) => name));
    for (const group of groups) {
      if (!registered.has(group.team.name)) continue;
      group.registered = true;
      group.errors.push("이 시즌의 팀 명단을 이미 등록했어요.");
    }
    admin.bulk = { ...emptyBulk(), fileName: file.name, groups };
  });
}

function registerAdminRosterBatch() {
  if (!admin.authenticated || admin.busy) return;
  const selected = new Set(admin.bulk.selectedIds);
  const drafts = admin.bulk.groups.filter(({ id, errors }) => selected.has(id) && errors.length === 0).map(({ team }) => team);
  if (!drafts.length || drafts.length > MAX_BULK_REGISTRATION) return;
  rememberManualAdminDraft();
  void runAdminTask(async () => {
    const { teams } = await apiRequest("/api/admin/teams/bulk", { token: adminToken, body: { teams: drafts } });
    await catalogRequest;
    updateCatalog([...admin.teams, ...teams]);
    admin.success = `공용 팀 ${teams.length}개를 등록했어요. 상대 선택과 클럽 명단 불러오기에 표시돼요.`;
    const registered = new Set(drafts);
    admin.bulk.groups = admin.bulk.groups.filter(({ team }) => !registered.has(team));
    admin.bulk.selectedIds = [];
  });
}

async function copyReport() {
  const report = activeReport();
  if (!report) return;
  const { win, draw, loss } = report.probabilities;
  const traits = (report.traits ?? []).map(({ side, name, label, detail, impact }) => (
    `${side === "home" ? report.squadName : report.opponentName} · ${name} (${impact === "strength" ? "강점" : "약점"}) · ${label} — ${detail}`
  ));
  const tactics = (report.tacticalNotes ?? []).map(({ label, detail }) => `${label} — ${detail}`);
  const ratings = (report.keyPlayers ?? []).filter(({ matchRating }) => Number.isFinite(matchRating))
    .map(({ side, name, matchRating }) => `${side === "home" ? "내 팀" : "상대 팀"} · ${name} · ${matchRating.toFixed(1)}/10`);
  const content = [
    "Pocket Tactician · 전술 리포트", `${report.squadName} ${report.score.join(" : ")} ${report.opponentName}`,
    `승 ${win}% · 무 ${draw}% · 패 ${loss}%`, "", "강점", ...report.strengths, "", "주의할 점", ...report.weaknesses,
    ...(tactics.length ? ["", "적용한 세부 전술", ...tactics] : []),
    ...(ratings.length ? ["", "키플레이어 경기 평점", ...ratings] : []),
    ...(traits.length ? ["", "경기에 반영된 선수 특징", ...traits] : []),
    "", "교체 시나리오", ...report.substitutions.map(({ minute, title, detail, planned }) =>
      `${minute ? `${minute}분 · ` : ""}${planned ? "적용한 교체 · " : ""}${title} — ${detail}`),
    "", "샘플 데이터 기반 시뮬레이션",
  ].join("\n");
  try {
    await navigator.clipboard.writeText(content);
    announce("리포트를 클립보드에 복사했어요.");
  } catch {
    dialog.innerHTML = `<div class="dialog-header"><h2 id="dialog-title">리포트 복사</h2>
      <button type="button" class="btn quiet" data-action="close-dialog" aria-label="닫기">×</button></div>
      <textarea readonly rows="12" aria-label="복사할 리포트">${esc(content)}</textarea>`;
    dialog.showModal();
    dialog.querySelector("textarea").select();
  }
}

document.addEventListener("click", (event) => {
  if (event.target.closest(".skip-link")) {
    event.preventDefault();
    main.focus();
    return;
  }
  const link = event.target.closest('a[href^="#"]');
  if (link && !event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
    const page = link.getAttribute("href").slice(1);
    if (Object.hasOwn(pages, page)) {
      event.preventDefault();
      go(page);
      return;
    }
  }
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const { action, player, slot, id, tab } = button.dataset;
  const actions = {
    "choose-player": () => {
      const squad = getActiveTeam(state)?.squad;
      if (!squad) return;
      editor.selectedId = player;
      editor.assignId = canEditSquad(squad) && squad.reserve.some((item) => item.id === player) ? player : "";
      render();
    },
    "select-slot": () => {
      if (editor.assignId) assign(editor.assignId, slot);
      else {
        editor.selectedId = player;
        render();
        main.querySelector(`[data-slot="${slot}"]`)?.focus({ preventScroll: true });
      }
    },
    "arm-player": () => {
      if (!canEditSquad(getActiveTeam(state)?.squad)) return;
      editor.assignId = editor.selectedId;
      render();
    },
    "cancel-assignment": () => { editor.assignId = ""; render(); },
    "sign-out": () => void signOut(),
    "retry-account": retryAccount,
    "edit-shirt-number": shirtNumberDialog,
    "edit-custom-player": editPlayerDialog,
    "delete-custom-player": deletePlayerDialog,
    "edit-saved-team": editTeamDialog,
    "delete-saved-team": deleteTeamDialog,
    "edit-bench": editBenchDialog,
    "import-squad": importDialog,
    "new-team": newTeamDialog,
    "new-player": customDialog,
    "select-style-player": () => setStyleReference(button, id),
    "clear-style-player": () => setStyleReference(button),
    "suggest-trait": () => suggestTrait(button),
    "apply-trait-suggestion": () => applyTraitSuggestion(button),
    "close-dialog": () => dialog.close(),
    "select-opponent": () => {
      if (!getTeam(id)) return;
      const offset = main.querySelector("[data-opponent-results]")?.scrollTop ?? 0;
      state.opponentId = id;
      save();
      render();
      const results = main.querySelector("[data-opponent-results]");
      if (results) results.scrollTop = offset;
      main.querySelector(`[data-action="select-opponent"][data-id="${id}"]`)?.focus({ preventScroll: true });
    },
    "run-simulation": () => runSimulation(button),
    "add-substitution": addSubstitution,
    "remove-substitution": () => removeSubstitution(Number(button.dataset.index)),
    "replay-match": replayMatch,
    "restart-match": restartMatch,
    "toggle-match-play": () => togglePlayback("playing"),
    "toggle-match-speed": () => togglePlayback("fast"),
    "toggle-match-view": toggleMatchView,
    "finish-match": () => { if (playback) revealMatch(playback.match.events.length - 1); },
    "show-match-report": showMatchReport,
    "admin-logout": () => { resetAdminSession(); admin.draft = blankAdminDraft(); render(); },
    "publish-current-team": () => copySavedTeamToAdmin(state.activeTeamId),
    "admin-use-saved-team": () => copySavedTeamToAdmin(main.querySelector('[name="savedTeamId"]')?.value),
    "admin-add-player": () => updateAdminRoster(button.form, (draft) => draft.players.push(blankAdminPlayer())),
    "admin-remove-player": () => updateAdminRoster(button.form, (draft) => draft.players.splice(Number(button.dataset.index), 1)),
    "admin-football-draft": fetchAdminRoster,
    "admin-ai-review": () => reviewAdminRoster(button.form),
    "admin-bulk-submit": registerAdminRosterBatch,
    "admin-edit-tactics": () => {
      if (!admin.authenticated || admin.busy || !admin.teams.some((team) => team.id === id)) return;
      rememberManualAdminDraft();
      admin.editingDetailsId = "";
      admin.detailsDraft = null;
      admin.detailsBaseline = null;
      admin.editingTacticsId = id;
      render();
      document.querySelector("#admin-tactics-panel")?.scrollIntoView({ block: "start" });
      main.querySelector('[data-form="admin-tactics"] select')?.focus({ preventScroll: true });
    },
    "admin-cancel-tactics": () => {
      rememberManualAdminDraft();
      admin.editingTacticsId = "";
      render();
    },
    "admin-edit-details": () => {
      const team = admin.teams.find((entry) => entry.id === id);
      if (!admin.authenticated || admin.busy || !team) return;
      rememberManualAdminDraft();
      if (admin.editingDetailsId !== id) {
        admin.detailsBaseline = team;
        admin.detailsDraft = { id, color: team.color, players: team.players.map(({ id: playerId, name }) => ({ id: playerId, name })) };
      }
      admin.editingTacticsId = "";
      admin.editingDetailsId = id;
      render();
      main.querySelector("#admin-details-panel")?.scrollIntoView({ block: "start" });
      main.querySelector('[data-form="admin-details"] input')?.focus({ preventScroll: true });
    },
    "admin-cancel-details": () => {
      rememberManualAdminDraft();
      const editing = admin.editingDetailsId;
      admin.editingDetailsId = "";
      admin.detailsDraft = null;
      admin.detailsBaseline = null;
      render();
      main.querySelector(`[data-action="admin-edit-details"][data-id="${editing}"]`)?.focus();
    },
    "admin-bulk-select-all": selectAdminBulkPage,
    "admin-bulk-clear": clearAdminBulkSelection,
    "admin-bulk-prev-page": () => moveAdminBulkPage(-1),
    "admin-bulk-next-page": () => moveAdminBulkPage(1),
    "go-simulation": () => go("simulation"),
    "open-report": () => { reportId = id; reportTab = "analysis"; go("report"); },
    "report-tab": () => {
      reportTab = tab;
      render();
      main.querySelector(`[data-action="report-tab"][data-tab="${tab}"]`)?.focus({ preventScroll: true });
    },
    "copy-report": copyReport,
  };
  actions[action]?.();
});

function refreshRoster() {
  const list = main.querySelector("#roster-list");
  const squad = getActiveTeam(state)?.squad;
  if (list && squad) list.innerHTML = rosterRows(squad, editor.query, editor.position, editor.selectedId);
}

main.addEventListener("change", (event) => {
  const { value, dataset } = event.target;
  if (dataset.control === "admin-bulk-file") {
    loadAdminRosterCsv(event.target.files?.[0]);
    return;
  }
  if (dataset.control === "admin-bulk-team") {
    changeAdminBulkTeam(value, event.target.checked);
    return;
  }
  if (dataset.control === "admin-bulk-position") {
    changeAdminBulkPosition(dataset.id, Number(dataset.index), value);
    return;
  }
  if (dataset.adminPosition !== undefined) {
    updateAdminRoster(event.target.form, () => {});
    return;
  }
  if (dataset.control === "position-filter") {
    editor.position = value;
    refreshRoster();
    return;
  }
  if (dataset.control === "history-report") {
    if (!state.reports.some(({ id }) => id === value)) return;
    reportId = value;
    reportTab = "analysis";
    render();
    return;
  }
  const active = getActiveTeam(state);
  if (!active) return;
  if (dataset.control === "active-team" && switchTeam(state, value)) {
    resetEditor();
  } else if (dataset.control === "formation" && canEditSquad(active.squad) && Object.hasOwn(FORMATIONS, value)) {
    const previousLineup = active.squad.lineup;
    active.squad = normalizeBench(reformSquad(active.squad, value));
    reconcileSubstitutions(active, previousLineup);
  } else if (dataset.control === "tactic" && canEditSquad(active.squad) && Object.hasOwn(TACTICS, value)) {
    active.squad.tactic = value;
  } else if (["sub-out", "sub-in", "sub-minute"].includes(dataset.control)) {
    updateSubstitution(active, dataset, value);
    return;
  } else {
    return;
  }
  save();
  render();
});

main.addEventListener("submit", submitAdminForm);

function searchOpponents(input) {
  opponentQuery = input.value.slice(0, 120);
  const results = main.querySelector("[data-opponent-results]");
  if (results) {
    results.innerHTML = renderOpponentGroups(getTeamCatalog(), state.opponentId, opponentQuery, opponentOpenLeagues);
    results.scrollTop = 0;
  }
}

main.addEventListener("toggle", (event) => {
  const league = event.target.dataset?.opponentLeague;
  if (opponentQuery.trim() || !league || !main.contains(event.target)) return;
  if (event.target.open) opponentOpenLeagues.add(league);
  else opponentOpenLeagues.delete(league);
}, true);

main.addEventListener("compositionend", (event) => {
  if (event.target.dataset.control === "opponent-search") searchOpponents(event.target);
  else searchAdminBulk(event.target);
});

main.addEventListener("input", (event) => {
  if (event.target.form?.dataset.form === "admin-details") admin.detailsDraft = readAdminDetails(event.target.form);
  if (event.target.dataset.control === "opponent-search") {
    if (!event.isComposing) searchOpponents(event.target);
    return;
  }
  if (event.target.dataset.control === "admin-bulk-query") {
    if (!event.isComposing) searchAdminBulk(event.target);
    return;
  }
  if (event.target.dataset.control === "sub-minute") {
    const active = getActiveTeam(state);
    if (active) updateSubstitution(active, event.target.dataset, event.target.value);
  }
  if (event.target.dataset.control === "player-search") {
    editor.query = event.target.value;
    refreshRoster();
  }
  if (event.target.dataset.control === "tactical-note") {
    const squad = getActiveTeam(state)?.squad;
    if (!canEditSquad(squad)) return;
    squad.tacticalNote = event.target.value.slice(0, 380);
    save();
    const feedback = main.querySelector("#tactical-note-feedback");
    if (feedback) feedback.innerHTML = renderTacticalFeedback(planFor(squad));
  }
});

dialog.addEventListener("input", (event) => {
  if (event.target.name === "name" || event.target.name === "shirtNumber") event.target.setCustomValidity("");
  if (event.target.name === "styleSearch") refreshStyleResults(event.target.form);
});
dialog.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.isComposing || event.target.name !== "styleSearch") return;
  event.preventDefault();
  event.target.form.querySelector('[data-action="select-style-player"]')?.focus();
});
dialog.addEventListener("change", (event) => {
  if (event.target.name === "benchPlayer" || event.target.name === "benchLimit") {
    updateBenchStatus(event.target.form);
    return;
  }
  if (event.target.name !== "position") return;
  const { value, form } = event.target;
  const skills = dialog.querySelector("[data-skill-group]");
  const nextGroup = value === "GK" ? "keeper" : "outfield";
  if (skills.dataset.skillGroup !== nextGroup) {
    skills.dataset.skillGroup = nextGroup;
    skills.innerHTML = renderCustomSkills(value);
    const effects = getTraitEffects(value);
    for (const side of ["strength", "weakness"]) {
      const input = form.elements.namedItem(`${side}Effect`);
      const effect = input.value;
      input.innerHTML = renderEffectOptions(value);
      input.value = Object.hasOwn(effects, effect) ? effect : "";
    }
  }
  if (form) clearTraitSuggestions(form);
});
dialog.addEventListener("submit", submitForm);

main.addEventListener("dragstart", (event) => {
  if (!canEditSquad(getActiveTeam(state)?.squad)) return;
  const handle = event.target.closest("[draggable='true'][data-player]");
  if (!handle?.dataset.player) return;
  draggedPlayer = handle.dataset.player;
  event.dataTransfer.setData("text/plain", draggedPlayer);
  event.dataTransfer.effectAllowed = "move";
});
main.addEventListener("dragover", (event) => {
  const slot = event.target.closest("[data-action='select-slot']");
  if (!slot || !draggedPlayer) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
  slot.classList.add("drop-target");
});
main.addEventListener("dragleave", (event) => {
  const slot = event.target.closest("[data-action='select-slot']");
  if (slot && !slot.contains(event.relatedTarget)) slot.classList.remove("drop-target");
});
main.addEventListener("drop", (event) => {
  const slot = event.target.closest("[data-action='select-slot']");
  if (!slot || !draggedPlayer) return;
  event.preventDefault();
  assign(draggedPlayer, slot.dataset.slot);
  draggedPlayer = "";
});
main.addEventListener("dragend", () => {
  draggedPlayer = "";
  main.querySelectorAll(".drop-target").forEach((slot) => slot.classList.remove("drop-target"));
});

function followHistory() {
  const page = pageFromHash();
  if (page !== currentPage) showPage(page);
}

window.addEventListener("hashchange", followHistory);
window.addEventListener("popstate", followHistory);
window.addEventListener("online", () => { void flushWorkspace(); void refreshMatchReports(); });
window.addEventListener("beforeunload", (event) => {
  if (!account.user || (workspaceSaved === workspaceChange && !state.reports.some(({ awaitingServer }) => awaitingServer))) return;
  event.preventDefault();
  event.returnValue = "";
});
render();
void refreshSharedCatalog();
void loadAccount();
if (launchTicket) claimAdminLaunch(launchTicket);
if (serverMode && location.search) {
  const status = new URLSearchParams(location.search).get("auth");
  if (["google-cancelled", "google-failed"].includes(status)) {
    announce(status === "google-cancelled" ? "Google 로그인을 취소했어요." : "Google 로그인을 완료하지 못했어요. 다시 시도해 주세요.");
    window.history.replaceState(null, "", `${location.pathname}${location.hash}`);
  }
}
document.querySelector("#startup").hidden = true;
document.querySelector(".app").hidden = false;
if (location.protocol !== "file:" && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}
