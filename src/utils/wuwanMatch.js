function averageOf(list) {
  return list.length
    ? list.reduce((sum, value) => sum + value, 0) / list.length
    : undefined;
}

export function normalizeWuwanMatch(match, fallbackRegionKey = "HN1") {
  if (!match) return null;

  const gameId = match.gameId ?? match.matchId ?? match.id;
  if (!gameId) return null;

  const participants = (match.participants || []).map(player => ({
    ...player,
    riotIdGameName: player.riotIdGameName || player.summonerName || "",
    riotIdTagline: player.riotIdTagline || player.summonerTag || "",
  }));

  return {
    ...match,
    gameId,
    gameStartTimestamp:
      match.gameStartTimestamp ?? match.gameCreation ?? match.timestamp ?? 0,
    platformId: match.platformId || match.regionKey || fallbackRegionKey,
    participants,
  };
}

export function buildWuwanMatchStatistics(matchHistory, puuid) {
  const damageShares = [];
  const takenShares = [];

  matchHistory.forEach(match => {
    const mine = (match.participants || []).find(player => player?.puuid === puuid);
    const damageShare = Number(mine?.challenges?.teamDamagePercentage);
    const takenShare = Number(
      mine?.challenges?.damageTakenOnTeamPercentage
    );
    if (Number.isFinite(damageShare)) damageShares.push(damageShare);
    if (Number.isFinite(takenShare)) takenShares.push(takenShare);
  });

  if (!matchHistory.length) return undefined;
  return {
    summary: {
      count: matchHistory.length,
      averageDamageDealtToChampionShareOfTeam: averageOf(damageShares),
      averageDamageTakenShareOfTeam: averageOf(takenShares),
    },
  };
}
