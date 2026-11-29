export const roles = { av: 'AV', floor: 'Floor crew', checkin: 'Check-in', program: 'Program' };

export class WorkflowError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function requireValue(condition, message, status) {
  if (!condition) throw new WorkflowError(message, status);
}

const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const timeLabel = (value) => [Math.floor(value / 60), value % 60].map((item) => String(item).padStart(2, '0')).join(':');
const find = (items, id) => items.find((item) => item.id === id);
const active = (change) => ['working', 'ready', 'publishing', 'blocked'].includes(change.status);

export function newState(event) {
  return { event: structuredClone(event), changes: [], timeline: [], nextId: 1, unavailableEquipment: [] };
}

function log(state, text) {
  state.timeline.unshift({ text, at: new Date().toISOString() });
}

function validateSchedule(activities) {
  for (const item of activities) {
    const start = minutes(item.start);
    requireValue(start + item.duration <= 1440, 'The change would run past the end of the event day.', 409);
    for (const other of activities) {
      if (other.id <= item.id) continue;
      const otherStart = minutes(other.start);
      const overlaps = start < otherStart + other.duration && otherStart < start + item.duration;
      if (!overlaps) continue;
      const sameResource = item.equipmentId && item.equipmentId === other.equipmentId;
      requireValue(
        item.roomId !== other.roomId && !sameResource,
        `Schedule conflict between ${item.name} and ${other.name}.`,
        409,
      );
    }
  }
}

function runPlan(activities, updates) {
  return activities.map((item) => {
    const patch = find(updates, item.id);
    return patch ? { ...item, ...patch } : item;
  });
}

function makePlan(event, proposal) {
  const { activities, rooms, equipment } = event;
  const activity = find(activities, proposal.activityId);
  switch (proposal.kind) {
    case 'equipment': {
      const failed = find(equipment, proposal.failedId);
      const spare = find(equipment, proposal.spareId);
      requireValue(failed && spare && failed.id !== spare.id, 'Choose a failed unit and a different spare.');
      requireValue(failed.type === spare.type, 'Choose a spare with the same equipment type.');
      const affected = activities.filter((item) => item.equipmentId === failed.id);
      requireValue(affected.length, 'There are no activities assigned to that equipment.');
      return {
        title: `${failed.name} unavailable`,
        action: `Use ${spare.name}`,
        scope: `${affected.length} demos affected`,
        updates: affected.map((item) => ({ id: item.id, equipmentId: spare.id })),
        tasks: [
          ['av', `Set up and test ${spare.name}.`],
          ['floor', `Confirm ${affected.length} demo teams know the updated setup.`],
        ],
        announcement: `Demo update: ${affected.map((item) => `${item.name} at ${item.start}`).join(' and ')} are confirmed on the published schedule following an equipment swap.`,
      };
    }
    case 'room': {
      const room = find(rooms, proposal.roomId);
      requireValue(activity && room && activity.roomId !== room.id, 'Choose an activity and a different room.');
      const currentRoom = find(rooms, activity.roomId);
      return {
        title: `Move ${activity.name}`,
        action: `${currentRoom.name} to ${room.name}`,
        scope: '1 activity affected',
        updates: [{ id: activity.id, roomId: room.id }],
        tasks: [
          ['av', `Confirm the setup in ${room.name}.`],
          ['floor', `Update signs to ${room.name}.`],
          ['checkin', `Brief check-in on directions to ${room.name}.`],
        ],
        announcement: `Venue update: ${activity.name} at ${activity.start} will take place in ${room.name}.`,
      };
    }
    case 'delay': {
      const delay = Number(proposal.minutes);
      requireValue(activity && Number.isInteger(delay) && delay >= 5 && delay <= 60, 'Choose an activity and a delay of 5 to 60 minutes.');
      const start = minutes(activity.start) + delay;
      requireValue(start < 1440, 'The new start would be after midnight.');
      const newTime = timeLabel(start);
      return {
        title: `Delay ${activity.name}`,
        action: `${activity.start} to ${newTime}`,
        scope: '1 activity affected',
        updates: [{ id: activity.id, start: newTime }],
        tasks: [
          ['program', `Confirm the presenter for ${newTime}.`],
          ['floor', `Update the on-site running order to ${newTime}.`],
        ],
        announcement: `Schedule update: ${activity.name} will start at ${newTime} in ${find(rooms, activity.roomId).name}.`,
      };
    }
    default:
      throw new WorkflowError('Choose a supported change type.');
  }
}

function checkConflict(state, plan, ownId) {
  let forecast = state.event.activities;
  for (const change of state.changes.filter((item) => item.id !== ownId && active(item))) {
    requireValue(
      change.updates.every((update) => !find(plan.updates, update.id)),
      'An approved change already affects one of these activities.',
      409,
    );
    if (change.status !== 'blocked') forecast = runPlan(forecast, change.updates);
  }
  validateSchedule(runPlan(forecast, plan.updates));
}

function checkEquipment(state, plan) {
  requireValue(
    plan.updates.every((update) => !update.equipmentId || !state.unavailableEquipment?.includes(update.equipmentId)),
    'The selected replacement is marked unavailable.',
    409,
  );
}

const taskList = (plan) => plan.tasks.map(([role, instruction]) => ({ role, instruction, done: false }));

export function report(state, proposal, actor) {
  requireValue(proposal && typeof proposal === 'object' && !Array.isArray(proposal), 'Send a change proposal.');
  const plan = makePlan(state.event, proposal);
  checkEquipment(state, plan);
  checkConflict(state, plan);
  const change = {
    ...plan,
    id: String(state.nextId++),
    revision: 1,
    round: 1,
    proposal,
    status: 'pending',
    tasks: taskList(plan),
    reportedBy: actor,
  };
  state.changes.unshift(change);
  log(state, `${actor} reported ${change.title}.`);
  return change;
}

