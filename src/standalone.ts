// The optional .ehpk runs this same workflow locally so reviewers can try it
// without a reachable backend or a Telegram bot token.
import preset from '../server/event.json';
import {
  acknowledge, approve, beginPublication, blockReplacement, dismiss, newState, recover, report, settlePublication,
} from '../server/workflow.mjs';
import type { State } from './types';

const storageKey = 'floorops-standalone-event';
type Draft = ReturnType<typeof newState>;

export async function standaloneRequest(path: string, body: Record<string, unknown> = {}): Promise<State> {
  const saved = localStorage.getItem(storageKey);
  let draft: Draft = saved ? JSON.parse(saved) : newState(preset);
  const [, id, action] = path.split('/').map(decodeURIComponent);
  if (path === 'demo/reset') draft = newState(preset);
  else if (path === 'report') report(draft, body, 'Demo crew');
  else if (action === 'approve') approve(draft, id, body.revision);
  else if (action === 'recover') recover(draft, id, body.revision);
  else if (action === 'dismiss') dismiss(draft, id, body.revision);
  else if (action === 'ack') acknowledge(draft, id, body.role as string, 'Demo crew', Number(body.round));
  else if (action === 'block') blockReplacement(draft, id, Number(body.round), 'Demo AV');
  else if (action === 'publish') {
    beginPublication(draft, id, body.revision);
    settlePublication(draft, id, { transport: 'demo', messageId: `demo-${id}` });
  } else if (path !== 'state') throw new Error('This action is not available in the standalone demo.');
  if (path !== 'state') localStorage.setItem(storageKey, JSON.stringify(draft));
  return { ...draft, mode: 'demo' } as unknown as State;
}
