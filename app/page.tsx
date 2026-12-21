"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

type Stat = { done: number; goal: number };
type Period = { date: string; done: number | null };
type Streaks = { current: number; longest: number };
type Person = {
  id: string; name: string; me: boolean; comment: string | null; day: Stat; week: Stat;
  history: { day: Period[]; week: Period[] };
  stats: { allTime: number | null; day: Streaks; week: Streaks };
};
type Side = "left" | "center" | "right";
const COMMENT_MAX = 200;
const BUBBLE_MAX = 210; // px, matches .bubble max-width

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function label(date: string, view: "day" | "week", last: boolean): string {
  if (last) return view === "day" ? "Today" : "This week";
  const d = new Date(date + "T00:00:00Z");
  return view === "day" ? `${DOW[d.getUTCDay()]} ${d.getUTCDate()}` : `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** Everyone's last 7 days (or weeks), oldest at the top, today (or this week) at the bottom. */
function HistoryPanel({ people, view }: { people: Person[]; view: "day" | "week" }) {
  const rows = people[0]?.history[view] ?? [];
  return (
    <section className="panel">
      <h2 className="panel-title">{view === "day" ? "Last 7 days" : "Last 7 weeks"}</h2>
      <table className="ptable">
        <thead>
          <tr><th />{people.map((p) => <th key={p.id}>{p.name}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const last = i === rows.length - 1;
            return (
              <tr key={r.date} className={last ? "now" : ""}>
                <th scope="row">{label(r.date, view, last)}</th>
                {people.map((p) => {
                  const it = p.history[view][i];
                  const goal = p[view].goal;
                  const hit = goal > 0 && (it?.done ?? 0) >= goal;
                  return <td key={p.id} className={hit ? "hit" : ""}>{it?.done ?? "–"}</td>;
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

/** Everyone's all-time total and goal streaks. */
function StatsPanel({ people, view }: { people: Person[]; view: "day" | "week" }) {
  const unit = view === "day" ? "days" : "weeks";
  const rows: [string, string, (p: Person) => string][] = [
    ["All-time tasks", "", (p) => (p.stats.allTime ?? "–").toLocaleString()],
    ["Current streak", unit, (p) => String(p.stats[view].current)],
    ["Longest streak", unit, (p) => String(p.stats[view].longest)],
  ];
  return (
    <section className="panel">
      <h2 className="panel-title">Stats</h2>
      <table className="ptable">
        <thead>
          <tr><th />{people.map((p) => <th key={p.id}>{p.name}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map(([name, sub, value]) => (
            <tr key={name}>
              <th scope="row">{name}{sub && <span className="unit">{sub}</span>}</th>
              {people.map((p) => <td key={p.id}>{value(p)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/**
 * A speech bubble above a name. Your own is editable: click the text to edit, clear it and
 * click away to delete it, or right-click it for Delete. Others' bubbles are read-only.
 */
function Bubble({ text, side, mine, startEditing, onSave, onMenu, onDone }: {
  text: string; side: Side; mine: boolean; startEditing: boolean;
  onSave: (t: string) => void; onMenu: (e: React.MouseEvent) => void; onDone: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Keep the text in sync with the board, except while you're typing in it.
  useEffect(() => {
    const el = ref.current;
    if (el && document.activeElement !== el && el.textContent !== text) el.textContent = text;
  }, [text]);
  useEffect(() => {
    const el = ref.current;
    if (!startEditing || !el) return;
    el.focus();
    const r = document.createRange(); r.selectNodeContents(el); r.collapse(false);
    const sel = window.getSelection(); sel?.removeAllRanges(); sel?.addRange(r);
  }, [startEditing]);

  return (
    <div className={`bubble ${side}${mine ? " mine" : ""}`} onContextMenu={mine ? onMenu : undefined}>
      <div
        ref={ref}
        className="btext"
        contentEditable={mine ? "plaintext-only" : false}
        suppressContentEditableWarning
        role={mine ? "textbox" : undefined}
        aria-label={mine ? "Your comment" : undefined}
        data-placeholder="Say something…"
        onBeforeInput={(e) => {
          const el = e.currentTarget;
          const adding = (e as unknown as { data?: string }).data ?? "";
          if ((el.textContent ?? "").length + adding.length > COMMENT_MAX) e.preventDefault();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.blur(); }
          if (e.key === "Escape") { e.currentTarget.textContent = text; e.currentTarget.blur(); }
        }}
        onBlur={(e) => {
          const next = (e.currentTarget.textContent ?? "").trim().slice(0, COMMENT_MAX);
          if (next !== text) onSave(next);
          onDone();
        }}
      />
    </div>
  );
}
type Project = { id: string; name: string; parentId: string | null };

/** Projects in Todoist order, with each one's nesting depth. */
function tree(projects: Project[]): (Project & { depth: number })[] {
  const ids = new Set(projects.map((p) => p.id));
  const out: (Project & { depth: number })[] = [];
  const walk = (parent: string | null, depth: number) =>
    projects
      .filter((p) => (parent === null ? !p.parentId || !ids.has(p.parentId) : p.parentId === parent))
      .forEach((p) => { out.push({ ...p, depth }); walk(p.id, depth + 1); });
  walk(null, 0);
  return out;
}

export default function Home() {
  const [view, setView] = useState<"day" | "week">("day");
  const [joined, setJoined] = useState<boolean | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [oauth, setOauth] = useState(false);
  const [joinCode, setJoinCode] = useState(false);
  const [msg, setMsg] = useState("");
  const [me, setMe] = useState("");
  const [setup, setSetup] = useState<{ name: string; projects: Project[] } | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false); // your empty bubble is open, waiting for text
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [sides, setSides] = useState<Record<string, Side>>({});
  const boardRef = useRef<HTMLDivElement>(null);

  const version = useRef<string | null>(null);
  const lastFull = useRef(0);

  // quick = only fetch the full board if something changed since our last copy.
  const load = useCallback(async (quick = false) => {
    // Always do a full load every 5 minutes so "today" rolls over at midnight.
    const since = quick && version.current && Date.now() - lastFull.current < 300_000 ? version.current : null;
    const j = await (await fetch(`/api/board${since ? `?since=${since}` : ""}`, { cache: "no-store" })).json();
    if (j.unchanged) return;
    version.current = j.version ?? null;
    lastFull.current = Date.now();
    setJoined(j.joined);
    setMe(j.me ?? "");
    setPeople(j.people);
    setOauth(j.oauth);
    setJoinCode(j.joinCode);
  }, []);

  useEffect(() => {
    // Show the result of a Todoist sign-in, then clean up the address bar.
    const q = new URLSearchParams(window.location.search);
    const note = q.get("error") ?? "";
    if (note) setMsg(note);
    if (q.get("setup")) loadSetup();
    if (q.toString()) window.history.replaceState(null, "", "/");
    load();
    // Check every 10 seconds while the page is on screen, and right away when you come back to it.
    const t = setInterval(() => { if (document.visibilityState === "visible") load(true); }, 10_000);
    const onShow = () => { if (document.visibilityState === "visible") load(true); };
    document.addEventListener("visibilitychange", onShow);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onShow); };
  }, [load]);

  async function loadSetup() {
    const j = await (await fetch("/api/setup", { cache: "no-store" })).json();
    if (!j.pending) return setMsg("That took too long. Connect with Todoist again.");
    setSetup({ name: j.name, projects: j.projects });
    setExcluded(new Set(j.excluded));
  }

  function toggle(id: string) {
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function saveSetup() {
    setMsg("Saving…");
    const r = await fetch("/api/setup", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ excluded: [...excluded] }),
    });
    const j = await r.json();
    if (!r.ok) return setMsg(j.error ?? "Something went wrong.");
    setMsg(""); setSetup(null); load();
  }

  async function joinBoard(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (oauth) {
      window.location.href = `/api/auth/start?${new URLSearchParams({ name: body.name ?? "", code: body.code ?? "" })}`;
      return;
    }
    setMsg("Checking…");
    const r = await fetch("/api/join", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) return setMsg(j.error ?? "Something went wrong.");
    setMsg("");
    if (j.setup) loadSetup(); else load();
  }

  // Bubbles at either end of a row open outward; anyone in the middle gets one straight above.
  useLayoutEffect(() => {
    const measure = () => {
      const el = boardRef.current;
      if (!el) return;
      const cards = [...el.querySelectorAll<HTMLElement>("[data-pid]")];
      const rows = new Map<number, HTMLElement[]>();
      for (const c of cards) {
        const top = Math.round(c.offsetTop / 10);
        rows.set(top, [...(rows.get(top) ?? []), c]);
      }
      const next: Record<string, Side> = {};
      for (const row of rows.values()) {
        row.sort((a, b) => a.offsetLeft - b.offsetLeft);
        row.forEach((c, i) => {
          let side: Side = row.length < 2 ? "center" : i === 0 ? "left" : i === row.length - 1 ? "right" : "center";
                    // Keep it inside the board's own column, so it never covers the side panels or runs off screen.
          const r = c.getBoundingClientRect();
          const box = el.getBoundingClientRect();
          const mid = r.left + r.width / 2;
          if (side === "left" && mid - BUBBLE_MAX < Math.max(box.left, 8)) side = "center";
          if (side === "right" && mid + BUBBLE_MAX > Math.min(box.right, window.innerWidth - 8)) side = "center";
          next[c.dataset.pid!] = side;
        });
      }
      setSides((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [people, joined, setup]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    return () => { window.removeEventListener("click", close); window.removeEventListener("scroll", close, true); };
  }, [menu]);

  async function saveComment(text: string) {
    setPeople((ps) => ps.map((p) => (p.me ? { ...p, comment: text || null } : p)));
    const r = await fetch("/api/comment", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }),
    });
    if (!r.ok) setMsg("Couldn't save your comment.");
    load();
  }

  async function leaveBoard() {
    if (!window.confirm("Leave the board? Your name will be removed and you won't see anyone else until you join again.")) return;
    await fetch("/api/leave", { method: "POST" });
    load();
  }

  if (joined === null) return <main />;

  if (setup) {
    const rows = tree(setup.projects);
    const parentOf = new Map(setup.projects.map((p) => [p.id, p.parentId]));
    const hiddenByParent = (id: string): boolean => {
      const parent = parentOf.get(id);
      return parent ? excluded.has(parent) || hiddenByParent(parent) : false;
    };
    return (
      <main className="center">
        <h1 className="title">Which projects count?</h1>
        <p className="sub">Untick anything you don&apos;t want on the board, like chores. New projects count by default.</p>
        <div className="picker">
          {rows.map((p) => {
            const off = hiddenByParent(p.id);
            return (
              <label key={p.id} className={`pick${off ? " off" : ""}`} style={{ paddingLeft: 12 + p.depth * 20 }}>
                <input type="checkbox" checked={!off && !excluded.has(p.id)} disabled={off} onChange={() => toggle(p.id)} />
                {p.name}
              </label>
            );
          })}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); saveSetup(); }}>
          <button type="submit">{joined ? "Save" : "Join the board"}</button>
          {msg && <p className="msg">{msg}</p>}
        </form>
      </main>
    );
  }

  if (!joined) {
    return (
      <main className="center">
        <h1 className="title">Todoist Compare</h1>
        <p className="sub">Join to see everyone&apos;s Todoist progress for today and this week.</p>
        <form onSubmit={joinBoard}>
          <input name="name" placeholder="Your name" required maxLength={40} />
          {joinCode && <input name="code" placeholder="Join code" required />}
          {!oauth && <input name="token" placeholder="Todoist API token" required autoComplete="off" />}
          <button type="submit">{oauth ? "Connect with Todoist" : "Join"}</button>
          {msg && <p className="msg">{msg}</p>}
          <p className="hint">
            Todoist asks you to approve read-only access. It&apos;s used once to read your goals and today&apos;s
            count, then thrown away; nothing that can access your account is stored. After that, Todoist notifies
            the board when you complete tasks. Revoke anytime in Todoist → Settings → Integrations.
          </p>
        </form>
      </main>
    );
  }

  return (
    <main>
      <div className="toggle">
        <button className={view === "day" ? "on" : ""} onClick={() => setView("day")}>Day</button>
        <button className={view === "week" ? "on" : ""} onClick={() => setView("week")}>Week</button>
      </div>

      <div className="layout">
      <HistoryPanel people={people} view={view} />
      <div className="board" ref={boardRef}>
        {people.map((p) => {
          const s = p[view];
          const hit = s.goal > 0 && s.done >= s.goal;
          const side = sides[p.id] ?? "center";
          const showBubble = Boolean(p.comment) || (p.me && adding);
          return (
            <div key={p.id} data-pid={p.id} className={`person${hit ? " hit" : ""}`}>
              <div className="main">
                <div className={`who${p.me ? " me" : ""}`}>
                  {showBubble && (
                    <Bubble
                      text={p.comment ?? ""}
                      side={side}
                      mine={p.me}
                      startEditing={p.me && adding}
                      onSave={saveComment}
                      onDone={() => setAdding(false)}
                      onMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); }}
                    />
                  )}
                  {p.me && !showBubble && (
                    <button className="add" title="Add a comment" aria-label="Add a comment" onClick={() => setAdding(true)}>
                      💬<span>+</span>
                    </button>
                  )}
                  <div className="name">{p.name}</div>
                </div>
                <div className="count">{s.done}<span className="goal"> / {s.goal}</span></div>
              </div>
            </div>
          );
        })}
      </div>
      <StatsPanel people={people} view={view} />
      </div>

      {menu && (
        <div className="menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
          <button onClick={() => {
            setMenu(null);
            const el = document.querySelector<HTMLElement>(".bubble.mine .btext");
            if (el && document.activeElement === el) { el.textContent = ""; el.blur(); } // its blur deletes it
            else { setAdding(false); saveComment(""); }
          }}>Delete comment</button>
        </div>
      )}
      {msg && <p className="msg">{msg}</p>}

      <div className="foot">
        <a className="link" href={`/api/auth/start?${new URLSearchParams({ name: me })}`}>Change projects</a>
        <button className="link" onClick={leaveBoard}>Leave</button>
      </div>
    </main>
  );
}
