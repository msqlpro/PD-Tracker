# PD Tracker

A personal health tracking Progressive Web App (PWA) for managing Parkinson's Disease symptoms, medication, nutrition, exercise, sleep, and wellbeing.

**Live app:** https://msqlpro.github.io/PD-Tracker/

---

## Features

- **Medication logging** — dose timing, effectiveness tracking
- **Meal logging** — AI-powered nutrition breakdown (protein, carbs, fibre, calories, sugar) with food photo analysis
- **Drink tracking** — hydration logging with daily targets
- **Exercise logging** — type, duration, intensity
- **Sleep tracking** — bed/wake times, quality
- **Symptom tracking** — ON/OFF states, tremor, dyskinesia, mood
- **Fasting tracker** — 14-hour intermittent fasting compliance
- **Weight & bowel logging**
- **Sugar warning banners** — alerts when daily sugar exceeds threshold
- **Apple Watch integration** — steps, sleep, heart rate via iOS Shortcuts → Supabase
- **AI weekly/monthly reports** — powered by Claude API
- **Copy from previous meals** — quick re-logging
- **Dark mode support**

## Tech Stack

- React (via CDN, no build step)
- Tailwind CSS
- Supabase (database + auth)
- Anthropic Claude API (nutrition analysis, AI reports)
- GitHub Pages (hosting)

## Data

All data is stored in Supabase. Apple Watch health data is piped in via iOS Shortcuts automations. The app is single-user and keyed to a fixed user ID.

---

### Apple Watch workout import (`workout-sync`)

Edge function `supabase/functions/workout-sync` takes workouts posted by an iOS Shortcut and files them into the Exercise tab.

- `POST https://dbhsxzbqkwuisvvvukxq.supabase.co/functions/v1/workout-sync` with header `x-sync-key` (the key is kept out of this repo; only its SHA-256 hash is in the function).
- JSON body: `types`, `starts`, `ends` (one line per workout, ISO 8601 times), optional `kcal`, `km`, and optional `hr_values` + `hr_times` (raw heart-rate samples; the server averages the ones inside each workout).
- Each workout lands once in `apple_health_workouts`. If a manually logged session of the same category exists that day it is linked and its empty HR fields filled; otherwise a new `exercise` row is created with the note "Apple Watch".
- Re-sending is safe: no duplicates, sessions deleted in the app stay deleted, late-arriving HR is filled in. Workouts under 5 minutes are ignored.

---

## Changelog

### 2026-12-29 (v118)
- **Doses missing from Today**: Supabase returns at most 1000 rows per request, and `med_logs` had passed that, so the newest doses were saved but not loaded. `dbLoad` now reads every table in pages of 1000.

### 2026-12-24 (v117)
- **Ambroxol time adjust**: the Ambroxol card now has the same "Time taken" field and Now reset as the Sinemet picker. The 3 hour and 4th dose checks use the chosen time, and a time later than now is flagged as yesterday.

### 2026-12-24 (v116)
- **Ambroxol, 3 a day with meals**: new card at the top of the Today tab with a breakfast, lunch and evening indicator, a count out of 3 and one tap logging. A 4th dose, or one within 3 hours of the last, opens the dose form rather than logging in one tap. On/off switch in Setup (`profiles.settings.ambCfg`). Doses are ordinary `med_logs` rows and do not count toward the Sinemet target or timing. Reminder emails: the database function `ambroxol_alert` decides when one is due, at most one per meal, inside the combined hourly alert email.
- The high protein warning on the dose form now shows only for levodopa, and the dose reminder chip always refers to the levodopa medicine.

### 2026-12-21 (v115)
- **Back Pain symptom**: added to the symptom list, so it appears in Quick Symptom, the Log Symptom screen, the daily check-in, voice logging and the clinic report. Stored as `back_pain` in the existing `symptoms` table, no database change.

