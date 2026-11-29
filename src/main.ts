import './style.css';
import { cardFor, connectHud, type HudActivation } from './hud';
import { roleNames, statusNames, type Change, type State, type VenueItem } from './types';

const app = document.querySelector<HTMLElement>('#app')!;
const hostKeyStorage = 'floorops-event-lead-key';
const backend = (import.meta.env.VITE_FLOOROPS_BACKEND || '').replace(/\/$/, '');
const standalone = import.meta.env.VITE_FLOOROPS_STANDALONE === '1';
const html = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char] ?? char);
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const toId = (value: unknown) => encodeURIComponent(String(value));
let state: State | undefined;
let selectedId: string | undefined;
let key = localStorage.getItem(hostKeyStorage) || '';
let error = '';
let busy = false;
let reading = false;
let generation = 0;
let connected = false;
let renderHud: Awaited<ReturnType<typeof connectHud>> | undefined;
let formState = '';

app.innerHTML = `
  <div class="shell">
    <header class="masthead">
      <div class="brand"><span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>FloorOps <span class="brand-divider"></span><span class="brand-context">Event control</span></div>
      <div class="header-actions"><span class="mode" id="mode">Connecting</span>${standalone ? '' : '<button type="button" data-action="settings" class="icon-button" aria-label="Connection settings">⚙</button>'}</div>
    </header>
    <section class="event-heading">
      <div><p class="eyebrow">ORGANIZER WORKSPACE</p><h1 id="event-name">FloorOps</h1></div>
      <button class="button primary report-button" data-action="open-report">+ Report a change</button>
    </section>
    <section class="signal-bar" aria-label="Event status">
      <div class="health"><i aria-hidden="true"></i><strong id="event-health">Connecting</strong></div>
      <div><span>Active changes</span><strong id="signal-changes">—</strong></div>
      <div><span>Affected activities</span><strong id="signal-impact">—</strong></div>
      <div><span>Publication</span><strong id="signal-release">—</strong></div>
    </section>
    <div id="notice" class="notice" role="status" hidden></div>
    <div class="workspace">
      <section class="panel schedule" aria-labelledby="schedule-heading">
        <header class="panel-head"><h2 id="schedule-heading">Run of show</h2><span id="activity-count" class="small"></span></header>
        <div id="schedule"></div>
      </section>
      <section class="panel changes" aria-labelledby="changes-heading">
        <header class="panel-head"><h2 id="changes-heading">Live changes</h2><span id="change-count" class="small"></span></header>
        <div id="changes"></div>
      </section>
      <aside class="right-column">
        <section class="panel glass-panel" aria-labelledby="glasses-heading">
          <header class="panel-head"><h2 id="glasses-heading">Even G2</h2><span class="small" id="bridge-status">Preview</span></header>
          <div class="lens-frame"><div class="lens" id="lens"></div></div>
          <div class="lens-controls">
            <button class="button compact" data-action="previous" aria-label="Previous change">↑</button>
            <button class="button compact" data-action="next" aria-label="Next change">↓</button>
            <button class="button compact" id="preview-tap" data-action="tap">Tap</button>
          </div>
        </section>
        <section class="panel log-panel" aria-labelledby="log-heading">
          <header class="panel-head"><h2 id="log-heading">Crew timeline</h2><button class="text-button" id="reset" data-action="reset" hidden>Reset demo</button></header>
          <div id="timeline"></div>
        </section>
      </aside>
    </div>
    <dialog id="report-dialog">
      <form id="report-form">
        <header class="dialog-head"><h2>Report a change</h2><button class="icon-button" type="button" data-action="close-report" aria-label="Close">×</button></header>
        <label>Change type<select name="kind"><option value="equipment">Equipment outage</option><option value="room">Room move</option><option value="delay">Schedule delay</option></select></label>
        <div id="report-fields"></div>
        <div class="dialog-actions"><button type="button" class="button" data-action="close-report">Cancel</button><button class="button primary" type="submit">Send for approval</button></div>
      </form>
    </dialog>
    <dialog id="settings-dialog">
      <form id="settings-form">
        <header class="dialog-head"><h2>Event connection</h2><button class="icon-button" type="button" data-action="close-settings" aria-label="Close">×</button></header>
        <label>Event lead key<input type="password" name="key" autocomplete="off"/></label>
        <p class="small">Use the key configured by your event organizer. Local demo mode can run without a key.</p>
        <div class="dialog-actions"><button class="button primary" type="submit">Connect</button></div>
      </form>
    </dialog>
  </div>`;

function availableChanges() {
  const changes = state?.changes.filter((item) => item.status !== 'dismissed') || [];
  return [...changes.filter((item) => item.status !== 'published'), ...changes.filter((item) => item.status === 'published')];
}

