const EXPLORER_COMBINED_MAX = 50;

export function millisecondsForResult(result) {
  return Number(result.actualTimeMilliseconds ?? Number(result.actualTimeTaken ?? result.actualTimeSeconds ?? 0) * 1000);
}

export function getTeamRanking(teamResults, category, millisecondsFor) {
  const attempts = teamResults.filter(Boolean);
  const best = attempts.length ? attempts.reduce((winner, current) =>
    Number(current.totalScore) > Number(winner.totalScore) ||
    (Number(current.totalScore) === Number(winner.totalScore) && millisecondsFor(current) < millisecondsFor(winner))
      ? current
      : winner
  ) : null;

  return {
    best,
    rankingScore: category === "Explorer"
      ? Math.min(EXPLORER_COMBINED_MAX, attempts.reduce((total, result) => total + Number(result.totalScore || 0), 0))
      : Number(best?.totalScore || 0),
    rankingTime: category === "Explorer"
      ? attempts.reduce((total, result) => total + millisecondsFor(result), 0)
      : millisecondsFor(best || {})
  };
}

export function getCategoryStandings(category, teams, results, millisecondsFor = millisecondsForResult) {
  const rows = teams
    .filter(team => team.category === category && team.active !== false)
    .map(team => {
      const teamResults = results.filter(result => result.teamId === team.id && result.category === category);
      const r1 = teamResults.find(result => Number(result.roundNumber) === 1);
      const r2 = teamResults.find(result => Number(result.roundNumber) === 2);
      const attempts = [r1, r2].filter(Boolean);
      return {
        team, r1, r2,
        ...getTeamRanking(attempts, category, millisecondsFor)
      };
    });

  return rows.sort((a, b) => {
    if (!a.best && b.best) return 1;
    if (a.best && !b.best) return -1;
    if (!a.best && !b.best) return a.team.name.localeCompare(b.team.name);
    return b.rankingScore - a.rankingScore ||
      a.rankingTime - b.rankingTime ||
      a.team.name.localeCompare(b.team.name);
  });
}
