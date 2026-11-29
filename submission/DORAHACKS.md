# FloorOps · DoraHacks submission

## Form fields

**Project name**

FloorOps

**Track**

Messaging & News

**Special prize**

Best Telegram Integration

**Tagline**

Recover a live event from your glasses. See what broke, approve the fallback, and tell attendees once the crew is ready.

**Short description**

An XR showcase loses the casting kit for two upcoming demos. FloorOps shows the organizer which sessions are affected and coordinates the fix through Telegram. On Even G2, the organizer approves the plan, sees who still needs to act, and authorizes one attendee update. If AV reports that the spare is unavailable, FloorOps finds a compatible fallback and requires the crew to confirm the new plan. The same workflow covers room moves and delays.

**Problem and audience**

Event leads spend the day moving through venues while volunteers, exhibitors, presenters, and front-desk staff work in different places. A single change can require multiple people to act. FloorOps is for the host or floor lead who needs to know what still needs a decision and whether the people responsible have acted.

**How it works**

A small schedule describes activities, their rooms, and shared equipment. FloorOps maps a report to the affected activities and required crew roles. The lead approves on the glasses, and the Bot API sends the crew instructions. FloorOps checks compatible spares against other booked activities. Confirmations belong to a specific plan, so an old Telegram button cannot mark a new plan ready. The backend gates public messages and tracks the delivery receipt.

**Why G2**

A roaming lead can see the next decision while still talking to a guest or crossing the venue. The glasses show a single decision or the remaining blockers. The rest of the team can use Telegram on their existing devices.

**Telegram integration**

The live adapter accepts explicit crew commands in an allowlisted Telegram group and posts readiness buttons to the crew. Only assigned Telegram identities can confirm their role. Attendee messaging uses a separate configured destination and requires an explicit second approval. The recorded demo shows the real G2 simulator against clearly labeled local Telegram simulation. Run instructions in the repo cover the real Bot API connection.

**Demo context**

An XDG Mumbai-style showcase has two demos sharing Cast Kit A. The host approves Kit B on G2. The floor crew starts briefing teams, then AV reports Kit B unavailable. The glasses surface Kit C. A second approval starts fresh confirmations on both tasks. After the crew confirms the fallback, a final G2 tap publishes the update. Both demos retain their original times.

**Prior work disclosure**

No FloorOps code existed in the workspace before this implementation. The Even Hub SDK, CLI, simulator, and Telegram Bot API are existing third-party tools. The app was implemented on November 30 IST within the scheduled submission window when work began. Check DoraHacks for the live submission status.

## Links and assets

- [Public source repository](https://github.com/kgediya/floorops)
- [No-install interactive demo](https://kgediya.github.io/floorops/)
- [Watch the demo](https://kgediya.github.io/floorops/watch/)
- [Demo video MP4](https://github.com/kgediya/floorops/releases/download/v0.2.0/floorops-demo.mp4). If the form requires a video provider, upload the same MP4 to an accepted provider.
- [Optional Even Hub package](https://github.com/kgediya/floorops/releases/download/v0.2.0/floorops.ehpk), a self-contained dry-run.
- Team: add the DoraHacks team members and their handles in the submission form.

## Optional API feature requests

1. Even Hub SDK: add a bridge acknowledgment that identifies the display revision actually visible when a touch event fires.
2. Even Hub SDK: expose same-origin background refresh status so the companion can explain when a wearable card may be stale.
3. Telegram Bot API: allow a client-supplied idempotency key for sendMessage so a timeout can be retried safely without duplicating an announcement.

## Rehearsal scorecard

Run a casting-kit outage in normal crew chat and then with FloorOps using a comparable second scenario. Capture how long it takes for the crew to agree on one plan, how many follow-up messages the host sends, and how often the host looks at their phone. The submitted software demo demonstrates the workflow. A live event pilot is needed to measure operational impact.
