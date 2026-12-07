import { HOUR, emptyState, weekBounds, duration, journalEntry, totals, transition, validState, awayToConfirm, clock, friendly } from './model.mjs';

const $ = id => document.getElementById(id);
const KEY = 'steady-study-v1';
const SEEN_KEY = 'steady-last-seen';
const FOCUS_KEY = 'steady-focus-view';
let state = emptyState(), selectedKind = 'general', offset = 0, toastTimeout, deleteId;
let storageOK = true, corruptStorage = false, lastToggle = 0, lastSeenWrite = 0, awayFrom = null, awayId = null, awayAnswered = false;
function warning(message) { $('storage-warning').hidden = false; $('storage-warning').textContent = message; }
function readState() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw);
    if (!validState(parsed)) throw new Error('Invalid study data');
    return parsed;
  } catch (error) {
    if (error instanceof SyntaxError || error.message === 'Invalid study data') {
      corruptStorage = true;
      warning('Your saved study data could not be read. Export a backup before continuing. To protect it, changes are disabled until the saved data is recovered or cleared in browser settings.');
    } else {
      storageOK = false;
      warning('This browser is blocking saved data. Your timer works while this page is open, but may be lost on reload. Allow browser storage or use a regular Safari tab.');
    }
    return state;
  }
}
state = readState();
try { localStorage.setItem('steady-storage-check', '1'); localStorage.removeItem('steady-storage-check'); } catch { storageOK = false; warning('Browser storage is unavailable. Your timer works while this page is open, but will not survive reload. Allow storage or use a regular Safari tab.'); }
function act(action) {
  if (corruptStorage) return;
  if (storageOK) state = readState();
  if (corruptStorage) return;
  const next = transition(state, action, Date.now(), crypto.randomUUID());
  if (storageOK) {
    try { localStorage.setItem(KEY, JSON.stringify(next)); }
    catch { storageOK = false; warning('Your browser could not save this change. Keep this page open and export a backup before leaving.'); }
  }
  state = next;
  render();
  markSeen(Date.now(), true);
}
function toggle() {
  const now = Date.now();
  if (now - lastToggle < 600) return;
  lastToggle = now;
  if (!state.active) act({ type: 'start', kind: selectedKind });
  else act({ type: state.active.runningSince === null ? 'resume' : 'pause' });
}
function finish() {
  act({ type: 'finish' });
  if (state.active) return;
  leaveFocus();
  toast('Session saved. A little further than before.');
}
function toast(message) { clearTimeout(toastTimeout); $('toast').textContent = message; $('toast').hidden = false; toastTimeout = setTimeout(() => $('toast').hidden = true, 3500); }
function formatGoal(ms) { const mins = Math.floor(ms / 60_000); return `${Math.floor(mins / 60)}h ${mins % 60}m`; }
function goal(prefix, ms, target) {
  const percent = Math.floor(ms / target * 100);
  $(prefix + '-time').textContent = formatGoal(ms);
  $(prefix + '-percent').textContent = `${percent}%`;
  const track = $(prefix + '-progress');
  track.firstElementChild.style.width = `${Math.min(100, percent)}%`;
  track.setAttribute('aria-valuenow', Math.min(100, percent));
  track.setAttribute('aria-valuetext', `${formatGoal(ms)} of ${target / HOUR} hours`);
  const remaining = target - ms;
  $(prefix + '-remaining').textContent = remaining <= 0 ? 'Goal reached. Look at you showing up.' : `${friendly(remaining)} to go. ${prefix === 'total' ? 'Every minute is a step.' : 'A little practice adds up.'}`;
}
function renderClock(now = Date.now()) {
  const running = state.active && state.active.runningSince !== null;
  const elapsed = duration(state.active, now);
  $('clock').textContent = $('focus-clock').textContent = clock(elapsed);
  $('timer-status').textContent = running ? 'IN YOUR FOCUS ERA' : state.active ? 'TAKE A BREATHER' : 'READY WHEN YOU ARE';
  $('timer-status').classList.toggle('running', Boolean(running));
  $('timer-caption').textContent = running ? 'Switch categories to save this session and start the next.' : state.active ? 'Switch categories to save this session and stay paused.' : 'A fresh start, whenever you’re ready.';
  const label = running ? 'Ⅱ Pause' : state.active ? '▶ Resume studying' : '▶ Start studying';
  $('toggle-timer').textContent = $('focus-toggle').textContent = label;
  $('toggle-timer').disabled = $('focus-toggle').disabled = corruptStorage;
  $('finish-timer').hidden = $('focus-finish').hidden = !state.active;
  $('finish-timer').disabled = $('focus-finish').disabled = corruptStorage;
  $('focus-caption').textContent = running ? 'Nothing else needs your attention right now.' : state.active ? 'A breath is part of the process.' : 'Whenever you’re ready, begin.';
  $('session-label').textContent = selectedKind === 'act' ? 'ACT PRACTICE' : 'GENERAL STUDY';
  $('focus-kind').textContent = selectedKind === 'act' ? 'ACT practice' : 'General study';
}
function renderProgress(now, range) {
  const total = totals(state, now, range);
  goal('total', total.total, 6 * HOUR); goal('act', total.act, 3 * HOUR);
  const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
  $('week-range').textContent = `${date.format(range[0])} – ${date.format(range[1] - 1)} · ${new Date(range[0]).getFullYear()}`;
  $('week-heading').textContent = offset === 0 ? 'This week' : offset === -1 ? 'Last week' : 'Study week';
  $('next-week').disabled = offset === 0;
  const days = Array.from({ length: 7 }, (_, index) => {
    const start = new Date(range[0]); start.setDate(start.getDate() + index);
    const end = new Date(start); end.setDate(end.getDate() + 1);
    return { start, end, ...totals(state, now, [+start, +end]) };
  });
  const max = Math.max(60_000 * 60, ...days.map(d => d.total));
  $('day-chart').replaceChildren(...days.map(day => {
    const column = document.createElement('div'); column.className = 'day';
    if (now >= +day.start && now < +day.end) column.classList.add('today');
    const name = day.start.toLocaleDateString(undefined, { weekday: 'short' });
    column.setAttribute('aria-label', `${name}: ${friendly(day.total)} total, ${friendly(day.act)} ACT`);
    const label = document.createElement('span'); label.className = 'day-total'; label.textContent = day.total ? friendly(day.total) : '–';
    const track = document.createElement('div'); track.className = 'day-track';
    const bar = document.createElement('div'); bar.className = 'day-bar'; bar.style.height = `${day.total / max * 100}%`;
    for (const [kind, value] of [['general', day.total - day.act], ['act', day.act]]) {
      const part = document.createElement('span'); part.className = kind; part.style.height = `${day.total ? value / day.total * 100 : 0}%`; bar.append(part);
    }
    track.append(bar);
    const dayName = document.createElement('span'); dayName.className = 'day-name'; dayName.textContent = name;
    column.append(label, track, dayName); return column;
  }));
}
let journalWeek;
function renderJournal(range) {
  journalWeek = range[0];
  const entries = state.sessions.map(session => journalEntry(session, range)).filter(Boolean);
  if (!entries.length) {
    $('sessions').innerHTML = '<div class="empty-state"><span class="empty-symbol" aria-hidden="true">↗</span><div><strong>No finished sessions this week. Yet.</strong><p>Start the stopwatch. Your first small win belongs here.</p></div></div>';
    return;
  }
  $('sessions').replaceChildren(...entries.map(({ session, start, elapsed }) => {
    const row = document.createElement('div'); row.className = 'session-row';
    const icon = document.createElement('span'); icon.className = `goal-symbol ${session.kind}`; icon.textContent = session.kind === 'act' ? '✧' : '◷'; icon.setAttribute('aria-hidden', 'true');
    const info = document.createElement('div'); info.className = 'session-info';
    const title = document.createElement('strong'); title.textContent = session.kind === 'act' ? 'ACT practice' : 'General study';
    const date = document.createElement('small'); date.textContent = new Date(start).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    info.append(title, date);
    const time = document.createElement('span'); time.className = 'session-duration'; time.textContent = clock(elapsed);
    const remove = document.createElement('button'); remove.className = 'delete-session'; remove.textContent = '×'; remove.setAttribute('aria-label', `Delete ${title.textContent} session from ${date.textContent}`); remove.disabled = corruptStorage;
    remove.addEventListener('click', () => { deleteId = session.id; $('confirm-dialog').showModal(); $('cancel-delete').focus(); });
    row.append(icon, info, time, remove); return row;
  }));
}
function render() {
  if (state.active) selectedKind = state.active.kind;
  for (const [kind, id] of [['general', 'general-mode'], ['act', 'act-mode']]) {
    $(id).setAttribute('aria-pressed', selectedKind === kind);
    $(id).disabled = corruptStorage;
  }
  $('save-hint').textContent = storageOK ? '● Saved on this device' : '● Not saved — export a backup';
  const now = Date.now(), range = weekBounds(now, offset);
  renderClock(now); renderProgress(now, range); renderJournal(range);
}
function setFocusView(open) {
  if ($('focus-screen').hidden === !open) return;
  $('focus-screen').hidden = !open;
  document.querySelector('main').inert = open; document.querySelector('header').inert = open;
  document.body.style.overflow = open ? 'hidden' : '';
  try {
    if (open) sessionStorage.setItem(FOCUS_KEY, selectedKind);
    else sessionStorage.removeItem(FOCUS_KEY);
  } catch {}
  $(open ? 'exit-focus' : 'focus-mode').focus();
}
function leaveFocus() { setFocusView(false); }
$('toggle-timer').addEventListener('click', toggle); $('focus-toggle').addEventListener('click', toggle);
$('finish-timer').addEventListener('click', finish); $('focus-finish').addEventListener('click', finish);
for (const [kind, id] of [['general', 'general-mode'], ['act', 'act-mode']]) $(id).addEventListener('click', () => {
  if (state.active) {
    if (state.active.kind !== kind) act({ type: 'switch', kind });
  } else {
    selectedKind = kind;
    render();
  }
});
$('prev-week').addEventListener('click', () => { offset--; render(); });
$('next-week').addEventListener('click', () => { offset = Math.min(0, offset + 1); render(); });
$('help').addEventListener('click', () => $('help-dialog').showModal());
document.querySelectorAll('.close-dialog').forEach(button => button.addEventListener('click', () => $('help-dialog').close()));
$('focus-mode').addEventListener('click', () => setFocusView(true));
$('exit-focus').addEventListener('click', leaveFocus);
document.addEventListener('keydown', event => { if (event.key === 'Escape') leaveFocus(); });
$('cancel-delete').addEventListener('click', () => $('confirm-dialog').close());
$('confirm-delete').addEventListener('click', () => { act({ type: 'delete', id: deleteId }); $('confirm-dialog').close(); toast('Session deleted.'); });
$('export').addEventListener('click', () => {
  const data = corruptStorage ? localStorage.getItem(KEY) : JSON.stringify({ ...state, exportedAt: new Date().toISOString() }, null, 2);
  const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = `steady-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 10_000);
});
function markSeen(now = Date.now(), force = false) {
  if (!storageOK || awayFrom !== null || (!force && now - lastSeenWrite < 15_000)) return;
  lastSeenWrite = now;
  try { localStorage.setItem(SEEN_KEY, String(now)); } catch {}
}
function checkAway() {
  if (corruptStorage || !storageOK || awayFrom !== null) return;
  let lastSeen = NaN;
  try { lastSeen = Number(localStorage.getItem(SEEN_KEY)); } catch {}
  const away = awayToConfirm(state, lastSeen);
  if (!away) return;
  awayFrom = lastSeen; awayId = state.active.id; awayAnswered = false;
  const left = new Date(lastSeen).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  $('away-copy').textContent = `Your ${state.active.kind === 'act' ? 'ACT practice' : 'general study'} timer kept running for ${friendly(away)} after Steady was last open (${left}). Should that time count?`;
  $('stop-away').textContent = `Stop it at ${new Date(lastSeen).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
  leaveFocus();
  $('away-dialog').showModal();
}
$('keep-away').addEventListener('click', () => { awayAnswered = true; $('away-dialog').close(); });
$('stop-away').addEventListener('click', () => {
  const at = awayFrom, id = awayId;
  awayAnswered = true;
  $('away-dialog').close();
  if (storageOK) state = readState();
  if (state.active?.id !== id) { render(); return toast('Timer changed in another tab.'); }
  act({ type: 'pause', at });
  toast('Time away removed. Resume or finish when you’re ready.');
});
$('away-dialog').addEventListener('cancel', event => event.preventDefault());
$('away-dialog').addEventListener('close', () => { const answered = awayAnswered; awayFrom = awayId = null; if (answered) markSeen(Date.now(), true); });
window.addEventListener('storage', event => {
  if (event.key === SEEN_KEY && awayFrom !== null && Number(event.newValue) > awayFrom) { awayAnswered = true; return $('away-dialog').close(); }
  if (event.key !== KEY) return;
  state = readState();
  if (awayFrom !== null && (state.active?.id !== awayId || state.active.runningSince == null)) { awayAnswered = true; $('away-dialog').close(); }
  render();
});
let shownSinceSeen = !document.hidden;
function leftView() { if (shownSinceSeen) markSeen(Date.now(), true); shownSinceSeen = false; }
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return leftView();
  shownSinceSeen = true;
  if (storageOK) state = readState();
  render(); checkAway(); markSeen(Date.now(), true);
});
window.addEventListener('pagehide', leftView);
let lastMinute = '';
setInterval(() => {
  const now = Date.now(); renderClock(now);
  if (!document.hidden) {
    if (now - lastSeenWrite > 60_000) checkAway();
    markSeen(now);
  }
  const key = `${Math.floor(now / 1000)}-${offset}`;
  if (lastMinute !== key) {
    const range = weekBounds(now, offset);
    renderProgress(now, range);
    if (journalWeek !== range[0]) renderJournal(range);
    lastMinute = key;
  }
}, 250);
try {
  const kind = sessionStorage.getItem(FOCUS_KEY);
  if (kind === 'act' || kind === 'general') {
    selectedKind = state.active?.kind ?? kind;
    setFocusView(true);
  }
} catch {}
render();
checkAway();
markSeen(Date.now(), true);
