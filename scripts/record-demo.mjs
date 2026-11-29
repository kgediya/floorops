import { chromium } from '@playwright/test';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const work = await mkdtemp(join(tmpdir(), 'floorops-video-'));
const out = resolve('submission');
const serverPort = Number(process.env.FLOOROPS_CAPTURE_PORT || 5183);
const simulatorPort = Number(process.env.FLOOROPS_SIM_PORT || 9908);
const targetOutput = process.env.FLOOROPS_CAPTURE_NAME || 'floorops-demo';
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
    #capture-glasses {position:absolute;inset:4px;width:calc(100% - 8px);height:calc(100% - 8px);object-fit:contain;background:#050d08;border-radius:6px;filter:brightness(1.38);}
    #capture-caption {position:fixed;z-index:20;bottom:18px;left:35px;right:35px;min-height:54px;padding:15px 18px;display:flex;align-items:center;gap:16px;border:1px solid #3a5268;border-radius:10px;background:#101b2bf7;color:#e6edf7;font-size:17px;line-height:1.3;box-shadow:0 8px 30px #0008;}
    #capture-caption strong {flex-shrink:0;font:700 12px ui-monospace,monospace;letter-spacing:.07em;color:#bff87e;}
    #capture-splash {position:fixed;inset:0;z-index:19;display:grid;place-items:center;text-align:center;background:radial-gradient(ellipse at 50% 55%,#213b4b,#0a101b 60%);color:#f4f8ff;}
    #capture-splash::before {content:"";position:absolute;inset:0;background:repeating-linear-gradient(90deg,transparent 0,transparent 63px,#91bbd00e 64px),repeating-linear-gradient(0deg,transparent 0,transparent 63px,#91bbd00e 64px);mask-image:radial-gradient(ellipse,#000,transparent 80%);}
    #capture-splash article {position:relative;animation:enter .55s ease-out both;max-width:880px;padding:20px}
    #capture-splash .splash-label {font:700 16px ui-monospace,monospace;color:#c1f777;letter-spacing:.16em;}
    #capture-splash h2 {font-size:94px;line-height:1.0;letter-spacing:-.075em;margin:17px 0;color:#f6f9ff;}
    #capture-splash p {color:#b9c9dd;font-size:23px;}
    #capture-splash .splash-flow {display:flex;justify-content:center;gap:22px;margin-top:39px;font:700 14px ui-monospace,monospace;color:#c5efa6;}
    #capture-splash .splash-flow b {border:1px solid #455e69;background:#172b36;padding:10px 14px;border-radius:7px;}
    #capture-focus {position:fixed;right:35px;top:255px;width:550px;z-index:18;padding:13px;border:1px solid #658374;border-radius:14px;background:#10221b;box-shadow:0 22px 70px #000c;animation:enter .24s ease-out both;}
    #capture-focus p {font:700 11px ui-monospace,monospace;letter-spacing:.09em;color:#bdf691;margin-bottom:7px;}
    #capture-focus img {display:block;width:100%;background:#010903;border:1px solid #304838;border-radius:8px;filter:brightness(1.50);}
    #capture-focus[data-tap] {outline:3px solid #b8ee67;}
    @keyframes enter {from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:none}}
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
    const splash = document.createElement('div');
    splash.id = 'capture-splash';
    splash.innerHTML = '<article><div class="splash-label">XDG MUMBAI · EVENT OPERATIONS</div><h2>Two demos.<br>One failed kit.</h2><p>FloorOps for Even G2 and Telegram</p><div class="splash-flow"><b>ASSESS IMPACT</b><b>APPROVE A FIX</b><b>VERIFY DELIVERY</b></div></article>';
    document.body.append(splash);
    const focus = document.createElement('aside');
    focus.id = 'capture-focus';
    focus.hidden = true;
    focus.innerHTML = '<p>EVEN HUB SIMULATOR · NATIVE DISPLAY</p><img alt="Official simulator framebuffer">';
    document.body.append(focus);
  });

  async function screenshot() {
    const response = await fetch(`${sim}/api/screenshot/glasses`);
    if (!response.ok) throw new Error('Simulator screenshot failed.');
    const base64 = Buffer.from(await response.arrayBuffer()).toString('base64');
    await page.locator('#capture-glasses').evaluate((image, value) => {
      image.src = `data:image/png;base64,${value}`;
      document.querySelector('#capture-focus img').src = image.src;
    }, base64);
  }

  async function focus(on) {
    await screenshot();
    await page.locator('#capture-focus').evaluate((element, enabled) => { element.hidden = !enabled; }, on);
  }

  async function visibleTap() {
    await page.locator('#capture-focus').evaluate((element) => element.setAttribute('data-tap', ''));
    await sdkTap();
    await sleep(450);
    await page.locator('#capture-focus').evaluate((element) => element.removeAttribute('data-tap'));
    await screenshot();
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
  await page.locator('#capture-splash').evaluate((element) => element.remove());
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
      await focus(true);
      await sleep(1350);
      await visibleTap();
      await waitFor(async () => (await state()).changes[0]?.status === 'working', 'simulator approval');
      await sleep(950);
      await focus(false);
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
      await focus(true);
      await sleep(1450);
      await visibleTap();
      await waitFor(async () => (await state()).changes[0]?.round === 2, 'simulator fallback approval');
      const old = await fetch(`${url}/api/change/1/ack`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'floor', round: 1 }),
      });
      if (old.status !== 409) throw new Error('Server accepted a superseded confirmation.');
      await sleep(1000);
      await focus(false);
    });
  await beat('05 / CLOSE THE LOOP', 'Both roles confirm the new plan. A final G2 tap authorizes the attendee update.',
    'AV confirms Kit C and the floor crew confirms both teams know the new setup. The organizer taps to publish. The attendee update happens only once the crew is ready.',
    async () => {
      await page.locator('.task').filter({ hasText: 'Set up and test' }).getByRole('button', { name: 'Confirm' }).click();
      await sleep(700);
      await page.locator('.task').filter({ hasText: 'demo teams' }).getByRole('button', { name: 'Confirm' }).click();
      await waitFor(async () => (await state()).changes[0].status === 'ready', 'crew readiness');
      await sleep(1500);
      await focus(true);
      await sleep(1800);
      await visibleTap();
      await waitFor(async () => (await state()).changes[0].status === 'published', 'simulator publication');
      await sleep(1000);
      await focus(false);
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
    '-movflags', '+faststart', join(out, `${targetOutput}.mp4`),
  ]);
  const duration = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(out, `${targetOutput}.mp4`)]).trim();
  console.log(`Recorded ${duration}s in submission/${targetOutput}.mp4`);
} finally {
  if (context) await context.close();
  if (browser) await browser.close();
  simulator?.kill();
  server.kill();
}
