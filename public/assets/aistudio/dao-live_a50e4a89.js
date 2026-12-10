// dao-live.js — "DAO Live" readout. Shows real telemetry from the DAO platform
// when PHYSICAL mode is active, and feeds the live values into the reactor
// gauges (source LIVE) so every screen renders them. The alarm engine skips
// LIVE-sourced sensors, so out-of-range telemetry can't raise false trips.
import { DAO } from '@shared/src/dao.js';
import { dispatch, scheduleRender } from '@shared/src/reducer.js';
import { ACTION_TYPES as A } from '../constants/actionTypes.js';
import { daoClientForRole } from '@shared/src/dao-api/browser.js';
import { createPoller } from '@shared/src/dao-api/poller.js';
import { normalizeTelemetry, latestByMetric, dedupeAlarmsByCondition } from '@shared/src/dao-api/client.js';
import { keyFor, LIVE_DEVICE_IDS } from '@shared/src/dao-api/sensor-map.js';

let poller = null;
let unsub = null;
let el = null;
let client = null;
let alarmTimer = null;
// Outage bookkeeping (defect P1-2). syncAlarms() console.error'd on EVERY tick,
// so an unreachable backend produced a report every 10 s on top of the
// telemetry poller's own — 328 console errors within 4 s of a clean local load.
// One report per outage now, with a backoff, and a recovery line so the silence
// is not ambiguous.
let alarmFailures = 0;
let alarmReported = false;
const ALARM_INTERVAL_MS = 10_000;
const ALARM_MAX_INTERVAL_MS = 120_000;
let alarmIntervalMs = ALARM_INTERVAL_MS;
let alarmCount = 0;      // raw alarm ROWS the platform reports (events)
let conditionCount = 0;  // distinct conditions after deduplication
let lastState = null;

const DOT = { idle: '#6c757d', connecting: '#d97d06', connected: '#6b7280', error: '#e31a1a' };
const fmtTs = ts => ts ? ts.replace('T', ' ').replace(/\.\d+Z|Z/, ' UTC') : '—';

function tagFor(deviceId, metric) {
  const key = keyFor(deviceId, metric);
  return (key && DAO._s[key]?.tag) || metric;
}

// How many raw alarm rows to pull per sync. Wide on purpose: the platform
// re-raises a standing condition as a new row, so the rows are mostly repeats
// and a narrow window would show a few conditions many times over instead of
// the plant's actual alarm picture. One request per sync either way.
const ALARM_FETCH_LIMIT = '500';

// Pull active platform alarms into the HMI alarm list (SCR-07 / bell badge),
// one row per condition rather than one per re-raise (see
// dedupeAlarmsByCondition). The raw event tally is surfaced separately.
async function syncAlarms() {
  if (!client) return;
  try {
    const res = await client.alarms({ status: 'active', limit: ALARM_FETCH_LIMIT });
    const raw = res.items || [];
    const alarms = dedupeAlarmsByCondition(raw).map(a => ({
      // Identity is the CONDITION, not the platform row: the row id changes on
      // every re-raise, which made a selected alarm jump and would make an
      // acknowledgement land on a row that no longer matters.
      id: `DAO-${a.conditionKey}`,
      // the newest underlying row, kept so an acknowledgement can address the
      // platform's own id (see client.ackAlarm)
      srcId: a.id,
      p: a.severity === 'critical' ? 1 : 2,
      tag: tagFor(a.device_id, a.metric),
      msg: `${a.code}: ${a.value} (soglia ${a.threshold_value})`,
      acked: a.status === 'acknowledged',
      ts: a.raised_at,
      occurrences: a.occurrences,   // within this fetch window only
      firstSeen: a.firstSeen,
    }));
    // Rows matching the query upstream — alarm EVENTS, not distinct problems.
    alarmCount = res.count ?? raw.length;
    conditionCount = alarms.length;
    dispatch(A.SET_DAO_ALARMS, {
      alarms, count: alarmCount, conditions: alarms.length, sampled: raw.length,
    });
    if (lastState) render(lastState);
    if (alarmFailures) {
      // say so once: a card that silently starts working again leaves the
      // operator unsure whether what they are looking at is live
      console.warn(`[dao-live] alarm sync ripristinato dopo ${alarmFailures} tentativi falliti`);
      dispatch(A.LOG, { msg: `DAO: sincronizzazione allarmi ripristinata dopo ${alarmFailures} tentativi` });
    }
    alarmFailures = 0;
    alarmReported = false;
    alarmIntervalMs = ALARM_INTERVAL_MS;
    scheduleRender();
  } catch (e) {
    alarmFailures += 1;
    alarmIntervalMs = Math.min(alarmIntervalMs * 2, ALARM_MAX_INTERVAL_MS);
    if (!alarmReported) {
      alarmReported = true;
      console.warn('[dao-live] alarm sync non disponibile:', e.message,
        '— nuovi tentativi con backoff, nessun ulteriore log fino al ripristino');
    }
  } finally {
    // self-rescheduling, so the backoff applies (a fixed setInterval cannot)
    if (alarmTimer !== null) {
      clearTimeout(alarmTimer);
      alarmTimer = setTimeout(syncAlarms, alarmIntervalMs);
    }
  }
}

function ensureEl() {
  if (el) return el;
  el = document.createElement('div');
  el.id = 'dao-live';
  el.className = 'fixed bottom-3 right-3 z-[150] bg-white border border-[rgba(0,0,0,.15)] shadow-lg text-[#212529] hidden';
  document.body.appendChild(el);
  return el;
}

