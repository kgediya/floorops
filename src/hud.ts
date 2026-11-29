import {
  CreateStartUpPageContainer, OsEventTypeList, TextContainerProperty, TextContainerUpgrade, waitForEvenAppBridge,
} from '@evenrealities/even_hub_sdk';
import { roleNames, type Change, type State } from './types';

interface HudCard {
  label: string;
  title: string;
  detail: string;
  action: string;
  activation?: { id: string; revision: number; action: 'approve' | 'recover' | 'publish' };
}
export type HudActivation = NonNullable<HudCard['activation']>;

export function cardFor(change: Change | undefined, state: State | undefined, error: string): HudCard {
  if (!state) {
    return { label: 'FLOOROPS', title: 'Event lead', detail: error || 'Connecting to event…', action: 'Double tap to exit' };
  }
  const mode = state.mode === 'demo' ? 'DEMO' : 'LIVE';
  if (!change) {
    return { label: `FLOOROPS / ${mode}`, title: 'All clear', detail: 'Crew reports will appear here.', action: 'Double tap to exit' };
  }

  const label = `${mode} / CHANGE ${change.id}`;
  const affected = change.updates
    .map((update) => state.event.activities.find((item) => item.id === update.id)?.name)
    .filter(Boolean);
  switch (change.status) {
    case 'pending':
      return {
        label, title: change.title,
        detail: `${change.action}\n${affected.length > 1 ? affected.join(' · ') : change.scope}`,
        action: 'Tap to approve · swipe for more',
        activation: { id: change.id, revision: change.revision, action: 'approve' },
      };
    case 'working': {
      const remaining = change.tasks.filter((task) => !task.done);
      return {
        label, title: 'Crew preparing', detail: `${change.tasks.length - remaining.length}/${change.tasks.length} ready\nWaiting: ${remaining.map((task) => roleNames[task.role]).join(', ')}`,
        action: 'Swipe for other changes',
      };
    }
    case 'blocked':
      return {
        label, title: 'Replacement unavailable',
        detail: change.fallback ? `${change.fallback.action}\nCrew will reconfirm` : 'No compatible spare is available.',
        action: change.fallback ? 'Tap to approve fallback' : 'Review in the companion',
        activation: change.fallback ? { id: change.id, revision: change.revision, action: 'recover' } : undefined,
      };
    case 'ready':
      return {
        label, title: 'Ready to publish', detail: `${change.action}\n${change.tasks.length}/${change.tasks.length} crew roles ready`,
        action: 'Tap to send attendee update',
        activation: { id: change.id, revision: change.revision, action: 'publish' },
      };
    case 'publishing':
      return { label, title: 'Checking delivery', detail: 'Review delivery in the companion.', action: 'Double tap to exit' };
    case 'published':
      return { label, title: state.mode === 'demo' ? 'Demo update published' : 'Attendees updated', detail: `${change.action}\n${change.scope}`, action: 'Swipe for other changes' };
    default:
      return { label, title: 'Change dismissed', detail: change.title, action: 'Swipe for other changes' };
  }
}

const containers = [
  { id: 1, name: 'label', y: 9, height: 44, event: 0, color: 2 },
  { id: 2, name: 'title', y: 55, height: 75, event: 0, color: 0 },
  { id: 3, name: 'detail', y: 133, height: 83, event: 0, color: 1 },
  { id: 4, name: 'action', y: 226, height: 57, event: 1, color: 0 },
] as const;

export async function connectHud(onTap: (activation: HudActivation) => void, onSwipe: (direction: number) => void, getCard: () => HudCard, onClose: () => void) {
  const bridge = await waitForEvenAppBridge();
  const initial = getCard();
  const result = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer({
    containerTotalNum: containers.length,
    textObject: containers.map(({ id, name, y, height, event, color }) => new TextContainerProperty({
      containerID: id,
      containerName: name,
      xPosition: 12,
      yPosition: y,
      width: 552,
      height,
      paddingLength: 2,
      content: initial[name],
      isEventCapture: event,
      textColor: color,
    })),
  }));
  if (result !== 0) throw new Error(`Even Hub startup returned ${result}.`);

  let previous = initial;
  let desired = initial;
  let flushing = false;
  let closed = false;
  let tapTimer: ReturnType<typeof setTimeout> | undefined;
  const unsubscribe = bridge.onEvenHubEvent((event) => {
    const envelope = event.sysEvent ?? event.textEvent;
    if (!envelope || closed) return;
    const type = envelope.eventType ?? OsEventTypeList.CLICK_EVENT;
    if ([OsEventTypeList.SYSTEM_EXIT_EVENT, OsEventTypeList.ABNORMAL_EXIT_EVENT].includes(type)) {
      closed = true;
      clearTimeout(tapTimer);
      unsubscribe();
      onClose();
    } else if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) {
      clearTimeout(tapTimer);
      void bridge.shutDownPageContainer(1);
    } else if (type === OsEventTypeList.SCROLL_TOP_EVENT || type === OsEventTypeList.SCROLL_BOTTOM_EVENT) {
      clearTimeout(tapTimer);
      onSwipe(type === OsEventTypeList.SCROLL_TOP_EVENT ? -1 : 1);
    } else if (type === OsEventTypeList.CLICK_EVENT) {
      clearTimeout(tapTimer);
      const activation = previous.activation;
      if (!flushing && activation) {
        tapTimer = setTimeout(() => {
          if (!flushing && !closed && previous.activation === activation) onTap(activation);
        }, 260);
      }
    }
  });

  async function update(card: HudCard) {
    desired = card;
    if (flushing || closed) return;
    flushing = true;
    try {
      while (!closed && containers.some(({ name }) => previous[name] !== desired[name])) {
        const next = desired;
        for (const { id, name } of containers) {
          if (closed || previous[name] === next[name]) continue;
          const ok = await bridge.textContainerUpgrade(new TextContainerUpgrade({
            containerID: id, containerName: name, content: next[name],
          }));
          if (!ok) throw new Error(`Could not update G2 ${name}.`);
          previous = { ...previous, [name]: next[name] };
        }
        previous = next;
      }
      if (!closed && (
        previous.activation?.id !== desired.activation?.id ||
        previous.activation?.revision !== desired.activation?.revision
      )) previous = desired;
    } finally {
      flushing = false;
    }
  }

  return update;
}
