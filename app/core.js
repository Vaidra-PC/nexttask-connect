// Next Task on the web: shared logic. Started from the Chrome extension's core.js, which mirrors the phone app
// (Store.java), so all three show the same Next task and score. Storage is this browser's localStorage.

export const SB_URL = "https://httjuyjwkkjjpkwdefqn.supabase.co";
export const SB_KEY = "sb_publishable_le74I-mp46ljVTyoh6U9dw_q9g-K1By"; // safe: Row Level Security limits rows to their owner
export const DEFAULT_BOTTOM = "Always at the bottom: anything that can wait.";

// ---------- storage ----------

const KEY = "nexttask.web.v1";

function readAll() {
  try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; }
}

export function load() {
  const s = readAll();
  return {
    auth: s.auth || null,
    tasks: s.tasks || [],
    settings: s.settings || {},
    stateMs: s.stateMs || 0,
    events: s.events || {},   // id -> event
    days: s.days || {},       // date -> {active, targets, optional, starred, _dirty}
    cur: s.cur || {},         // server_at cursors
    local: s.local || {},     // per-device: later lists, picked task
    lastSync: s.lastSync || 0,
    lastError: s.lastError || "",
  };
}

export function save(db) {
  const out = {};
  for (const k of ["auth", "tasks", "settings", "stateMs", "events", "days", "cur", "local", "lastSync", "lastError"]) out[k] = db[k];
  try { localStorage.setItem(KEY, JSON.stringify(out)); } catch (e) { console.warn("Couldn't save", e); }
}

export function wipe() { try { localStorage.removeItem(KEY); } catch {} }

// ---------- dates (the day starts at the reset time, not midnight) ----------

export const resetMin = (db) => db.settings.reset_min || 0;
const pad = (n) => String(n).padStart(2, "0");
export const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const logicalNow = (db) => new Date(Date.now() - resetMin(db) * 60000);
export const today = (db) => dayOf(logicalNow(db));
export const dayOfTs = (db, ts) => dayOf(new Date(ts - resetMin(db) * 60000));
export const weekdayIndex = (d) => (d.getDay() + 6) % 7; // Mon = 0
export function daysAgo(db, n) { const d = logicalNow(db); d.setDate(d.getDate() - n); return dayOf(d); }
export function parseDay(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }

// ---------- tasks ----------

export function target(t) {
  switch (t.mode) {
    case "after": return t.max > 0 ? t.max : 1;
    case "count": return Math.max(1, t.count || 1);
    case "times": return Math.max(1, (t.times || []).length);
    default: return 1;
  }
}

export function activeOn(t, d) {
  if (t.until && dayOf(d) > t.until) return false;
  return ((t.days ?? 127) & (1 << weekdayIndex(d))) !== 0;
}

export const active = (db) => { const d = logicalNow(db); return db.tasks.filter((t) => activeOn(t, d)); };

/** id -> {n: Dones today, last: last Done time, skip} */
export function doneToday(db) {
  const day = today(db), m = {};
  for (const e of Object.values(db.events)) {
    if (e.deleted || e.date !== day) continue;
    const x = (m[e.task_id] ||= { n: 0, last: 0, skip: false });
    if (e.action === "done") { x.n++; x.last = Math.max(x.last, e.ts); }
    else if (e.action === "skip") x.skip = true;
  }
  return m;
}

function slotTimes(db, t) {
  const base = logicalNow(db), rm = resetMin(db), out = [];
  for (const s of t.times || []) {
    const [h, m] = s.split(":").map(Number);
    if (isNaN(h) || isNaN(m)) continue;
    const d = new Date(base); d.setHours(h, m, 0, 0);
    let ms = d.getTime();
    if (h * 60 + m < rm) ms += 86400000;
    out.push(ms);
  }
  return out.sort((a, b) => a - b);
}

export function status(db, t, done) {
  const d = done[t.id], n = d ? d.n : 0, last = d ? d.last : 0, now = Date.now();
  const s = { due: false, finished: false, skipped: false, backAt: 0, doneCount: n };
  if (d && d.skip) { s.skipped = true; s.finished = true; return s; }
  switch (t.mode) {
    case "after":
      if (t.max > 0 && n >= t.max) s.finished = true;
      else if (n > 0 && now - last < t.every * 60000) s.backAt = last + t.every * 60000;
      else s.due = true;
      break;
    case "count":
      if (n >= Math.max(1, t.count || 1)) s.finished = true; else s.due = true;
      break;
    case "times": {
      const slots = slotTimes(db, t);
      if (!slots.length) { if (n > 0) s.finished = true; else s.due = true; break; }
      if (n >= slots.length) { s.finished = true; break; }
      const passed = slots.filter((x) => x <= now).length;
      if (n < passed) s.due = true; else s.backAt = slots[n];
      break;
    }
    default:
      if (n > 0) s.finished = true; else s.due = true;
  }
  return s;
}

export const complete = (t, s) => s.doneCount >= target(t);
export const later = (db) => (db.local.later && db.local.later[today(db)]) || [];
export const picked = (db) => (db.local.picked && db.local.picked[today(db)]) || "";
export const showOptional = (db) => db.settings.show_optional !== false;

