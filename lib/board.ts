// What the board stores: each person's name, timezone, week start and goals, plus a
// counter per day and per week. No Todoist tokens are ever stored.
import { createHash } from "crypto";
import { run } from "./kv.ts";
import { localDate, weekStart } from "./dates.ts";
import { recent, streaks, type Period, type Streaks } from "./history.ts";
import type { Seed, StreakSeed, TodoistUser } from "./stats.ts";

export type Profile = {
  uid: string; name: string; tz: string; startDay: number; dailyGoal: number; weeklyGoal: number; excluded?: string[];
  /** Todoist's goal streaks when this person last signed in. */
  streaks?: StreakSeed;
  /** Earliest day and week the board has counts for. */
  historyFrom?: { day: string; week: string };
};
export type BoardPerson = {
  id: string; name: string; me: boolean; comment: string | null;
  day: { done: number; goal: number }; week: { done: number; goal: number };
  history: { day: Period[]; week: Period[] };
  stats: { allTime: number | null; day: Streaks; week: Streaks };
};

const MEMBERS = "tc:members";
export const VERSION = "tc:ver"; // bumped on every change, so pages can cheaply check for updates
const pKey = (uid: string) => `tc:p:${uid}`;
const dKey = (uid: string, date: string) => `tc:d:${uid}:${date}`;
const wKey = (uid: string, start: string) => `tc:w:${uid}:${start}`;
const dhKey = (uid: string) => `tc:dh:${uid}`; // every day's count, kept for history and streaks
const whKey = (uid: string) => `tc:wh:${uid}`; // every week's count
const tKey = (uid: string) => `tc:t:${uid}`; // all-time completed
const cKey = (uid: string) => `tc:c:${uid}`; // this person's speech-bubble comment
const DAY_TTL = 3 * 86400;
const WEEK_TTL = 10 * 86400;
export const COMMENT_MAX = 200;

const earliest = (...xs: (string | undefined)[]) => xs.filter(Boolean).sort()[0];

/** Adds or refreshes a person using numbers read once at sign-in. */
export async function join(name: string, user: TodoistUser, seed: Seed, excluded: string[] = []) {
  const before = await getProfile(user.id);
  const days = { ...seed.days, [seed.today]: seed.dayDone };
  const weeks = { ...seed.weeks, [seed.weekStart]: seed.weekDone };
  const profile: Profile = {
    uid: user.id, name, tz: user.tz, startDay: user.startDay, dailyGoal: seed.dailyGoal, weeklyGoal: seed.weeklyGoal, excluded,
    streaks: seed.streaks ?? before?.streaks,
    historyFrom: {
      day: earliest(before?.historyFrom?.day, ...Object.keys(days))!,
      week: earliest(before?.historyFrom?.week, ...Object.keys(weeks))!,
    },
  };
  await run([
    ["INCR", VERSION],
    ["SADD", MEMBERS, user.id],
    ["SET", pKey(user.id), JSON.stringify(profile)],
    ["SET", dKey(user.id, seed.today), seed.dayDone, "EX", DAY_TTL],
    ["SET", wKey(user.id, seed.weekStart), seed.weekDone, "EX", WEEK_TTL],
    ["HSET", dhKey(user.id), ...Object.entries(days).flat()],
    ["HSET", whKey(user.id), ...Object.entries(weeks).flat()],
    ...(seed.allTime !== undefined ? [["SET", tKey(user.id), seed.allTime]] : []),
  ]);
}

export async function leave(uid: string): Promise<boolean> {
  const [, had] = await run([
    ["SREM", MEMBERS, uid], ["DEL", pKey(uid)], ["DEL", dhKey(uid)], ["DEL", whKey(uid)], ["DEL", tKey(uid)], ["DEL", cKey(uid)],
    ["INCR", VERSION],
  ]);
  return Number(had) === 1;
}

/** Sets (or, when empty, removes) this person's comment bubble. */
export async function setComment(uid: string, text: string) {
  const clean = text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim().slice(0, COMMENT_MAX);
  await run([clean ? ["SET", cKey(uid), clean] : ["DEL", cKey(uid)], ["INCR", VERSION]]);
  return clean;
}

export async function getProfile(uid: string): Promise<Profile | null> {
  const [v] = await run([["GET", pKey(uid)]]);
  return v ? (JSON.parse(String(v)) as Profile) : null;
}

