const formatDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });
const symbols = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, (symbol) => symbols[symbol]);
}

function percent(value) {
  return Math.max(0, Math.min(100, Number(value) || 0));
}

function color(value, fallback) {
  return /^#[\da-f]{6}$/i.test(value) ? value : fallback;
}

function decimal(value) {
  return Number.isFinite(value) ? value.toFixed(2) : '–';
}

function abbreviation(name) {
  const abbreviations = { '아스널': 'ARS', '리버풀': 'LIV', '맨체스터 시티': 'MCI', '맨시티': 'MCI', '바르셀로나': 'BAR' };
  const label = String(name).trim();
  return Object.hasOwn(abbreviations, label) ? abbreviations[label] : Array.from(label).slice(0, 3).join('');
}

function badge(name, side) {
  return `<span class="pt-team-mark pt-team-mark--${side}" aria-hidden="true">${escapeHTML(abbreviation(name))}</span>`;
}

function scoreboard(report) {
  const { score, squadName, opponentName, xg, probabilities } = report;
  const { win, draw, loss } = probabilities;
  const played = report.flowSource === 'played';
  const scoreLabel = played ? '최종 스코어' : '예상 스코어';
  const date = new Date(report.createdAt);
  return `
    <section class="pt-score" aria-label="${played ? '최종 스코어와 경기 전 승률' : '예상 스코어와 승률'}">
      <div class="pt-score-kicker"><span class="pt-score-dot" aria-hidden="true"></span>${scoreLabel}</div>
      <div class="pt-score-board">
        <div class="pt-score-team">${badge(squadName, 'home')}<strong>${escapeHTML(squadName)}</strong><span>내 스쿼드</span></div>
        <div class="pt-score-center">
          <div class="pt-score-number" role="img" aria-label="${scoreLabel} ${escapeHTML(score[0])} 대 ${escapeHTML(score[1])}">${escapeHTML(score[0])}<span aria-hidden="true">:</span>${escapeHTML(score[1])}</div>
          <div class="pt-score-xg" role="img" aria-label="기대 득점 ${decimal(xg[0])} 대 ${decimal(xg[1])}"><span>${decimal(xg[0])}</span> xG <span>${decimal(xg[1])}</span></div>
        </div>
        <div class="pt-score-team">${badge(opponentName, 'away')}<strong>${escapeHTML(opponentName)}</strong><span>상대팀</span></div>
      </div>
      <div class="pt-probability">
        <div class="pt-probability-bar" aria-hidden="true"><i style="width:${percent(win)}%"></i><i style="width:${percent(draw)}%"></i><i style="width:${percent(loss)}%"></i></div>
        <div class="pt-probability-labels"><span>내 스쿼드 승 <strong>${percent(win)}%</strong></span><span>무승부 <strong>${percent(draw)}%</strong></span><span>상대팀 승 <strong>${percent(loss)}%</strong></span></div>
      </div>
      <div class="pt-score-foot"><span>${report.source === 'ai' ? 'AI가 만든 경기 장면 · ' : ''}${played ? '기대 득점(xG)과 승·무·패 확률은 경기 전 추정치입니다.' : '기대 득점(xG)은 모델이 추정한 평균 득점입니다.'}</span>${Number.isNaN(date.getTime()) ? '' : `<time datetime="${date.toISOString()}">${formatDate.format(date)}</time>`}</div>
    </section>`;
}

function comparisonChart(comparison) {
  return `<section class="pt-report-card" aria-labelledby="pt-comparison-title">
    <h2 id="pt-comparison-title">전력 비교</h2>
    <div class="pt-chart-legend"><span>내 스쿼드</span><span>상대팀</span></div>
    <dl class="pt-comparison">${comparison.map(({ label, home, away }) => `
      <div class="pt-comparison-row"><dt>${escapeHTML(label)}</dt><dd aria-label="내 스쿼드 ${percent(home)}, 상대팀 ${percent(away)}">
        <span class="pt-comparison-value pt-home-value">${percent(home)}</span><div class="pt-comparison-track pt-comparison-track--home" aria-hidden="true"><i style="width:${percent(home)}%"></i></div>
        <div class="pt-comparison-track pt-comparison-track--away" aria-hidden="true"><i style="width:${percent(away)}%"></i></div><span class="pt-comparison-value pt-away-value">${percent(away)}</span>
      </dd></div>`).join('')}</dl>
  </section>`;
}

