import test from "node:test";
import assert from "node:assert/strict";
import { getCategoryStandings, getTeamRanking } from "../js/leaderboard-ranking.js";
import { CATEGORIES } from "../js/scoring.js";

const millisecondsFor = result => Number(result.actualTimeMilliseconds || 0);

test("Explorer score sheet has a 25-point per-round maximum", () => {
  assert.equal(CATEGORIES.Explorer.max, 25);
});

test("Explorer standings add scores and times from both rounds", () => {
  const roundOne = { totalScore: 25, actualTimeMilliseconds: 120000 };
  const roundTwo = { totalScore: 25, actualTimeMilliseconds: 90000 };

  assert.deepEqual(
    getTeamRanking([roundOne, roundTwo], "Explorer", millisecondsFor),
    { best: roundTwo, rankingScore: 50, rankingTime: 210000 }
  );
});

test("Explorer combined standings never exceed 50 points", () => {
  const overMaximumRound = { totalScore: 30, actualTimeMilliseconds: 120000 };

  assert.equal(
    getTeamRanking([overMaximumRound, overMaximumRound], "Explorer", millisecondsFor).rankingScore,
    50
  );
});

test("other categories retain best-score and best-round time ranking", () => {
  const roundOne = { totalScore: 30, actualTimeMilliseconds: 120000 };
  const roundTwo = { totalScore: 25, actualTimeMilliseconds: 90000 };

  assert.deepEqual(
    getTeamRanking([roundOne, roundTwo], "Techies", millisecondsFor),
    { best: roundOne, rankingScore: 30, rankingTime: 120000 }
  );
});

test("category standings rank active teams using the category score rule", () => {
  const teams = [
    { id: "alpha", name: "Alpha", category: "Explorer" },
    { id: "beta", name: "Beta", category: "Explorer" },
    { id: "archived", name: "Archived", category: "Explorer", active: false }
  ];
  const results = [
    { teamId: "alpha", category: "Explorer", roundNumber: 1, totalScore: 25, actualTimeMilliseconds: 120000 },
    { teamId: "beta", category: "Explorer", roundNumber: 1, totalScore: 20, actualTimeMilliseconds: 120000 },
    { teamId: "beta", category: "Explorer", roundNumber: 2, totalScore: 15, actualTimeMilliseconds: 120000 },
    { teamId: "archived", category: "Explorer", roundNumber: 1, totalScore: 25, actualTimeMilliseconds: 100000 }
  ];

  assert.deepEqual(
    getCategoryStandings("Explorer", teams, results).map(row => [row.team.id, row.rankingScore]),
    [["beta", 35], ["alpha", 25]]
  );
});
