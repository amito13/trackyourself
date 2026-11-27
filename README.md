<div align="center">

<img src="./assets/images/outdo-icon.png" width="96" alt="OUTDO app icon" />

# OUTDO

**One more than another.**

An offline-first gym tracker that always shows you what you lifted last time, so you can beat it today.

![Expo](https://img.shields.io/badge/Expo-SDK%2055-000020?logo=expo)
![React Native](https://img.shields.io/badge/React%20Native-0.83-61DAFB?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20Auth-3ECF8E?logo=supabase&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-offline%20first-003B57?logo=sqlite)

</div>

---

## Why OUTDO?

Most people forget the weight and reps they did last session. OUTDO fixes that one problem. It saves every workout **set by set** and puts your last performance next to today's empty inputs, so you always know the number to beat.

OUTDO does **not** recommend workouts. You set your own training days, body-part split, exercises, sets, weights and reps. The app follows one loop:

```
Plan  →  Perform  →  Record  →  Compare  →  Improve
```

---

## Screenshots

<table>
  <tr>
    <td align="center" width="33%">
      <img src="./assets/images/screens/Screenshot_20261127_121139_OUTDO.jpg" width="240" alt="Home screen" /><br/>
      <b>Home</b><br/>
      <sub>Greeting, a week strip with training-day dots, and today's planned workout.</sub>
    </td>
    <td align="center" width="33%">
      <img src="./assets/images/screens/Screenshot_20261127_121205_OUTDO.jpg" width="240" alt="Workout session screen" /><br/>
      <b>Workout session</b><br/>
      <sub>Today's exercises with progress. Saved offline and synced when you're back online.</sub>
    </td>
    <td align="center" width="33%">
      <img src="./assets/images/screens/Screenshot_20261127_121209_OUTDO.jpg" width="240" alt="Log sets screen" /><br/>
      <b>Log your sets</b><br/>
      <sub>"Last time" sits beside blank inputs for today. Each set saves locally as you type.</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <img src="./assets/images/screens/Screenshot_20261127_121145_OUTDO.jpg" width="240" alt="Previous data screen" /><br/>
      <b>Previous data</b><br/>
      <sub>Every past session, newest first, with the muscles worked and its status.</sub>
    </td>
    <td align="center" width="33%">
      <img src="./assets/images/screens/Screenshot_20261127_121149_OUTDO.jpg" width="240" alt="Analyze streak screen" /><br/>
      <b>Analyze: streak</b><br/>
      <sub>7, 30 or 90-day views, gym streak and next milestone. Also links to the BMI calculator.</sub>
    </td>
    <td align="center" width="33%">
      <img src="./assets/images/screens/Screenshot_20261127_121219_OUTDO.jpg" width="240" alt="Analyze strength progress screen" /><br/>
      <b>Analyze: strength</b><br/>
      <sub>Workout and set totals, plus an interactive overall strength-progress chart.</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <img src="./assets/images/screens/Screenshot_20261127_121154_OUTDO.jpg" width="240" alt="Profile and workout plan screen" /><br/>
      <b>Profile and plan</b><br/>
      <sub>Your weekly split with exercise counts, plan editing, and appearance settings.</sub>
    </td>
    <td></td>
    <td></td>
  </tr>
</table>

---

## Features

### Plan
- **Guided onboarding** in three steps: pick training days, assign body parts to each day, then choose exercises.
- **Weekly plan editor** (`/plan/edit`). Changing your plan never alters past workouts.

### Perform and record
- **Today's workout** appears on Home automatically. An unfinished session takes priority, so you can resume it.
- **Set logging** for weight × reps, bodyweight sets and timed sets. You can add or remove sets, and skip or add exercises mid-workout.
- **Last-time reference.** Each exercise shows your most recent numbers beside blank inputs for today.
- **Explicit finish.** Ending a workout asks for confirmation, then shows a summary of completed exercises, sets and minutes.

### Compare and improve
- **Previous data.** Browse every session and compare each exercise against earlier ones (read-only).
- **Analyze dashboard**, with 7, 30 or 90-day windows:
  - Gym streak and milestones
  - Overall strength progress (each exercise's heaviest set compared with its first in the window)
  - Personal records, a strength check-up and weekly goals
  - Muscle-group coverage and the muscles you haven't trained recently
  - Training calendar and plain-language insights
- **BMI calculator** with input validation and category display.

### Platform
- **Offline-first.** All data lives in local SQLite. Changes are queued and synced to Supabase when the device reconnects.
- **Google sign-in** through Supabase Auth.
- **Push reminders** for scheduled workouts (Expo Notifications plus a Supabase Edge Function).
- **Light, dark or system appearance.**
- **Account deletion** that removes your local and cloud data.

---

## Tech stack

| Layer | Technology |
| --- | --- |
| Framework | [Expo](https://expo.dev) SDK 55, React Native 0.83, React 19, React Compiler |
| Navigation | [Expo Router](https://docs.expo.dev/router/introduction/) (file-based, typed routes) |
| State | [Zustand](https://github.com/pmndrs/zustand) |
| Local data | `expo-sqlite` with a repository layer and a pending-changes queue |
| Backend | [Supabase](https://supabase.com): Postgres, Google OAuth, Edge Functions |
| Notifications | `expo-notifications` and the `send-reminders` Edge Function |
| Builds | [EAS Build](https://docs.expo.dev/build/introduction/) (development, preview and production profiles) |
| Tooling | TypeScript, ESLint (`eslint-config-expo`), Bun |

---

## Architecture

```text
            ┌──────────────────────────────┐
            │   Screens (Expo Router)      │  src/app/
            └──────────────┬───────────────┘
                           │
            ┌──────────────▼───────────────┐
            │ Features + Zustand stores    │  src/features/, src/state/
            └──────────────┬───────────────┘
                           │
            ┌──────────────▼───────────────┐
            │ Repositories (SQLite)        │  src/db/repositories/
            │ source of truth on device    │
            └──────────────┬───────────────┘
                           │ pending changes
            ┌──────────────▼───────────────┐
            │ Sync controller + uploader   │  src/db/sync/
            └──────────────┬───────────────┘
                           │ when online
            ┌──────────────▼───────────────┐
            │ Supabase (Auth + Postgres)   │  supabase/
            └──────────────────────────────┘
```

---

## Project structure

```text
src/
├── app/                      # Expo Router screens only
│   ├── (auth)/sign-in.tsx    # Google sign-in
│   ├── (tabs)/               # Home, Previous Data (history), Analyze, Profile
│   ├── onboarding/           # First-run plan setup
│   ├── workout/              # Active session, per-exercise logging, summary
│   ├── history/              # Past session detail and exercise comparison
│   ├── plan/edit.tsx         # Edit weekly plan
│   └── bmi.tsx               # BMI calculator
├── features/                 # Feature logic and UI (analyze, plan, workout, history…)
├── components/               # Shared UI (ui/, workout/muscle-art)
├── db/
│   ├── sqlite/               # Connection, schema, open
│   ├── repositories/         # Plans, workouts, history, analytics, exercises…
│   ├── sync/                 # Offline → Supabase sync
│   └── migrations/           # Supabase SQL migrations
├── hooks/                    # useAuth, usePushNotifications, useLocalQuery
├── lib/                      # Supabase client and auth helpers
├── state/                    # Zustand stores
└── constants/                # Theme, palettes, brand, exercise targets
supabase/                     # Supabase config, reminder schedule, Edge Functions
docs/                         # Setup guides and design notes
tests/                        # Unit tests (analytics, sync, notifications…)
```

---

## Getting started

### Prerequisites
- [Bun](https://bun.sh) (the project uses `bun.lock`)
- A [Supabase](https://supabase.com) project with Google auth enabled
- An Android or iOS device or emulator. OUTDO uses native modules (SQLite, notifications), so it needs a **development build**, not Expo Go.

### 1. Install dependencies

```bash
bun install
```

### 2. Configure environment

Create a `.env` file in the project root:

```bash
EXPO_PUBLIC_SUPABASE_URL=https://<your-project>.supabase.co
EXPO_PUBLIC_SUPABASE_KEY=<your-supabase-anon-key>
```

Then set up the backend by following:
- [docs/auth-setup.md](docs/auth-setup.md): Google OAuth
- [docs/database-setup.md](docs/database-setup.md): run the SQL in `src/db/migrations/`
- [docs/push-notifications.md](docs/push-notifications.md) and [docs/scheduled-notifications.md](docs/scheduled-notifications.md): reminders

### 3. Create a development build

```bash
# Cloud build with EAS
bunx eas-cli build --profile development --platform android

# or build locally
bunx expo run:android
```

### 4. Start the dev server

```bash
bunx expo start
```

---

## Scripts

| Command | Description |
| --- | --- |
| `bunx expo start` | Start the Metro dev server |
| `bunx expo lint` | Run ESLint |
| `bunx tsc --noEmit` | Type-check the project |
| `bun test tests/` | Run the unit tests |
| `bunx expo-doctor` | Diagnose dependency and config issues |
| `bunx eas-cli build --profile <profile>` | Build with EAS (`development`, `preview` or `production`) |

---

## Documentation

| Doc | Topic |
| --- | --- |
| [PRD.md](PRD.md) | Full product requirements |
| [docs/screens.md](docs/screens.md) | Screen flow and behaviour |
| [docs/project-structure.md](docs/project-structure.md) | Folder layout |
| [docs/local-database.md](docs/local-database.md) | SQLite schema and repositories |
| [docs/database-setup.md](docs/database-setup.md) | Supabase database setup |
| [docs/auth-setup.md](docs/auth-setup.md) | Google sign-in setup |
| [docs/push-notifications.md](docs/push-notifications.md) | Push notification setup |
| [docs/scheduled-notifications.md](docs/scheduled-notifications.md) | Scheduled workout reminders |

---

<div align="center">
<sub>Built with Expo and Supabase. Small steps today, stronger you tomorrow.</sub>
</div>
