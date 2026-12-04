const EXPLORER_COMBINED_MAX = 50;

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
