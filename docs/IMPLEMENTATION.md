# FloorOps implementation plan

## Objective

Give the roaming lead at an in-person event one place to approve live changes and see whether the affected crew has acted. The pilot models an XDG Mumbai event with concurrent workshop and demo operations. AWE USA informs cross-zone coordination, nextReality.festival informs room changes, and Reality Hack at MIT informs equipment and judging handoffs.

## First release

| Surface | Responsibility |
| --- | --- |
| Organizer companion | Configure rooms and event activities, submit a change, review proposed impacts, and inspect the timeline. |
| Telegram crew group | File a room move, schedule delay, or equipment outage. Confirm assigned tasks using buttons or explicit commands. |
| Even G2 | Read the exact proposed change, approve it with a tap, track pending roles, and explicitly authorize publication after the crew is ready. |
| Telegram attendee channel | Receive the approved announcement after all required acknowledgments. |

## Milestones

1. Model rooms, activities, equipment dependencies, and role assignments. Derive the affected activities and role-specific tasks from each proposal.
2. Put the workflow behind one server. Persist the schedule, current changes, acknowledgments, and timeline. Accept host approval only for the displayed revision. Serialize writes and enforce the publication gate on the server.
3. Build the companion workspace and the G2 screen. Use the official Even Hub SDK, one screen at a time, tap for the primary action, swipes for other active changes, and double tap for system exit.
4. Add the Bot API adapter. Use explicit Telegram bot commands and acknowledgment buttons, an allowlisted crew chat, a separate destination for attendee announcements, and authorized role IDs. Provide an offline demo mode with the same decision flow and clearly marked local message receipts.
5. Verify room and equipment workflows, stale revisions, duplicate acknowledgments, schedule collisions, simulated outbound failures, a production build, and native simulator gestures. Capture and verify a demo under three minutes.
6. Prepare source and setup documentation, the submission copy, a short pitch, API feedback, a demo video, and the optional Even Hub package. Document which integrations and devices were actually verified.

## Data and transitions

Each activity has a room, a schedule, a resource tag, and an owner role. Each change records its target plan, impacted activity IDs, crew tasks, status, and revision. A room move updates the room, a delay updates start times, and an equipment outage replaces the equipment assignment for all affected activities. The destination room, replacement gear, and proposed schedule are validated again before approval and publication.

A proposal advances through Awaiting approval, In progress, Ready to publish, and Published. An equipment plan can enter Blocked if AV flags the spare. FloorOps checks compatible spares against the active schedule. Approving a fallback starts a new crew confirmation round and invalidates old Telegram buttons. Publication waits for all confirmations in the current round. Live sends with an uncertain outcome require operator reconciliation so a retry cannot silently duplicate an attendee announcement. The public schedule is applied only after publication is confirmed. The event timeline records who advanced each step.

## Demo and pilot

Start with a failed casting unit shared by two upcoming XR demos. Approve the spare on G2, then have AV report that the spare is unavailable. Approve a compatible fallback, confirm that old acknowledgments are invalid, collect the new crew confirmations, and publish the updated plan. Verify room changes and delays separately. The recording uses local Telegram simulation, labeled on screen.

For a real pilot, compare the same change against normal group chat. Record elapsed time from report to aligned crew, host phone pickups, and additional messages needed to identify outstanding tasks. Report observed results after the pilot.
