import { FORMATIONS, getTeam, lineupShirtNumbers } from "./squads.mjs";
import { positionFitRating } from "./simulation.mjs";

const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => entities[char]);
}

export function pageHead(title, description, actions = "") {
  return `<div class="page-head"><div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></div>
    ${actions ? `<div class="heading-actions">${actions}</div>` : ""}</div>`;
}

export function crest(team) {
  const color = /^#[\da-f]{6}$/i.test(team?.color) ? team.color : "#bcf36c";
  return `<span class="crest" style="--club:${color}" aria-hidden="true">${escapeHtml(team?.short || "XI")}</span>`;
}

export function squadIdentity(squad) {
  const club = getTeam(squad.teamId);
  if (club) return { name: squad.name, short: club.short, color: club.color };
  const short = Array.from(squad.name.replace(/\s+/g, "")).slice(0, 3).join("");
  return { name: squad.name, short, color: "#bcf36c" };
}

export function pitch(squad, { preview = false, selectedId = "", editable = true } = {}) {
  const numbers = lineupShirtNumbers(squad);
  const markers = FORMATIONS[squad.formation].map(({ slotId, position, x, y }) => {
    const player = squad.lineup.find((slot) => slot.slotId === slotId)?.player;
    const selected = player?.id === selectedId;
    const mismatched = player && position !== player.position;
    const rating = mismatched ? positionFitRating(player, position) : player?.rating;
    const label = player ? `${numbers[slotId]}번 ${player.name}, ${position}, ${mismatched ? "배치 " : ""}능력치 ${rating}` : `${position} 빈 자리`;
    const name = player?.name.split(" ").at(-1) || "빈 자리";
    const classes = `pitch-slot${player ? "" : " empty"}${selected ? " selected" : ""}`;
    const attrs = `class="${classes}" style="--x:${x}%;--y:${y}%" aria-label="${escapeHtml(label)}"`;
    const content = `<span class="player-token">${player ? escapeHtml(numbers[slotId]) : "+"}</span>
      <span class="player-label">${escapeHtml(name)}</span><span class="slot-code">${escapeHtml(position)}${mismatched && !preview ? ` · <strong class="position-fit-rating">${escapeHtml(rating)}</strong>` : ""}</span>`;
    if (preview || (!editable && !player)) return `<div ${attrs}>${content}</div>`;
    return `<button type="button" ${attrs} data-action="select-slot" data-slot="${escapeHtml(slotId)}"
      data-player="${escapeHtml(player?.id)}" draggable="${editable && Boolean(player)}" aria-pressed="${selected}">${content}</button>`;
  }).join("");

  return `<div class="pitch${preview ? " pitch-preview" : ""}" aria-label="${escapeHtml(squad.formation)} 포메이션">
    <div class="pitch-lines" aria-hidden="true">
      <span class="half"></span><span class="circle"></span><span class="box top"></span><span class="box bottom"></span>
      <span class="goal top"></span><span class="goal bottom"></span>
    </div>${markers}</div>`;
}
