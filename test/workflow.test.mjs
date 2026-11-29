import test from 'node:test';
import assert from 'node:assert/strict';
import preset from '../server/event.json' with { type: 'json' };
import {
  acknowledge, approve, beginPublication, blockReplacement, dismiss, newState, recover, report, settlePublication,
} from '../server/workflow.mjs';

const outage = { kind: 'equipment', failedId: 'caster-a', spareId: 'caster-b' };
const room = { kind: 'room', activityId: 'workshop', roomId: 'studio-b' };

test('an outage finds both dependent demos and requires all crew roles', () => {
  const state = newState(preset);
  const change = report(state, outage, 'Floor crew');
  assert.deepEqual(change.updates.map((update) => update.id), ['demo-01', 'demo-02']);
  assert.throws(() => approve(state, change.id, 2), /Review the current version/);
  approve(state, change.id, 1);
  acknowledge(state, change.id, 'av', 'Crew');
  assert.equal(change.status, 'working');
  assert.throws(() => beginPublication(state, change.id, change.revision), /every assigned role/);
  const revision = change.revision;
  acknowledge(state, change.id, 'av', 'Crew');
  assert.equal(change.revision, revision);
  acknowledge(state, change.id, 'floor', 'Crew');
  assert.equal(change.status, 'ready');
  beginPublication(state, change.id, change.revision);
  assert.equal(state.event.activities[1].equipmentId, 'caster-a');
  settlePublication(state, change.id, { transport: 'demo', messageId: 'demo-1' });
  assert.deepEqual(state.event.activities.slice(1).map((item) => item.equipmentId), ['caster-b', 'caster-b']);
  assert.equal(change.status, 'published');
});

test('a room move assigns check-in and rejects a conflicting schedule', () => {
  const state = newState(preset);
  const move = report(state, room, 'Floor crew');
  assert.deepEqual(move.tasks.map((item) => item.role), ['av', 'floor', 'checkin']);
  assert.throws(() => report(state, { ...room, roomId: 'demo-floor' }, 'Crew'), /Schedule conflict/);
  assert.throws(() => report(state, { kind: 'delay', activityId: 'demo-01', minutes: '10' }, 'Crew'), /Schedule conflict/);
  const delay = report(state, { kind: 'delay', activityId: 'workshop', minutes: 15 }, 'Program');
  assert.equal(delay.action, '14:00 to 14:15');
  approve(state, move.id, move.revision);
  assert.throws(() => approve(state, delay.id, delay.revision), /already affects/);
  dismiss(state, delay.id, delay.revision);
  assert.equal(delay.status, 'dismissed');
});

test('a definite send rejection returns an unchanged schedule to ready status', () => {
  const state = newState(preset);
  const change = report(state, room, 'Floor crew');
  approve(state, change.id, change.revision);
  for (const task of change.tasks) acknowledge(state, change.id, task.role, 'Crew');
  beginPublication(state, change.id, change.revision);
  assert.throws(() => beginPublication(state, change.id, change.revision), /every assigned role/);
  settlePublication(state, change.id, null);
  assert.equal(change.status, 'ready');
  assert.equal(state.event.activities[0].roomId, 'studio-a');
});

test('approval refuses a stale attendee announcement after another change', () => {
  const state = newState(preset);
  const move = report(state, room, 'Floor crew');
  const delay = report(state, { kind: 'delay', activityId: 'workshop', minutes: 15 }, 'Program');
  approve(state, move.id, move.revision);
  for (const task of move.tasks) acknowledge(state, move.id, task.role, 'Crew');
  beginPublication(state, move.id, move.revision);
  settlePublication(state, move.id, { transport: 'demo', messageId: 'demo-1' });
  assert.throws(() => approve(state, delay.id, delay.revision), /File a fresh report/);
});

test('a blocked spare suggests a compatible fallback and invalidates old crew confirmations', () => {
  const state = newState(preset);
  const change = report(state, outage, 'Floor crew');
  approve(state, change.id, change.revision);
  acknowledge(state, change.id, 'floor', 'Crew', 1);
  blockReplacement(state, change.id, 1, 'AV');
  assert.equal(change.status, 'blocked');
  assert.equal(change.fallback.spareId, 'caster-c');
  assert.throws(() => beginPublication(state, change.id, change.revision), /every assigned role/);
  recover(state, change.id, change.revision);
  assert.equal(change.round, 2);
  assert.equal(change.action, 'Use Cast Kit C');
  assert.ok(change.tasks.every((task) => !task.done));
  assert.throws(() => acknowledge(state, change.id, 'av', 'Crew', 1), /superseded/);
  assert.throws(() => blockReplacement(state, change.id, 1, 'AV'), /superseded/);
  acknowledge(state, change.id, 'av', 'Crew', 2);
  acknowledge(state, change.id, 'floor', 'Crew', 2);
  beginPublication(state, change.id, change.revision);
  settlePublication(state, change.id, { transport: 'demo', messageId: 'demo-1' });
  assert.deepEqual(state.event.activities.slice(1).map((item) => item.equipmentId), ['caster-c', 'caster-c']);
});

test('a failed fallback with no compatible spare stops and leaves the schedule unchanged', () => {
  const state = newState(preset);
  const change = report(state, outage, 'Floor crew');
  approve(state, change.id, change.revision);
  blockReplacement(state, change.id, 1, 'AV');
  recover(state, change.id, change.revision);
  blockReplacement(state, change.id, 2, 'AV');
  assert.equal(change.fallback, null);
  assert.throws(() => recover(state, change.id, change.revision), /No fallback/);
  assert.equal(state.event.activities[1].equipmentId, 'caster-a');
});
