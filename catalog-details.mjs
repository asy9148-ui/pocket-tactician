export function patchTeamDetails(team, { color, players }) {
  if (!team || !Array.isArray(team.players)) return null;
  const names = new Map(players.map(({ id, name }) => [id, name]));
  const roster = team.players.map((player) => {
    if (!names.has(player?.id)) return player;
    const name = names.get(player.id);
    names.delete(player.id);
    return { ...player, name };
  });
  if (names.size) return null;
  return { ...team, ...(color === undefined ? {} : { color }), players: roster };
}
