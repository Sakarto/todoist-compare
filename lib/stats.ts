// Reads a person's goals and current counts from Todoist. Called only at sign-in;
// the access token is used for these two requests and then discarded.
import { localDate, weekStart } from "./dates.ts";

export type DayItem = { date: string; total_completed: number; items?: { id: string; completed: number }[] };
export type WeekItem = { from: string; to?: string; total_completed: number; items?: { id: string; completed: number }[] };
export type Streak = { count: number; start?: string; end?: string };
export type RawStats = {
  completed_count?: number;
  days_items?: DayItem[];
  week_items?: WeekItem[];
  goals?: {
    daily_goal?: number; weekly_goal?: number;
    current_daily_streak?: Streak; max_daily_streak?: Streak;
    current_weekly_streak?: Streak; max_weekly_streak?: Streak;
  };
};
export type TodoistUser = { id: string; tz: string; startDay: number };
export type Project = { id: string; name: string; parentId: string | null };
export type Seed = {
  today: string; dayDone: number; weekStart: string; weekDone: number; dailyGoal: number; weeklyGoal: number;
  /** Optional history read at sign-in: counts per past day and per past week, all-time total and goal streaks. */
  days?: Record<string, number>;
  weeks?: Record<string, number>;
  allTime?: number;
  streaks?: StreakSeed;
};
/** Todoist's own goal streaks at sign-in. `end` is the last day (or week start) the current streak covers. */
export type StreakSeed = {
  day: { count: number; end: string | null; max: number };
  week: { count: number; end: string | null; max: number };
};

/** A day's count, leaving out excluded projects (Todoist breaks each day down by project). */
function countDay(d: DayItem, excluded: Set<string>): number {
  if (!excluded.size || !d.items) return d.total_completed;
  return d.items.filter((i) => !excluded.has(String(i.id))).reduce((s, i) => s + i.completed, 0);
}

/** Today's and this week's counts, computed in the person's own timezone and week start. */
export function toSeed(
  raw: RawStats, user: Pick<TodoistUser, "tz" | "startDay">, now = new Date(), excluded: Set<string> = new Set()
): Seed {
  const today = localDate(user.tz, now);
  const ws = weekStart(today, user.startDay);
  const days = raw.days_items ?? []; // last 7 days, which always covers the current week
  const today_ = days.find((d) => d.date === today);
  const dayDone = today_ ? countDay(today_, excluded) : 0;
  const weekDone = days.filter((d) => d.date >= ws && d.date <= today).reduce((s, d) => s + countDay(d, excluded), 0);
  const seed: Seed = {
    today, dayDone, weekStart: ws, weekDone, dailyGoal: raw.goals?.daily_goal ?? 0, weeklyGoal: raw.goals?.weekly_goal ?? 0,
  };
  if (raw.completed_count === undefined && !raw.week_items && !raw.goals?.current_daily_streak) return seed;

  // History: past days and weeks as Todoist reports them, never later than today.
  seed.days = {};
  for (const d of days) if (d.date <= today) seed.days[d.date] = countDay(d, excluded);
  seed.days[today] = dayDone;
  seed.weeks = {};
  for (const w of raw.week_items ?? []) {
    const start = weekStart(w.from, user.startDay);
    if (start < ws) seed.weeks[start] = countDay({ date: w.from, total_completed: w.total_completed, items: w.items }, excluded);
  }
  seed.weeks[ws] = weekDone;
  seed.allTime = raw.completed_count ?? 0;
  const g = raw.goals ?? {};
  const cur = (s: Streak | undefined, week: boolean) =>
    s && s.count > 0 && s.end ? { count: s.count, end: week ? weekStart(s.end, user.startDay) : s.end } : { count: 0, end: null };
  seed.streaks = {
    day: { ...cur(g.current_daily_streak, false), max: g.max_daily_streak?.count ?? 0 },
    week: { ...cur(g.current_weekly_streak, true), max: g.max_weekly_streak?.count ?? 0 },
  };
  return seed;
}

async function get(path: string, token: string) {
  const res = await fetch(`https://api.todoist.com/api/v1/${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Todoist responded ${res.status}`);
  return res.json();
}

export async function fetchUser(token: string): Promise<TodoistUser> {
  const u = await get("user", token);
  return { id: String(u.id), tz: u.tz_info?.timezone ?? "UTC", startDay: Number(u.start_day) || 1 };
}

export async function fetchProjects(token: string): Promise<Project[]> {
  const out: Project[] = [];
  let cursor: string | null = null;
  do {
    const page: any = await get(`projects?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, token);
    for (const p of page.results ?? []) {
      if (!p.is_archived) out.push({ id: String(p.id), name: String(p.name), parentId: p.parent_id ? String(p.parent_id) : null });
    }
    cursor = page.next_cursor ?? null;
  } while (cursor);
  return out;
}

/** Everything the board needs from Todoist, read once at sign-in. The token isn't kept. */
export async function readOnce(token: string) {
  const [user, raw, projects] = await Promise.all([
    fetchUser(token),
    get("tasks/completed/stats", token) as Promise<RawStats>,
    fetchProjects(token),
  ]);
  const raw_: RawStats = {
    completed_count: raw.completed_count, days_items: raw.days_items, week_items: raw.week_items, goals: raw.goals,
  };
  return { user, raw: raw_, projects };
}

/** Unticking a project also leaves out its sub-projects. */
export function expandExcluded(excluded: string[], projects: Project[]): string[] {
  const out = new Set(excluded);
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of projects) if (p.parentId && out.has(p.parentId) && !out.has(p.id)) { out.add(p.id); grew = true; }
  }
  return [...out];
}
