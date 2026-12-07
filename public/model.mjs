export const HOUR = 3_600_000;
const MINUTE = 60_000;
export const emptyState = () => ({ version: 1, sessions: [], active: null });
export function weekBounds(timestamp = Date.now(), offset = 0) {
  const start = new Date(timestamp);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7) + offset * 7);
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return [+start, +end];
}
export function segmentsOf(session, now = Date.now()) {
  return session ? [...session.segments, ...(session.runningSince !== null && session.runningSince !== undefined ? [[session.runningSince, Math.max(session.runningSince, now)]] : [])] : [];
}
export function duration(session, now = Date.now(), range = [-Infinity, Infinity]) {
  return segmentsOf(session, now).reduce((sum, [a, b]) => sum + Math.max(0, Math.min(b, range[1]) - Math.max(a, range[0])), 0);
}
export function journalEntry(session, [from, to]) {
  let start = Infinity, elapsed = 0;
  for (const [a, b] of session.segments) {
    const first = Math.max(a, from), last = Math.min(b, to);
    if (last > first) {
      start = Math.min(start, first);
      elapsed += last - first;
    }
  }
  return elapsed ? { session, start, elapsed } : null;
}
export function totals(state, now = Date.now(), range = weekBounds(now)) {
  return [...state.sessions, ...(state.active ? [state.active] : [])].reduce((result, session) => {
    const ms = duration(session, now, range);
    result.total += ms;
    if (session.kind === 'act') result.act += ms;
    return result;
  }, { total: 0, act: 0 });
}
export function resizeSegments(segments, targetMs) {
  const clean = segments.filter(([a, b]) => b > a);
  if (!clean.length || !Number.isFinite(targetMs) || targetMs <= 0) return [];
  const total = clean.reduce((sum, [a, b]) => sum + (b - a), 0);
  if (targetMs === total) return clean.map(([a, b]) => [a, b]);
  if (targetMs < total) {
    let remaining = targetMs;
    const trimmed = [];
    for (const [a, b] of clean) {
      if (remaining <= 0) break;
      const take = Math.min(b - a, remaining);
      if (take > 0) trimmed.push([a, a + take]);
      remaining -= take;
    }
    return trimmed;
  }
  const extended = clean.map(([a, b]) => [a, b]);
  extended[extended.length - 1][1] += targetMs - total;
  return extended;
}
export function manualSegment(dateStr, durationMs, now = Date.now()) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || '');
  if (!match || !Number.isFinite(durationMs) || durationMs < MINUTE || durationMs > 24 * HOUR) return null;
  const dayStart = +new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 0, 0, 0, 0);
  if (dayStart > now) return null;
  const dayEnd = +new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1, 0, 0, 0, 0);
  const isToday = now >= dayStart && now < dayEnd;
  let start;
  if (isToday) {
    const end = Math.min(now, dayEnd);
    start = Math.max(0, end - durationMs);
  } else {
    const noon = dayStart + 12 * HOUR;
    start = Math.max(dayStart, Math.min(noon, dayEnd - durationMs));
  }
  return [start, start + durationMs];
}
function sortSessions(sessions) {
  return sessions.sort((a, b) => (b.segments[0]?.[0] ?? 0) - (a.segments[0]?.[0] ?? 0));
}
export function transition(state, action, now = Date.now(), id = '') {
  const next = structuredClone(state);
  const stopAt = Number.isFinite(action.at) ? Math.min(action.at, now) : now;
  const pause = () => {
    if (next.active?.runningSince !== null && next.active?.runningSince !== undefined) {
      next.active.segments.push([next.active.runningSince, Math.max(stopAt, next.active.runningSince)]);
      next.active.runningSince = null;
    }
  };
  if (action.type === 'start' && !next.active) next.active = { id, kind: action.kind === 'act' ? 'act' : 'general', segments: [], runningSince: now };
  if (action.type === 'pause') pause();
  if (action.type === 'resume' && next.active && next.active.runningSince === null) next.active.runningSince = now;
  if (action.type === 'discard' && next.active && (!action.id || next.active.id === action.id)) next.active = null;
  const switching = next.active && action.type === 'switch' && ['general', 'act'].includes(action.kind) && next.active.kind !== action.kind;
  const finishing = next.active && action.type === 'finish' && (!action.id || next.active.id === action.id);
  if (next.active && (finishing || switching)) {
    const wasRunning = next.active.runningSince !== null;
    pause();
    const kind = !switching && action.kind ? (action.kind === 'act' ? 'act' : 'general') : next.active.kind;
    let segments = next.active.segments;
    if (!switching && Number.isFinite(action.durationMs) && action.durationMs > 0) {
      segments = resizeSegments(segments, action.durationMs);
      if (!segments.length) segments = [[Math.max(0, now - action.durationMs), now]];
    }
    if (duration({ segments }, now) > 0) {
      next.sessions.unshift({ id: next.active.id, kind, segments });
      sortSessions(next.sessions);
    }
    next.active = switching ? { id, kind: action.kind, segments: [], runningSince: wasRunning ? now : null } : null;
  }
  if (action.type === 'add') {
    const start = Number.isFinite(action.start) && action.start >= 0 ? action.start : Math.max(0, now - (action.durationMs || 0));
    if (Number.isFinite(action.durationMs) && action.durationMs > 0 && action.durationMs <= 24 * HOUR) {
      next.sessions.unshift({ id, kind: action.kind === 'act' ? 'act' : 'general', segments: [[start, start + action.durationMs]] });
      sortSessions(next.sessions);
    }
  }
  if (action.type === 'edit') {
    const target = next.sessions.find(s => s.id === action.id);
    if (target) {
      if (action.kind === 'act' || action.kind === 'general') target.kind = action.kind;
      const validDuration = Number.isFinite(action.durationMs) && action.durationMs > 0 && action.durationMs <= 24 * HOUR;
      if (Number.isFinite(action.start) && action.start >= 0) {
        const len = validDuration ? action.durationMs : duration(target, now);
        if (len > 0) target.segments = [[action.start, action.start + len]];
      } else if (validDuration) {
        const resized = resizeSegments(target.segments, action.durationMs);
        if (resized.length) target.segments = resized;
      }
      sortSessions(next.sessions);
    }
  }
  if (action.type === 'delete') next.sessions = next.sessions.filter(s => s.id !== action.id);
  return next;
}
export function validState(value) {
  const segment = s => Array.isArray(s) && s.length === 2 && s.every(Number.isFinite) && s[0] >= 0 && s[1] >= s[0];
  const session = s => s && typeof s.id === 'string' && ['general', 'act'].includes(s.kind) && Array.isArray(s.segments) && s.segments.every(segment);
  return value?.version === 1 && Array.isArray(value.sessions) && value.sessions.every(session) && (value.active === null || (session(value.active) && (value.active.runningSince === null || (Number.isFinite(value.active.runningSince) && value.active.runningSince >= 0))));
}
export function awayToConfirm(state, lastSeen, now = Date.now(), threshold = HOUR) {
  const since = state.active?.runningSince;
  if (since === null || since === undefined || !Number.isFinite(lastSeen) || lastSeen < since || lastSeen > now) return 0;
  return now - lastSeen >= threshold ? now - lastSeen : 0;
}
export function clock(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
}
export function friendly(ms) {
  if (ms > 0 && ms < 60_000) return '< 1m';
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  return `${Math.floor(minutes / 60) ? `${Math.floor(minutes / 60)}h ` : ''}${minutes % 60}m`;
}
