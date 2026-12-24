// deno-lint-ignore-file
// STATUS 24 Dec 2026: this copy (with ambroxol, Part F) is not deployed yet. The live version has no Part F.
// Deploy this before switching the alert emails over from the Claude scheduled task.
// PD Tracker: one combined alert email per hourly run (dose timing, safe to eat,
// ON/OFF check-in, ambroxol, pelvic floor, calories). Replaces the hourly Claude scheduled task.
// Called by pg_cron every hour; only acts when London time is 06:xx to 19:xx.
// Needs header x-cron-token (checked against the vault secret cron_token).
// ?dry=1 returns what would be sent without sending or recording. ?force=1 ignores the hour check.
import { createClient } from "npm:@supabase/supabase-js@2";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

const USER_ID = "4e107f47-efb7-40ba-ba35-e40e2d070784";
const FROM = "brainboxcandy@gmail.com";
const TO = "mark@brainboxcandy.com";
const TZ = "Europe/London";
const APP_URL = "https://msqlpro.github.io/PD-Tracker/";
const ORD: Record<number, string> = { 2: "2nd", 3: "3rd", 4: "4th" };

function london(d: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: parseInt(p.hour), mins: parseInt(p.hour) * 60 + parseInt(p.minute) };
}
const fmt = (m: number) => { m = Math.round(m); const h = Math.floor(m / 60) % 24, mm = ((m % 60) + 60) % 60; return String(h).padStart(2, "0") + ":" + String(mm).padStart(2, "0"); };
const hm = (s: string) => { const a = String(s || "").split(":"); return (parseInt(a[0], 10) || 0) * 60 + (parseInt(a[1], 10) || 0); };
const noDash = (s: string) => String(s || "").replace(/\s*[—–]\s*/g, ", ").replace(/\s+-\s+/g, ", ");

async function sendMail(subject: string, text: string) {
  const pass = Deno.env.get("GMAIL_APP_PASSWORD");
  if (!pass) throw new Error("GMAIL_APP_PASSWORD secret not set");
  const client = new SMTPClient({ connection: { hostname: "smtp.gmail.com", port: 465, tls: true, auth: { username: FROM, password: pass.replace(/\s+/g, "") } } });
  try { await client.send({ from: `PD Tracker <${FROM}>`, to: TO, subject, content: text }); }
  finally { await client.close(); }
}