// Compact connection chip — the live values now render on the reactor gauges
// themselves (source LIVE / Misurato), so this only reports the DAO link state.
function render(state) {
  const e = ensureEl();
  lastState = state;
  const live = state.readings.length;
  const err = state.lastError ? ` · ${state.lastError.status ?? ''} ${state.lastError.message}` : '';
  // "N alarms" here used to print the platform's raw row count, so the chip
  // claimed ~79 000 alarms while the plant had a couple of dozen problems: the
  // platform re-raises a standing condition as a new row, so that figure is log
  // volume, not plant state. Only the deduplicated condition count is shown;
  // the raw tally moves to the hover title, where it is available for diagnosis
  // without reading as an alarm count.
  const label = state.status === 'connected'
    ? `${live} metrics live · ${conditionCount} alarm condition${conditionCount === 1 ? '' : 's'}`
    : state.status === 'connecting' ? 'connecting…' : state.status + err;
  const labelTitle = state.status === 'connected'
    ? `${conditionCount} distinct alarm conditions · ${alarmCount} raw alarm rows upstream `
      + '(the platform re-raises a standing condition as a new row, so the raw count '
      + 'is not a count of problems)'
    : '';
  e.innerHTML = `
    <div class="flex items-center gap-2 px-3 py-1.5 border-b border-[rgba(0,0,0,.08)]">
      <span style="width:8px;height:8px;border-radius:9999px;background:${DOT[state.status] ?? '#6c757d'};display:inline-block"></span>
      <span class="text-[11px] font-bold uppercase tracking-wider">DAO Live — ${state.role ?? ''}</span>
      <span class="ml-1 text-[9px] px-1.5 py-0.5 border border-[rgba(107,114,128,.3)] text-[#6b7280] uppercase">Misurato</span>
    </div>
    <div class="px-3 py-1 text-[10px] text-[#6c757d] flex items-center justify-between gap-3">
      <span class="truncate" title="${labelTitle.replace(/"/g, '&quot;')}">${label}</span>
      <span class="shrink-0 tabular-nums">${fmtTs(state.lastPollTs)}</span>
    </div>
    <div class="px-3 py-0.5 pb-1.5 text-[9px] text-[#adb5bd]">77.81.226.61/dao · api-service</div>`;
}

function applyToGauges(readings) {
  let applied = false;
  for (const rd of readings) {
    const key = keyFor(rd.deviceId, rd.metric);
    if (key && typeof rd.value === 'number') { DAO.setLive(key, rd.value); applied = true; }
  }
  if (applied) {
    dispatch(A.TICK, { snapshot: DAO.snapshot() });
    scheduleRender();
  }
  return applied;
}

// Persist / restore the last live snapshot so a refresh shows real values
// immediately (no flash of the nominal simulation before the first poll lands).
function cacheLive(readings) {
  try { localStorage.setItem('dao:lastLive', JSON.stringify(readings)); } catch { /* quota/private mode */ }
}
export function restoreCachedLive() {
  try {
    const raw = localStorage.getItem('dao:lastLive');
    if (raw) applyToGauges(JSON.parse(raw));
  } catch { /* ignore malformed cache */ }
}

// One-shot fetch at app startup (before login) so first data is already live by
// the time a role is picked — covers the empty-cache case with no nominal flash.
export async function prewarmDaoLive() {
  try {
    const { client } = daoClientForRole('OL');
    for (const id of LIVE_DEVICE_IDS) {
      const page = await client.telemetry({ device_id: id, limit: '200' });
      const readings = [...latestByMetric(page.items).values()].map(normalizeTelemetry);
      if (applyToGauges(readings)) cacheLive(readings);
    }
  } catch { /* stay on cache/sim until the login poll connects */ }
}

export function startDaoLive(role) {
  const r = ['OL', 'OD', 'AS'].includes(role) ? role : 'OL';
  ensureEl().classList.remove('hidden');
  restoreCachedLive();  // seed the gauges with the last live snapshot before the first poll
  client = daoClientForRole(r).client;
  poller = createPoller({
    client, devices: LIVE_DEVICE_IDS, intervalMs: 5000,
    // one line per outage; the poller itself stays silent and backs off
    onUnavailable: err => console.warn(
      '[dao-live] telemetria DAO non raggiungibile:', err.message,
      '— la HMI resta sui dati simulati, nuovi tentativi con backoff'),
  });
  unsub = poller.subscribe(s => {
    if (applyToGauges(s.readings)) cacheLive(s.readings);
    render({ ...s, role: r });
  });
  render({ ...poller.getState(), role: r });
  poller.start();
  // a sentinel so the finally-block in syncAlarms knows the loop is live and
  // may re-arm itself (it must not start a loop after stopDaoLive)
  alarmTimer = setTimeout(() => {}, 0);
  syncAlarms();
}

export function stopDaoLive() {
  if (poller) poller.stop();
  if (alarmTimer) { clearTimeout(alarmTimer); alarmTimer = null; }
  alarmFailures = 0;
  alarmReported = false;
  alarmIntervalMs = ALARM_INTERVAL_MS;
  if (unsub) { unsub(); unsub = null; }
  poller = null;
  client = null;
  alarmCount = 0;
  conditionCount = 0;
  DAO.clearLive();
  dispatch(A.SET_DAO_ALARMS, { alarms: [], count: 0 });
  scheduleRender();
  if (el) el.classList.add('hidden');
}
