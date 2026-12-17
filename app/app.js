// Next Task web app: the same account, list, sync and weekly coach as the phone.
import * as C from "./core.js";

const root = document.getElementById("root");
const sheet = document.getElementById("sheet");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const LOGO = `<svg viewBox="0 0 108 108" aria-hidden="true"><rect width="108" height="108" rx="28" fill="#E4002B"/><path d="M30,55 L46,71 L78,37" fill="none" stroke="#fff" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

let db = C.load();
const PLAN_NAMES = { monthly: "the monthly plan", yearly: "the yearly plan", founding: "the founding member offer" };
const wantedPlan = () => { try { return localStorage.getItem("nexttask.wantPlan") || ""; } catch { return ""; } };
{ // pricing buttons on getnexttask.com link to /app/?plan=…; remember it through sign-in
  const p = new URLSearchParams(location.search).get("plan");
  if (PLAN_NAMES[p]) { try { localStorage.setItem("nexttask.wantPlan", p); } catch { /* private mode */ } history.replaceState(null, "", location.pathname); }
}
let tab = "today", authMode = "signin", authMsg = "", authErr = "", busy = false, waitingCoach = false, skipCoachWait = false;
let snackTimer = 0, syncTimer = 0, syncing = false;

// ---------- saving and syncing ----------

function commit() { C.save(db); render(); scheduleSync(800); }

function scheduleSync(ms) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, ms);
}

async function syncNow() {
  if (!db.auth || syncing) return;
  syncing = true;
  try {
    await C.sync(db);
  } catch (e) {
    db.lastError = String(e.message || e);
    if (/HTTP 40[01]/.test(db.lastError) && /refresh|invalid/i.test(db.lastError)) { C.wipe(); db = C.load(); authErr = "Please sign in again."; }
  }
  syncing = false;
  if (db.auth && (!db.local.access || Date.now() - (db.local.access.checked || 0) > 10 * 60 * 1000)) await C.loadPlan(db);
  C.save(db);
  render();
}

function snack(msg, undo) {
  const s = document.getElementById("snack");
  document.getElementById("snackText").textContent = msg;
  const b = document.getElementById("snackUndo");
  b.style.display = undo ? "" : "none";
  b.onclick = () => { s.style.display = "none"; C.undo(db); commit(); };
  s.style.display = "flex";
  clearTimeout(snackTimer);
  snackTimer = setTimeout(() => (s.style.display = "none"), 5000);
}

// ---------- shared bits ----------

const dateLine = () => C.logicalNow(db).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });

function syncLine() {
  if (!db.auth) return "";
  const t = db.lastSync ? new Date(db.lastSync).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "not yet";
  return `${syncing ? "Syncing…" : `Synced ${t}`}${db.lastError ? `<br><span class="err">Sync problem. <button class="link small" id="retry">Try again</button></span>` : ""}`;
}

function head() {
  return `<div class="head">${LOGO}<div><div class="name">Next Task</div><div class="date">${esc(dateLine())}</div></div><div class="sync">${syncLine()}</div></div>`;
}

function closeMenu() { document.querySelectorAll(".menu").forEach((m) => m.remove()); }
document.addEventListener("click", closeMenu);

function act(id, action) {
  const t = C.active(db).find((x) => x.id === id);
  if (!t) return;
  let note = null;
  if (action === "done" && t.askNote) {
    note = prompt(`${t.title}\nWhat was it? (optional)`, "");
    if (note === null) return;
  }
  C.act(db, id, action, note);
  commit();
  snack((action === "done" ? "Done: " : action === "skip" ? "Skipped for today: " : "Moved to later: ") + t.title, true);
}

// ---------- signed out ----------

function renderAuth() {
  let body = "";
  const want = PLAN_NAMES[wantedPlan()];
  const wantNote = want ? `<div class="card" style="border:2px solid var(--ink)"><b>Next: ${want}.</b> <span class="muted">${authMode === "signup" ? "Create your account" : "Sign in"} and we'll take you straight there.</span></div>` : "";
  if (authMode === "signin") {
    body = `<h1 class="display">Sign in</h1><p class="muted">Use the same email and password as the Next Task app on your phone.</p>
      <div class="card"><label class="f" for="email">Email</label><input id="email" type="email" autocomplete="username">
      <label class="f" for="pw">Password</label><input id="pw" type="password" autocomplete="current-password">
      <button class="btn-done" id="go">${busy ? "Signing in…" : "Sign in"}</button>
      <div class="row2"><button id="toSignup">Create an account</button><button id="toForgot">Forgot password</button></div></div>`;
  } else if (authMode === "signup") {
    body = `<h1 class="display">Create your account</h1><p class="muted">Your list, history and weekly plan stay in sync between this browser and your phone.</p>
      <div class="card"><label class="f" for="email">Email</label><input id="email" type="email" autocomplete="username">
      <label class="f" for="pw">Password (at least 8 characters)</label><input id="pw" type="password" autocomplete="new-password">
      <label class="check"><input type="checkbox" id="adult"> I'm 18 or older</label>
      <div class="muted small" style="margin-top:10px">By creating an account you agree to how we handle your data in the <a href="../privacy" target="_blank" rel="noopener">privacy policy</a>.</div>
      <button class="btn-done" id="go">${busy ? "Creating…" : "Create account"}</button>
      <div class="center"><button class="link" id="toSignin">I already have an account</button></div></div>`;
  } else {
    body = `<h1 class="display">Reset your password</h1><p class="muted">We'll email you a link to choose a new one.</p>
      <div class="card"><label class="f" for="email">Email</label><input id="email" type="email" autocomplete="username">
      <button class="btn-done" id="go">${busy ? "Sending…" : "Send the link"}</button>
      <div class="center"><button class="link" id="toSignin">Back to sign in</button></div></div>`;
  }
  if (wantNote && authMode !== "forgot") body = body.replace('<div class="card">', wantNote + '<div class="card">');
  root.innerHTML = head() + body + (authMsg ? `<div class="card">${esc(authMsg)}</div>` : "") + (authErr ? `<p class="err" role="alert">${esc(authErr)}</p>` : "");
  const to = (m) => () => { authMode = m; authErr = ""; authMsg = ""; render(); };
  for (const [id, m] of [["toSignup", "signup"], ["toForgot", "forgot"], ["toSignin", "signin"]]) { const b = document.getElementById(id); if (b) b.onclick = to(m); }
  const go = document.getElementById("go");
  const submit = async () => {
    if (busy) return;
    const email = document.getElementById("email").value, pwEl = document.getElementById("pw"), pw = pwEl ? pwEl.value : "";
    authErr = ""; authMsg = "";
    if (!email.includes("@")) { authErr = "Enter your email."; return render(); }
    if (authMode === "signup") {
      if (!document.getElementById("adult").checked) { authErr = "Next Task accounts are for people 18 and over."; return render(); }
      if (pw.length < 8) { authErr = "Use a password of at least 8 characters."; return render(); }
    }
    busy = true; render();
    try {
      if (authMode === "signin") {
        await C.signIn(db, email, pw);
        db.tasks = []; db.events = {}; db.days = {}; db.local = {};
        C.save(db);
        busy = false;
        await syncNow();
        startWantedPlan();
        return;
      } else if (authMode === "signup") {
        const r = await C.signUp(email, pw);
        authMode = "signin";
        authMsg = r && r.access_token ? "Account created. Sign in to start." : "Check your email and tap the link to confirm your account, then sign in here.";
      } else {
        await C.recover(email);
        authMode = "signin";
        authMsg = "If there's an account for that email, a reset link is on its way.";
      }
    } catch (e) {
      const m = String(e.message || e);
      authErr = /invalid_grant|Invalid login/i.test(m) ? "That email and password don't match." : /Email not confirmed/i.test(m) ? "Confirm your email first: tap the link we sent you."
        : /already registered|already been registered/i.test(m) ? "There's already an account for that email. Sign in instead." : "Something went wrong. Check your connection and try again.";
    }
    busy = false; render();
  };
  go.onclick = submit;
  root.querySelectorAll("input").forEach((i) => i.onkeydown = (e) => { if (e.key === "Enter") submit(); });
}