const IDEAS: [string, number][] = [
  ["a handful of nuts (about 180 kcal per 30 g)", 180],
  ["150 g full fat Greek yoghurt (about 150 kcal)", 150],
  ["an extra slice of wholegrain toast with butter (about 150 kcal)", 150],
  ["a tablespoon of olive oil over food (about 120 kcal)", 120],
  ["half an avocado (about 120 kcal)", 120],
  ["30 g cheese (about 120 kcal)", 120],
  ["a tablespoon of nut butter (about 95 kcal)", 95],
];

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const dry = url.searchParams.get("dry") === "1";
  const force = url.searchParams.get("force") === "1";
  try {
    const SB_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const sb = createClient(SB_URL, SERVICE);
    const { data: okTok } = await sb.rpc("check_cron_token", { t: req.headers.get("x-cron-token") || "" });
    if (okTok !== true) return Response.json({ ok: false, error: "forbidden" }, { status: 403 });

    const L = london(new Date());
    const NOW = L.mins, H = L.hour;
    if (!force && !dry && (H < 6 || H > 19)) return Response.json({ action: "outside-hours", londonHour: H });
    if (!dry && !Deno.env.get("GMAIL_APP_PASSWORD")) return Response.json({ action: "no-secret" });

    // Today's state from the existing dose-alert function (shared timing logic lives there)
    let st: any = null, stateErr: string | null = null;
    try {
      const r = await fetch(`${SB_URL}/functions/v1/dose-alert?dry=1`, { method: "POST", headers: { Authorization: `Bearer ${SERVICE}`, apikey: SERVICE, "Content-Type": "application/json" }, body: "{}" });
      const j = await r.json();
      if (!r.ok || j.ok === false) stateErr = String(j.error || j.message || `HTTP ${r.status}`); else st = j;
    } catch (e) { stateErr = String((e as any)?.message || e); }
    const DAY: string = st?.day || L.day;
    const rec = st?.rec || null, oo = st?.oo || null, meal = st?.meal || null;

    type Sec = { key: string; headline: string; text: string[] };
    const A: Sec[] = [], B: Sec[] = [], C: Sec[] = [], D: Sec[] = [], E: Sec[] = [];
    let pelvicSlot = "";

    // PART A: dose
    if (rec) {
      const { data: row } = await sb.from("dose_alerts").select("rec_time").eq("user_id", USER_ID).eq("day", DAY).eq("dose_no", rec.doseNo).maybeSingle();
      const moved = row ? Math.abs(hm(row.rec_time) - rec.rec) >= 20 : false;
      const due = row ? moved : (rec.rec <= NOW + 60 || H === 19);
      if (due) {
        const ord = ORD[rec.doseNo] || `${rec.doseNo}th`;
        const headline = (moved ? "UPDATED: " : "") + (rec.rec <= NOW ? `\u{1F48A} Take your ${ord} Sinemet now (${rec.recStr})` : `\u{1F48A} ${ord} Sinemet due at ${rec.recStr}`);
        const text = [
          `Best time for your ${ord} Sinemet dose today: ${rec.recStr}.`,
          `Why: ${noDash(rec.reason)}.`,
          rec.delay > 0 ? `Your normal interval would have put it at ${rec.baseStr}. It has been moved ${rec.delay} min later.` : rec.delay < 0 ? `Your normal interval would have put it at ${rec.baseStr}. It has been brought ${-rec.delay} min earlier.` : `Taking it on your normal interval (${rec.baseStr}).`,
          `Previous dose: ${fmt(rec.prev)}.`,
          `Hold off protein until about ${fmt(Math.max(rec.eatFrom, rec.rec + 30))} (30 min after the dose).`,
        ];
        A.push({ key: "dose", headline, text });
      }
    }

    // PART B: ON/OFF check-in
    if (oo) {
      const { data: row } = await sb.from("oo_alerts").select("slot").eq("user_id", USER_ID).eq("day", DAY).eq("slot", oo.slot).maybeSingle();
      if (!row) {
        const { data: tk } = await sb.from("quick_tokens").select("token").eq("purpose", "onoff").limit(1).maybeSingle();
        if (tk?.token) {
          const since = `${Math.floor(oo.minsSinceDose / 60)}h${String(oo.minsSinceDose % 60).padStart(2, "0")}m`;
          B.push({ key: "onoff", headline: `⚡ ON or OFF? ${since} since your last dose`, text: [
            "Are you ON or OFF right now? One tap logs it with the time you tap:",
            `https://msqlpro.github.io/PD-Tracker/log.html?k=${tk.token}`,
            `It is ${since} since your last dose. Logging the moment a dose fades is what lets the tracker find your real wearing off time.`,
          ] });
        }
      }
    }

    // PART C: safe to eat
    if (meal) {
      const { data: row } = await sb.from("meal_alerts").select("dose_no").eq("user_id", USER_ID).eq("day", DAY).eq("dose_no", meal.doseNo).maybeSingle();
      const EAT = meal.eatFrom;
      if (!row && EAT <= NOW + 60 && NOW <= EAT + 120) {
        const text = [`Your Sinemet dose at ${meal.lastStr} has had its 30 minutes, so you can eat from ${meal.eatFromStr}.`];
        if (meal.proteinByStr) text.push(`Your next dose is estimated around ${meal.nextEstStr}. Have the bigger protein part of this meal before ${meal.proteinByStr}, or save it for the evening, so it does not blunt that dose.`);
        else if (meal.nextEstStr) text.push(`Your next dose is close (around ${meal.nextEstStr}), so keep this one light on protein and save the bigger portion for later.`);
        else text.push("That was your last dose of the day, so this is a good time for your main protein meal.");
        C.push({ key: "meal", headline: EAT <= NOW ? `\u{1F37D}️ Safe to eat now (since ${meal.eatFromStr})` : `\u{1F37D}️ Safe to eat from ${meal.eatFromStr}`, text });
      }
    }

    const since36 = new Date(Date.now() - 36 * 3600e3).toISOString();
    const isToday = (iso: string) => !!iso && london(new Date(iso)).day === L.day;

    // PART D: pelvic floor
    if (H >= 9) {
      pelvicSlot = H <= 13 ? "am" : H <= 18 ? "pm" : "eve";
      const expected = H <= 13 ? 1 : H <= 18 ? 2 : 3;
      const { data: row } = await sb.from("nudge_alerts").select("kind").eq("user_id", USER_ID).eq("day", L.day).eq("kind", "pelvic").eq("slot", pelvicSlot).maybeSingle();
      if (!row) {
        const { data: pf, error: pfErr } = await sb.from("pelvic_floor").select("logged_at,source").eq("user_id", USER_ID).eq("kind", "session").gte("logged_at", since36);
        if (!pfErr) {
          const PF = (pf || []).filter((x: any) => (x.source || "logged") !== "estimated" && isToday(x.logged_at)).length;
          if (PF < expected) {
            const text = [`${PF} of 3 pelvic floor sessions logged today. It takes about 2 to 4 minutes: tap the Pelvic Floor button in PD Tracker.`];
            if (pelvicSlot === "eve" && PF <= 1) text.push("One session now still counts. Do not cram several in.");
            D.push({ key: "pelvic", headline: `Pelvic floor: session ${PF + 1} of 3`, text });
          }
        }
      }
    }

    // PART E: calories
    if (H >= 17) {
      const { data: rows } = await sb.from("nudge_alerts").select("kind").eq("user_id", USER_ID).eq("day", L.day).eq("kind", "calories").limit(1);
      if (!rows || !rows.length) {
        const { data: prof } = await sb.from("profiles").select("settings").eq("id", USER_ID).maybeSingle();
        const TARGET = Number(prof?.settings?.calTarget) || 2600, GOAL = Number(prof?.settings?.weightGoal) || 70;
        const [mR, dR] = await Promise.all([
          sb.from("meals").select("calories,protein,logged_at,source").eq("user_id", USER_ID).gte("logged_at", since36),
          sb.from("drinks").select("calories,protein,logged_at").eq("user_id", USER_ID).gte("logged_at", since36),
        ]);
        if (!mR.error && !dR.error) {
          const all = [...(mR.data || []).filter((x: any) => x.source !== "estimated"), ...(dR.data || [])].filter((x: any) => isToday(x.logged_at));
          const KCAL = Math.round(all.reduce((s: number, x: any) => s + (Number(x.calories) || 0), 0));
          const P = Math.round(all.reduce((s: number, x: any) => s + (Number(x.protein) || 0), 0));
          const REMAINING = TARGET - KCAL;
          if (!dry) await sb.from("nudge_alerts").insert({ user_id: USER_ID, day: L.day, kind: "calories", slot: "" });
          if (REMAINING > 250) {
            if (KCAL === 0) {
              E.push({ key: "calories", headline: "\u{1F37D}️ No food logged today yet", text: [`Nothing is logged in PD Tracker today, so the calorie check cannot run. Log today's meals so far, then aim for about ${TARGET} kcal by bedtime.`] });
            } else {
              const picks: string[] = []; let sum = 0;
              for (const [label, k] of IDEAS) { if (picks.length >= 3 || (picks.length >= 2 && sum >= Math.min(REMAINING, 400))) break; picks.push(label); sum += k; }
              E.push({ key: "calories", headline: `\u{1F37D}️ ${REMAINING} kcal to go today (${KCAL} of ${TARGET})`, text: [
                `You have logged ${KCAL} kcal and ${P} g protein so far today. Your target is ${TARGET} kcal to build towards ${GOAL} kg. To close the gap: a proper evening meal after your 4th Sinemet dose, plus one calorie dense extra.`,
                `Add on ideas: ${picks.join("; ")}.`,
              ] });
            }
          }
        }
      }
    }

    // PART F: ambroxol with meals. The rule lives in the database function ambroxol_alert.
    const F: Sec[] = [];
    const { data: amb } = await sb.rpc("ambroxol_alert", { p_user: USER_ID });
    if (amb?.due) F.push({ key: "ambroxol", headline: amb.headline, text: amb.text });

    const sections = [...A, ...C, ...F, ...B, ...D, ...E];
    if (dry) return Response.json({ action: "dry", now: fmt(NOW), day: DAY, stateErr, state: st ? { doses: st.doses, action: st.action } : null, sections });
    if (!sections.length) return Response.json({ action: "nothing-due", stateErr });

    const subject = sections[0].headline + (sections.length > 1 ? `, plus ${sections.length - 1} more` : "");
    const body = sections.map((s) => [s.headline, ...s.text, ""].join("\n")).join("\n") + `\nOpen PD Tracker: ${APP_URL}\n\nTiming suggestions are based on what you have logged, not medical advice. Your neurologist's schedule takes priority.`;
    await sendMail(subject, body);

    const keys = sections.map((s) => s.key);
    if (keys.includes("dose")) await sb.from("dose_alerts").upsert({ user_id: USER_ID, day: DAY, dose_no: rec.doseNo, rec_time: rec.recStr, reason: rec.reason, sent_at: new Date().toISOString() }, { onConflict: "user_id,day,dose_no" });
    if (keys.includes("onoff")) await sb.from("oo_alerts").insert({ user_id: USER_ID, day: DAY, slot: oo.slot, due_time: oo.dueStr });
    if (keys.includes("meal")) await sb.from("meal_alerts").insert({ user_id: USER_ID, day: DAY, dose_no: meal.doseNo, eat_from: meal.eatFromStr });
    if (keys.includes("pelvic")) await sb.from("nudge_alerts").insert({ user_id: USER_ID, day: L.day, kind: "pelvic", slot: pelvicSlot });
    if (keys.includes("ambroxol")) await sb.from("nudge_alerts").insert({ user_id: USER_ID, day: amb.day, kind: "ambroxol", slot: amb.slot });
    return Response.json({ action: "sent", sections: keys, stateErr });
  } catch (e) {
    return Response.json({ ok: false, error: String((e as any)?.message || e) }, { status: 500 });
  }
});
