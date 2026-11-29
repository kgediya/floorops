import { chromium } from '@playwright/test';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const work = await mkdtemp(join(tmpdir(), 'floorops-video-'));
const out = resolve('submission');
const serverPort = Number(process.env.FLOOROPS_CAPTURE_PORT || 5183);
const simulatorPort = Number(process.env.FLOOROPS_SIM_PORT || 9908);
const url = `http://127.0.0.1:${serverPort}`;
const sim = `http://127.0.0.1:${simulatorPort}`;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const clip = [];
const run = (command, args) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('TELEGRAM_') && !name.startsWith('FLOOROPS_')));
const server = spawn(process.execPath, ['server/index.mjs'], {
  env: { ...cleanEnv, PORT: String(serverPort), FLOOROPS_DATA_FILE: join(work, 'event.json') },
  stdio: 'inherit',
});
let simulator;
let browser;
let context;

async function waitFor(check, title) {
  for (let retry = 0; retry < 40; retry++) {
    const result = await check().catch(() => null);
    if (result) return result;
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${title}`);
}

async function state() {
  const response = await fetch(`${url}/api/state`);
  if (!response.ok) throw new Error(`State: ${response.status}`);
  return response.json();
}

async function sdkTap() {
  const response = await fetch(`${sim}/api/input`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'click' }),
  });
  if (!response.ok) throw new Error('Simulator input failed.');
}

try {
  await mkdir(out, { recursive: true });
  await waitFor(state, 'event server');
  simulator = spawn(resolve('node_modules/.bin/evenhub-simulator'), [url, '--automation-port', String(simulatorPort), '--no-glow'], { stdio: 'inherit' });
  await waitFor(async () => (await fetch(`${sim}/api/ping`)).ok, 'official simulator');
  await sleep(1300);
  browser = await chromium.launch();
  context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: work, size: { width: 1440, height: 900 } },
  });
  const page = await context.newPage();
  const recordingStart = performance.now();
  const video = page.video();
  await page.goto(url);
  await page.getByRole('heading', { name: 'XDG Mumbai · XR Showcase' }).waitFor();
  await page.addStyleTag({ content: `
    #lens {position:relative}
    #capture-glasses {position:absolute;inset:4px;width:calc(100% - 8px);height:calc(100% - 8px);object-fit:contain;background:#081009;border-radius:6px;filter:brightness(1.28);}
    #capture-caption {position:fixed;z-index:20;bottom:26px;left:44px;right:44px;padding:18px 22px;border-radius:10px;background:#15251e;color:#e8f3e8;font-size:18px;line-height:1.3;box-shadow:0 8px 20px #0d1a1940;}
    #capture-caption strong {margin-right:18px;font-size:14px;color:#b9e4af;}
  ` });
  await page.evaluate(() => {
    const screen = document.createElement('img');
    screen.id = 'capture-glasses';
    screen.alt = 'Live screenshot from the official Even Hub Simulator';
    const lens = document.getElementById('lens');
    const restore = () => {
      if (!screen.isConnected) lens.append(screen);
      const status = document.getElementById('bridge-status');
      if (status.textContent !== 'Official simulator') status.textContent = 'Official simulator';
    };
    const observer = new MutationObserver(restore);
    observer.observe(lens, { childList: true });
    restore();
    const caption = document.createElement('aside');
    caption.id = 'capture-caption';
    document.body.append(caption);
  });

  async function screenshot() {
    const response = await fetch(`${sim}/api/screenshot/glasses`);
    if (!response.ok) throw new Error('Simulator screenshot failed.');
    const base64 = Buffer.from(await response.arrayBuffer()).toString('base64');
    await page.locator('#capture-glasses').evaluate((image, value) => {
      image.src = `data:image/png;base64,${value}`;
    }, base64);
  }

  async function beat(heading, caption, narration, action) {
    await screenshot();
    const filename = join(work, `slide-${clip.length}.aiff`);
    run('say', ['-v', 'Samantha', '-r', '172', '-o', filename, narration]);
    const seconds = Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', filename]).trim());
    await page.locator('#capture-caption').evaluate((element, [title, detail]) => {
      const label = document.createElement('strong');
      label.textContent = title;
      element.replaceChildren(label, document.createTextNode(detail));
    }, [heading, caption]);
    clip.push({ filename, offset: Math.round(performance.now() - recordingStart) });
    if (action) {
      await sleep(950);
      await action();
      await sleep(950);
      await screenshot();
    }
    await sleep(Math.max(1250, seconds * 1000 + 400 - (action ? 1900 : 0)));
  }

  await beat('FLOOROPS', 'A casting kit goes down. An organizer needs to keep two demos on time.',
    'One casting kit goes down. Two demos depend on it. Floor Ops helps the roaming organizer recover before either demo has to move.');
  await beat('01 / REPORT', 'One failed casting kit affects two scheduled demos. Telegram is simulated here.',
    'Cast Kit A fails on the demo floor. This local demo simulates Telegram, but the glasses shown at right are the official Even Hub simulator.',
    async () => {
      await page.getByRole('button', { name: '+ Report a change' }).click();
      await sleep(450);
      await page.getByRole('button', { name: 'Send for approval' }).click();
      await page.getByText('Needs approval', { exact: true }).waitFor();
    });
  await beat('02 / APPROVE', 'The G2 shows the spare and the affected demos. A simulator tap approves the plan.',
    'Floor Ops finds both demos that depend on the failed kit. The event lead sees the proposed spare and approves it with one tap on the glasses.',
    async () => {
      await sdkTap();
      await waitFor(async () => (await state()).changes[0]?.status === 'working', 'simulator approval');
    });
  await beat('03 / HANDLE A BLOCKER', 'The demo floor is briefed, but AV discovers that the first spare is unavailable.',
    'The floor crew briefs the teams, but AV reports that the first spare is also unavailable. Floor Ops pauses publication and finds another compatible kit that both demos can use.',
    async () => {
      await page.locator('.task').filter({ hasText: 'demo teams' }).getByRole('button', { name: 'Confirm' }).click();
      await sleep(950);
      await page.getByRole('button', { name: 'AV reports spare unavailable' }).click();
      await page.getByText('Fallback needed', { exact: true }).waitFor();
    });
  const early = await fetch(`${url}/api/change/1/publish`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision: (await state()).changes[0].revision }),
  });
  if (early.status !== 409) throw new Error('Server accepted early publication.');
  await beat('04 / APPROVE THE FALLBACK', 'The host taps on G2 to switch to Kit C. Prior crew confirmations expire.',
    'The lead taps again to use Cast Kit C. The floor crew has to confirm the new setup. A confirmation for the old plan cannot approve the new one.',
    async () => {
      await sdkTap();
      await waitFor(async () => (await state()).changes[0]?.round === 2, 'simulator fallback approval');
      const old = await fetch(`${url}/api/change/1/ack`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'floor', round: 1 }),
      });
      if (old.status !== 409) throw new Error('Server accepted a superseded confirmation.');
    });
  await beat('05 / CLOSE THE LOOP', 'Both roles confirm the new plan. A final G2 tap authorizes the attendee update.',
    'AV confirms Kit C and the floor crew confirms both teams know the new setup. The organizer taps to publish. The attendee update happens only once the crew is ready.',
    async () => {
      await page.locator('.task').filter({ hasText: 'Set up and test' }).getByRole('button', { name: 'Confirm' }).click();
      await sleep(700);
      await page.locator('.task').filter({ hasText: 'demo teams' }).getByRole('button', { name: 'Confirm' }).click();
      await waitFor(async () => (await state()).changes[0].status === 'ready', 'crew readiness');
      await sleep(1500);
      await screenshot();
      await sleep(1800);
      await sdkTap();
      await waitFor(async () => (await state()).changes[0].status === 'published', 'simulator publication');
    });
  if ((await state()).event.activities.filter((item) => item.equipmentId === 'caster-c').length !== 2) {
    throw new Error('Published change did not apply to both demos.');
  }
  await beat('06 / CONFIRM DELIVERY', 'Both demos retain their times. The receipt and timeline show exactly what changed.',
    'Both demos keep their original times and now use Cast Kit C. The organizer sees the updated schedule and a local delivery receipt. The same workflow also covers room moves and schedule delays.');
  await page.screenshot({ path: join(out, 'floorops-preview.png') });
  await writeFile(join(out, 'floorops-g2.png'), Buffer.from(await (await fetch(`${sim}/api/screenshot/glasses`)).arrayBuffer()));
  await context.close();
  context = null;
  const videoFile = await video.path();

  const filters = clip.map(({ offset }, index) => `[${index + 1}:a]adelay=${offset}:all=1[a${index}]`);
  filters.push(`${clip.map((_, index) => `[a${index}]`).join('')}amix=inputs=${clip.length}:normalize=0,apad[narration]`);
  run('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', '-i', videoFile,
    ...clip.flatMap(({ filename }) => ['-i', filename]),
    '-filter_complex', filters.join(';'), '-map', '0:v:0', '-map', '[narration]',
    '-c:v', 'libx264', '-crf', '22', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-shortest',
    '-movflags', '+faststart', join(out, 'floorops-demo.mp4'),
  ]);
  const duration = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(out, 'floorops-demo.mp4')]).trim();
  console.log(`Recorded ${duration}s in submission/floorops-demo.mp4`);
} finally {
  if (context) await context.close();
  if (browser) await browser.close();
  simulator?.kill();
  server.kill();
}