/** Tasks due right now, in order. The first one is the Next task. */
export function queue(db) {
  const a = active(db), done = doneToday(db), lat = later(db), pin = picked(db), showOpt = showOptional(db);
  const ordered = a.filter((t) => !lat.includes(t.id));
  for (const id of lat) { const t = a.find((x) => x.id === id); if (t) ordered.push(t); }
  const q = [];
  for (const t of ordered) {
    const s = status(db, t, done);
    if (t.id === pin && !s.finished) q.unshift(t);
    else if (s.due && (showOpt || !t.optional || t.starred)) q.push(t);
  }
  return q;
}

/** Stars 80%, other required 20%; optional tasks never count. */
export function weighted(starDone, star, otherDone, other) {
  if (star === 0 && other === 0) return 0;
  if (star === 0) return Math.round((otherDone * 100) / other);
  if (other === 0) return Math.round((starDone * 100) / star);
  return Math.round((80 * starDone) / star + (20 * otherDone) / other);
}

export function progress(db) {
  const done = doneToday(db);
  let req = 0, reqDone = 0, optDone = 0, opt = 0, star = 0, starDone = 0;
  for (const t of active(db)) {
    const ok = complete(t, status(db, t, done));
    if (t.starred) { star++; req++; if (ok) { starDone++; reqDone++; } }
    else if (t.optional) { opt++; if (ok) optDone++; }
    else { req++; if (ok) reqDone++; }
  }
  return { req, reqDone, optDone, opt, star, starDone, score: weighted(starDone, star, reqDone - starDone, req - star) };
}

// ---------- changes (background.js only) ----------

/** Saves today's list for History, the same way the phone does. Returns true if it changed. */
export function recordDay(db) {
  const a = active(db), showOpt = showOptional(db);
  const targets = {}, optional = [], starred = [];
  for (const t of a) {
    if (t.starred) starred.push(t.id);
    else if (t.optional) optional.push(t.id);
    if (showOpt || !t.optional || t.starred) targets[t.id] = target(t);
  }
  const rec = { active: a.length, targets: JSON.stringify(targets), optional: JSON.stringify(optional), starred: JSON.stringify(starred) };
  const day = today(db), old = db.days[day];
  if (old && old.active === rec.active && old.targets === rec.targets && old.optional === rec.optional && old.starred === rec.starred) return false;
  db.days[day] = { ...rec, _dirty: true };
  return true;
}

function setLater(db, list) { db.local.later = { [today(db)]: list }; }

export function act(db, id, action, note) {
  const t = active(db).find((x) => x.id === id);
  if (!t) return;
  const now = Date.now();
  const e = {
    id: crypto.randomUUID(), date: today(db), ts: now, task_id: t.id, task: t.title, action,
    note: note && note.trim() ? note.trim() : null, optional: !!t.optional, deleted: false, device: "chrome",
    updated_ms: now, _dirty: true,
  };
  db.events[e.id] = e;
  const l = later(db).filter((x) => x !== t.id);
  if (action === "not_now") l.push(t.id);
  setLater(db, l);
  if (picked(db) === t.id) db.local.picked = {};
  recordDay(db);
}

function softDelete(db, e) { e.deleted = true; e.updated_ms = Date.now(); e._dirty = true; }

const todaysEvents = (db) => Object.values(db.events).filter((e) => !e.deleted && e.date === today(db)).sort((a, b) => a.ts - b.ts);

export function untick(db, id) {
  const ev = todaysEvents(db).filter((e) => e.task_id === id && e.action === "done");
  if (ev.length) softDelete(db, ev[ev.length - 1]);
}

export function unskip(db, id) {
  for (const e of todaysEvents(db)) if (e.task_id === id && e.action === "skip") softDelete(db, e);
}

export function undo(db) {
  const ev = todaysEvents(db);
  if (!ev.length) return;
  const e = ev[ev.length - 1];
  softDelete(db, e);
  setLater(db, later(db).filter((x) => x !== e.task_id));
}

export function noteFor(db, id) {
  const ev = todaysEvents(db).filter((e) => e.task_id === id && e.action === "done");
  return ev.length ? ev[ev.length - 1].note || "" : "";
}

export function setNote(db, id, note) {
  const ev = todaysEvents(db).filter((e) => e.task_id === id && e.action === "done");
  if (!ev.length) return;
  const e = ev[ev.length - 1];
  e.note = note.trim(); e.updated_ms = Date.now(); e._dirty = true;
}

export function setNext(db, id) {
  db.local.picked = { [today(db)]: id };
  setLater(db, later(db).filter((x) => x !== id));
}

// ---------- Supabase ----------

