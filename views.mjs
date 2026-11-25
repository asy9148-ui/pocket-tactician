import { SAMPLE_SEASON, TACTICS, TEAMS, createSquad, getTeam, getTeamCatalog, lineupCount } from "./squads.mjs";
import { canEditSquad, matchBench, maxPlannedSubstitutions } from "./team-workspace.mjs";
import { crest, escapeHtml, pageHead, pitch, squadIdentity } from "./ui.mjs";

const timeFormatter = new Intl.DateTimeFormat("ko-KR", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function opponentFor(state) {
  return getTeam(state.opponentId) ?? TEAMS[1];
}

function tacticOptions(value) {
  return Object.entries(TACTICS).map(([id, { name }]) => (
    `<option value="${id}"${value === id ? " selected" : ""}>${escapeHtml(name)}</option>`
  )).join("");
}

function shortDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : timeFormatter.format(date);
}

function averageRating(squad) {
  const active = squad.lineup.map(({ player }) => player).filter(Boolean);
  return active.length ? Math.round(active.reduce((sum, player) => sum + player.rating, 0) / active.length) : "–";
}

function recentReports(reports) {
  if (reports.length === 0) {
    return `<div class="recent-empty"><p>저장된 리포트가 없어요.</p><a href="#simulation" class="text-link">첫 경기 시뮬레이션</a></div>`;
  }

  return `<ul class="history-list">${reports.slice(0, 3).map((report) => `
    <li><button type="button" data-action="open-report" data-id="${escapeHtml(report.id)}">
      <span><strong>${escapeHtml(report.squadName)} · ${escapeHtml(report.opponentName)}</strong><small>${escapeHtml(shortDate(report.createdAt))}</small></span>
      <span class="history-score" aria-label="${report.flowSource === "played" ? "최종 스코어" : "예상 점수"} ${escapeHtml(report.score[0])} 대 ${escapeHtml(report.score[1])}">${escapeHtml(report.score[0])} : ${escapeHtml(report.score[1])}</span>
    </button></li>`).join("")}</ul>`;
}

export function renderHome(state) {
  const { squad, reports } = state;
  const opponent = opponentFor(state);
  const tactic = TACTICS[squad.tactic];
  const assigned = lineupCount(squad);
  const editable = canEditSquad(squad);
  const squadAction = !editable ? "스쿼드 보기" : assigned < 11 ? "스쿼드 구성" : "스쿼드 편집";

  return `<section class="hero" aria-labelledby="home-title">
    <div class="hero-content">
      <span class="hero-label"><span class="status-dot" aria-hidden="true"></span> 다음 상대 · ${escapeHtml(opponent.name)}</span>
      <h1 id="home-title" class="hero-title">나만의 전술을<br>경기에서 검증하세요</h1>
      <p class="hero-description">라인업과 교체 전략을 짜고, 상대 클럽과 어떤 경기가 펼쳐질지 확인하세요.</p>
      <div class="hero-actions">
        <a class="btn primary" href="#squad">${squadAction} <span aria-hidden="true">→</span></a>
        <a class="btn secondary" href="#simulation">시뮬레이션 설정</a>
      </div>
    </div>
  </section>
  <div class="dashboard-grid">
    <section class="panel" aria-labelledby="lineup-title">
      <div class="panel-title"><h2 id="lineup-title">선택한 스쿼드</h2><a href="#squad" class="text-link">${editable ? "라인업 편집" : "라인업 보기"} <span aria-hidden="true">→</span></a></div>
      <div class="lineup-summary">${crest(squadIdentity(squad))}<div class="team-text"><strong>${escapeHtml(squad.name)}</strong><small>${escapeHtml(squad.formation)} · 선발 ${assigned}/11명</small></div></div>
      ${pitch(squad, { preview: true })}
    </section>
    <div class="overview-stack">
      <section class="panel tactics-summary" aria-labelledby="tactics-title">
        <div class="panel-title"><h2 id="tactics-title">팀 전술</h2></div>
        <label class="control-field" for="home-tactic"><span>플레이 스타일</span><select id="home-tactic" data-control="tactic" aria-describedby="home-tactic-description"${editable ? "" : " disabled"}>${tacticOptions(squad.tactic)}</select></label>
        <p id="home-tactic-description">${escapeHtml(tactic.description)}</p>
      </section>
      <section class="panel recent-card" aria-labelledby="recent-title">
        <div class="panel-title"><h2 id="recent-title">최근 시뮬레이션</h2>${reports.length ? '<a href="#report" class="text-link">리포트 보기 <span aria-hidden="true">→</span></a>' : ""}</div>
        ${recentReports(reports)}
      </section>
    </div>
  </div>`;
}