### 2026-11-11 (v114)
- **Clinic report** (Report tab, "Open clinic report"): a one page A4 summary for neurology appointments, built in the app from real entries only (anything tagged estimated is excluded, no AI). Choose 30 days, 90 days or 6 months. Covers levodopa dose times and gaps, dose to ON and dose to wearing off, share of OFF entries by time since dose and time of day, symptoms, motor tests, weight, exercise against targets, sleep, mood, bowel and pelvic floor, plus a box for questions. "Print or save as PDF" prints only the report; "Share text" and "Copy" give a plain text version.

### 2026-11-11
- **Apple Watch workout import**: new `workout-sync` edge function plus `apple_health_workouts.exercise_id` link column. Watch workouts posted by a Shortcut appear in the Exercise tab with duration, distance and average, high and low heart rate, so aerobic sessions can count toward the high-intensity target without typing HR in. No app code change.

### 2026-10-18 (v107)
- **Walk test**: 60 s instead of 30. Step rate now from the torso's up-and-down bob (visible even when the feet are out of frame near the phone), with foot changeovers as fallback; values outside 50 to 160 steps/min are discarded. Prompted by five real runs where only 0 to 3 s of clean foot data survived per run.

### 2026-10-18 (v106)
- **Arm Turns**: says "I can't see your left/right hand" if a hand is out of view for 1.5 s during the test; results flag an arm with under 40% of the other arm's turns as a likely tracking problem (prompted by a both-arms run of 193 v 2).

### 2026-10-18 (v105)
- **No more silent save failures**: any record the database rejects (or that fails offline) is queued in localStorage (`pd_save_queue`), retried on load, when back online, or from an amber banner showing how many are unsaved. Root cause today: `tap_tests_hand_check` only allowed left/right, so walk, sit to stand and face results were rejected; constraint now allows body and face.

### 2026-10-18 (v104)
- **Walk test robustness**: steps need only the feet and each arm only its own wrist (lower visibility bar for wrists), gaps up to 0.35 s are bridged, minimum clean stretch 1 s. Saves visibility diagnostics in extra.seen (body, feet, each wrist, turning %, clean seconds). Fixes a real run that tracked 59% but produced no figures.

### 2026-10-18 (v103)
- **Walk test fix**: upper body visible with legs out of frame now counts as close to the phone (triggers Turn on the way in, no warning on the way back). Out-of-view warning only when the whole body is lost, and not within 3 s of a turn.

### 2026-10-18 (v102)
- **Distance guidance**: before the walk and sit to stand tests start, the app says step back / come forward (or move the phone or chair) until the whole body is in frame at a suitable distance, then "That's good. Stay there." The test only counts in once the position is right.

### 2026-10-18 (v101)
- **Walk test guidance**: says "Turn" when you get close to the phone (torso fills about a quarter of the frame or feet reach the bottom edge) and again back at the starting distance; says "I can't see you" after 1.2 s out of view. Turning stretches are excluded from the analysis; steps are now counted from foot changeovers within clean stretches, so short walks still give a step rate.

### 2026-10-18 (v100)
- MediaPipe library updated 0.10.14 to 0.10.35 (checksum verified). Deliberately not 1.x, which reports usage to Google.

### 2026-10-18 (v99)
- Model files now in `vendor/mediapipe/models` (verified as genuine model bundles); Google fallback removed, so camera tests load only from this site.

### 2026-10-18 (v98)
- **Self-hosted tracking**: MediaPipe library and wasm copied into `vendor/mediapipe` (checksum verified against npm). Model files are copied from Google by the `vendor-models` workflow. Camera tests no longer load code from jsDelivr; Google's model storage is only a fallback until the copied models exist.

### 2026-10-18 (v97)
- **Motor Tests hub**: one 🧪 home button replaces Tap Test, Cam Tap and Arm Turns, and lists every test. New camera tests on a shared engine (`MotorCamMod` + `MOTOR_SPECS`): hand open/close (60s, per hand), tremor at rest / arms out (30s, both hands, size as % of hand size and frequency 3 to 12 Hz), sit to stand ×5 (pose tracking, auto-stops after the fifth sit), walk and arm swing (30s, cadence, per-arm swing, asymmetry), blink and expression (face blendshapes, 60s talking). New `tap_tests` columns `condition`, `total_s`, `extra` (jsonb).

