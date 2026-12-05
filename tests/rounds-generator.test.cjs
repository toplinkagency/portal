"use strict";

const assert = require("node:assert/strict");
const rounds = require("../events/tla-rounds-generator.js");

const sample = rounds.generateSchedule({
  firstStart: "2026-12-09T19:00",
  eventDate: "2026-12-09",
  count: 4,
  intervalMinutes: 20,
  tla: 4,
  sponsor: 2,
  publicSlots: 2
});
assert.deepEqual(
  sample.map(x => x.start),
  ["2026-12-09T19:00", "2026-12-09T19:20",
   "2026-12-09T19:40", "2026-12-09T20:00"]
);
assert.deepEqual(sample.map(x => [x.tla, x.sponsor, x.publicSlots]),
  [[4, 2, 2], [4, 2, 2], [4, 2, 2], [4, 2, 2]]);
assert.equal(
  rounds.addMinutes("2026-12-09T23:50", 30),
  "2026-12-10T00:20"
);
assert.equal(
  rounds.addMinutes("2026-12-31T23:50", 20),
  "2027-01-01T00:10"
);
const twenty = rounds.generateSchedule({
  firstStart: "2026-12-09T19:00",
  eventDate: "2026-12-09",
  count: 20,
  intervalMinutes: 30,
  tla: 0,
  sponsor: 0,
  publicSlots: 8
});
assert.equal(twenty.length, 20);
assert.equal(twenty[19].start, "2026-12-10T04:30");
assert.throws(() => rounds.generateSchedule({
  firstStart: "2026-12-09T19:00", count: 21, intervalMinutes: 20,
  tla: 4, sponsor: 2, publicSlots: 2
}), /1 e 20/);
assert.throws(() => rounds.generateSchedule({
  firstStart: "2026-12-09T19:00", count: 2, intervalMinutes: 0,
  tla: 4, sponsor: 2, publicSlots: 2
}), /1 e 240/);
assert.throws(() => rounds.generateSchedule({
  firstStart: "2026-12-09T19:00", count: 1, intervalMinutes: 30,
  tla: 8, sponsor: 8, publicSlots: 8
}), /A soma das vagas/);
assert.throws(() => rounds.generateSchedule({
  firstStart: "2026-12-09T19:00", count: 1, intervalMinutes: 30,
  tla: 9, sponsor: 0, publicSlots: 0
}), /0 e 8/);
assert.throws(() => rounds.generateSchedule({
  firstStart: "2026-02-29T19:00", count: 1, intervalMinutes: 30,
  tla: 4, sponsor: 2, publicSlots: 2
}), /não existe/);
assert.throws(() => rounds.generateSchedule({
  firstStart: "2026-12-09T19:00", eventDate: "2026-12-09",
  count: 20, intervalMinutes: 240,
  tla: 4, sponsor: 2, publicSlots: 2
}), /dois dias seguintes/);
assert.equal(rounds.validateAllocation({ tla: 4, sponsor: 2, publicSlots: 2 }).total, 8);
assert.equal(rounds.validateAllocation({ tla: 0, sponsor: 0, publicSlots: 1 }).total, 1);
assert.equal(rounds.validateAllocation({ tla: 4, sponsor: 0, publicSlots: 0 }).total, 4);
assert.throws(()=>rounds.validateAllocation({tla:6,sponsor:4,publicSlots:4}),/entre 1 e 8/);
assert.throws(()=>rounds.validateAllocation({tla:0,sponsor:0,publicSlots:0}),/entre 1 e 8/);
console.log("TLA round generator: all tests passed");