export function lookup(state, id) {
  const change = find(state.changes, id);
  requireValue(change, 'Change not found.', 404);
  return change;
}

function verifyRevision(change, revision) {
  requireValue(change.revision === revision, 'This card changed. Review the current version.', 409);
}

export function approve(state, id, revision) {
  const change = lookup(state, id);
  verifyRevision(change, revision);
  requireValue(change.status === 'pending', 'This change has already been reviewed.', 409);
  const fresh = makePlan(state.event, change.proposal);
  requireValue(
    ['title', 'action', 'scope', 'announcement', 'updates'].every((key) => JSON.stringify(fresh[key]) === JSON.stringify(change[key])),
    'The schedule changed after this report. File a fresh report.',
    409,
  );
  checkConflict(state, fresh, id);
  checkEquipment(state, fresh);
  if (change.proposal.kind === 'equipment') {
    state.unavailableEquipment ??= [];
    if (!state.unavailableEquipment.includes(change.proposal.failedId)) state.unavailableEquipment.push(change.proposal.failedId);
  }
  change.status = 'working';
  change.revision++;
  log(state, `Event lead approved change #${id}. Crew tasks assigned.`);
  return change;
}

export function acknowledge(state, id, role, actor, round = 1) {
  const change = lookup(state, id);
  requireValue((change.round ?? 1) === round, 'That crew instruction was superseded. Use the latest plan.', 409);
  const task = change.tasks.find((item) => item.role === role);
  requireValue(task, 'This role has no task for that change.', 404);
  requireValue(change.status !== 'blocked', 'The current plan is blocked and needs a fallback.', 409);
  if (task.done) return change;
  requireValue(change.status === 'working', 'This task is no longer open.', 409);
  task.done = true;
  task.by = actor;
  change.revision++;
  log(state, `${roles[role]} confirmed change #${id}.`);
  if (change.tasks.every((item) => item.done)) {
    change.status = 'ready';
    log(state, `All crew roles ready for change #${id}.`);
  }
  return change;
}

function findFallback(state, change) {
  const failed = find(state.event.equipment, change.proposal.failedId);
  for (const item of state.event.equipment) {
    if (item.id === failed.id || item.type !== failed.type || state.unavailableEquipment.includes(item.id)) continue;
    const proposal = { ...change.proposal, spareId: item.id };
    const plan = makePlan(state.event, proposal);
    try {
      checkConflict(state, plan, change.id);
      return { ...plan, proposal, spareId: item.id };
    } catch (error) {
      if (!(error instanceof WorkflowError)) throw error;
    }
  }
  return null;
}

export function blockReplacement(state, id, round, actor) {
  const change = lookup(state, id);
  requireValue((change.round ?? 1) === round, 'That crew instruction was superseded. Use the latest plan.', 409);
  requireValue(change.proposal.kind === 'equipment' && ['working', 'ready'].includes(change.status),
    'Only the current equipment plan can be blocked.', 409);
  state.unavailableEquipment ??= [];
  if (!state.unavailableEquipment.includes(change.proposal.spareId)) state.unavailableEquipment.push(change.proposal.spareId);
  change.status = 'blocked';
  change.revision++;
  const fallback = findFallback(state, change);
  change.fallback = fallback ? { spareId: fallback.spareId, action: fallback.action } : null;
  log(state, `${actor} blocked ${change.action.replace('Use ', '')} for change #${id}.`);
  return change;
}

export function recover(state, id, revision) {
  const change = lookup(state, id);
  verifyRevision(change, revision);
  requireValue(change.status === 'blocked' && change.fallback, 'No fallback is ready for approval.', 409);
  const next = findFallback(state, change);
  requireValue(next?.spareId === change.fallback.spareId, 'Fallback availability changed. Review a new proposal.', 409);
  const { spareId, ...plan } = next;
  Object.assign(change, plan, {
    status: 'working', fallback: null, tasks: taskList(plan),
    revision: change.revision + 1, round: (change.round ?? 1) + 1,
  });
  delete change.crewReceipt;
  log(state, `Event lead approved fallback plan ${change.round} for change #${id}. Crew must confirm again.`);
  return change;
}

export function beginPublication(state, id, revision) {
  const change = lookup(state, id);
  verifyRevision(change, revision);
  requireValue(change.status === 'ready', 'Publication requires confirmation from every assigned role.', 409);
  checkConflict(state, change, id);
  checkEquipment(state, change);
  validateSchedule(runPlan(state.event.activities, change.updates));
  change.status = 'publishing';
  change.revision++;
  log(state, `Event lead authorized publication for change #${id}.`);
  return change;
}

export function settlePublication(state, id, receipt) {
  const change = lookup(state, id);
  requireValue(change.status === 'publishing', 'This change has no pending publication.', 409);
  if (receipt) {
    state.event.activities = runPlan(state.event.activities, change.updates);
    change.status = 'published';
    change.receipt = receipt;
    log(state, `Attendee update confirmed for change #${id}.`);
  } else {
    change.status = 'ready';
    log(state, `Attendee update for change #${id} was not sent. Ready to retry.`);
  }
  change.revision++;
  return change;
}

export function dismiss(state, id, revision) {
  const change = lookup(state, id);
  verifyRevision(change, revision);
  requireValue(['pending', 'blocked'].includes(change.status), 'Only pending or blocked proposals can be dismissed.', 409);
  change.status = 'dismissed';
  change.revision++;
  log(state, `Event lead dismissed change #${id}.`);
  return change;
}