function selected() {
  const items = availableChanges();
  return items.find((item) => item.id === selectedId) || items[0];
}

function render() {
  const notice = el('notice');
  notice.textContent = error;
  notice.hidden = !error;
  el('bridge-status').textContent = connected ? 'SDK connected' : 'Browser preview';
  el('mode').textContent = state ? (state.mode === 'demo' ? 'Local demo · simulated Telegram' : 'Telegram connected') : 'Connecting';
  el('reset').hidden = state?.mode !== 'demo';
  const change = selected();
  const card = cardFor(change, state, error);
  el('lens').innerHTML = `<div class="lens-label">${html(card.label)}</div><strong>${html(card.title)}</strong><p>${html(card.detail)}</p><div class="lens-action">${html(card.action)}</div>`;
  el<HTMLButtonElement>('preview-tap').disabled = busy || !card.activation;
  if (renderHud) void renderHud(card).catch((cause) => console.error('FloorOps display:', cause.message));
  if (!state) return;
  el('event-name').textContent = state.event.name;
  el('activity-count').textContent = `${state.event.activities.length} activities`;
  el('change-count').textContent = `${state.changes.filter((item) => !['published', 'dismissed'].includes(item.status)).length} open`;
  const { rooms, equipment, activities } = state.event;
  const active = state.changes.filter((item) => !['published', 'dismissed'].includes(item.status));
  const attention = active.some((item) => item.status === 'blocked');
  const eventHealth = el('event-health');
  eventHealth.parentElement!.dataset.status = attention ? 'blocked' : active.length ? 'active' : 'clear';
  eventHealth.textContent = attention ? 'Recovery needed' : active.length ? 'Crew coordinating' : 'Floor clear';
  el('signal-changes').textContent = String(active.length).padStart(2, '0');
  el('signal-impact').textContent = String(new Set(active.flatMap((item) => item.updates.map((update) => update.id))).size).padStart(2, '0');
  el('signal-release').textContent = active.some((item) => item.status === 'ready') ? 'Ready' : active.length ? 'Waiting on crew' : state.changes.some((item) => item.status === 'published') ? 'Confirmed' : 'No pending update';
  const nameOf = (list: VenueItem[], id: string) => list.find((item) => item.id === id)?.name ?? 'Unassigned';
  const sorted = [...activities].sort((a, b) => a.start.localeCompare(b.start));
  el('schedule').innerHTML = sorted.map((item) => `
    <div class="schedule-row ${active.some((change) => change.updates.some((update) => update.id === item.id)) ? 'affected' : ''}"><time>${html(item.start)}</time><div><strong>${html(item.name)}</strong><span>${html(nameOf(rooms, item.roomId))} · ${html(item.duration)} min</span><span class="equipment">${html(nameOf(equipment, item.equipmentId))}</span></div></div>
  `).join('');
  el('changes').innerHTML = availableChanges().map((item) => changeCard(item, item.id === change?.id)).join('')
    || `<div class="empty"><span class="empty-icon" aria-hidden="true">✓</span><h3>Floor is clear</h3><p>Report an outage, room move, or delay to see who needs to act.</p>
    ${standalone ? '<button class="button primary" data-action="sample-outage">Try a casting outage</button>' : '<button class="button" data-action="open-report">Report a change</button>'}</div>`;
  el('timeline').innerHTML = state.timeline.slice(0, 12).map((entry) => `
    <div class="timeline-row"><span aria-hidden="true"></span><p>${html(entry.text)}<time>${html(new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</time></p></div>
  `).join('') || '<p class="empty-log">Crew updates will appear here.</p>';
}

