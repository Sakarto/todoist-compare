// Past days and weeks, all-time totals and goal streaks, worked out from stored counts.
import { addDays } from "./dates.ts";

export type Period = { date: string; done: number | null }; // null: before the board knew about this person
export type Streaks = { current: number; longest: number };
type StreakSeed = { count: number; end: string | null; max: number };

/** The last `n` periods ending at `today` (step 1 = days, 7 = weeks), oldest first. */
export function recent(counts: Record<string, number>, today: string, step: 1 | 7, n = 7, knownFrom?: string): Period[] {
  const out: Period[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const date = addDays(today, -i * step);
    const v = counts[date];
    out.push({ date, done: v !== undefined ? Math.max(0, v) : knownFrom && date >= knownFrom ? 0 : null });
  }
  return out;
}

/**
 * Goal streaks: consecutive days (or weeks) where the count reached the goal.
 * Up to the day Todoist's streak ended at sign-in, Todoist's own count is trusted;
 * after that, the board's own counts decide. Today (or this week) not reaching the goal
 * yet doesn't break a streak; it just isn't counted until it does.
 */
export function streaks(
  counts: Record<string, number>, today: string, step: 1 | 7, goal: number, seed?: StreakSeed
): Streaks {
  const hit = (d: string) => goal > 0 && (counts[d] ?? 0) >= goal;
  const known = Object.keys(counts).filter((d) => d <= today).sort();
  let start = seed?.end && seed.count > 0 ? seed.end : known[0] ?? today;
  if (start > today) start = today;
  const earliest = addDays(today, -(step === 1 ? 4000 : 4200)); // don't walk forever if a streak ended long ago
  if (start < earliest) start = earliest;

  let run = 0, best = 0;
  for (let d = start; d <= today; d = addDays(d, step)) {
    if (seed?.end && seed.count > 0 && d === seed.end) run = seed.count;
    else if (hit(d)) run++;
    else if (d !== today) run = 0;
    best = Math.max(best, run);
  }
  return { current: run, longest: Math.max(best, seed?.max ?? 0) };
}
