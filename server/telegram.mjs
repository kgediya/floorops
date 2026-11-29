import { roles } from './workflow.mjs';

export class TelegramError extends Error {
  constructor(message, rejected = false) {
    super(message);
    this.rejected = rejected;
  }
}

export function telegramConfig(env) {
  if (!env.TELEGRAM_BOT_TOKEN) return null;
  const config = {
    token: env.TELEGRAM_BOT_TOKEN,
    crew: env.TELEGRAM_CREW_CHAT_ID,
    attendees: env.TELEGRAM_ATTENDEE_CHAT_ID,
    userRoles: Object.fromEntries(Object.keys(roles).map((role) => [
      role, (env[`TELEGRAM_${role.toUpperCase()}_USER_IDS`] || '').split(',').map((id) => id.trim()).filter(Boolean),
    ])),
  };
  if (!config.crew || !config.attendees || config.crew === config.attendees || !env.FLOOROPS_HOST_KEY
    || Object.values(config.userRoles).some((ids) => !ids.length)) {
    throw new Error('Live Telegram needs separate crew and attendee chats, a host key, and each crew role assigned.');
  }
  return config;
}

export function telegramClient(config, apiFetch = fetch) {
  async function call(method, body, timeout = 8000) {
    const response = await apiFetch(`https://api.telegram.org/bot${config.token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    }).catch(() => { throw new TelegramError('Telegram did not confirm the request.'); });
    const payload = await response.json().catch(() => null);
    if (!payload?.ok) {
      const rejected = Boolean(payload?.ok === false && payload.error_code >= 400 && payload.error_code < 500);
      throw new TelegramError(rejected ? `Telegram rejected the request (code ${payload.error_code}).` : 'Telegram did not confirm the request.', rejected);
    }
    return payload.result;
  }

  return {
    call,
    async sendCrew(change) {
      return call('sendMessage', {
        chat_id: config.crew,
        text: [
          `FloorOps #${change.id} · Plan ${change.round ?? 1} · ${change.title}`,
          change.action,
          ...change.tasks.map((task) => `${roles[task.role]}: ${task.instruction}`),
        ].join('\n'),
        reply_markup: {
          inline_keyboard: [
            ...change.tasks.map((task) => [{
              text: `${roles[task.role]} ready`,
              callback_data: `ready:${change.id}:${task.role}:${change.round ?? 1}`,
            }]),
            ...(change.proposal?.kind === 'equipment' ? [[{
              text: 'AV · Spare unavailable',
              callback_data: `blocked:${change.id}:av:${change.round ?? 1}`,
            }]] : []),
          ],
        },
      });
    },
    async sendAttendee(change) {
      const message = await call('sendMessage', {
        chat_id: config.attendees,
        text: `${change.announcement}\nUpdate #${change.id}`,
      });
      const chat = message.chat;
      const link = chat?.username ? `https://t.me/${chat.username}/${message.message_id}` : null;
      return { transport: 'telegram', messageId: message.message_id, link };
    },
  };
}

export function startTelegramPolling(config, client, onCommand, onReady, onBlocked) {
  const roleFor = (id, role) => Object.hasOwn(config.userRoles, role) && config.userRoles[role].includes(String(id));
  const isCrew = (id) => Object.keys(config.userRoles).some((role) => roleFor(id, role));
  const isCrewChat = (chat) => String(chat?.id) === config.crew;
  const reply = (text) => client.call('sendMessage', { chat_id: config.crew, text });
  const help = [
    '/outage FAILED SPARE — equipment outage',
    '/move ACTIVITY ROOM — room change',
    '/delay ACTIVITY MINUTES — schedule delay',
    '/done CHANGE ROLE PLAN — confirm your task',
    '/blocked CHANGE PLAN — AV reports an unavailable spare',
    '/floorops — IDs and commands',
  ].join('\n');

  async function handleUpdate(update) {
    const button = update.callback_query;
    if (button) {
      if (!isCrewChat(button.message?.chat) || !/^(ready|blocked):/.test(button.data || '')) return;
      const [action, id, role, plan] = button.data.split(':');
      let answer;
      try {
        if (!roleFor(button.from.id, role) || (action === 'blocked' && role !== 'av')) {
          await client.call('answerCallbackQuery', { callback_query_id: button.id, text: 'This task is assigned to another role.' });
          return;
        }
        if (action === 'blocked') {
          onBlocked(id, Number(plan), button.from);
          answer = 'Spare marked unavailable. The lead will see the fallback.';
        } else {
          onReady(id, role, Number(plan), button.from);
          answer = 'Readiness recorded.';
        }
      } catch (error) {
        answer = error.status ? error.message : 'Readiness could not be recorded.';
      }
      await client.call('answerCallbackQuery', { callback_query_id: button.id, text: answer.slice(0, 180) });
      return;
    }

    const message = update.message;
    if (!isCrewChat(message?.chat) || !isCrew(message.from?.id) || !message.text?.startsWith('/')) return;
    const [command, a, b, c] = message.text.trim().split(/\s+/);
    const commandName = command.split('@')[0];
    if (!['/outage', '/move', '/delay', '/done', '/blocked', '/floorops'].includes(commandName)) return;
    let answer;
    try {
      if (commandName === '/done') {
        if (!roleFor(message.from?.id, b)) {
          answer = 'This task is assigned to another role.';
        } else {
          onReady(a, b, Number(c || 1), message.from);
          answer = `Readiness recorded for change #${a}.`;
        }
      } else if (commandName === '/blocked') {
        if (!roleFor(message.from?.id, 'av')) {
          answer = 'This action is assigned to AV.';
        } else {
          onBlocked(a, Number(b || 1), message.from);
          answer = `Spare marked unavailable for change #${a}.`;
        }
      } else {
        const result = onCommand(commandName, a, b, message.from, update.update_id);
        answer = result.help ? `${help}\n\n${result.help}` : `Change #${result.id} sent to the event lead for approval.`;
      }
    } catch (error) {
      answer = error.status ? error.message : 'The request could not be recorded.';
    }
    await reply(answer);
  }

  async function poll() {
    let offset;
    while (true) {
      let updates;
      try {
        updates = await client.call('getUpdates', { offset, timeout: 25, allowed_updates: ['message', 'callback_query'] }, 33000);
      } catch (error) {
        console.error('Telegram polling:', error.message);
        await new Promise((resolve) => setTimeout(resolve, 3000));
        continue;
      }
      for (const update of updates) {
        try {
          await handleUpdate(update);
        } catch (error) {
          console.error('Telegram acknowledgment:', error.message);
        }
        offset = update.update_id + 1;
      }
    }
  }

  void poll();
}