function matchupTeam(team, squad, label) {
  const assigned = lineupCount(squad);
  const summary = assigned === 11 ? `평균 능력치 ${averageRating(squad)}` : `선발 ${assigned}/11명`;
  return `<div class="matchup-team">
    ${crest(team)}
    <div class="team-text"><small>${label}</small><strong>${escapeHtml(squad.name)}</strong><span>${escapeHtml(squad.formation)} · ${summary}</span></div>
  </div>`;
}

function opponentTactics(team) {
  const evidence = [...(team.tacticsSource?.formation ?? []), ...(team.tacticsSource?.style ?? [])];
  if (!team.tacticalNote && !evidence.length) return "";
  const links = [...new Map(evidence.map((item) => [item.url, item])).values()];
  return `<details class="opponent-tactics">
    <summary>상대 전술 · ${escapeHtml(team.formation)} · ${escapeHtml(TACTICS[team.tactic]?.name)}</summary>
    ${team.tacticalNote ? `<p>${escapeHtml(team.tacticalNote)}</p>` : ""}
    ${links.length ? `<ul class="data-sources">${links.map(({ date, url, label }) => `<li><a class="text-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(date)} · ${escapeHtml(label)}</a></li>`).join("")}</ul>` : ""}
  </details>`;
}

const opponentLeagues = [
  ["K리그1", "K League 1", "K리그 1", "케이리그1"],
  ["K리그2", "K League 2", "K리그 2", "케이리그2"],
  ["프리미어리그", "Premier League", "English Premier League", "EPL"],
  ["라리가", "La Liga"],
  ["분데스리가", "Bundesliga"],
  ["리그 1", "Ligue 1"],
];
const opponentNameAliases = {
  "arsenal": "아스널 아스날 Arsenal",
  "arsenalfc": "아스널 아스날",
  "liverpool": "Liverpool",
  "liverpoolfc": "리버풀",
  "mancity": "Manchester City Man City 맨시티",
  "manchestercityfc": "맨체스터시티 맨시티",
  "manchesterunitedfc": "맨체스터유나이티드 맨유 Man United",
  "chelseafc": "첼시",
  "tottenhamhotspurfc": "토트넘 토튼햄",
  "barcelona": "FC Barcelona",
  "fcbarcelona": "바르셀로나 바르샤",
  "realmadridcf": "레알마드리드",
  "atleticomadrid": "아틀레티코마드리드 AT마드리드",
  "parissaintgermainfc": "파리생제르맹 PSG",
  "fcbayernmunich": "바이에른뮌헨 Bayern München",
  "borussiadortmund": "보루시아도르트문트",
  "daejeonhanacitizen": "대전하나시티즌 대전",
  "jeonbukhyundaimotors": "전북현대모터스 전북",
  "pohangsteelers": "포항스틸러스 포항",
  "fc서울": "FC Seoul",
  "fc안양": "FC Anyang",
  "울산hd": "Ulsan HD Ulsan Hyundai 울산현대",
  "강원fc": "Gangwon FC",
  "광주fc": "Gwangju FC",
  "부천fc": "Bucheon FC",
  "김천상무": "Gimcheon Sangmu",
  "인천유나이티드": "Incheon United",
  "제주sk": "Jeju SK Jeju United",
};

