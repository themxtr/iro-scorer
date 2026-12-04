import test from "node:test";
import assert from "node:assert/strict";
import { formatRunTime, formatRunTimeInput, parseRunTime } from "../js/run-time.js";

test("parses two fractional digits as hundredths of a second", () => {
  assert.equal(parseRunTime("01:23:45"), 83450);
  assert.equal(parseRunTime("00:00:09"), 90);
});

test("formats typed digits as MM:SS:MM", () => {
  assert.equal(formatRunTimeInput("012345"), "01:23:45");
  assert.equal(formatRunTimeInput("01:23:45"), "01:23:45");
});

test("formats saved millisecond values with two fractional digits", () => {
  assert.equal(formatRunTime(83456), "01:23:45");
  assert.equal(formatRunTime(59999), "00:59:99");
});

test("rejects malformed or out-of-range times", () => {
  assert.equal(parseRunTime("01:60:45"), null);
  assert.equal(parseRunTime("01:23:456"), null);
  assert.equal(parseRunTime("1:23:45"), null);
});
