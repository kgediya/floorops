# FloorOps

FloorOps helps an in-person event lead recover from disruptions without opening the crew chat. A Telegram report becomes a plan that shows which activities are affected and who needs to act. The event lead approves it on Even G2. If a spare fails, FloorOps finds a compatible alternative and requires fresh crew confirmations before it can send an attendee update.

The sample event is an XDG Mumbai-style XR showcase with a workshop and two demos that share a casting kit. FloorOps covers equipment replacement, room changes, and schedule delays.

## Run the demo

Try the [no-install browser demo](https://kgediya.github.io/floorops/) or [watch the recording](https://github.com/kgediya/floorops/releases/tag/v0.1.0).

Requires Node.js 22 or newer and npm. The local demo uses simulated Telegram delivery and needs no accounts or credentials.

```bash
npm ci
npm run dev
```

Open [the organizer companion](http://127.0.0.1:5173). To use the native simulator in a second terminal, run:

```bash
npm run simulate
```

1. In the companion, select **Report a change → Equipment outage**. Submit **Cast Kit A** with **Cast Kit B** as the replacement.
2. The simulator shows the proposed spare and both affected demos. Click the simulator's touchpad to approve. The browser preview also has a **Tap** button.
3. Confirm **Floor crew**, then choose **AV reports spare unavailable**. The glasses propose Cast Kit C; tap to approve the fallback. Verify that the floor crew confirmation has cleared.
4. Confirm both roles for plan 2 and tap the simulator to authorize the attendee update. Both demos now use Cast Kit C, and the companion shows a local delivery receipt.
5. To try another workflow, report a move from **Studio A** to **Studio B**, or a delay to the workshop. Swipe among cards. Double tap to exit the G2 app.

Click **Reset demo** to start a fresh local walkthrough.

## Connect a real Telegram test event

FloorOps uses the Bot API through its Node.js server. Set up a private crew group and a separate test channel, then add your bot to both. It needs permission to send messages to the crew group and post to the channel. Use a dedicated bot with no webhook or other long-polling process. There is no need to disable Telegram bot privacy mode.

Copy `.env.example` to `.env`. Set the bot token, both chat IDs, a long random event lead key, and the Telegram user IDs allowed to confirm each role. Multiple IDs for a role are comma-separated. For production use, serve the companion and backend together behind HTTPS. Keep `.env` and event state private. Enter the event lead key using the companion’s connection settings.

The crew can run commands addressed to the bot, for example:

```text
/floorops@YOUR_BOT_USERNAME
/outage@YOUR_BOT_USERNAME caster-a caster-b
/move@YOUR_BOT_USERNAME workshop studio-b
/delay@YOUR_BOT_USERNAME workshop 10
/done@YOUR_BOT_USERNAME 1 av 2
/blocked@YOUR_BOT_USERNAME 1 1
```

Approved changes post a crew message with readiness buttons. Assigned Telegram accounts can confirm their role. For an equipment change, AV can mark the proposed spare unavailable. FloorOps checks the schedule for a compatible alternative, and approving it starts a new confirmation round. The attendee update goes to the configured destination only after everyone confirms that round and the host approves publication. A confirmed Bot API receipt commits the schedule change. If Telegram does not confirm delivery, inspect the attendee channel for the change ID before using the companion’s reconciliation buttons.

Set `FLOOROPS_EVENT_FILE` to your own copy of [server/event.json](server/event.json) and use a new `FLOOROPS_DATA_FILE` for a new event. The current implementation runs as one server process and stores event state in a local JSON file.

## Checks and packaging

```bash
npm test
npm run build
npm start
npm run pack
```

The build serves the companion and backend together. The optional `.ehpk` is a self-contained dry-run of the same workflow. It stores local state, labels the delivery as simulated, and needs no backend. For a live G2 session, use the server-backed app through the official simulator or the [Even Hub QR sideload workflow](https://hub.evenrealities.com/docs/test/local). To package server-backed mode separately, set `VITE_FLOOROPS_BACKEND` to your HTTPS server origin, whitelist that origin in the Even manifest, and set the backend CORS allowlist to match the device WebView. [Even Hub networking](https://hub.evenrealities.com/docs/build/networking)

The demo recording can be regenerated with `npm run build` and `node scripts/record-demo.mjs` on macOS with Chromium for Playwright, ffmpeg, and the Samantha system voice installed. It records the organizer screen and captures actual frames from the official Even Hub simulator.

## Verification and prior work

The automated checks cover impact calculation, stale cards and crew confirmations, fallback and no-fallback cases, conflicting schedules, Telegram message payloads, and uncertain delivery. The official Even Hub simulator demonstration uses simulated crew and attendee messages. The Telegram Bot API adapter is tested with mocked HTTP responses. A real Telegram group/channel and physical G2 hardware require a separate field test.

The event operations concept was informed by public AWE USA, nextReality.festival, Reality Hack at MIT, and XDG Mumbai event materials. FloorOps is an independent prototype. The workspace was empty when implementation began. It uses the official Even Hub SDK, simulator and packaging CLI, the Telegram Bot API, and open-source dependencies listed in `package.json`. No pre-November 23 FloorOps code was reused.

See the [implementation plan](docs/IMPLEMENTATION.md) and [DoraHacks submission copy](submission/DORAHACKS.md).
