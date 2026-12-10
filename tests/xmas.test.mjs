import assert from "node:assert/strict";
import test from "node:test";
import { getChristmasCountdown } from "../app/xmas/countdown.ts";
import {
  createSnowDrift,
  depositSnowflake,
  getSnowStickiness,
  getSnowSurfaceY,
  resizeSnowDrift,
  stepSnowDrift,
} from "../app/snow-drift.ts";

test("getChristmasCountdown computes remaining days, hours, minutes, and seconds accurately", () => {
  // Dec 7, 2026 at 13:43:15 -> 17 days, 10 hours, 16 minutes, 45 seconds until Dec 25, 2026 00:00:00
  const sample = new Date(2026, 11, 7, 13, 43, 15, 0);
  const result = getChristmasCountdown(sample);
  assert.equal(result.targetYear, 2026);
  assert.equal(result.isChristmasDay, false);
  assert.equal(result.days, 17);
  assert.equal(result.hours, 10);
  assert.equal(result.minutes, 16);
  assert.equal(result.seconds, 45);
  assert.ok(result.decemberProgress > 20 && result.decemberProgress < 35);
});

test("getChristmasCountdown handles Christmas Day and post-Christmas rollover", () => {
  const xmasDay = new Date(2026, 11, 25, 9, 30, 0, 0);
  const onDay = getChristmasCountdown(xmasDay);
  assert.equal(onDay.isChristmasDay, true);
  assert.equal(onDay.days, 0);
  assert.equal(onDay.decemberProgress, 100);

  const boxingDay = new Date(2026, 11, 26, 12, 0, 0, 0);
  const nextYear = getChristmasCountdown(boxingDay);
  assert.equal(nextYear.isChristmasDay, false);
  assert.equal(nextYear.targetYear, 2027);
  assert.ok(nextYear.days >= 363);
});

test("snow drift waits for warmup, accumulates unevenly when active, and melts when off", () => {
  let seed = 42;
  const seededRandom = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const drift = createSnowDrift(
    400,
    { maxHeight: 20, warmupSeconds: 18, rampSeconds: 20, maxAccumulationSeconds: 150 },
    seededRandom,
  );

  // During initial warmup or when off, landing flakes do not pile up.
  assert.equal(getSnowStickiness(drift, "off"), 0);
  assert.equal(depositSnowflake(drift, 120, 2, "off", seededRandom), false);
  stepSnowDrift(drift, "gentle", 15);
  assert.equal(getSnowStickiness(drift, "gentle"), 0);
  assert.equal(depositSnowflake(drift, 120, 2, "gentle", seededRandom), false);

  // After sitting on the page past warmup, snow accumulates with uneven heights.
  stepSnowDrift(drift, "gentle", 30);
  assert.ok(getSnowStickiness(drift, "gentle") > 0.9);

  for (let i = 0; i < 180; i++) {
    const x = seededRandom() * 400;
    depositSnowflake(drift, x, 1.5 + seededRandom() * 1.5, "gentle", seededRandom);
    stepSnowDrift(drift, "gentle", 0.05);
  }

  const heights = Array.from(drift.heights);
  const minH = Math.min(...heights);
  const maxH = Math.max(...heights);
  assert.ok(maxH > 1, "expected snow to pile up after warmup");
  assert.ok(maxH <= 20, "expected snow height to stay within maxHeight");
  assert.ok(maxH - minH > 0.5, "expected uneven random drift variation across width");
  assert.ok(getSnowSurfaceY(drift, 120, 600) <= 600);

  // Resizing preserves accumulated snow proportionally.
  resizeSnowDrift(drift, 800, seededRandom);
  assert.equal(drift.heights.length, 200);
  assert.ok(Math.max(...drift.heights) > 1);

  // Once activeSeconds reaches maxAccumulationSeconds, accumulation caps off.
  stepSnowDrift(drift, "gentle", 120);
  assert.equal(getSnowStickiness(drift, "gentle"), 0);
  assert.equal(depositSnowflake(drift, 120, 2, "gentle", seededRandom), false);

  // Switching snow off melts the drifts back to zero and resets activeSeconds.
  for (let i = 0; i < 120; i++) {
    stepSnowDrift(drift, "off", 0.1);
  }
  assert.equal(Math.max(...drift.heights), 0);
  assert.equal(drift.activeSeconds, 0);
});
