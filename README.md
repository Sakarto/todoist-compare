# Todoist Compare

See how you and your friends are doing on your Todoist goals, side by side.

Todoist Compare is a minimal, members-only board: each person's name sits above their completed tasks and their goal, like **7 / 10**. Switch between **Day** and **Week** to see today's progress or this week's. A count turns green when that person hits their goal.

## Features

- **Day and week views** that track each person's own daily and weekly goals, in their own timezone
- **History and streaks:** a panel on the left lists everyone's last 7 days (Day view) or last 7 weeks (Week view) side by side, and a panel on the right compares everyone's all-time tasks completed, current goal streak and longest goal streak
- **Speech-bubble comments:** hover over your own name and click 💬+ to leave a comment above it. Click the text to edit it; clear it and click away, or right-click and choose Delete, to remove it. Bubbles at either end of a row open outward, and anyone in the middle gets one straight above
- **Zero setup for goals:** they come straight from each person's Todoist productivity settings
- **Choose what counts:** pick which projects count toward your numbers (say, school and work but not chores); sub-projects follow their parent, and new projects count by default
- **Members only:** you see everyone's progress while you're on the board; leave and your name disappears, and you'd need to join again to see anyone
- **No stored access keys:** Todoist sign-in is used once to read your goals and current counts, then discarded
- **Live updates:** Todoist notifies the board through webhooks whenever a member completes or un-completes a task
- **Optional join code** to keep the board limited to people you invite

## How it works

1. **Join.** You enter your name and sign in with Todoist (OAuth, read-only `data:read` scope). The app reads your goals and recent counts from `GET /api/v1/tasks/completed/stats`, plus your timezone and week start from `GET /api/v1/user`, plus your project list, then throws the token away. You pick which projects count, and your browser gets a signed cookie that marks you as a member.
2. **Stay updated.** Todoist sends a signed webhook for every `item:completed` and `item:uncompleted` event. The board verifies the HMAC signature, ignores duplicate deliveries, collaborators' actions in shared projects, and projects you chose not to count, and adjusts that person's day and week counters.
3. **Leave.** Your profile and counters are deleted and your browser is signed out.

History starts from what Todoist reports at sign-in (the last 7 days, the last 4 weeks, your all-time total and Todoist's own goal streaks) and grows from there with each completion. All-time tasks is Todoist's lifetime total at your last sign-in plus the completions the board has counted since. Streaks count days (or weeks) where you reached your goal; today not reaching it yet doesn't break a streak. People who joined before this was added see their history after they click **Change projects** once.

Counts are stored per person per day and per week, so they reset automatically at midnight and at the start of each person's week. Changed your goals in Todoist? Use **Change projects** on the board, which also refreshes your goals.

## Built with

- Next.js and React (TypeScript)
- Todoist API v1 with OAuth and webhooks
- Upstash Redis

## Development

```bash
npm install
npm run dev
npm test
```

The tests cover the calendar math, webhook signature checks, a simulated day of completions, and seeding and project filtering from a real Todoist API response.