function momentumChart(momentum, played) {
  return `<section class="pt-report-card" aria-labelledby="pt-momentum-title">
    <h2 id="pt-momentum-title">${played ? '경기 흐름' : '예상 경기 흐름'}</h2>
    <div class="pt-chart-legend"><span>내 스쿼드</span><span>상대팀</span></div>
    <ol class="pt-momentum" role="list">
      ${momentum.map(({ minute, home, away }) => {
        const homeShare = percent(home);
        const awayShare = percent(away);
        return `<li><div class="pt-momentum-point" role="img" aria-label="${escapeHTML(minute)}분, 내 스쿼드 ${homeShare}%, 상대팀 ${awayShare}%">
          <span class="pt-momentum-minute">${escapeHTML(minute)}′</span><span class="pt-home-value">${homeShare}%</span>
          <span class="pt-momentum-share"><i style="width:${homeShare}%"></i><i style="width:${awayShare}%"></i></span>
          <span class="pt-away-value">${awayShare}%</span>
        </div></li>`;
      }).join('')}
    </ol>
    <p class="pt-chart-note">${played ? '경기 장면을 반영한' : '전력으로 추정한'} 시간대별 주도권입니다. 막대 중앙은 50%입니다.</p>
  </section>`;
}

function conditionLabel(form) {
  if (!Number.isFinite(form)) return '';
  if (form >= 2) return '컨디션 좋음';
  if (form <= -2) return '컨디션 저조';
  return '컨디션 보통';
}

function keyPlayers(players) {
  if (!players.length) return '';
  return `<section class="pt-report-card pt-key-players" aria-labelledby="pt-key-title">
    <h2 id="pt-key-title">키플레이어</h2><ul>${players.map(({ name, position, rating, matchRating, reason, trait, detail, form, minutes, side, goals, assists, saves }, index) => {
      const isAway = side === 'away' || (side !== 'home' && index === 1);
      const hasMatchRating = Number.isFinite(matchRating);
      const value = hasMatchRating ? Math.max(0, Math.min(10, matchRating)).toFixed(1) : percent(rating);
      const summary = reason || [trait, detail].filter(Boolean).join(' · ');
      const matchInfo = [conditionLabel(form), Number.isFinite(minutes) ? `${minutes}분 출전` : ''].filter(Boolean).join(' · ');
      const highlights = [goals > 0 ? `${goals}골` : '', assists > 0 ? `도움 ${assists}` : '', saves > 0 ? `선방 ${saves}` : ''].filter(Boolean).join(' · ');
      return `<li class="${isAway ? 'pt-key-player--away' : 'pt-key-player--home'}">
        <div class="pt-player-position">${escapeHTML(position)}</div>
        <div><span class="pt-player-side">${isAway ? '상대팀' : '내 스쿼드'}</span><strong>${escapeHTML(name)}</strong>
          ${matchInfo ? `<p>${escapeHTML(matchInfo)}</p>` : ''}${highlights ? `<p>${escapeHTML(highlights)}</p>` : ''}${summary ? `<p>${escapeHTML(summary)}</p>` : ''}
        </div>
        <div class="pt-player-rating"><span>${hasMatchRating ? '경기 평점' : '기본 능력치'}</span><b>${value}</b>${hasMatchRating ? '<small> / 10</small>' : ''}</div>
      </li>`;
    }).join('')}</ul>
  </section>`;
}

function tactics(report) {
  return `<div class="pt-analysis-grid">
    <div class="pt-analysis-list"><h3><span aria-hidden="true">+</span> 전술 강점</h3><ul>${report.strengths.map((item) => `<li>${escapeHTML(item)}</li>`).join('')}</ul></div>
    <div class="pt-analysis-list pt-analysis-list--weak"><h3><span aria-hidden="true">!</span> 보완할 점</h3><ul>${report.weaknesses.map((item) => `<li>${escapeHTML(item)}</li>`).join('')}</ul></div>
  </div>`;
}

function matchTraits(report) {
  if (!report.traits?.length) return '';
  return `<section class="pt-report-card pt-match-traits" aria-labelledby="pt-traits-title">
    <h2 id="pt-traits-title">경기에 반영된 선수 특징</h2>
    <div class="pt-match-trait-grid">${['home', 'away'].map((side) => {
      const traits = report.traits.filter((trait) => trait.side === side);
      if (!traits.length) return '';
      const team = side === 'home' ? report.squadName : report.opponentName;
      return `<div><h3>${escapeHTML(team)}</h3><ul>${traits.map(({ name, label, detail, impact }) => `
        <li><span class="${impact === 'strength' ? 'trait-strength' : 'trait-weakness'}">${impact === 'strength' ? '강점' : '약점'}</span>
          <div><strong>${escapeHTML(name)} · ${escapeHTML(label)}</strong><p>${escapeHTML(detail)}</p></div>
        </li>`).join('')}</ul></div>`;
    }).join('')}</div>
  </section>`;
}