/** Applies one completion (+1) or un-completion (-1) at `when`, in the person's own calendar. */
export async function applyCompletion(p: Profile, delta: 1 | -1, when: Date, projectId?: string) {
  if (projectId && p.excluded?.includes(projectId)) return; // a project this person chose not to count
  const day = localDate(p.tz, when);
  const week = weekStart(day, p.startDay);
  const [d, w, , , dh, wh, t] = (await run([
    ["INCRBY", dKey(p.uid, day), delta],
    ["INCRBY", wKey(p.uid, week), delta],
    ["EXPIRE", dKey(p.uid, day), DAY_TTL],
    ["EXPIRE", wKey(p.uid, week), WEEK_TTL],
    ["HINCRBY", dhKey(p.uid), day, delta],
    ["HINCRBY", whKey(p.uid), week, delta],
    ["INCRBY", tKey(p.uid), delta],
  ])).map(Number);
  const fix: (string | number)[][] = [];
  if (d < 0) fix.push(["SET", dKey(p.uid, day), 0, "EX", DAY_TTL]);
  if (w < 0) fix.push(["SET", wKey(p.uid, week), 0, "EX", WEEK_TTL]);
  if (dh < 0) fix.push(["HSET", dhKey(p.uid), day, 0]);
  if (wh < 0) fix.push(["HSET", whKey(p.uid), week, 0]);
  if (t < 0) fix.push(["SET", tKey(p.uid), 0]);
  fix.push(["INCR", VERSION]);
  await run(fix);
}

/** Redis HGETALL gives [field, value, field, value, …]. */
function toCounts(flat: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  const a = Array.isArray(flat) ? flat : [];
  for (let i = 0; i + 1 < a.length; i += 2) out[String(a[i])] = Number(a[i + 1]) || 0;
  return out;
}

/** Everyone on the board. `meUid` marks which card belongs to the person asking. */
export async function board(now = new Date(), meUid?: string): Promise<BoardPerson[]> {
  const [uids] = (await run([["SMEMBERS", MEMBERS]])) as string[][];
  if (!uids?.length) return [];
  const profiles = (await run(uids.map((u) => ["GET", pKey(u)])))
    .filter(Boolean)
    .map((v) => JSON.parse(String(v)) as Profile);
  const PER = 6;
  const keys = profiles.flatMap((p) => {
    const today = localDate(p.tz, now);
    return [
      ["GET", dKey(p.uid, today)], ["GET", wKey(p.uid, weekStart(today, p.startDay))],
      ["HGETALL", dhKey(p.uid)], ["HGETALL", whKey(p.uid)], ["GET", tKey(p.uid)], ["GET", cKey(p.uid)],
    ];
  });
  const r = await run(keys);
  return profiles
    .map((p, i) => {
      const today = localDate(p.tz, now);
      const ws = weekStart(today, p.startDay);
      const [d, w, dh, wh, t, c] = r.slice(PER * i, PER * i + PER);
      const dayDone = Math.max(0, Number(d ?? 0)), weekDone = Math.max(0, Number(w ?? 0));
      const days = { ...toCounts(dh), [today]: dayDone }; // the live counters are the source of truth for now
      const weeks = { ...toCounts(wh), [ws]: weekDone };
      const dayFrom = p.historyFrom?.day ?? Object.keys(days).sort()[0];
      const weekFrom = p.historyFrom?.week ?? Object.keys(weeks).sort()[0];
      return {
        id: createHash("sha256").update(p.uid).digest("hex").slice(0, 12), // don't expose Todoist IDs
        name: p.name,
        me: p.uid === meUid,
        comment: c ? String(c) : null,
        day: { done: dayDone, goal: p.dailyGoal },
        week: { done: weekDone, goal: p.weeklyGoal },
        history: { day: recent(days, today, 1, 7, dayFrom), week: recent(weeks, ws, 7, 7, weekFrom) },
        stats: {
          allTime: t !== null && t !== undefined && p.historyFrom ? Math.max(0, Number(t)) : null,
          day: streaks(days, today, 1, p.dailyGoal, p.streaks?.day),
          week: streaks(weeks, ws, 7, p.weeklyGoal, p.streaks?.week),
        },
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function isMember(uid: string): Promise<boolean> {
  return (await getProfile(uid)) !== null;
}

export async function boardVersion(): Promise<string> {
  const [v] = await run([["GET", VERSION]]);
  return String(v ?? "0");
}