### 2026-10-18 (v96)
- **Arm Turns**: new 🔄 home button. 60s rapid forearm rotation (palm up / palm down, MDS-UPDRS 3.6 style) with arms pointing at the front camera. Tracks the knuckle line angle per hand; saves turns, degrees per turn, turn-size decrement first vs last 10, rhythm CV, hesitations and tracking %. Both arms together or one at a time (offers the other arm after saving). Same hands-free start and soft start/stop voice as Cam Tap. Stored in `tap_tests` with `method = 'rotation'` (amp_* in degrees).

### 2026-10-18 (v95)
- **Cam Tap tweaks**: voice now only at start (prompt and countdown) and stop; no listening or spoken results after the test. Softer voice: picks the phone's Enhanced/Premium English voice if installed, slower and quieter. After saving one hand it asks whether to test the other hand now.

### 2026-10-18 (v94)
- **Cam Tap button and hands-free start**: own 📷 Cam Tap home button. Once the camera is open, holding the hand in view for 2s starts a spoken 3, 2, 1 countdown; spoken ten-second warning and result. Voice commands where the phone supports speech recognition: "start", "save", "other hand" (saves then reopens the camera for the other hand), "discard", "cancel". The mic only listens after the app finishes speaking.

### 2026-10-18
- **Camera tap test (v93)**: Tap Test now offers a 60s camera mode. The front camera tracks thumb and index fingertips on the phone (MediaPipe Hand Landmarker; no video stored). Saves taps, rhythm CV, average opening (fraction of hand size), amplitude decrement first vs last 10 taps, hesitations and % of frames tracked to `tap_tests` (new columns `method`, `amp_mean`, `amp_first`, `amp_last`, `amp_decrement_pct`, `hesitations`, `track_pct`). Camera and screen results are compared only with their own kind.

### 2026-10-03
- **Safe-to-eat alert (v82)** — Today screen shows a banner after each levodopa dose: amber "Hold food until HH:MM" countdown for the first 30 min, then green "Safe to eat since HH:MM" with a protein cut-off (next estimated dose − 90 min) so a protein meal doesn't blunt the following dose. Browser notification fires at the safe time while the app is open. Hidden once a meal/snack is logged after the dose.
- **Email** — `dose-alert` edge function now returns a `meal` window; the hourly scheduled task emails "Safe to eat" once per dose (deduped in new `meal_alerts` table).
- **Fix** — levodopa logs within 15 min of each other now count as one dose event for timing (a duplicate log was making the planner think an extra dose had been taken).
- Edge function source now versioned in `supabase/functions/dose-alert/`.

### 2026-06-15
- **Protein timing (levodopa)** — new Settings card to set daytime protein targets (breakfast / lunch / daytime total) and the evening cut-off, for protein-redistribution to protect levodopa absorption
- **Over-target alerts** — Today screen shows a live daytime-vs-evening protein readout that turns red and lists the breach the moment a logged meal pushes you over a daytime target (no push needed — surfaces in-app at log time)
- **AI error reasons surfaced** — meal/photo/drink analysis now reports the real API status and message (e.g. 401 invalid key, 400 credit balance too low) instead of a generic "Analysis failed"
- **Model bump** — meal/photo/drink analysis and AI reports moved from `claude-sonnet-4-5` to `claude-sonnet-4-6` across all call sites

### 2026-04-13
- **Fix:** Nutrition totals row now wraps (`flex-wrap`) so the Sugar value no longer overflows off screen on narrow mobile displays

### 2026-03-xx
- Apple Watch data pipeline (steps, sleep, heart rate via iOS Shortcuts → Supabase)
- Medication effectiveness tracking
- Sugar intake monitoring with daily warning banners
- Timezone/BST bug fix for logged timestamps
- Multiple UI improvements across modal forms