function opponentSearchKey(value = "") {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").normalize("NFC")
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

const leagueAliases = new Map(opponentLeagues.flatMap((names) =>
  names.map((name) => [opponentSearchKey(name), names])));

function opponentCards(teams, activeId) {
  return teams.map((team) => {
    const active = team.id === activeId;
    return `<button type="button" class="opponent-card${active ? " selected" : ""}" data-action="select-opponent" data-id="${escapeHtml(team.id)}" aria-pressed="${active}">
      ${crest(team)}<strong>${escapeHtml(team.name)}</strong>
    </button>`;
  }).join("");
}

export function renderOpponentGroups(teams, activeId, query = "", openLeagues = []) {
  const terms = query.split(/\s+/).map(opponentSearchKey).filter(Boolean);
  const open = new Set(openLeagues);
  const groups = new Map();
  let count = 0;
  for (const team of teams) {
    const leagueName = team.league?.trim() || "기타 클럽";
    const leagueNames = leagueAliases.get(opponentSearchKey(leagueName)) ?? [leagueName];
    const label = leagueNames[0];
    const name = team.name.replace(/\s*\(20\d{2}(?:\/\d{2})?\)$/, "");
    const alias = opponentNameAliases[team.id] ?? opponentNameAliases[opponentSearchKey(name)] ?? "";
    const searchText = [team.name, team.short, alias, ...leagueNames].map(opponentSearchKey).join(" ");
    if (!terms.every((term) => searchText.includes(term))) continue;
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(team);
    count += 1;
  }
  const collator = new Intl.Collator("ko", { numeric: true });
  const sorted = [...groups.entries()].sort(([a], [b]) => collator.compare(a, b));
  const status = terms.length ? `<p class="opponent-result-status" role="status">${count ? `검색 결과 ${count}팀` : "검색 결과가 없어요. 팀 이름이나 리그를 다시 확인하세요."}</p>` : "";
  return status + sorted.map(([label, members]) => {
    const clubs = [...members].sort((a, b) => collator.compare(a.name, b.name));
    return `<details class="opponent-league" data-opponent-league="${escapeHtml(label)}"${terms.length || open.has(label) ? " open" : ""}>
      <summary>${escapeHtml(label)}<span class="opponent-league-count">${clubs.length}팀</span></summary>
      <div class="opponent-list">${opponentCards(clubs, activeId)}</div>
    </details>`;
  }).join("");
}

function substitutionControls({ squad, substitutions = [] }) {
  const bench = matchBench(squad);
  const starters = squad.lineup.filter(({ player }) => Boolean(player));
  const maximum = maxPlannedSubstitutions(squad);
  const reservedSlots = new Set(substitutions.map(({ slotId }) => slotId));
  const reservedPlayers = new Set(substitutions.map(({ playerId }) => playerId));
  const rows = substitutions.map((plan, index) => {
    const lineupOptions = starters.filter(({ slotId }) => slotId === plan.slotId || !reservedSlots.has(slotId))
      .map(({ slotId, player, position }) => (
        `<option value="${escapeHtml(slotId)}"${slotId === plan.slotId ? " selected" : ""}>${escapeHtml(player.name)} · ${escapeHtml(position)}</option>`
      )).join("");
    const benchOptions = bench.filter(({ id }) => id === plan.playerId || !reservedPlayers.has(id))
      .map(({ id, name, position }) => (
        `<option value="${escapeHtml(id)}"${id === plan.playerId ? " selected" : ""}>${escapeHtml(name)} · ${escapeHtml(position)}</option>`
      )).join("");
    const row = index + 1;
    return `<li class="substitution-row" aria-labelledby="substitution-${row}-title">
      <div class="substitution-row-header">
        <h4 id="substitution-${row}-title">교체 ${row}</h4>
        <button type="button" class="btn quiet" data-action="remove-substitution" data-index="${index}" aria-label="교체 ${row} 삭제">삭제</button>
      </div>
      <div class="control-grid">
        <label class="control-field"><span>나갈 선수</span><select data-control="sub-out" data-index="${index}"><option value="">선발 선수 선택</option>${lineupOptions}</select></label>
        <label class="control-field"><span>들어올 선수</span><select data-control="sub-in" data-index="${index}"><option value="">벤치 선수 선택</option>${benchOptions}</select></label>
        <label class="control-field"><span>교체 시간 (분)</span><input type="number" min="1" max="89" step="1" inputmode="numeric" value="${escapeHtml(plan.minute ?? "")}" data-control="sub-minute" data-index="${index}"></label>
      </div>
    </li>`;
  }).join("");
  const hint = maximum
    ? `교체 시간을 1~89분 사이로 지정하세요.${maximum > 1 ? " 같은 시간에 여러 선수를 교체할 수 있어요." : ""}`
    : "스쿼드에 선발과 벤치 선수를 배치하면 교체 계획을 추가할 수 있어요.";

  return `<section class="substitution-plan" aria-labelledby="substitution-title">
    <div class="substitution-plan-header"><h3 id="substitution-title">교체 계획</h3>${maximum ? `<span>${substitutions.length}/${maximum}건</span>` : ""}</div>
    <p class="substitution-hint" id="substitution-hint">${hint}</p>
    ${rows ? `<ol class="substitution-list">${rows}</ol>` : ""}
    ${maximum ? `<button type="button" class="btn secondary" data-action="add-substitution" aria-describedby="substitution-hint"${substitutions.length >= maximum ? " disabled" : ""}>교체 계획 추가 <span aria-hidden="true">+</span></button>` : ""}
  </section>`;
}

export function renderTacticalFeedback(plan) {
  const { instructions = [], warnings = [] } = plan ?? {};
  if (!instructions.length && !warnings.length) {
    return '<p class="notice">인버티드 풀백, 라볼피아나, 원볼란치와 투볼란치 표현을 적용할 수 있어요.</p>';
  }
  return `${instructions.length ? `<ul class="tactical-moves">${instructions.map(({ label, detail }) =>
    `<li><strong>${escapeHtml(label)}</strong><span>${escapeHtml(detail)}</span></li>`).join("")}</ul>` : ""}
    ${warnings.map((warning) => `<p class="notice tactical-warning">${escapeHtml(warning)}</p>`).join("")}`;
}

export function renderSimulation(state) {
  const { squad } = state;
  const editable = canEditSquad(squad);
  const opponent = opponentFor(state);
  const awaySquad = createSquad(opponent);
  const assigned = lineupCount(squad);
  const needsPlayers = assigned < 11;

  return `${pageHead("매치업 설정", "상대 클럽과 교체 전략을 선택하세요.")}
  <div class="setup-grid">
    <section class="panel matchup-card" aria-labelledby="matchup-title">
      <div class="panel-title"><h2 id="matchup-title">매치업 프리뷰</h2><a class="btn secondary" href="#squad">내 팀 바꾸기</a></div>
      <div class="matchup-teams">${matchupTeam(squadIdentity(squad), squad, "내 스쿼드")}<span class="matchup-score" aria-hidden="true">VS</span>${matchupTeam(opponent, awaySquad, "상대팀")}</div>
      ${opponentTactics(opponent)}
      <h3 id="opponent-title">상대 클럽</h3>
      <label class="control-field opponent-search" for="opponent-search"><span>클럽·리그 검색</span>
        <input id="opponent-search" type="search" data-control="opponent-search" aria-controls="opponent-results" autocomplete="off" maxlength="120" placeholder="예: 서울, Arsenal, K리그1" value="${escapeHtml(state.opponentQuery ?? "")}">
      </label>
      <div class="opponent-results" id="opponent-results" role="group" aria-labelledby="opponent-title" data-opponent-results>${renderOpponentGroups(getTeamCatalog(), opponent.id, state.opponentQuery, state.opponentOpenLeagues)}</div>
    </section>
    <section class="panel" aria-labelledby="plan-title">
      <div class="panel-title"><h2 id="plan-title">전술 및 교체</h2></div>
      <label class="control-field" for="simulation-tactic"><span>팀 전술</span><select id="simulation-tactic" data-control="tactic" aria-describedby="simulation-tactic-description"${editable ? "" : " disabled"}>${tacticOptions(squad.tactic)}</select></label>
      <p class="notice" id="simulation-tactic-description">${escapeHtml(TACTICS[squad.tactic].description)}</p>
      <div class="tactical-note">
        <label class="control-field" for="simulation-tactical-note"><span>세부 전술 메모 <small>선택</small></span>
          <textarea id="simulation-tactical-note" data-control="tactical-note" rows="3" maxlength="380" aria-describedby="tactical-note-feedback"
            ${editable ? 'placeholder="예: 66번(오른쪽 풀백)을 인버티드 풀백으로 쓰고, 투볼란치로 중원을 지킨다."' : "readonly"}>${escapeHtml(squad.tacticalNote)}</textarea>
        </label>
        <div id="tactical-note-feedback" aria-live="polite">${editable || squad.tacticalNote ? renderTacticalFeedback(state.tacticalPlan) : ""}</div>
      </div>
      ${substitutionControls(state)}
      ${needsPlayers ? `<p class="notice" id="match-readiness">선발 11명이 필요해요. <a href="#squad">스쿼드에서 ${11 - assigned}명 더 배치하세요.</a></p>` : ""}
      <div class="simulation-actions"><button type="button" class="btn ${state.matchAiAvailable ? "secondary" : "primary"}" data-action="run-simulation"${needsPlayers ? ' disabled aria-describedby="match-readiness"' : state.matchStarting ? " disabled" : ""}>경기 시작 <span aria-hidden="true">→</span></button>
        ${state.matchAiAvailable ? `<button type="button" class="btn primary" data-action="run-simulation" data-mode="ai"${needsPlayers || state.matchStarting ? " disabled" : ""}>AI 경기 생성</button>` : ""}
        ${state.matchInProgress ? '<a class="btn secondary" href="#match">진행 중인 경기 보기</a>' : ""}</div>
      ${state.matchStarting ? '<p class="notice" role="status">경기 기록을 만드는 중이에요.</p>' : `<p class="notice">${state.accountName
        ? "경기가 끝나면 리포트와 다시 보기를 계정에서 다시 열 수 있어요."
        : "게스트 경기 기록은 이 탭을 닫으면 사라져요."}</p>`}
    </section>
  </div>`;
}

export function renderData({ reports, accountName, accountError, accountConflict, accountWorkspaceReady, canGoogleSignIn, serverMode }) {
  const clubs = getTeamCatalog();
  const rosterCount = clubs.reduce((sum, team) => sum + team.players.length, 0);
  const importedClubs = clubs.filter(({ rosterSource }) => ["OpenFootballBase", "Wikipedia"].includes(rosterSource?.provider));
  const hasOpenFootballBase = importedClubs.some(({ rosterSource }) => rosterSource.provider === "OpenFootballBase");
  const rosterSources = [
    [TEAMS[0].source, "프리미어리그 2024–25 선수 등록 명단"],
    [TEAMS.at(-1).source, "FC 바르셀로나 2024–25 선수 기록"],
  ];

  const accountHelp = accountName ? "완료한 경기, 개인 스쿼드와 교체 계획이 계정에 저장돼요. 다른 기기에서도 같은 계정으로 이어서 사용할 수 있어요."
    : "게스트 기록은 이 탭에서만 유지돼요. 탭을 닫거나 새로고침하면 초기화돼요.";
  return `${pageHead("데이터 및 저장", "공용 명단 출처와 내 경기 저장 방식을 확인하세요.", '<a href="#admin" class="btn secondary">관리자 · 공용 팀 관리</a>')}
  <div class="data-grid">
    <section class="panel data-stat"><h2>공용 클럽</h2><strong>${clubs.length}</strong></section>
    <section class="panel data-stat"><h2>공용 선수</h2><strong>${rosterCount}</strong></section>
    <section class="panel data-stat"><h2>경기 기록</h2><strong>${reports.length}</strong></section>
  </div>
  <div class="setup-grid">
    <section class="panel" aria-labelledby="data-source-title">
      <div class="panel-title"><h2 id="data-source-title">선수 명단 출처</h2></div>
      <p>기본 팀은 ${escapeHtml(SAMPLE_SEASON)}를 사용해요. 관리자가 등록한 팀은 상대 목록과 클럽 불러오기에 함께 표시돼요.</p>
      <ul class="data-sources">${rosterSources.map(([url, name]) => `<li><a class="text-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(name)}</a></li>`).join("")}</ul>
      ${importedClubs.length ? `<details class="imported-roster-sources"><summary>불러온 공용 팀 ${importedClubs.length}개의 출처</summary>
        <p>위키백과 기여자의 시즌별 명단을 사용했어요. 원본을 바탕으로 게임용 포지션을 정리하고 능력치를 추가했어요.</p>
        <ul class="data-sources">
          ${hasOpenFootballBase ? '<li><a class="text-link" href="https://github.com/florentfougeres/OpenFootballBase-Data" target="_blank" rel="noopener noreferrer">OpenFootballBase 데이터</a></li>' : ""}
          <li><a class="text-link" href="https://creativecommons.org/licenses/by-sa/4.0/deed.ko" target="_blank" rel="noopener noreferrer">명단 데이터 라이선스 CC BY-SA 4.0</a></li>
          ${importedClubs.map(({ name, rosterSource }) => `<li><a class="text-link" href="${escapeHtml(rosterSource.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(name)}</a> · ${rosterSource.provider === "Wikipedia" ? "위키백과" : "OpenFootballBase"}</li>`).join("")}
        </ul></details>` : ""}
    </section>
    <section class="panel" aria-labelledby="data-method-title">
      <div class="panel-title"><h2 id="data-method-title">시뮬레이션과 저장 방식</h2></div>
      <p>${accountName ? `<strong>${escapeHtml(accountName)}</strong> 계정 · ` : ""}${accountHelp}</p>
      ${accountError ? `<p class="notice" role="status">${escapeHtml(accountError)}</p><button type="button" class="btn secondary" data-action="retry-account">${accountConflict ? "서버 저장본 불러오기" : accountWorkspaceReady ? "다시 저장" : "다시 연결"}</button>` : ""}
      ${!accountName && canGoogleSignIn ? '<a class="btn secondary" href="/api/auth/google/start?returnTo=%23data">Google로 로그인</a>' : ""}
      ${!accountName && !canGoogleSignIn ? `<p>${serverMode ? "서버에서 Google 로그인을 설정하면 계정에 저장할 수 있어요." : "Google 로그인은 서버 주소에서 이용할 수 있어요."}</p>` : ""}
    </section>
  </div>`;
}
