import express from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import preset from './event.json' with { type: 'json' };
import { createStore } from './store.mjs';
import { startTelegramPolling, telegramClient, telegramConfig } from './telegram.mjs';
import {
  WorkflowError, acknowledge, approve, beginPublication, blockReplacement, dismiss, lookup, newState, recover, report, settlePublication,
} from './workflow.mjs';

const live = telegramConfig(process.env);
const telegram = live && telegramClient(live);
const hostKey = process.env.FLOOROPS_HOST_KEY;
const configuredEvent = process.env.FLOOROPS_EVENT_FILE ? JSON.parse(readFileSync(process.env.FLOOROPS_EVENT_FILE, 'utf8')) : preset;
const store = createStore(resolve(process.env.FLOOROPS_DATA_FILE || `.data/${live ? 'live' : 'demo'}.json`), () => newState(configuredEvent));
const sending = new Set();
const digest = (value) => createHash('sha256').update(value).digest();
const expectedDigest = hostKey && digest(`Bearer ${hostKey}`);
const crewActor = (user) => `Telegram crew · ${[user.first_name, user.last_name].filter(Boolean).join(' ')}`;

export const app = express();
app.disable('x-powered-by');

app.use('/api', (request, response, next) => {
  const origin = request.get('origin');
  const allowed = (process.env.FLOOROPS_CORS_ORIGINS || '').split(',').map((value) => value.trim());
  if (origin && allowed.includes(origin)) {
    response.set({
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Vary': 'Origin',
    });
    if (request.method === 'OPTIONS') return response.sendStatus(204);
  }
  response.set('Cache-Control', 'no-store');
  if (expectedDigest && !timingSafeEqual(digest(request.get('authorization') || ''), expectedDigest)) {
    return response.status(401).json({ error: 'Enter the event lead key.' });
  }
  if (request.method === 'POST' && !request.is('application/json')) {
    return response.status(415).json({ error: 'Send JSON for this operation.' });
  }
  next();
});
app.use('/api', express.json({ limit: '16kb' }));

function readState() {
  const state = store.read();
  return { ...state, mode: live ? 'telegram' : 'demo' };
}

app.get('/api/state', (_, response) => response.json(readState()));

app.post('/api/report', (request, response) => {
  store.update((state) => report(state, request.body, 'Event crew'));
  response.status(201).json(readState());
});

async function dispatchCrew(change) {
  let receipt = { simulated: true };
  if (telegram) {
    try {
      const message = await telegram.sendCrew(change);
      receipt = { messageId: message.message_id };
    } catch {
      receipt = { error: 'Crew delivery unconfirmed. Verify in Telegram or use /done.' };
    }
  }
  store.update((state) => {
    const current = lookup(state, change.id);
    if (current.round === change.round) current.crewReceipt = receipt;
  });
}

app.post('/api/change/:id/approve', async (request, response) => {
  const change = store.update((state) => approve(state, request.params.id, request.body.revision));
  await dispatchCrew(change);
  response.json(readState());
});

app.post('/api/change/:id/recover', async (request, response) => {
  const change = store.update((state) => recover(state, request.params.id, request.body.revision));
  await dispatchCrew(change);
  response.json(readState());
});

app.post('/api/change/:id/dismiss', (request, response) => {
  store.update((state) => dismiss(state, request.params.id, request.body.revision));
  response.json(readState());
});

app.post('/api/change/:id/ack', (request, response) => {
  if (live) throw new WorkflowError('Use the authorized Telegram crew account to confirm this task.', 403);
  store.update((state) => acknowledge(state, request.params.id, request.body.role, 'Demo crew', request.body.round));
  response.json(readState());
});

app.post('/api/change/:id/block', (request, response) => {
  if (live) throw new WorkflowError('AV reports blocked equipment in Telegram.', 403);
  store.update((state) => blockReplacement(state, request.params.id, request.body.round, 'Demo AV'));
  response.json(readState());
});

app.post('/api/change/:id/publish', async (request, response) => {
  const change = store.update((state) => beginPublication(state, request.params.id, request.body.revision));
  sending.add(change.id);
  try {
    const receipt = telegram
      ? await telegram.sendAttendee(change)
      : { transport: 'demo', messageId: `demo-${change.id}` };
    store.update((state) => settlePublication(state, change.id, receipt));
    response.json(readState());
  } catch (error) {
    if (error.rejected) store.update((state) => settlePublication(state, change.id, null));
    throw new WorkflowError(error.rejected
      ? error.message
      : 'Delivery is uncertain. Check the attendee channel and reconcile from the companion.', 502);
  } finally {
    sending.delete(change.id);
  }
});

app.post('/api/change/:id/reconcile', (request, response) => {
  if (!live || sending.has(request.params.id)) throw new WorkflowError('Publication is still being processed.', 409);
  if (typeof request.body.delivered !== 'boolean') throw new WorkflowError('Specify whether the update was delivered.');
  store.update((state) => settlePublication(state, request.params.id, request.body.delivered
    ? { transport: 'telegram', messageId: 'manually confirmed' }
    : null));
  response.json(readState());
});

app.post('/api/demo/reset', (_, response) => {
  if (live) throw new WorkflowError('Reset is available only in demo mode.', 403);
  store.reset();
  response.json(readState());
});

app.use('/api', (_, response) => response.status(404).json({ error: 'Route not found.' }));
app.use('/api', (error, _request, response, _next) => {
  if (error instanceof WorkflowError) return response.status(error.status).json({ error: error.message });
  if (error.status === 400 || error.status === 413) return response.status(error.status).json({ error: 'Invalid JSON payload.' });
  console.error('FloorOps API:', error.name);
  response.status(500).json({ error: 'FloorOps could not complete that operation.' });
});

if (live) {
  const byCommand = {
    '/outage': (a, b) => ({ kind: 'equipment', failedId: a, spareId: b }),
    '/move': (a, b) => ({ kind: 'room', activityId: a, roomId: b }),
    '/delay': (a, b) => ({ kind: 'delay', activityId: a, minutes: b }),
  };
  startTelegramPolling(
    live,
    telegram,
    (command, a, b, user, updateId) => {
      if (command === '/floorops') {
        const { activities, rooms, equipment } = store.read().event;
        return { help: [
          `Activities: ${activities.map((item) => item.id).join(', ')}`,
          `Rooms: ${rooms.map((item) => item.id).join(', ')}`,
          `Equipment: ${equipment.map((item) => item.id).join(', ')}`,
        ].join('\n') };
      }
      return store.update((state) => {
        const previous = state.changes.find((item) => item.telegramUpdateId === updateId);
        if (previous) return previous;
        const change = report(state, byCommand[command](a, b), crewActor(user));
        change.telegramUpdateId = updateId;
        return change;
      });
    },
    (id, role, round, user) => store.update((state) => acknowledge(state, id, role, crewActor(user), round)),
    (id, round, user) => store.update((state) => blockReplacement(state, id, round, crewActor(user))),
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const port = Number(process.env.PORT || 5173);
  app.use(express.static('dist'));
  app.listen(port, '0.0.0.0', () => console.log(`FloorOps at http://127.0.0.1:${port}`));
}