function tacticalInstructions(report) {
  if (!report.tacticalNotes?.length) return '';
  return `<section class="pt-report-card" aria-labelledby="pt-tactics-title">
    <h2 id="pt-tactics-title">적용한 세부 전술</h2>
    <ul class="tactical-moves">${report.tacticalNotes.map(({ label, detail }) =>
      `<li><strong>${escapeHTML(label)}</strong><span>${escapeHTML(detail)}</span></li>`).join('')}</ul>
  </section>`;
}

function substitutionList(items) {
  return `<ol class="pt-substitutions">${items.map(({ minute, title, detail }) =>
    `<li><span class="pt-sub-minute">${minute ? `${escapeHTML(minute)}분` : '—'}</span><div><h4>${escapeHTML(title)}</h4><p>${escapeHTML(detail)}</p></div></li>`).join('')}</ol>`;
}

function substitutions(report) {
  const { scenario, substitutions: entries } = report;
  const legacyPrefix = '설정한 교체 · ';
  const isPlanned = ({ planned, title }) => planned ?? (scenario && title.startsWith(legacyPrefix));
  const planned = entries.filter(isPlanned).map((entry) => ({ ...entry, title: entry.title.replace(/^설정한 교체 · /, '') }));
  const recommendations = entries.filter((entry) => !isPlanned(entry));
  const scenarioDifference = Number(scenario?.deltaWin) || 0;
  const comparison = scenarioDifference === 0
    ? '예상 승률은 그대로입니다.'
    : `예상 승률이 <strong>${escapeHTML(Math.abs(scenarioDifference))}%p</strong> ${scenarioDifference > 0 ? '오릅니다.' : '내려갑니다.'}`;
  const applied = planned.length > 1
    ? `계획한 교체 ${planned.length}건을 모두 적용하면`
    : `${escapeHTML(scenario?.minute)}분에 계획한 교체를 적용하면`;
  return `
    ${scenario ? `<p class="pt-scenario">${applied} ${comparison}</p>` : ''}
    ${planned.length ? `<section class="pt-substitution-section"><h3>적용한 교체</h3>${substitutionList(planned)}</section>` : ''}
    ${recommendations.length ? `<section class="pt-substitution-section"><h3>교체 추천</h3>${substitutionList(recommendations)}</section>`
      : planned.length ? '' : '<p class="pt-chart-note">현재 스쿼드에서 추천할 교체가 없습니다.</p>'}`;
}

export function renderReport(report, { tab = 'analysis' } = {}) {
  if (!report) {
    return `<section class="pt-report-card pt-report-empty"><h2>아직 전술 리포트가 없어요</h2><p>상대팀을 선택하고 시뮬레이션을 실행해 보세요.</p><button type="button" class="pt-report-button" data-action="go-simulation">시뮬레이션 설정</button></section>`;
  }

  const showSubstitutions = tab === 'substitutions';
  return `<div class="pt-report" style="--pt-home-team:${color(report.homeColor, '#bdf566')};--pt-away-team:${color(report.awayColor, '#ef685e')}">
    ${scoreboard(report)}
    <div class="pt-report-grid">${comparisonChart(report.comparison)}${momentumChart(report.momentum, report.flowSource === 'played')}</div>
    <div class="pt-report-grid pt-report-grid--notes">
      <section class="pt-report-card pt-tactical-analysis" aria-labelledby="pt-analysis-title">
        <div class="pt-analysis-header"><h2 id="pt-analysis-title">경기 분석</h2><button type="button" class="pt-report-button pt-report-button--quiet" data-action="copy-report">리포트 복사</button></div>
        <div class="pt-report-tabs" aria-label="리포트 항목"><button type="button" data-action="report-tab" data-tab="analysis" aria-pressed="${!showSubstitutions}">전술 분석</button><button type="button" data-action="report-tab" data-tab="substitutions" aria-pressed="${showSubstitutions}">교체 시나리오</button></div>
        ${showSubstitutions ? substitutions(report) : tactics(report)}
      </section>
      ${keyPlayers(report.keyPlayers)}
    </div>
    ${tacticalInstructions(report)}
    ${matchTraits(report)}
  </div>`;
}