function changeCard(change: Change, current: boolean) {
  const event = state!.event;
  const affected = change.updates.map((update) => {
    const activity = event.activities.find((item) => item.id === update.id);
    const fallback = change.fallback?.spareId;
    const assignment = (list: VenueItem[], id: string) => list.find((item) => item.id === id)?.name;
    const next = update.start || (update.roomId && assignment(event.rooms, update.roomId)) || ((fallback || update.equipmentId) && assignment(event.equipment, (fallback || update.equipmentId)!));
    return `<div class="impact-row"><b>${html(activity?.start)}</b><span>${html(activity?.name || update.id)}</span><strong>${html(next)}</strong></div>`;
  }).join('');
  const phase = change.status === 'pending' ? 0 : ['working', 'blocked'].includes(change.status) ? 1 : change.status === 'ready' ? 2 : 3;
  const completed = change.status === 'published';
  const steps = ['Decision', 'Crew readiness', 'Attendee update'].map((label, index) =>
    `<li class="${completed || index < phase ? 'complete' : index === phase ? 'current' : ''}"><i aria-hidden="true">${completed || index < phase ? '✓' : index + 1}</i>${label}</li>`).join('');
  const statuses = change.tasks.map((task) => `<div class="task">
      <span class="task-mark ${task.done && change.status !== 'blocked' ? 'done' : ''}" aria-label="${task.done && change.status !== 'blocked' ? 'Ready' : 'Pending'}">${task.done && change.status !== 'blocked' ? '✓' : '·'}</span>
      <div><strong>${html(roleNames[task.role])}</strong><p>${html(task.instruction)}</p></div>
      ${state?.mode === 'demo' && change.status === 'working' && !task.done ? `<button class="button compact" data-action="ack" data-id="${html(change.id)}" data-role="${html(task.role)}" ${busy ? 'disabled' : ''}>Confirm</button>` : ''}
    </div>`).join('');
  let controls = '';
  if (change.status === 'pending') {
    controls = `<button class="button" data-action="dismiss" data-id="${html(change.id)}">Dismiss</button><button class="button primary" data-action="approve" data-id="${html(change.id)}">Approve plan</button>`;
  } else if (change.status === 'ready') {
    controls = `<button class="button primary" data-action="publish" data-id="${html(change.id)}">Publish attendee update</button>`;
  } else if (change.status === 'publishing') {
    controls = `<button class="button" data-action="not-delivered" data-id="${html(change.id)}">Verified absent</button><button class="button primary" data-action="delivered" data-id="${html(change.id)}">Verified in Telegram</button>`;
  }
  if (change.status === 'blocked') {
    controls = `<button class="button" data-action="dismiss" data-id="${html(change.id)}">Dismiss</button>
    ${change.fallback ? `<button class="button primary" data-action="recover" data-id="${html(change.id)}">Approve fallback</button>` : ''}`;
  }
  if (state?.mode === 'demo' && change.proposal.kind === 'equipment' && ['working', 'ready'].includes(change.status)) {
    controls = `<button class="button warning-button" data-action="block" data-id="${html(change.id)}">AV reports spare unavailable</button>${controls}`;
  }
  return `<article class="change-card ${current ? 'selected' : ''}" data-change="${html(change.id)}">
    <div class="change-meta"><span>CHANGE ${html(change.id)} · PLAN ${html(change.round ?? 1)}</span><span class="status ${html(change.status)}">${statusNames[change.status]}</span></div>
    <h3>${html(change.title)}</h3><p class="action-line">${html(change.action)}</p>
    <ol class="change-steps" aria-label="Change progress">${steps}</ol>
    <div class="impact"><div class="impact-title"><span>AFFECTED ACTIVITIES</span><b>${change.updates.length}</b></div>${affected}</div>
    ${change.status === 'blocked' ? `<div class="fallback"><strong>${html(change.fallback?.action || 'No compatible spare available')}</strong>
      <p>Publication is paused. Crew will confirm again for an approved fallback.</p></div>` : `<div class="task-list">${statuses}</div>`}
    ${change.crewReceipt?.error ? `<p class="warning">${html(change.crewReceipt.error)}</p>` : ''}
    <div class="announcement"><span>${change.status === 'published' ? 'ATTENDEE UPDATE' : 'ATTENDEE PREVIEW'}</span><p>${html(change.announcement)}</p>
    ${change.receipt ? `<small>${change.receipt.transport === 'demo' ? 'Local demo receipt' : 'Telegram receipt'} · ${html(change.receipt.messageId)}</small>` : ''}</div>
    ${controls ? `<div class="card-actions">${controls}</div>` : ''}
  </article>`;
}

