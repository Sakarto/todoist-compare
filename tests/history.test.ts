// Past days/weeks, all-time totals and goal streaks.
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import { recent, streaks } from "../lib/history.ts";
import { toSeed } from "../lib/stats.ts";
import { join, board, applyCompletion, getProfile, setComment, leave } from "../lib/board.ts";
import { run } from "../lib/kv.ts";

// --- the last 7 periods ---
const counts = { "2026-12-18": 7, "2026-12-19": 1, "2026-12-20": 4 };
assert.deepEqual(recent(counts, "2026-12-20", 1, 3), [
  { date: "2026-12-18", done: 7 }, { date: "2026-12-19", done: 1 }, { date: "2026-12-20", done: 4 },
]);
assert.deepEqual(recent(counts, "2026-12-20", 1, 4, "2026-12-18")[0], { date: "2026-12-17", done: null }, "before we knew: unknown");
assert.deepEqual(recent({}, "2026-12-20", 1, 1, "2026-12-01"), [{ date: "2026-12-20", done: 0 }], "known period with nothing done: 0");
assert.deepEqual(recent({ "2026-12-07": 55 }, "2026-12-14", 7, 2).map((p) => p.done), [55, null], "weeks step by 7");

// --- streaks from the board's own counts (goal 5) ---
const d = { "2026-12-14": 6, "2026-12-15": 7, "2026-12-16": 3, "2026-12-17": 5, "2026-12-18": 7, "2026-12-19": 5, "2026-12-20": 0 };
assert.deepEqual(streaks(d, "2026-12-20", 1, 5), { current: 3, longest: 3 }, "today not reached yet doesn't break the streak");
assert.deepEqual(streaks({ ...d, "2026-12-20": 5 }, "2026-12-20", 1, 5), { current: 4, longest: 4 }, "today counts once reached");
assert.deepEqual(streaks({ ...d, "2026-12-19": 1 }, "2026-12-20", 1, 5), { current: 0, longest: 2 }, "a missed day breaks it");
assert.deepEqual(streaks(d, "2026-12-20", 1, 0), { current: 0, longest: 0 }, "no goal, no streak");

// --- streaks continuing from Todoist's own at sign-in ---
const seed = { count: 9, end: "2026-12-18", max: 11 };
assert.deepEqual(streaks(d, "2026-12-20", 1, 5, seed), { current: 10, longest: 11 }, "Todoist's 9 through the 18th, plus the 19th");
assert.deepEqual(streaks(d, "2026-12-20", 1, 5, { count: 15, end: "2026-12-18", max: 11 }), { current: 16, longest: 16 });
assert.deepEqual(streaks({ "2026-12-20": 0 }, "2026-12-20", 1, 5, { count: 4, end: "2026-12-10", max: 4 }), { current: 0, longest: 4 },
  "an old streak doesn't carry over a gap");
// weeks
const w = { "2026-11-30": 52, "2026-12-07": 55, "2026-12-14": 29 };
assert.deepEqual(streaks(w, "2026-12-14", 7, 30, { count: 10, end: "2026-12-07", max: 10 }), { current: 10, longest: 10 },
  "this week not reached yet");

