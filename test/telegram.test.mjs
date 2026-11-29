import test from 'node:test';
import assert from 'node:assert/strict';
import { telegramClient, telegramConfig } from '../server/telegram.mjs';

const config = {
  token: 'test-token',
  crew: '-1001',
  attendees: '-1002',
  userRoles: { av: ['1'], floor: ['2'], checkin: ['3'], program: ['4'] },
};
const change = {
  id: '4',
  round: 2,
  proposal: { kind: 'equipment' },
  title: 'Cast Kit A unavailable',
  action: 'Use Cast Kit B',
  tasks: [{ role: 'av', instruction: 'Test Cast Kit B.' }],
  announcement: 'Both demos remain on schedule.',
};

test('Bot API adapter sends separate crew and attendee messages with receipts', async () => {
  const calls = [];
  const bot = telegramClient(config, async (url, init) => {
    calls.push({ method: url.split('/').at(-1), body: JSON.parse(init.body) });
    return Response.json({ ok: true, result: { message_id: 7, chat: { username: 'test_events' } } });
  });
  await bot.sendCrew(change);
  const receipt = await bot.sendAttendee(change);
  assert.equal(calls[0].body.chat_id, '-1001');
  assert.equal(calls[0].body.reply_markup.inline_keyboard[0][0].callback_data, 'ready:4:av:2');
  assert.equal(calls[0].body.reply_markup.inline_keyboard[1][0].callback_data, 'blocked:4:av:2');
  assert.equal(calls[1].body.chat_id, '-1002');
  assert.equal(calls[1].body.text, 'Both demos remain on schedule.\nUpdate #4');
  assert.deepEqual(receipt, { transport: 'telegram', messageId: 7, link: 'https://t.me/test_events/7' });
});

test('Bot API adapter distinguishes a Telegram rejection from an uncertain timeout', async () => {
  const rejection = telegramClient(config, async () => Response.json({ ok: false, error_code: 403 }, { status: 403 }));
  await assert.rejects(rejection.sendAttendee(change), { rejected: true });
  const timeout = telegramClient(config, async () => { throw new Error('timeout'); });
  await assert.rejects(timeout.sendAttendee(change), { rejected: false });
});

test('live credentials require distinct chats, assigned roles, and a host key', () => {
  assert.equal(telegramConfig({}), null);
  assert.throws(() => telegramConfig({ TELEGRAM_BOT_TOKEN: 'configured' }), /separate crew and attendee chats/);
});