async function fetchState(path: string, body?: Record<string, unknown>) {
  if (standalone) {
    const { standaloneRequest } = await import('./standalone');
    return standaloneRequest(path, body);
  }
  const response = await fetch(`${backend}/api/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'FloorOps could not reach the event server.');
  return payload as State;
}

async function refresh() {
  if (busy || reading) return;
  reading = true;
  const started = generation;
  try {
    const next = await fetchState('state');
    if (busy || started !== generation) return;
    if (!state) error = '';
    if (JSON.stringify(state) !== JSON.stringify(next)) {
      const priorIds = new Set(state?.changes.map((item) => item.id));
      const newReport = next.changes.find((item) => item.status === 'pending' && !priorIds.has(item.id));
      if (newReport && (!selected() || ['published', 'dismissed'].includes(selected()!.status))) selectedId = newReport.id;
      state = next;
      render();
    }
  } catch (cause) {
    if (!busy && started === generation && !state) {
      error = cause instanceof Error ? cause.message : 'Connection unavailable.';
      render();
    }
  } finally {
    reading = false;
  }
}

async function update(path: string, body: Record<string, unknown> = {}) {
  if (busy) return false;
  busy = true;
  generation++;
  error = '';
  render();
  try {
    state = await fetchState(path, body);
    return true;
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'The request could not be completed.';
    return false;
  } finally {
    busy = false;
    render();
    void refresh();
  }
}

function swipe(direction: number) {
  const items = availableChanges();
  if (!items.length) return;
  const index = items.findIndex((item) => item.id === selected()?.id);
  selectedId = items[(index + direction + items.length) % items.length].id;
  render();
}

function tap(activation = getCard().activation) {
  if (!activation) return;
  const { id, revision, action }: HudActivation = activation;
  void update(`change/${toId(id)}/${action}`, { revision });
}

function selectField(name: string, label: string, list: VenueItem[], selectedId?: string) {
  return `<label>${label}<select name="${name}" required>${list.map((item) =>
    `<option value="${html(item.id)}" ${item.id === selectedId ? 'selected' : ''}>${html(item.name)}</option>`).join('')}</select></label>`;
}

function renderForm(kind: string) {
  if (!state || kind === formState) return;
  formState = kind;
  const { equipment, rooms, activities } = state.event;
  const fields = {
    equipment: selectField('failedId', 'Unavailable equipment', equipment) + selectField('spareId', 'Replacement', equipment, equipment[1]?.id),
    room: selectField('activityId', 'Affected activity', activities) + selectField('roomId', 'Proposed room', rooms, rooms[1]?.id),
    delay: selectField('activityId', 'Affected activity', activities) + '<label>Delay in minutes<input name="minutes" type="number" min="5" max="60" value="10" required/></label>',
  };
  el('report-fields').innerHTML = fields[kind as keyof typeof fields] || '';
}

const reportDialog = el<HTMLDialogElement>('report-dialog');
const settingsDialog = el<HTMLDialogElement>('settings-dialog');
const reportForm = el<HTMLFormElement>('report-form');
const settingsForm = el<HTMLFormElement>('settings-form');
reportForm.addEventListener('change', (event) => {
  if ((event.target as HTMLSelectElement).name === 'kind') renderForm((event.target as HTMLSelectElement).value);
});
reportForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (await update('report', Object.fromEntries(new FormData(reportForm)))) {
    selectedId = state?.changes[0]?.id;
    render();
  }
  reportDialog.close();
  reportDialog.close();
});
settingsForm.addEventListener('submit', (event) => {
  event.preventDefault();
  key = String(new FormData(settingsForm).get('key') ?? '').trim();
  localStorage.setItem(hostKeyStorage, key);
  state = undefined;
  error = '';
  generation++;
  settingsDialog.close();
  render();
  void refresh();
});

app.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-action]');
  if (!button || button.disabled) return;
  const { action, id, role } = button.dataset;
  if (action === 'open-report' && state) {
    formState = '';
    renderForm(String(new FormData(reportForm).get('kind')));
    reportDialog.showModal();
  } else if (action === 'sample-outage') void update('report', { kind: 'equipment', failedId: 'caster-a', spareId: 'caster-b' });
  else if (action === 'close-report') reportDialog.close();
  else if (action === 'settings') {
    (settingsForm.elements.namedItem('key') as HTMLInputElement).value = key;
    settingsDialog.showModal();
  } else if (action === 'close-settings') settingsDialog.close();
  else if (action === 'previous' || action === 'next') swipe(action === 'previous' ? -1 : 1);
  else if (action === 'tap') tap();
  else if (action === 'reset' && confirm('Reset the local demo event?')) {
    selectedId = undefined;
    void update('demo/reset');
  } else if (id && action) {
    const item = state?.changes.find((change) => change.id === id);
    if (!item) return;
    selectedId = id;
    if (action === 'ack' && role) void update(`change/${toId(id)}/ack`, { role, round: item.round ?? 1 });
    if (action === 'block') void update(`change/${toId(id)}/block`, { round: item.round ?? 1 });
    if (['approve', 'recover', 'dismiss', 'publish'].includes(action)) void update(`change/${toId(id)}/${action}`, { revision: item.revision });
    if (['delivered', 'not-delivered'].includes(action)) void update(`change/${toId(id)}/reconcile`, { delivered: action === 'delivered' });
  }
});

const getCard = () => cardFor(selected(), state, error);
void connectHud(tap, swipe, getCard, () => {
  connected = false;
  renderHud = undefined;
  render();
}).then((handler) => {
  connected = true;
  renderHud = handler;
  render();
}).catch((cause) => console.error('FloorOps SDK:', cause.message));

render();
void refresh();
setInterval(() => void refresh(), 850);