async function http(method, path, token, body, prefer) {
  const headers = { apikey: SB_KEY, Authorization: `Bearer ${token || SB_KEY}`, "Content-Type": "application/json" };
  if (prefer) headers.Prefer = prefer;
  const r = await fetch(SB_URL + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

function saveSession(db, r) {
  db.auth = { access: r.access_token, refresh: r.refresh_token, exp: Date.now() + (r.expires_in || 3600) * 1000, uid: r.user.id, email: r.user.email };
}

export async function signIn(db, email, password) {
  const r = await http("POST", "/auth/v1/token?grant_type=password", null, { email: email.trim(), password });
  saveSession(db, r);
  // The cloud list wins on sign-in (signing out clears this computer, so nothing of another account is left).
  db.stateMs = 0;
  db.cur = {};
}

async function token(db) {
  if (db.auth.exp - 120000 > Date.now()) return db.auth.access;
  const r = await http("POST", "/auth/v1/token?grant_type=refresh_token", null, { refresh_token: db.auth.refresh });
  saveSession(db, r);
  return db.auth.access;
}

const strip = (o) => { const c = { ...o }; delete c._dirty; return c; };

/** Pull everything new, then push this device's changes. */
export async function sync(db) {
  if (!db.auth) return;
  const tok = await token(db);
  const uid = db.auth.uid;

  // Every pull asks for this account's own rows only (a coach can also read the accounts shared with them).
  const st = await http("GET", `/rest/v1/task_state?select=tasks_json,settings,updated_ms&user_id=eq.${uid}`, tok);
  if ((!st || !st.length) && !db.tasks.length) {
    // A brand-new account: start with the same starter list as the phone.
    db.tasks = starters();
    db.settings = { reset_min: 0, show_optional: true, list_version: 6, review_day: 6, review_min: 1080, coach_on: true };
    db.local.pushState = true;
  }
  if (st && st.length && st[0].updated_ms > db.stateMs && !db.local.pushState) {
    db.tasks = JSON.parse(st[0].tasks_json);
    db.settings = st[0].settings || {};
    db.stateMs = st[0].updated_ms;
    if (db.settings.changed_source === "claude") db.local.banner = { ms: db.stateMs, text: db.settings.change_summary || "" };
  }

  for (;;) {
    const cur = db.cur.events || "1970-01-01T00:00:00Z";
    const rows = await http("GET", `/rest/v1/events?select=*&user_id=eq.${uid}&server_at=gt.${encodeURIComponent(cur)}&order=server_at.asc&limit=1000`, tok);
    for (const r of rows) {
      const l = db.events[r.id];
      if (l && l._dirty && l.updated_ms >= r.updated_ms) continue;
      const { user_id, server_at, ...e } = r;
      db.events[r.id] = e;
    }
    if (rows.length) db.cur.events = rows[rows.length - 1].server_at;
    if (rows.length < 1000) break;
  }

  for (;;) {
    const cur = db.cur.days || "1970-01-01T00:00:00Z";
    const rows = await http("GET", `/rest/v1/days?select=*&user_id=eq.${uid}&server_at=gt.${encodeURIComponent(cur)}&order=server_at.asc&limit=1000`, tok);
    for (const r of rows) {
      if (db.days[r.date] && db.days[r.date]._dirty) continue;
      db.days[r.date] = { active: r.active, targets: r.targets, optional: r.optional, starred: r.starred };
    }
    if (rows.length) db.cur.days = rows[rows.length - 1].server_at;
    if (rows.length < 1000) break;
  }

  recordDay(db);

  if (db.local.pushState) {
    const now = Date.now();
    const settings = { ...db.settings, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, changed_source: "chrome", change_summary: db.local.pushSummary || "Edited on the web" };
    await http("POST", "/rest/v1/task_state?on_conflict=user_id", tok,
      [{ user_id: uid, tasks_json: JSON.stringify(db.tasks), settings, updated_ms: now }], "resolution=merge-duplicates,return=minimal");
    db.settings = settings;
    db.stateMs = now;
    delete db.local.pushState;
    delete db.local.pushSummary;
  }

  const dirty = Object.values(db.events).filter((e) => e._dirty);
  for (let i = 0; i < dirty.length; i += 500) {
    const batch = dirty.slice(i, i + 500);
    await http("POST", "/rest/v1/events?on_conflict=id", tok, batch.map((e) => ({ ...strip(e), user_id: uid })), "resolution=merge-duplicates,return=minimal");
    for (const e of batch) delete db.events[e.id]._dirty;
  }
  const dd = Object.entries(db.days).filter(([, d]) => d._dirty);
  if (dd.length) {
    const now = Date.now();
    await http("POST", "/rest/v1/days?on_conflict=user_id,date", tok,
      dd.map(([date, d]) => ({ user_id: uid, date, active: d.active, targets: d.targets, optional: d.optional, starred: d.starred, updated_ms: now })),
      "resolution=merge-duplicates,return=minimal");
    for (const [date] of dd) delete db.days[date]._dirty;
  }
  db.lastSync = Date.now();
  db.lastError = "";
}

// ---------- undo the last change to the list ----------

/** The two newest saved versions of the list: [the current one, the one Undo goes back to]. */
export async function lastVersions(db) {
  const tok = await token(db);
  return http("GET", `/rest/v1/task_list_versions?select=id,source,summary,created_at,tasks_json,settings&user_id=eq.${db.auth.uid}&order=id.desc&limit=2`, tok);
}

/** Puts back the version before the newest one, if the newest is still topId. The undo is saved too, so it can be undone. */
export async function undoListChange(db, topId) {
  const v = await lastVersions(db);
  if (!v || v.length < 2) throw new Error("There's no earlier version of your list to go back to.");
  if (v[0].id !== topId) throw new Error("Your list changed again just now. Try Undo again.");
  const now = Date.now();
  const settings = { ...(v[1].settings || {}), changed_source: "chrome", change_summary: `Undo${v[0].summary ? ": " + v[0].summary : ""}` };
  const tok = await token(db);
  await http("POST", "/rest/v1/task_state?on_conflict=user_id", tok,
    [{ user_id: db.auth.uid, tasks_json: v[1].tasks_json, settings, updated_ms: now }], "resolution=merge-duplicates,return=minimal");
  db.tasks = JSON.parse(v[1].tasks_json);
  db.settings = settings;
  db.stateMs = now;
  delete db.local.banner;
  recordDay(db);
}

export const openable = (t) => !!t.link && /^https?:\/\//.test(t.link);

// ---------- history and export ----------

function dayRecs(db, from, to) {
  const out = {};
  for (const [date, r] of Object.entries(db.days)) {
    if (date < from || date > to) continue;
    out[date] = {
      active: r.active || 0,
      targets: r.targets ? JSON.parse(r.targets) : null,
      optional: new Set(r.optional ? JSON.parse(r.optional) : []),
      starred: r.starred ? new Set(JSON.parse(r.starred)) : null,
    };
  }
  return out;
}

/** date -> {required, reqDone, optDone, score, star, starDone} */
export function daySummaries(db, from, to) {
  const recs = dayRecs(db, from, to), counts = {};
  for (const e of Object.values(db.events)) {
    if (e.deleted || e.action !== "done" || e.date < from || e.date > to) continue;
    ((counts[e.date] ||= {})[e.task_id] = (counts[e.date][e.task_id] || 0) + 1);
  }
  const out = {};
  for (const d of new Set([...Object.keys(recs), ...Object.keys(counts)])) {
    const r = recs[d], dc = counts[d] || {};
    let required = r ? r.active - r.optional.size : 0;
    const star = r && r.starred ? r.starred.size : 0;
    let reqDone = 0, optDone = 0, starDone = 0;
    for (const [id, n] of Object.entries(dc)) {
      const need = r && r.targets && r.targets[id] != null ? r.targets[id] : 1;
      if (n < need) continue;
      if (r && r.optional.has(id)) optDone++;
      else { reqDone++; if (r && r.starred && r.starred.has(id)) starDone++; }
    }
    if (!r) required = reqDone;
    out[d] = { required, reqDone, optDone, score: weighted(starDone, star, reqDone - starDone, required - star), star, starDone };
  }
  return out;
}

function sleepNights(db, from, to) {
  const wake = new Set(db.tasks.filter((t) => t.role === "wake").map((t) => t.id));
  const bed = new Set(db.tasks.filter((t) => t.role === "sleep").map((t) => t.id));
  const out = {};
  if (!wake.size || !bed.size) return out;
  const start = (() => { const d = parseDay(from); d.setDate(d.getDate() - 1); return dayOf(d); })();
  const ev = Object.values(db.events)
    .filter((e) => !e.deleted && e.action === "done" && e.date >= start && e.date <= to && (wake.has(e.task_id) || bed.has(e.task_id)))
    .sort((a, b) => a.ts - b.ts);
  let lastBed = 0;
  for (const e of ev) {
    if (bed.has(e.task_id)) { lastBed = e.ts; continue; }
    if (lastBed && e.ts > lastBed && e.ts - lastBed < 16 * 3600000) {
      const d = dayOfTs(db, e.ts);
      if (d >= from && !out[d]) out[d] = { bed: lastBed, wake: e.ts, hours: (e.ts - lastBed) / 3600000 };
    }
    lastBed = 0;
  }
  return out;
}

export function firstDay(db) {
  let f = today(db);
  for (const e of Object.values(db.events)) if (e.date < f) f = e.date;
  for (const d of Object.keys(db.days)) if (d < f) f = d;
  return f;
}

const csvCell = (s) => {
  s = s == null ? "" : String(s);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Same layout as the phone: one row per task per day. */
export function exportCsv(db, from, to) {
  const recs = dayRecs(db, from, to), days = daySummaries(db, from, to), nights = sleepNights(db, from, to);
  const titles = {};
  for (const t of db.tasks) titles[t.id] = t.title;
  const byDay = {};
  const ev = Object.values(db.events).filter((e) => !e.deleted && e.date >= from && e.date <= to).sort((a, b) => a.ts - b.ts);
  for (const e of ev) {
    if (!titles[e.task_id]) titles[e.task_id] = e.task;
    const o = ((byDay[e.date] ||= {})[e.task_id] ||= { done: 0, notNow: 0, skipped: false, times: [], note: "" });
    if (e.action === "done") {
      o.done++;
      const d = new Date(e.ts);
      o.times.push(`${pad(d.getHours())}:${pad(d.getMinutes())}`);
      if (e.note && e.note.trim()) o.note = e.note.trim();
    } else if (e.action === "not_now") o.notNow++;
    else if (e.action === "skip") o.skipped = true;
  }
  const all = [...new Set([...Object.keys(recs), ...Object.keys(byDay)])].sort();
  const tday = today(db);
  const W = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  let out = "﻿date,weekday,task,starred,optional,outcome,done,target,times_done,not_now,note,"
    + "day_score_pct,day_required_done,day_required_total,day_starred_done,day_starred_total,day_optional_done,sleep_hours\n";
  for (const d of all) {
    const r = recs[d], evd = byDay[d] || {};
    const ids = r && r.targets ? Object.keys(r.targets) : [];
    for (const id of Object.keys(evd)) if (!ids.includes(id)) ids.push(id);
    const a = days[d] || { required: 0, reqDone: 0, optDone: 0, score: 0, star: 0, starDone: 0 };
    const n = nights[d];
    const tail = `,${a.score},${a.reqDone},${a.required},${a.starDone},${a.star},${a.optDone},${n ? n.hours.toFixed(1) : ""}\n`;
    const wd = W[parseDay(d).getDay()];
    if (!ids.length) { out += `${d},${wd},,,,no_activity,,,,,${tail}`; continue; }
    for (const id of ids) {
      const o = evd[id] || { done: 0, notNow: 0, skipped: false, times: [], note: "" };
      const tgt = r && r.targets && r.targets[id] != null ? r.targets[id] : 1;
      const starred = !!(r && r.starred && r.starred.has(id));
      const optional = !!(r && r.optional.has(id));
      let outcome;
      if (o.done >= tgt) outcome = "done";
      else if (o.skipped) outcome = "skipped";
      else if (d === tday) outcome = o.done > 0 ? "partial_so_far" : "open";
      else outcome = o.done > 0 ? "partial" : "missed";
      out += [d, wd, csvCell(titles[id] || id), starred ? "yes" : "", optional ? "yes" : "", outcome, o.done, tgt,
        csvCell(o.times.join("; ")), o.notNow, csvCell(o.note)].join(",") + tail;
    }
  }
  return out;
}

// ---------- accounts (web) ----------

const SITE = "https://getnexttask.com";

export async function signUp(email, password) {
  const r = await http("POST", `/auth/v1/signup?redirect_to=${encodeURIComponent(SITE + "/confirmed.html")}`, null, { email: email.trim(), password });
  return r; // has access_token only if email confirmation is off
}

export async function recover(email) {
  await http("POST", `/auth/v1/recover?redirect_to=${encodeURIComponent(SITE + "/reset.html")}`, null, { email: email.trim() });
}

export async function callFunction(db, name, body) {
  const tok = await token(db);
  const r = await fetch(`${SB_URL}/functions/v1/${name}`, {
    method: "POST",
    headers: { apikey: SB_KEY, Authorization: `Bearer ${tok}`, "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

// ---------- editing the list (saved to the cloud on the next sync) ----------

export const ROLE_WAKE = "wake", ROLE_SLEEP = "sleep";

function slug(title, taken) {
  const base = title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "task";
  let id = base, n = 2;
  while (taken.has(id)) id = `${base}-${n++}`;
  return id;
}

export function newTask(db, title) {
  return {
    id: slug(title, new Set(db.tasks.map((t) => t.id))), title, note: "", mode: "once", every: 0, max: 0, count: 1, times: [],
    days: 127, until: null, optional: false, askNote: false, role: "", starred: false, small: "",
  };
}

export function saveList(db, tasks, summary) {
  db.tasks = tasks.map((t) => {
    const c = { ...t };
    if (c.starred) c.optional = false; // a focus habit is never optional
    if (!c.small) delete c.small;
    if (!c.link) delete c.link;
    return c;
  });
  db.local.pushState = true;
  db.local.pushSummary = summary || "Edited on the web";
  recordDay(db);
}

export function saveSettings(db, patch) {
  db.settings = { ...db.settings, ...patch };
  db.local.pushState = true;
  db.local.pushSummary = "Settings changed on the web";
  recordDay(db);
}

function starters() {
  const T = (title, extra) => ({ id: title.toLowerCase().replace(/[^a-z0-9]+/g, "-"), title, note: "", mode: "once", every: 0, max: 0, count: 1,
    times: [], days: 127, until: null, optional: false, askNote: false, role: "", starred: false, ...extra });
  return [
    T("Wake up", { note: "Tap as soon as you're up. Starts the sleep log.", role: "wake" }),
    T("Drink a glass of water"),
    T("Exercise", { starred: true, small: "10 push-ups" }),
    T("Most important task of the day", { starred: true, small: "10 minutes on it" }),
    T("Walk outside", { small: "5 minute walk" }),
    T("Read 10 pages", { small: "Read 2 pages" }),
    T("Plan tomorrow", { small: "Pick tomorrow's one thing" }),
    T("Going to sleep", { note: "Tap as you get into bed.", role: "sleep" }),
  ];
}

// ---------- rough day (this browser only, off when the day resets) ----------

// Rough day and "review done" live in the list's settings, so the phone and the web agree.
const roughDays = (db) => (db.settings.rough_days || "").split(",").filter(Boolean);
export const rough = (db) => db.settings.rough_day === today(db);
export function setRough(db, on) {
  const days = new Set(roughDays(db));
  if (on) days.add(today(db)); else days.delete(today(db));
  saveSettings(db, { rough_day: on ? today(db) : "", rough_days: [...days].sort().slice(-60).join(",") });
  db.local.pushSummary = on ? "Rough day on" : "Rough day off";
}
const fullToday = (db) => (db.local.full && db.local.full[today(db)]) || [];
export function setFull(db, id) { db.local.full = { [today(db)]: [...new Set([...fullToday(db), id])] }; }
export const showSmall = (db, t) => !!(t && t.small && rough(db) && !fullToday(db).includes(t.id));
export const anySmall = (db) => db.tasks.some((t) => t.small);

/** Ideas for a small version, from the task's name ("Read 10 pages" → "Read 2 pages"). */
export function smallIdeas(title) {
  const t = (title || "").trim(), out = [];
  if (!t) return out;
  const nums = t.match(/\d+/g) || [];
  const m = t.match(/(?<![\d.–×x-])(\d+)(?=\s+[A-Za-z])/);
  if (nums.length === 1 && m) {
    const n = Number(m[1]);
    if (n >= 3) {
      const s = Math.max(1, Math.round(n * 0.2));
      let unit = t.slice(m.index + m[1].length).trim();
      if (s === 1) unit = unit.replace(/^(\w+?)s\b/, "$1");
      out.push((t.slice(0, m.index) + s + (unit ? " " + unit : "")).trim());
    }
  }
  out.push("2 minutes of " + t[0].toLowerCase() + t.slice(1));
  out.push("Just start, then stop if you want");
  return out;
}
const scaled = (title) => { const i = smallIdeas(title); return i.length === 3 ? i[0] : null; };

// ---------- weekly review (same rules as the phone's Coach.java) ----------

export const DAY_FULL = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const reviewDay = (db) => db.settings.review_day ?? 6;
export const reviewMin = (db) => db.settings.review_min ?? 1080;
export const coachOn = (db) => db.settings.coach_on !== false;

/** The latest review date whose time has come. */
export function reviewDate(db) {
  const d = logicalNow(db);
  let back = (weekdayIndex(d) - reviewDay(db) + 7) % 7;
  if (back === 0) {
    const now = new Date();
    let min = now.getHours() * 60 + now.getMinutes();
    if (min < resetMin(db)) min += 1440;
    if (min < reviewMin(db)) back = 7;
  }
  d.setDate(d.getDate() - back);
  return dayOf(d);
}

export function daysLate(db) {
  return Math.max(0, Math.round((parseDay(today(db)) - parseDay(reviewDate(db))) / 86400000));
}
export const late = (db) => daysLate(db) > 0;
export const windowDays = (db) => Math.min(14, 7 + daysLate(db));

function activeDays(db, from, to) {
  const s = new Set();
  for (const e of Object.values(db.events)) if (!e.deleted && e.date >= from && e.date <= to) s.add(e.date);
  return s.size;
}

export function reviewOpen(db) {
  if (!coachOn(db) || !db.auth) return false;
  const r = reviewDate(db);
  if (r === db.settings.review_done) return false;
  if (db.local.reviewForced === r) return true;
  return activeDays(db, daysAgo(db, windowDays(db)), daysAgo(db, 1)) >= 3;
}

export function reviewNow(db) {
  if (db.settings.review_done === reviewDate(db)) saveSettings(db, { review_done: "" });
  db.local.reviewForced = reviewDate(db);
  delete db.local.plan;
}

function clock(min) {
  const h = Math.floor(min / 60) % 24, m = min % 60, ap = h < 12 ? "am" : "pm", h12 = h % 12 || 12;
  return m ? `${h12}:${pad(m)}${ap}` : `${h12}${ap}`;
}

function stats(db, from, to) {
  const out = {};
  db.tasks.forEach((t, i) => (out[t.id] = { t, position: i, onList: 0, done: 0, skipped: 0, notNow: 0, mins: [], doneDays: new Set(), missedDays: new Set() }));
  const recs = dayRecs(db, from, to), counts = {}, skipped = {}, last = {};
  for (const e of Object.values(db.events)) {
    if (e.deleted || e.date < from || e.date > to || !out[e.task_id]) continue;
    if (e.action === "done") { ((counts[e.date] ||= {})[e.task_id] = (counts[e.date][e.task_id] || 0) + 1); const k = e.date + "|" + e.task_id; last[k] = Math.max(last[k] || 0, e.ts); }
    else if (e.action === "skip") (skipped[e.date] ||= new Set()).add(e.task_id);
    else if (e.action === "not_now") out[e.task_id].notNow++;
  }
  for (const [date, r] of Object.entries(recs)) {
    if (!r.targets) continue;
    const wd = weekdayIndex(parseDay(date)), dc = counts[date] || {};
    for (const s of Object.values(out)) {
      if (r.targets[s.t.id] == null) continue;
      s.onList++;
      if ((dc[s.t.id] || 0) >= r.targets[s.t.id]) {
        s.done++; s.doneDays.add(wd);
        const ts = last[date + "|" + s.t.id];
        if (ts) { const d = new Date(ts); let m = d.getHours() * 60 + d.getMinutes(); if (m < resetMin(db)) m += 1440; s.mins.push(m); }
      } else { s.missedDays.add(wd); if (skipped[date] && skipped[date].has(s.t.id)) s.skipped++; }
    }
  }
  for (const s of Object.values(out)) {
    s.rate = s.onList ? s.done / s.onList : 1;
    const m = [...s.mins].sort((a, b) => a - b);
    s.usual = m.length ? m[Math.floor(m.length / 2)] : -1;
  }
  return out;
}

function period(from, to) {
  const f = (s) => parseDay(s).toLocaleDateString([], { day: "numeric", month: "long" });
  return `${f(from)} to ${f(to)}`;
}

/** The plan from the rules: up to 3 changes, plus what went well. */
export function rulesPlan(db) {
  const n = windowDays(db), from = daysAgo(db, n), to = daysAgo(db, 1);
  const p = { date: reviewDate(db), source: "rules", days: n, period: period(from, to), done: 0, total: 0, scores: [], highlights: [], changes: [], summary: "" };
  const sums = daySummaries(db, from, to);
  for (let i = n; i >= 1; i--) { const a = sums[daysAgo(db, i)]; p.scores.push(a ? a.score : 0); if (a) { p.done += a.reqDone; p.total += a.required; } }
  const st = stats(db, from, to);
  const rows = Object.values(st).filter((s) => s.onList >= 3).sort((a, b) => (a.t.starred !== b.t.starred ? (a.t.starred ? -1 : 1) : a.rate - b.rate));
  const wake = db.tasks.findIndex((t) => t.role === ROLE_WAKE);
  for (const s of rows) {
    if (p.changes.length >= 3) break;
    if (s.t.role || (s.t.mode || "once") !== "once") continue;
    let x = null;
    if (!s.t.starred && !s.t.optional && s.rate < 0.2 && s.onList >= 7)
      x = { kind: "optional", title: `Make ${s.t.title} optional for now`, why: `Done ${s.done} of ${s.onList} days. Optional takes the pressure off without deleting it.` };
    else if (!s.t.optional && s.rate < 0.6 && !s.t.small && scaled(s.t.title))
      x = { kind: "small", small: scaled(s.t.title), title: `${scaled(s.t.title)} on rough days`, why: `Done ${s.done} of ${s.onList} days. A small version keeps it going on hard days.` };
    else if (s.rate < 0.75 && s.usual >= 0 && s.usual < 720 && s.position > wake + 2)
      x = { kind: "move_earlier", title: `Move ${s.t.title} earlier in your day`, why: `When you did it, it was usually by ${clock(s.usual)}. It slips when it comes later.` };
    if (x) p.changes.push({ task_id: s.t.id, keep: true, small: "", ...x });
  }
  const best = rows.filter((s) => s.rate >= 0.8 && !s.t.role).sort((a, b) => (a.t.starred !== b.t.starred ? (a.t.starred ? -1 : 1) : b.rate - a.rate));
  for (const s of best.slice(0, 2)) p.highlights.push(`${s.t.starred ? "★ " : ""}${s.t.title}: ${s.done} of ${s.onList} days${s.usual >= 0 && s.usual < 1260 ? `, usually by ${clock(s.usual)}` : ""}.`);
  const rough = roughDays(db).filter((d) => d >= from && d <= to).length;
  if (rough) p.highlights.push(`You used rough day ${rough} ${rough === 1 ? "time" : "times"}. Your streaks stayed safe.`);
  p.summary = p.total ? `${p.done} of ${p.total} required tasks done over the last ${n} days.` : `Here's how the last ${n} days went.`;
  return p;
}

export function plan(db) {
  if (db.local.plan && db.local.plan.date === reviewDate(db)) return db.local.plan;
  db.local.plan = rulesPlan(db);
  return db.local.plan;
}

/** What the coach (the "coach" Edge Function, Claude) gets: numbers and task names, never notes. */
function coachRequest(db, base) {
  const n = base.days, from = daysAgo(db, n), to = daysAgo(db, 1), st = stats(db, from, to);
  const D = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const tasks = Object.values(st).filter((s) => s.onList).sort((a, b) => a.position - b.position).map((s) => ({
    id: s.t.id, title: s.t.title, starred: !!s.t.starred, optional: !!s.t.optional, small: s.t.small || "", position: s.position + 1,
    on_list: s.onList, done: s.done, skipped: s.skipped, not_now: s.notNow, ...(s.usual >= 0 ? { usual_time: clock(s.usual) } : {}),
    done_days: [...s.doneDays].sort().map((i) => D[i]), missed_days: [...s.missedDays].sort().map((i) => D[i]),
    ...(s.t.role ? { early_late: "sleep tracking tick: don't change it" } : {}),
  }));
  const rough = roughDays(db).filter((d) => d >= from && d <= to).length;
  return { kind: late(db) ? "catchup" : "weekly", period: base.period, days_in_period: n, tasks, days: base.scores, rough_days: rough,
    last_plan: (db.local.lastKept || []), rule_plan: base.changes.map(({ keep, ...c }) => c) };
}

export const shouldAsk = (db, p) => coachOn(db) && !!db.auth && p.source !== "ai" && Date.now() - (db.local.askedAt || 0) > 3600000;

/** Asks the coach; returns the new plan, or the rules plan if anything fails. */
export async function askCoach(db) {
  const base = plan(db);
  db.local.askedAt = Date.now();
  try {
    const r = await callFunction(db, "coach", coachRequest(db, base));
    const byId = Object.fromEntries(db.tasks.map((t) => [t.id, t]));
    const seen = new Set(), changes = [];
    for (const c of r.changes || []) {
      const t = byId[c.task_id];
      if (!t || t.role || seen.has(t.id) || !c.title || !["small", "move_earlier", "optional"].includes(c.kind)) continue;
      if (c.kind === "optional" && t.starred) continue;
      if (c.kind === "small" && !c.small) continue;
      seen.add(t.id);
      changes.push({ task_id: t.id, kind: c.kind, title: c.title, why: c.why || "", small: c.small || "", keep: true });
      if (changes.length >= 3) break;
    }
    const p = { ...base, source: "ai", changes, summary: r.summary || base.summary, highlights: (r.highlights && r.highlights.length) ? r.highlights.slice(0, 3) : base.highlights };
    db.local.plan = p;
    return p;
  } catch (e) {
    console.warn("coach", e);
    return base;
  }
}

export function keepPlan(db, p) {
  const list = db.tasks.map((t) => ({ ...t })), kept = [];
  for (const x of p.changes) {
    if (!x.keep) continue;
    const idx = list.findIndex((t) => t.id === x.task_id);
    if (idx < 0) continue;
    const t = list[idx];
    if (x.kind === "small") t.small = x.small;
    else if (x.kind === "optional") { t.optional = true; t.starred = false; }
    else if (x.kind === "move_earlier") {
      const target = list.findIndex((z) => z.role === ROLE_WAKE) + 1;
      if (idx > target) { list.splice(idx, 1); list.splice(target, 0, t); }
    }
    kept.push(x.title);
  }
  if (kept.length) saveList(db, list, "Weekly review: " + kept.join("; "));
  db.local.lastKept = kept;
  saveSettings(db, { review_done: reviewDate(db) });
  db.local.pushSummary = kept.length ? "Weekly review: " + kept.join("; ") : "Weekly review done";
  delete db.local.reviewForced;
  delete db.local.plan;
  return kept.length;
}

export function skipReview(db) {
  saveSettings(db, { review_done: reviewDate(db) });
  db.local.pushSummary = "Weekly review done";
  delete db.local.reviewForced;
  delete db.local.plan;
}

// ---------- plan: 7 free days from sign-up (the beta's start at launch), then a paid plan ----------

export const LAUNCH = Date.parse("2027-01-01T00:00:00+11:00");
const LIVE = ["trialing", "active", "past_due"];

/** Asks the server what this account may use: {access, trial_ends, status, plan, source, period_end, cancelling}. */
export async function loadPlan(db) {
  try {
    const tok = await token(db);
    const a = await http("POST", "/rest/v1/rpc/my_access", tok, {});
    if (a && typeof a.access === "boolean") {
      db.local.access = { ...a, checked: Date.now() };
      db.local.plan_status = a.status ? { status: a.status, plan: a.plan, source: a.source, current_period_end: a.period_end, cancel_at_period_end: a.cancelling } : null;
    }
  } catch { /* offline, or payments not set up yet: keep what we had (and never lock on a guess) */ }
  return db.local.plan_status;
}

/** A plan that's running now: paid, in a paid trial, a gift, or 3 days' grace after a failed payment. */
export function livePlan(db) {
  const a = db.local.access;
  if (!a || !LIVE.includes(a.status)) return false;
  return !a.period_end || Date.parse(a.period_end) + 3 * 864e5 > Date.now();
}

/** Days left in the free week (null when it doesn't apply). */
export function trialLeft(db) {
  const a = db.local.access;
  if (!a || !a.trial_ends || livePlan(db)) return null;
  return Math.ceil((Date.parse(a.trial_ends) - Date.now()) / 864e5);
}

/** True once the free week is over with no plan. Unknown (never checked) is never locked. */
export function locked(db) {
  const a = db.local.access;
  if (!a) return false;
  if (livePlan(db)) return false;
  if (a.trial_ends && Date.parse(a.trial_ends) > Date.now()) return false;
  return true;
}

export async function billing(db, body) {
  return callFunction(db, "billing", body);
}