// ---------- Today ----------

function taskRow(t, done, lat) {
  const s = C.status(db, t, done), ok = C.complete(t, s), tags = [];
  if (C.target(t) > 1) tags.push(`${Math.min(s.doneCount, C.target(t))}/${C.target(t)}`);
  if (C.showSmall(db, t) && !ok) tags.push("small: " + esc(t.small));
  if (s.skipped) tags.push("skipped");
  else if (!ok && s.backAt) tags.push("at " + new Date(s.backAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
  else if (!ok && lat.includes(t.id)) tags.push("later");
  if (s.doneCount > 0 && t.askNote) { const n = C.noteFor(db, t.id); tags.push(n ? `“${esc(n)}”` : "add a note (⋯)"); }
  const label = ok ? `Untick ${t.title}` : s.skipped ? `Bring back ${t.title}` : `Tick ${t.title}`;
  return `<div class="task"><button class="mark ${ok ? "ok" : ""}" data-toggle="${esc(t.id)}" aria-label="${esc(label)}">${ok ? "✓" : s.skipped ? "–" : "○"}</button>
    <div class="t ${ok || s.skipped ? "done" : ""}">${t.starred ? `<span class="star">★</span> <b>${esc(t.title)}</b>` : esc(t.title)}
    ${tags.length ? `<div class="tags">${tags.join(" · ")}</div>` : ""}</div>
    <button class="more" data-more="${esc(t.id)}" aria-label="More for ${esc(t.title)}">⋯</button></div>`;
}

function reviewCard() {
  if (!C.reviewOpen(db)) return "";
  const late = C.late(db), day = C.DAY_FULL[C.reviewDay(db)];
  return `<div class="card">${late ? '<span class="pill gold">CATCH-UP</span>' : '<span class="pill soft">WEEKLY REVIEW</span>'}
    <div class="big" style="font-weight:600;margin-top:10px">${late ? `You missed ${day}'s review` : "Next week is ready to look at"}</div>
    <div class="muted">${late ? `Catch up in 2 minutes. It looks back over the last ${C.windowDays(db)} days.` : "Up to 3 small changes. Nothing changes until you keep them."}</div>
    <button class="btn-ink" id="openReview">${late ? "Catch up" : "Review my week"}</button></div>`;
}

function roughCard() {
  const on = C.rough(db);
  const sub = !on ? "Switch every habit to its small version for today." : C.anySmall(db) ? "Every habit with a small version shows it. It still counts." : "None of your tasks has a small version yet. Add one in Tasks.";
  return `<div class="card"><div class="switchrow" id="roughRow"><div class="grow"><div style="font-weight:600">${on ? "Rough day: on" : "Rough day?"}</div><div class="muted">${sub}</div></div>
    <span class="switch" role="switch" tabindex="0" aria-checked="${on}" aria-label="Rough day" id="roughSw"></span></div></div>`;
}

function nextCard() {
  const q = C.queue(db);
  if (!q.length) return `<div class="card"><span class="pill soft">ALL CLEAR</span><div class="title">Nothing due right now.</div><div class="note">Rest, or pick something you enjoy.</div></div>`;
  const t = q[0], s = C.status(db, t, C.doneToday(db)), small = C.showSmall(db, t);
  const pills = `<span class="pill red">${t.id === C.picked(db) ? "YOUR PICK" : "NEXT"}</span>${small ? '<span class="pill gold">SMALL VERSION</span>' : t.starred ? '<span class="pill gold">★ FOCUS</span>' : t.optional ? '<span class="pill soft">OPTIONAL</span>' : ""}`;
  return `<div class="card">${pills}<div class="title">${small && t.starred ? '<span class="star">★</span> ' : ""}${esc(t.title)}</div>
    ${small ? `<div class="big">${esc(t.small)}. Counts as done.</div>` : t.note ? `<div class="note">${esc(t.note)}</div>` : ""}
    ${C.target(t) > 1 ? `<div class="muted" style="margin-top:6px">${s.doneCount + 1} of ${C.target(t)} today</div>` : ""}
    ${C.openable(t) ? `<button class="btn-soft" style="width:100%;margin-top:14px" data-open="${esc(t.link)}">Open ↗</button>` : ""}
    <button class="btn-done" data-act="done" data-id="${esc(t.id)}">Done</button>
    <div class="row2"><button data-act="not_now" data-id="${esc(t.id)}">Not now</button>
    ${small ? `<button data-full="${esc(t.id)}">Do the full one</button>` : `<button data-act="skip" data-id="${esc(t.id)}">Skip today</button>`}</div>
    ${small ? `<div class="center"><button class="link ink small" data-act="skip" data-id="${esc(t.id)}">Skip today</button></div>` : ""}</div>`;
}

function scoreCard() {
  const p = C.progress(db), sub = [];
  if (p.star) sub.push(`<span class="star">★</span> ${p.starDone} of ${p.star} focus`);
  if (p.opt) sub.push(`+${p.optDone} optional`);
  return `<div class="card"><div class="score"><div class="pct">${p.score}%</div><div><div style="font-weight:600">${p.req > 0 && p.reqDone >= p.req ? "Required done ✓" : `${p.reqDone} of ${p.req} done`}</div>
    <div class="muted">${sub.join(" &nbsp;·&nbsp; ")}</div></div></div><div class="bar"><div style="width:${Math.min(100, p.score)}%"></div></div>
    ${p.star ? '<div class="muted small" style="margin-top:6px">Focus habits are 80% of the score, other required tasks 20%.</div>' : ""}</div>`;
}

function bannerCard() {
  const b = db.local.banner;
  if (!b) return "";
  return `<div class="card"><span class="pill gold">LIST UPDATED BY CLAUDE</span><div style="font-weight:600;margin-top:10px">${esc(b.text || "Your task list was changed.")}</div>
    <div class="row2"><button id="bannerOk">OK</button></div></div>`;
}

function renderToday() {
  const a = C.active(db), done = C.doneToday(db), lat = C.later(db);
  const main = a.filter((t) => !(t.optional && !t.starred)), opt = a.filter((t) => t.optional && !t.starred);
  const optDone = opt.filter((t) => C.complete(t, C.status(db, t, done))).length;
  const collapsed = localStorage.getItem("nt.optCollapsed") === "1";
  let h = bannerCard() + trialCard() + reviewCard();
  if (db.settings.top_line) h += `<div class="muted" style="margin:14px 4px 0">${esc(db.settings.top_line)}</div>`;
  h += roughCard() + nextCard() + scoreCard();
  h += `<h3>Today's list</h3><div class="muted" style="margin:0 4px">Tap ○ to tick or untick. Tap ⋯ for Do this next, Skip and more.</div>`;
  h += `<div class="list">${main.map((t) => taskRow(t, done, lat)).join("") || '<div class="task muted">Nothing on today.</div>'}</div>`;
  if (opt.length) {
    h += `<button class="opthead" id="opthead" aria-expanded="${!collapsed}">${collapsed ? "▸" : "▾"} Optional · ${optDone} of ${opt.length} done</button>`;
    if (!collapsed) h += `<div class="list">${opt.map((t) => taskRow(t, done, lat)).join("")}</div>`;
  }
  h += `<div class="muted" style="margin:16px 4px">${esc(db.settings.bottom_line || C.DEFAULT_BOTTOM)}</div>`;
  return h;
}

function toggle(id) {
  const t = C.active(db).find((x) => x.id === id), s = C.status(db, t, C.doneToday(db));
  if (s.skipped) { C.unskip(db, id); return commit(); }
  if (C.complete(t, s)) { C.untick(db, id); return commit(); }
  act(id, "done");
}

function rowMenu(id, x, y) {
  closeMenu();
  const t = C.active(db).find((z) => z.id === id), s = C.status(db, t, C.doneToday(db)), ok = C.complete(t, s), items = [];
  if (!ok && !s.skipped) {
    items.push(["Done", () => act(id, "done")]);
    items.push(["Do this next", () => { C.setNext(db, id); commit(); }]);
    items.push(["Skip today", () => act(id, "skip")]);
  }
  if (s.doneCount > 0) items.push([ok ? "Untick" : "Remove last tick", () => { C.untick(db, id); commit(); }]);
  if (s.skipped) items.push(["Bring it back today", () => { C.unskip(db, id); commit(); }]);
  if (t.askNote && s.doneCount > 0) items.push([C.noteFor(db, id) ? "Edit note" : "Add note", () => {
    const n = prompt(`Note for ${t.title}`, C.noteFor(db, id));
    if (n !== null) { C.setNote(db, id, n); commit(); }
  }]);
  items.push(["Edit task", () => editTask(db.tasks.findIndex((z) => z.id === id))]);
  const m = document.createElement("div");
  m.className = "menu";
  m.setAttribute("role", "menu");
  for (const [label, fn] of items) {
    const b = document.createElement("button");
    b.textContent = label;
    b.setAttribute("role", "menuitem");
    b.onclick = (e) => { e.stopPropagation(); closeMenu(); fn(); };
    m.appendChild(b);
  }
  document.body.appendChild(m);
  m.style.left = Math.max(8, Math.min(x - 200, innerWidth - 240)) + "px";
  m.style.top = Math.max(8, Math.min(y, innerHeight - m.offsetHeight - 10)) + "px";
  m.querySelector("button").focus();
}

// ---------- Tasks ----------

const MODE_LABEL = { once: "once a day", after: "comes back after a gap", count: "set number of times", times: "at set times" };

function describe(t) {
  const bits = [];
  if (t.starred) bits.push("★ focus");
  if (t.optional) bits.push("optional");
  if (t.mode === "after") bits.push(`every ${t.every} min`);
  else if (t.mode === "count") bits.push(`${t.count}× a day`);
  else if (t.mode === "times") bits.push("at " + (t.times || []).join(", "));
  else bits.push("once a day");
  if ((t.days ?? 127) !== 127) bits.push(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].filter((_, i) => t.days & (1 << i)).join(" "));
  if (t.role === C.ROLE_WAKE) bits.push("logs wake time");
  if (t.role === C.ROLE_SLEEP) bits.push("logs bedtime");
  if (t.small) bits.push("small version: " + t.small);
  return bits.join(" · ");
}

function renderTasks() {
  let h = `<h3>Your list</h3><div class="muted" style="margin:0 4px">Top = highest priority. Tap a task to edit it.</div><div class="list">`;
  db.tasks.forEach((t, i) => {
    h += `<div class="task"><div class="t edit" data-edit="${i}" role="button" tabindex="0"><b>${i + 1}. ${t.starred ? '<span class="star">★</span> ' : ""}${esc(t.title)}</b><div class="tags">${esc(describe(t))}</div></div>
      <span class="arrows"><button data-up="${i}" aria-label="Move ${esc(t.title)} up" ${i === 0 ? "disabled" : ""}>↑</button><button data-down="${i}" aria-label="Move ${esc(t.title)} down" ${i === db.tasks.length - 1 ? "disabled" : ""}>↓</button></span></div>`;
  });
  h += `</div><button class="btn-done" id="addTask">Add task</button>
    <div class="center"><button class="link ink" id="undoList">Undo the last change to this list</button></div>`;

  const day = C.reviewDay(db), rm = C.reviewMin(db), hh = String(Math.floor(rm / 60)).padStart(2, "0"), mm = String(rm % 60).padStart(2, "0");
  h += `<h3>Weekly review</h3><div class="card"><div style="font-weight:600">Review day</div><div class="muted">Your coach plans the next week on this day.</div>
    <div class="days" role="group" aria-label="Review day">${C.DAY_FULL.map((d, i) => `<button data-rday="${i}" aria-pressed="${i === day}" aria-label="${d}">${d[0]}</button>`).join("")}</div>
    <label class="f" for="rtime">Time</label><input type="time" id="rtime" value="${hh}:${mm}">
    <div class="setting" style="margin-top:12px"><div><div>Coach suggestions</div><div class="muted">${C.coachOn(db) ? "On: up to 3 suggestions a week. Nothing changes until you keep them." : "Off: no weekly review."}</div></div>
      <span class="switch" role="switch" tabindex="0" aria-checked="${C.coachOn(db)}" aria-label="Coach suggestions" id="coachSw"></span></div>
    <div class="muted small">Missed your ${C.DAY_FULL[day]} review? You can catch up any day before the next one. It looks back over up to 14 days.</div>
    ${C.coachOn(db) ? '<button class="link ink" id="reviewNow">Run the weekly review now</button>' : ""}</div>`;

  const r = C.resetMin(db), rh = String(Math.floor(r / 60)).padStart(2, "0"), rmn = String(r % 60).padStart(2, "0");
  h += `<h3>Settings</h3><div class="card">
    <label class="f" for="reset" style="margin-top:0">Day resets at</label><input type="time" id="reset" value="${rh}:${rmn}">
    <label class="check"><input type="checkbox" id="showOpt" ${C.showOptional(db) ? "checked" : ""}> Show optional tasks as Next</label>
    <label class="f" for="topLine">Line at the top of Today (optional)</label><input type="text" id="topLine" value="${esc(db.settings.top_line || "")}" maxlength="140">
    <label class="f" for="bottomLine">Line at the bottom of Today</label><input type="text" id="bottomLine" value="${esc(db.settings.bottom_line || C.DEFAULT_BOTTOM)}" maxlength="140">
    <button class="btn-ink" id="saveSettings">Save settings</button></div>`;

  const ps = db.local.plan_status, live = C.livePlan(db), left = C.trialLeft(db);
  const when = (d) => new Date(d).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
  const planLine = ps && ps.source === "gift" && live ? "Free premium, on the house."
    : live ? `${ps.status === "trialing" ? "Free trial" : ps.plan === "monthly" ? "Monthly plan" : ps.plan === "founding" ? "Founding member" : "Yearly plan"}${ps.current_period_end ? ` · ${ps.cancel_at_period_end ? "ends" : ps.status === "trialing" ? "first payment" : "renews"} ${when(ps.current_period_end)}` : ""}`
    : Date.now() < C.LAUNCH ? "Free beta: everything's included. Your free week starts when paid plans open on 1 January."
    : left !== null && left > 0 ? `Free week: ${left} day${left === 1 ? "" : "s"} left.`
    : "Free beta: everything's included.";
  h += `<h3>Your plan</h3><div class="card"><div style="font-weight:600">${esc(planLine)}</div>
    ${ps && ps.source === "stripe" && ps.status ? '<button class="btn-ink" id="managePlan">Manage plan</button>'
      : ps && ps.source === "gift" ? ""
      : `<div class="row2"><button data-plan="monthly">A$9.99 / month</button><button data-plan="yearly">A$69.99 / year</button></div>
    <div class="row2"><button data-plan="founding">Founding member: A$49.99 first year</button></div><div class="muted small" style="margin-top:8px">Your free days carry over. Cancel any time. <a href="../terms" target="_blank" rel="noopener">Terms</a></div>`}</div>`;
  h += `<h3>Account</h3><div class="card"><div>${esc(db.auth.email)}</div><div class="muted">Signed in. Your list and ticks sync with your phone.</div>
    <div class="row2"><button id="signout">Sign out</button><button id="delete" style="color:var(--red-text)">Delete account</button></div>
    <div class="muted small" style="margin-top:10px"><a href="../privacy" target="_blank" rel="noopener">Privacy</a> · Help: <a href="mailto:support@getnexttask.com">support@getnexttask.com</a></div></div>`;
  return h;
}

function move(i, d) {
  const list = db.tasks.slice(), j = i + d;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  C.saveList(db, list, `Moved ${list[j].title} ${d < 0 ? "up" : "down"}`);
  commit();
}

function editTask(i) {
  const isNew = i < 0 || i == null;
  const t = isNew ? C.newTask(db, "") : { ...db.tasks[i] };
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  sheet.innerHTML = `<div class="panel" role="dialog" aria-modal="true" aria-labelledby="etitle"><div class="bar-top"><h2 id="etitle">${isNew ? "Add task" : "Edit task"}</h2><button class="link ink" id="eClose">Cancel</button></div>
    <label class="f" for="eName">Task</label><input type="text" id="eName" value="${esc(t.title)}" maxlength="80">
    <label class="f" for="eNote">Note (optional)</label><input type="text" id="eNote" value="${esc(t.note)}" maxlength="200">
    <label class="f" for="eSmall">Small version (for rough days)</label><input type="text" id="eSmall" value="${esc(t.small || "")}" maxlength="60" placeholder="The least that still counts, e.g. 10 push-ups">
    <div class="muted small">Keep it under 5 minutes. On a rough day it shows instead, and it counts as done for your score.</div>
    <div class="ideas" id="eIdeas"></div>
    <label class="f" for="eMode">How often</label><select id="eMode">${Object.entries(MODE_LABEL).map(([k, v]) => `<option value="${k}" ${t.mode === k ? "selected" : ""}>${v[0].toUpperCase() + v.slice(1)}</option>`).join("")}</select>
    <div id="eModeExtra"></div>
    <div class="f">Days</div><div class="days" role="group" aria-label="Days">${days.map((d, k) => `<button data-eday="${k}" aria-pressed="${!!((t.days ?? 127) & (1 << k))}">${d.slice(0, 2)}</button>`).join("")}</div>
    <label class="check"><input type="checkbox" id="eStar" ${t.starred ? "checked" : ""}> ★ Focus habit (80% of the day's score)</label>
    <label class="check"><input type="checkbox" id="eOpt" ${t.optional ? "checked" : ""}> Optional (skipping it won't lower your score)</label>
    <label class="check"><input type="checkbox" id="eAsk" ${t.askNote ? "checked" : ""}> Ask for a note when I tick it</label>
    <label class="f" for="eLink">Open link (optional)</label><input type="text" id="eLink" value="${esc(t.link || "")}" placeholder="https://…">
    <button class="btn-done" id="eSave">${isNew ? "Add task" : "Save"}</button>
    ${isNew ? "" : '<div class="center"><button class="link" id="eDelete">Delete this task</button></div>'}</div>`;
  sheet.hidden = false;
  let mask = t.days ?? 127;
  const $ = (id) => document.getElementById(id);
  const extra = () => {
    const m = $("eMode").value;
    $("eModeExtra").innerHTML = m === "after" ? `<label class="f" for="eEvery">Comes back after (minutes)</label><input type="number" id="eEvery" min="5" value="${t.every || 180}">
        <label class="f" for="eMax">At most per day (0 = no limit)</label><input type="number" id="eMax" min="0" value="${t.max || 0}">`
      : m === "count" ? `<label class="f" for="eCount">Times a day</label><input type="number" id="eCount" min="1" value="${t.count || 2}">`
      : m === "times" ? `<label class="f" for="eTimes">Times (comma-separated, 24-hour)</label><input type="text" id="eTimes" value="${esc((t.times || []).join(", ") || "09:00")}">` : "";
  };
  const ideas = () => {
    const name = $("eName").value.trim();
    $("eIdeas").innerHTML = name ? C.smallIdeas(name).map((x) => `<button type="button" data-idea="${esc(x)}">+ ${esc(x)}</button>`).join("") : "";
    $("eIdeas").querySelectorAll("[data-idea]").forEach((b) => b.onclick = () => ($("eSmall").value = b.dataset.idea));
  };
  extra(); ideas();
  $("eMode").onchange = extra;
  $("eName").onblur = ideas;
  sheet.querySelectorAll("[data-eday]").forEach((b) => b.onclick = () => {
    const k = Number(b.dataset.eday); mask ^= 1 << k; b.setAttribute("aria-pressed", String(!!(mask & (1 << k))));
  });
  const close = () => { sheet.hidden = true; sheet.innerHTML = ""; };
  $("eClose").onclick = close;
  sheet.onclick = (e) => { if (e.target === sheet) close(); };
  $("eSave").onclick = () => {
    const title = $("eName").value.trim().replace(/\|/g, "/");
    if (!title) { $("eName").focus(); return; }
    if (!mask) { alert("Pick at least one day."); return; }
    const out = { ...t, title, note: $("eNote").value.trim(), small: $("eSmall").value.trim().replace(/\|/g, "/").slice(0, 60), mode: $("eMode").value, days: mask,
      starred: $("eStar").checked, optional: $("eOpt").checked && !$("eStar").checked, askNote: $("eAsk").checked, link: $("eLink").value.trim() };
    if (out.mode === "after") { out.every = Math.max(5, Number($("eEvery").value) || 180); out.max = Math.max(0, Number($("eMax").value) || 0); }
    if (out.mode === "count") out.count = Math.max(1, Number($("eCount").value) || 1);
    if (out.mode === "times") out.times = $("eTimes").value.split(/[,\s]+/).filter((x) => /^\d{1,2}:\d{2}$/.test(x)).map((x) => x.padStart(5, "0"));
    if (out.link && !/^https?:\/\//.test(out.link) && !/^app:/.test(out.link)) out.link = "https://" + out.link;
    const list = db.tasks.slice();
    if (isNew) { out.id = C.newTask(db, title).id; list.push(out); } else list[i] = out;
    C.saveList(db, list, isNew ? `Added ${title}` : `Edited ${title}`);
    close(); commit();
  };
  if (!isNew) $("eDelete").onclick = () => {
    if (!confirm(`Delete "${t.title}"? Its history stays.`)) return;
    C.saveList(db, db.tasks.filter((_, k) => k !== i), `Deleted ${t.title}`);
    close(); commit();
  };
  $("eName").focus();
}

async function undoList() {
  try {
    const v = await C.lastVersions(db);
    if (!v || v.length < 2) return alert("There's no earlier version of your list to go back to.");
    const when = new Date(v[0].created_at).toLocaleString([], { hour: "numeric", minute: "2-digit", weekday: "short", day: "numeric", month: "short" });
    if (!confirm(`Undo the last change to your list?\n\n${v[0].summary || "(no description)"}\n${when}\n\nThe undo is saved too, so you can undo it.`)) return;
    await C.undoListChange(db, v[0].id);
    commit();
    snack("Your list is back to how it was");
  } catch (e) { alert(e.message || "Couldn't undo."); }
}

// ---------- History ----------

function renderHistory() {
  const to = C.today(db), from = C.daysAgo(db, 13), days = C.daySummaries(db, from, to), keys = Object.keys(days).sort().reverse();
  let h = `<h3>Last 14 days</h3><div class="card">${keys.length ? "" : '<div class="muted">Nothing yet.</div>'}`;
  for (const d of keys) {
    const a = days[d];
    h += `<div class="hist"><div class="d">${C.parseDay(d).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}</div>
      <div class="bar"><div style="width:${a.score}%"></div></div><div class="n">${a.score}%${a.star ? ` ★${a.starDone}/${a.star}` : ""}${a.optDone ? ` +${a.optDone}` : ""}</div></div>`;
  }
  h += `</div><div class="muted" style="margin:6px 4px">Score: focus habits (★) 80%, other required tasks 20%. Optional tasks are a bonus.</div>
    <h3>Export</h3><div class="card"><div class="muted">One CSV: a row per task per day with its outcome, tick times, not-nows and note, plus the day's score and sleep.</div>
    <button class="btn-ink" id="expAll">Export everything</button>
    <div class="row2"><input type="date" id="from" value="${C.daysAgo(db, 6)}" aria-label="From"><input type="date" id="to" value="${to}" aria-label="To"></div>
    <div class="row2"><button id="expRange">Export these dates</button></div></div>`;
  return h;
}

function download(from, to) {
  const blob = new Blob([C.exportCsv(db, from, to)], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `next-task-${from}-to-${to}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- Weekly review ----------

function renderReview() {
  const p = C.plan(db), late = C.late(db), day = C.DAY_FULL[C.reviewDay(db)];
  let h = `<div class="head"><button class="backbtn" id="back" aria-label="Back">‹</button><div class="date">${esc(dateLine())}</div></div>`;
  if (!skipCoachWait && (waitingCoach || C.shouldAsk(db, p))) {
    if (!waitingCoach) {
      waitingCoach = true;
      C.askCoach(db).then(() => { waitingCoach = false; C.save(db); render(); });
    }
    return h + `<h1 class="display">Your coach is looking at your ${late ? `last ${p.days} days` : "week"}…</h1>
      <p class="muted">This can take up to a minute.</p><div class="spinner" role="progressbar" aria-label="Working"></div>
      <button class="link ink" id="quick">Show the quick plan instead</button>`;
  }
  if (late) h += `<div style="margin-top:16px"><span class="pill gold">CATCH-UP</span></div>`;
  const n = p.changes.length;
  h += `<h1 class="display">${late ? `Let's catch up on ${day}'s review` : "Next week is planned"}</h1>
    <p class="muted">${late ? `No problem it slipped. This looks back over the last ${p.days} days, so the plan still fits.` : n ? `I looked at how your week went and suggested ${n} small change${n === 1 ? "" : "s"}. Nothing changes until you keep the plan.` : "I looked at how your week went."}</p>`;
  h += `<div class="card"><div style="display:flex;justify-content:space-between;align-items:baseline"><b style="font-family:Manrope,sans-serif">${esc(p.period)}</b>${p.total ? `<span class="muted">${p.done} of ${p.total} done</span>` : ""}</div>
    <div class="bars" aria-label="Daily scores">${p.scores.map((s) => `<div><i style="height:${Math.max(2, Math.round((36 * Math.max(0, Math.min(100, s))) / 100))}px"></i></div>`).join("")}</div>
    ${p.summary ? `<p style="margin:12px 0 0">${esc(p.summary)}</p>` : ""}${p.highlights.map((x) => `<div style="margin-top:6px">•&nbsp; ${esc(x)}</div>`).join("")}</div>`;
  h += `<h3>${late ? "For the rest of this week" : "Changes for next week"}</h3>`;
  if (!n) h += `<div class="card"><b>Nothing to change. Your list is working.</b><div class="muted">Keep going as you are.</div></div>`;
  p.changes.forEach((x, i) => {
    const kind = x.kind === "small" ? "SMALL VERSION" : x.kind === "move_earlier" ? "MOVE" : "OPTIONAL";
    h += `<div class="card change" style="opacity:${x.keep ? 1 : 0.6}"><div class="kind">${kind}</div><div class="what">${esc(x.title)}</div>${x.why ? `<div class="muted">${esc(x.why)}</div>` : ""}
      <div class="row2"><button class="choice" data-keep="${i}" aria-pressed="${x.keep}">${x.keep ? "✓ Keep" : "Keep"}</button><button class="choice" data-skip="${i}" aria-pressed="${!x.keep}">${x.keep ? "Skip" : "✓ Skip"}</button></div></div>`;
  });
  const kept = p.changes.filter((x) => x.keep).length;
  h += `<button class="btn-done" id="keepPlan" style="margin-top:20px">${!n ? "Done" : !kept ? "Keep last week's plan" : kept === n ? "Keep this plan" : `Keep plan with ${kept} change${kept === 1 ? "" : "s"}`}</button>
    <div class="center"><button class="link ink" id="later">${late ? "Skip this week" : "Not now"}</button></div>
    ${p.source === "rules" ? '<p class="muted small center">These are the app\'s quick suggestions. Your coach\'s own plan will show here next time it\'s reached.</p>' : ""}`;
  return h;
}

// ---------- paywall ----------

function planButtons() {
  const jan = Date.now() < Date.parse("2027-02-01T00:00:00+11:00");
  return `<div class="card plan-pick"><div class="pill gold" style="display:inline-block">BEST VALUE</div>
      <div style="font-weight:700;font-size:20px;margin-top:8px">Yearly · A$69.99</div><div class="muted">About A$5.83 a month.</div>
      <button class="btn-done" data-plan="yearly">Choose yearly</button></div>
    ${jan ? `<div class="card plan-pick"><div style="font-weight:700;font-size:20px">Founding member · A$49.99</div><div class="muted">Your first year, January only. Then A$69.99 a year.</div>
      <button class="btn-ink" data-plan="founding">Become a founding member</button></div>` : ""}
    <div class="card plan-pick"><div style="font-weight:700;font-size:20px">Monthly · A$9.99</div><div class="muted">Cancel any time.</div>
      <button class="btn-ink" data-plan="monthly">Choose monthly</button></div>
    <div class="muted small" style="margin:8px 4px">Prices in Australian dollars, GST included for Australian customers. Plans renew until you cancel. <a href="../terms" target="_blank" rel="noopener">Terms</a></div>`;
}

function renderPaywall() {
  const a = db.local.access || {};
  const failed = ["past_due", "unpaid", "incomplete"].includes(a.status);
  const had = a.status && !failed;
  let h = `<div style="margin:22px 4px 6px"><h2 style="margin:0">${failed ? "Your last payment didn't go through" : had ? "Your plan has ended" : "Your free week is over"}</h2>
    <p class="muted" style="margin:8px 0 0">Your list and history are saved. ${failed ? "Update your card to keep going." : "Pick a plan to carry on right where you left off."}</p></div>`;
  if (failed) h += `<div class="card"><button class="btn-done" id="managePlan">Update card</button></div>`;
  else h += planButtons();
  h += `<div class="card"><div class="muted">Already paid on another device?</div><button class="btn-ink" id="refreshAccess">Check again</button></div>`;
  h += `<h3>Account</h3><div class="card"><div>${esc(db.auth.email)}</div>
    <div class="row2"><button id="signout">Sign out</button><button id="delete" style="color:var(--red-text)">Delete account</button></div>
    <div class="muted small" style="margin-top:10px">Help: <a href="mailto:support@getnexttask.com">support@getnexttask.com</a></div></div>`;
  return h;
}

/** Free week reminder on Today: quiet until the last 3 days. */
function trialCard() {
  const left = C.trialLeft(db);
  if (left === null) return "";
  if (Date.now() < C.LAUNCH) return "";
  if (left > 3) return "";
  return `<div class="card"><span class="pill gold">FREE WEEK</span><div style="font-weight:600;margin-top:10px">${left <= 1 ? "Last day of your free week" : `${left} days left in your free week`}</div>
    <div class="muted">Pick a plan to keep your list, coach and history going.</div><div class="row2"><button id="seePlans">See plans</button></div></div>`;
}

// ---------- render ----------

function render() {
  closeMenu();
  if (!db.auth) return renderAuth();
  if (C.locked(db)) { root.innerHTML = head() + renderPaywall(); wire(); return; }
  if (tab === "review" && !C.reviewOpen(db)) tab = "today";
  if (tab === "review") {
    root.innerHTML = renderReview();
  } else {
    const tabs = `<div class="tabs" role="tablist">${[["today", "Today"], ["tasks", "Tasks"], ["history", "History"]].map(([k, l]) =>
      `<button role="tab" data-tab="${k}" aria-selected="${tab === k}" class="${tab === k ? "on" : ""}">${l}</button>`).join("")}</div>`;
    root.innerHTML = head() + tabs + (tab === "today" ? renderToday() : tab === "tasks" ? renderTasks() : renderHistory());
  }
  wire();
}

function wire() {
  const $ = (id) => document.getElementById(id);
  root.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => { tab = b.dataset.tab; render(); scrollTo(0, 0); });
  root.querySelectorAll("[data-act]").forEach((b) => b.onclick = () => act(b.dataset.id, b.dataset.act));
  root.querySelectorAll("[data-toggle]").forEach((b) => b.onclick = (e) => { e.stopPropagation(); toggle(b.dataset.toggle); });
  root.querySelectorAll("[data-more]").forEach((b) => b.onclick = (e) => { e.stopPropagation(); const r = b.getBoundingClientRect(); rowMenu(b.dataset.more, r.right, r.bottom); });
  root.querySelectorAll("[data-full]").forEach((b) => b.onclick = () => { C.setFull(db, b.dataset.full); commit(); });
  root.querySelectorAll("[data-open]").forEach((b) => b.onclick = () => window.open(b.dataset.open, "_blank", "noopener"));
  const on = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
  const sw = (id, fn) => { const el = $(id); if (el) { el.onkeydown = (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); fn(); } }; } };
  on("retry", () => { db.lastError = ""; syncNow(); });
  on("bannerOk", () => { delete db.local.banner; commit(); });
  on("openReview", () => { skipCoachWait = false; tab = "review"; render(); scrollTo(0, 0); });
  on("roughRow", () => { C.setRough(db, !C.rough(db)); commit(); });
  sw("roughSw", () => { C.setRough(db, !C.rough(db)); commit(); });
  on("opthead", () => { localStorage.setItem("nt.optCollapsed", localStorage.getItem("nt.optCollapsed") === "1" ? "0" : "1"); render(); });
  // Tasks
  root.querySelectorAll("[data-edit]").forEach((el) => { el.onclick = () => editTask(Number(el.dataset.edit)); el.onkeydown = (e) => { if (e.key === "Enter") editTask(Number(el.dataset.edit)); }; });
  root.querySelectorAll("[data-up]").forEach((b) => b.onclick = () => move(Number(b.dataset.up), -1));
  root.querySelectorAll("[data-down]").forEach((b) => b.onclick = () => move(Number(b.dataset.down), 1));
  on("addTask", () => editTask(-1));
  on("undoList", undoList);
  root.querySelectorAll("[data-rday]").forEach((b) => b.onclick = () => { C.saveSettings(db, { review_day: Number(b.dataset.rday) }); commit(); });
  const rt = $("rtime");
  if (rt) rt.onchange = () => { const [h, m] = rt.value.split(":").map(Number); if (!isNaN(h)) { C.saveSettings(db, { review_min: h * 60 + (m || 0) }); commit(); } };
  const coach = () => { C.saveSettings(db, { coach_on: !C.coachOn(db) }); commit(); };
  on("coachSw", coach); sw("coachSw", coach);
  on("reviewNow", () => { C.reviewNow(db); skipCoachWait = false; C.save(db); tab = "review"; render(); scrollTo(0, 0); });
  on("saveSettings", () => {
    const [h, m] = ($("reset").value || "00:00").split(":").map(Number);
    C.saveSettings(db, { reset_min: (h || 0) * 60 + (m || 0), show_optional: $("showOpt").checked, top_line: $("topLine").value.trim(), bottom_line: $("bottomLine").value.trim() || C.DEFAULT_BOTTOM });
    commit(); snack("Settings saved");
  });
  on("signout", () => { if (confirm("Sign out of Next Task in this browser? Your list stays in your account.")) { C.wipe(); db = C.load(); tab = "today"; authMode = "signin"; render(); } });
  on("delete", async () => {
    if (!confirm("Delete your Next Task account? Your list, history and plans are deleted for good, on every device. This can't be undone.")) return;
    if (prompt('Type DELETE to confirm') !== "DELETE") return;
    try { await C.callFunction(db, "delete-account", {}); C.wipe(); db = C.load(); authMode = "signin"; authMsg = "Your account has been deleted."; render(); }
    catch (e) { alert("Couldn't delete the account. Email support@getnexttask.com and we'll do it within 7 days."); }
  });
  // Plan
  root.querySelectorAll("[data-plan]").forEach((b) => b.onclick = async () => {
    b.textContent = "Opening checkout…";
    try { const r = await C.billing(db, { action: "checkout", plan: b.dataset.plan }); if (r && r.url) location.href = r.url; }
    catch (e) { alert(/not_open/.test(e.message) ? "Paid plans open on 1 January. Until then, everything is free." : /founding_closed/.test(e.message) ? "The founding member offer has ended." : "Couldn't open checkout. Try again in a minute."); render(); }
  });
  on("seePlans", () => { tab = "tasks"; render(); setTimeout(() => { const el = document.querySelector("[data-plan]"); if (el) el.scrollIntoView({ block: "center" }); }, 50); });
  on("refreshAccess", async () => { await C.loadPlan(db); C.save(db); render(); if (C.locked(db)) snack("No plan found for this account yet."); });
  on("managePlan", async () => {
    try { const r = await C.billing(db, { action: "portal" }); if (r && r.url) location.href = r.url; }
    catch { alert("Couldn't open your plan settings. Try again in a minute, or email support@getnexttask.com."); }
  });
  // History
  on("expAll", () => download(C.firstDay(db), C.today(db)));
  on("expRange", () => { const f = $("from").value, t = $("to").value; if (!f || !t || t < f) return alert("Pick a start date before the end date."); download(f, t); });
  // Review
  on("back", () => { tab = "today"; render(); scrollTo(0, 0); });
  on("quick", () => { skipCoachWait = true; render(); });
  root.querySelectorAll("[data-keep]").forEach((b) => b.onclick = () => { C.plan(db).changes[Number(b.dataset.keep)].keep = true; C.save(db); render(); });
  root.querySelectorAll("[data-skip]").forEach((b) => b.onclick = () => { C.plan(db).changes[Number(b.dataset.skip)].keep = false; C.save(db); render(); });
  on("keepPlan", () => { const k = C.keepPlan(db, C.plan(db)); tab = "today"; skipCoachWait = false; commit(); scrollTo(0, 0); snack(k ? `Plan kept: ${k} change${k === 1 ? "" : "s"} to your list` : "Review done. See you next week."); });
  on("later", () => { if (C.late(db)) C.skipReview(db); tab = "today"; commit(); scrollTo(0, 0); });
}

/** If the person came from a pricing button on the site, open that plan's checkout once they're signed in. */
async function startWantedPlan() {
  const want = wantedPlan();
  if (!want || !db.auth) return;
  try { localStorage.removeItem("nexttask.wantPlan"); } catch { /* ignore */ }
  const ps = await C.loadPlan(db);
  if (ps && ["trialing", "active", "past_due"].includes(ps.status)) { tab = "tasks"; render(); return snack("You already have a plan. Manage it under Your plan."); }
  let st = null;
  try { st = await C.billing(db, { action: "status" }); } catch { /* not set up yet */ }
  if (!st || !st.open) { tab = "tasks"; render(); return snack("Paid plans open on 1 January. Until then, everything is free."); }
  try { const r = await C.billing(db, { action: "checkout", plan: want }); if (r && r.url) location.href = r.url; }
  catch (e) {
    snack(/not_open/.test(e.message) ? "Paid plans open on 1 January. Until then, everything is free." : /founding_closed/.test(e.message) ? "The founding member offer has ended." : "Couldn't open checkout. Try again from Tasks → Your plan.");
  }
}

// ---------- start ----------

document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !sheet.hidden) { sheet.hidden = true; sheet.innerHTML = ""; } });
document.addEventListener("visibilitychange", () => { if (!document.hidden) syncNow(); });
if (/[?&]paid=1/.test(location.search)) {
  snack("Thanks! Your plan is set up.");
  history.replaceState(null, "", location.pathname);
  // Stripe tells the server a moment after checkout: look again a few times.
  [2000, 6000, 15000].forEach((ms) => setTimeout(async () => { if (db.auth) { await C.loadPlan(db); C.save(db); render(); } }, ms));
}
render();
syncNow().then(() => db.auth && (wantedPlan() ? startWantedPlan() : C.loadPlan(db).then(() => { C.save(db); if (tab === "tasks") render(); })));
setInterval(() => { if (!document.hidden) syncNow(); }, 120000);
setInterval(() => { if (!document.hidden && sheet.hidden && !document.querySelector(".menu") && !(document.activeElement && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName))) render(); }, 60000);
