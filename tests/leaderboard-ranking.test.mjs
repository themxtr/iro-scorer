import test from "node:test";
import assert from "node:assert/strict";
import { getTeamRanking } from "../js/leaderboard-ranking.js";

const millisecondsFor = result => Number(result.actualTimeMilliseconds || 0);

test("Explorer standings add scores and times from both rounds", () => {
  const roundOne = { totalScore: 30, actualTimeMilliseconds: 120000 };
  const roundTwo = { totalScore: 25, actualTimeMilliseconds: 90000 };

  assert.deepEqual(
    getTeamRanking([roundOne, roundTwo], "Explorer", millisecondsFor),
    { best: roundOne, rankingScore: 55, rankingTime: 210000 }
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
