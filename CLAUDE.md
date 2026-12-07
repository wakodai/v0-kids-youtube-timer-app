# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
pnpm dev       # Start development server
pnpm build     # Static export (writes to out/)
pnpm lint      # ESLint
pnpm test      # Vitest (run once)
pnpm test:watch # Vitest watch mode
```

> Note: `next.config.mjs` has `typescript.ignoreBuildErrors: true`, so TypeScript errors do not fail the build.

## Deployment

GitHub Pages. CI workflow is `.github/workflows/deploy.yml`.

- Trigger: push to `main`
- Pipeline: install → lint → test → build → upload-pages-artifact → deploy-pages
- Tests must pass before build & deploy (`needs: test`)
- `NEXT_PUBLIC_BASE_PATH=/<repo-name>` is injected at build time for project-page hosting
- `next.config.mjs` uses `output: "export"`; build output lives in `out/`

## Architecture

This is a single-page Next.js app — a **kids YouTube timer** that limits daily screen time using a medal system, plus a **morning weather dashboard** and an idle **screensaver**. It runs on an iPad that is left on a stand.

**Core concept:** The child earns 3 "medal" sessions per day. Each completed timer session consumes one medal (turns it gray). Once all 3 are consumed, the timer is disabled until midnight. State persists in `localStorage` and resets daily.

### Component tree

```
app/page.tsx
└── components/app-shell.tsx           ← Top tabs, auto tab selection, idle screensaver
    ├── components/timer-app.tsx       ← All timer state lives here (always mounted, hidden when inactive)
    │   ├── components/timer-controls.tsx  ← Duration selector + Play/Pause/Reset buttons
    │   ├── components/timer-progress.tsx  ← MM:SS display + progress bar
    │   └── components/medal.tsx           ← SVG medal (gold = available, gray = consumed)
    ├── components/weather-dashboard.tsx   ← Weather tab (mounted only while shown): today, weekly, hourly strip, chart
    │   ├── components/weather-icon.tsx        ← Flat SVG icon per WMO weather code
    │   └── components/temperature-chart.tsx   ← Hand-written SVG line chart (today solid, yesterday dashed)
    └── components/screensaver.tsx         ← Black full-screen clock, drifts slowly
```

### Tabs, schedule and screensaver (`components/app-shell.tsx`, `lib/schedule.ts`)
- Two tabs at the top: てんき (weather) / タイマー (timer). Tapping switches manually.
- **Weekday morning** (Mon–Fri, `MORNING_START_HOUR`–`MORNING_END_HOUR` = 5:00–9:00, device local time, holidays not considered) shows the weather tab; any other time shows the timer. The tab also follows automatically when the clock crosses either boundary (unless the timer is running).
- **Screensaver**: when the timer is not running and there has been no touch/key input for `SCREENSAVER_IDLE_MS` (30 min), `Screensaver` covers the screen. Any touch or key dismisses it. The idle clock restarts when the timer stops, and when the page becomes visible again.
- During the weekday-morning window the screensaver is **not** shown — an idle screen switches to the weather tab instead, so the dashboard is readable without touching.
- `AppShell` polls every 5 s and compares timestamps (no long `setTimeout`), because iPadOS suspends timers while asleep.
- `TimerApp` must stay mounted so the countdown keeps running while the weather tab is shown; it reports `{ isRunning, timeRemaining }` through `onStatusChange`.
- The whole app must fit an iPad screen **without scrolling** in both orientations. The medal height in `timer-app.tsx` is derived from the remaining viewport height for this reason — re-check after any layout change.

### Weather (`lib/weather.ts`, `hooks/use-weather.ts`)
- Data comes from the Open-Meteo forecast API (no API key, CORS-enabled, fetched directly from the browser). Location is fixed in `WEATHER_LOCATION` (知立市内幸町).
- One request returns hourly values for yesterday, today and the next 7 days (`past_days=1&forecast_days=8`, `timezone=Asia/Tokyo`). Yesterday is only used for the dashed line in the chart.
- **Weekly forecast icons** are derived from hourly data, not from the API's daily `weather_code`. The daily code is "the most severe weather of the day", and the model emits drizzle (51) for 0.1 mm, so almost every day would show rain. `representativeCode()` picks one code for the morning (6–11) and one for the afternoon (12–17): a wet code only counts when its precipitation probability is ≥ 50%, and it wins when there are ≥ 2 such hours; otherwise the most frequent dry weather wins. When the two halves differ, the UI shows "morning › afternoon".
- Dashboard layout: portrait stacks today → weekly → hourly strip → chart (the chart takes the remaining height; card titles sit in a narrow left column to save height). Landscape is a 2×2 grid: today + chart on the left, weekly + hourly strip on the right.
- The last response is cached in `localStorage` (`weather-cache-v2`), shown immediately on open, refreshed every 15 min, and discarded when the date changes. Bump the key when the shape of `WeatherData` changes.
- `lib/weather.fixture.ts` builds API-shaped data for tests.

### Key state in `timer-app.tsx`
- `consumedMedals` (0–3): how many sessions used today; persisted to `localStorage`
- `isComplete`: true briefly after timer hits 0 (triggers medal consumption + alarm)
- `allMedalsConsumed`: disables all controls when `consumedMedals >= 3`
- Midnight auto-reset via `setTimeout` scheduled on mount

### Audio (`lib/audio.ts`)
Uses Web Audio API (no external files). iOS requires the `AudioContext` to be created/resumed inside a user gesture — `initAudio()` is called on the first `touchStart`/click.

`getAudioStatus()` returns one of `uninitialized | running | suspended | unsupported`. `SoundStatus` (`components/sound-status.tsx`) renders a colored chip the user can tap to play a short test tone and confirm audio is working. This is the workaround for iOS/iPadOS occasionally muting Web Audio output (silent switch, Low Power Mode, background tab, etc.).

### UI components
`components/ui/` contains shadcn/ui primitives. Do not modify these directly; add new shadcn components with `pnpm dlx shadcn@latest add <component>`.

### Secret reset
A nearly-invisible button in the bottom-right corner (`opacity-[0.02]`) calls `handleSecretReset`, which clears all state including medals — intended for parent override.