// --- seeding from Avy's real stats response (Dec 2026, snake_case as the REST API returns it) ---
const real = {
  completed_count: 2268,
  days_items: [
    { date: "2026-12-20", total_completed: 4, items: [{ id: "ECS", completed: 3 }, { id: "Y", completed: 1 }] },
    { date: "2026-12-19", total_completed: 1, items: [{ id: "ECS", completed: 1 }] },
    { date: "2026-12-18", total_completed: 7, items: [{ id: "ECS", completed: 3 }, { id: "Y", completed: 4 }] },
    { date: "2026-12-17", total_completed: 4, items: [{ id: "ECS", completed: 4 }] },
    { date: "2026-12-16", total_completed: 3, items: [{ id: "ECS", completed: 3 }] },
    { date: "2026-12-15", total_completed: 7, items: [{ id: "S", completed: 2 }, { id: "ECS", completed: 5 }] },
    { date: "2026-12-14", total_completed: 3, items: [{ id: "I", completed: 1 }, { id: "ECS", completed: 2 }] },
  ],
  week_items: [
    { from: "2026-12-14", to: "2026-12-20", total_completed: 29, items: [] },
    { from: "2026-12-07", to: "2026-12-13", total_completed: 55, items: [{ id: "I", completed: 6 }, { id: "S", completed: 43 }, { id: "ECS", completed: 6 }] },
    { from: "2026-11-30", to: "2026-12-06", total_completed: 52 },
    { from: "2026-11-23", to: "2026-11-29", total_completed: 22 },
  ],
  goals: {
    daily_goal: 5, weekly_goal: 30,
    current_daily_streak: { count: 1, start: "2026-12-20", end: "2026-12-20" },
    max_daily_streak: { count: 11, start: "2026-04-13", end: "2026-04-23" },
    current_weekly_streak: { count: 11, start: "2026-09-28", end: "2026-12-20" },
    max_weekly_streak: { count: 11, start: "2026-09-28", end: "2026-12-20" },
  },
};
const la = { tz: "America/Los_Angeles", startDay: 1 };
const sunNight = new Date("2026-12-21T06:00:00Z"); // Sun Dec 20, 10pm in LA
const s = toSeed(real, la, sunNight);
assert.equal(s.dayDone, 4);
assert.equal(s.weekDone, 29);
assert.equal(s.allTime, 2268);
assert.deepEqual(s.weeks, { "2026-11-23": 22, "2026-11-30": 52, "2026-12-07": 55, "2026-12-14": 29 });
assert.deepEqual(s.streaks, { day: { count: 1, end: "2026-12-20", max: 11 }, week: { count: 11, end: "2026-12-14", max: 11 } });
assert.equal(toSeed(real, la, sunNight, new Set(["S"])).weeks!["2026-12-07"], 12, "left-out projects come off past weeks too");

// --- end to end through storage ---
await fs.rm(".data", { recursive: true, force: true });
const avy = { id: "52738717", ...la };
await join("Avy", avy, s);
let [me] = await board(sunNight, avy.id);
assert.equal(me.me, true);
assert.deepEqual(me.history.day.map((p) => p.done), [3, 7, 3, 4, 7, 1, 4]);
assert.deepEqual(me.history.week.map((p) => p.done), [null, null, null, 22, 52, 55, 29]);
assert.deepEqual(me.stats, { allTime: 2268, day: { current: 1, longest: 11 }, week: { current: 11, longest: 11 } },
  "streaks up to sign-in are Todoist's own");

// One more task today: goal reached, all-time goes up.
const p = (await getProfile(avy.id))!;
await applyCompletion(p, 1, sunNight);
[me] = await board(sunNight, avy.id);
assert.equal(me.stats.allTime, 2269);
assert.equal(me.stats.day.current, 1);
assert.equal(me.history.day[6].done, 5);

// Next day, Monday: history rolls along, streak survives until Monday ends.
const mon = new Date("2026-12-21T20:00:00Z");
[me] = await board(mon, avy.id);
assert.deepEqual(me.history.day.map((p) => p.done), [7, 3, 4, 7, 1, 5, 0]);
assert.equal(me.stats.day.current, 1);
for (let i = 0; i < 5; i++) await applyCompletion(p, 1, mon);
[me] = await board(mon, avy.id);
assert.equal(me.stats.day.current, 2);
assert.deepEqual(me.history.week.slice(-2).map((p) => p.done), [30, 5]);
assert.equal(me.stats.week.current, 11, "last week's 30 met the goal; streak stays 11 as Todoist already counted it");

// Comments: set, trimmed, removed when empty, gone on leave.
assert.equal(await setComment(avy.id, "  big day tomorrow  "), "big day tomorrow");
[me] = await board(mon, avy.id);
assert.equal(me.comment, "big day tomorrow");
assert.equal((await setComment(avy.id, "x".repeat(500))).length, 200);
await setComment(avy.id, "   ");
[me] = await board(mon, "someone-else");
assert.equal(me.comment, null);
assert.equal(me.me, false);
await setComment(avy.id, "hi");
await leave(avy.id);
assert.equal((await run([["GET", `tc:c:${avy.id}`]]))[0], null, "leaving removes the comment");
assert.deepEqual((await run([["HGETALL", `tc:dh:${avy.id}`]]))[0], [], "and the history");

await fs.rm(".data", { recursive: true, force: true });
console.log("history tests passed");
