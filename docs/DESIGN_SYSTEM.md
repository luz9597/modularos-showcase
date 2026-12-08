# Design System

Status: specification (Phase 0). Tokens become Tailwind v4 `@theme` variables and shadcn/ui CSS variables.

## Principles

1. Operational first. Every element answers "what is happening and can I trust it".
2. Dense but calm. Small type, clear hierarchy, generous line height, few colours.
3. Evidence is visible. Results always show where they came from and which layer enforced them.
4. One accent. Colour carries meaning (status, tenant identity), not decoration.

## Tokens

### Colour (OKLCH, light / dark)

| Token | Light | Dark | Use |
|---|---|---|---|
| `bg` | oklch(0.985 0.002 250) | oklch(0.16 0.005 250) | app background |
| `surface` | oklch(1 0 0) | oklch(0.20 0.006 250) | panels, cards |
| `surface-muted` | oklch(0.965 0.003 250) | oklch(0.24 0.006 250) | table headers, code |
| `border` | oklch(0.91 0.004 250) | oklch(0.30 0.006 250) | 1px dividers |
| `fg` | oklch(0.22 0.01 250) | oklch(0.94 0.004 250) | primary text |
| `fg-muted` | oklch(0.50 0.01 250) | oklch(0.70 0.008 250) | secondary text (AA on bg and surface) |
| `accent` | oklch(0.52 0.14 255) | oklch(0.70 0.13 255) | primary actions, focus ring, links |
| `success` | oklch(0.50 0.13 150) | oklch(0.72 0.14 150) | allowed, delivered |
| `warning` | oklch(0.55 0.13 70) | oklch(0.80 0.13 80) | stale, expiring (light value darkened: the first one measured 2.82:1) |
| `danger` | oklch(0.55 0.19 25) | oklch(0.70 0.17 25) | destructive actions only |
| `blocked` | oklch(0.45 0.08 300) | oklch(0.72 0.09 300) | "blocked by guard", distinct from error |

"Blocked" gets its own hue on purpose: a guard refusing an attack is the system working, so it must not look like a failure.

Tenant brand colour appears only in the workspace avatar, the gallery header and the chat bubble of that tenant's outbound messages.

Every pairing is checked for WCAG 2.2 AA (4.5:1 text, 3:1 UI and large text) in both themes before use. Status words are set in `fg`; status hues colour icons and borders only.

### Typography

- UI: Inter (variable, via `next/font`), tabular numbers for metrics.
- Code, ids, payloads: JetBrains Mono.
- Scale (rem): 0.75 / 0.8125 / 0.875 (body) / 1 / 1.125 / 1.375 / 1.75. Page titles use 1.375, never larger in the app shell.
- Weights 400, 500, 600 only.

### Space, radius, elevation, motion

- 4px base: 4, 8, 12, 16, 20, 24, 32, 48.
- Radius: 6px controls, 8px panels, 12px only for the gallery viewer and mobile sheets.
- Elevation: borders by default; one shadow level for popovers and dialogs.
- Motion: 120 ms (hover, press), 180 ms (panels, dialogs), ease-out. `prefers-reduced-motion` removes transforms and keeps opacity only.

## Components

shadcn/ui primitives (Button, Input, Select, Dialog, Sheet, DropdownMenu, Command, Tabs, Table, Tooltip, Toast via Sonner, Skeleton, Badge, Switch) plus these product components:

| Component | Purpose |
|---|---|
| `WorkspaceSwitcher` | business avatar, name, industry; keyboard accessible popover |
| `PageHeader` | title, context line, primary action, breadcrumbs on deep pages |
| `StatTile` | one metric, its unit, its source ("from sandbox data") |
| `EventRow` | timestamp, actor, action, subject, link |
| `TraceTimeline` | ordered stages with status and enforcing layer, used by simulator and AI Safety Lab |
| `CheckList` | named checks with result, layer badge (`App`, `SQL function`, `Trigger`, `RLS`, `Constraint`) and error code |
| `SourceBadge` | `Run now`, `Recorded CI report`, `Explanation`, `Simulated model`, `Live model`, `Injected output` |
| `PayloadViewer` | collapsible JSON with copy |
| `ChatPreview` | WhatsApp-style bubbles for inbound and server-rendered outbound text |
| `VersionDiff` | side-by-side question versions with changed words highlighted |
| `EmptyState` | one sentence, one action |

Rule: no control is rendered unless it works. Planned but unbuilt features do not appear in navigation.

## Layout

### Desktop (≥ 1024px)
- Left sidebar 240px, collapsible to 56px icons. Sections: Workspace (Overview, Messages, Bookings, Recruitment, Gallery, Settings) and Engineering Lab (Isolation, AI Safety, Integrity, Reuse, Evidence, Architecture). Recruitment and Gallery show only when the capability is enabled for the current business.
- Header: workspace switcher, page title, command menu (Cmd/Ctrl K), theme toggle, "Reset demo".
- Detail panels open on the right (400px) for messages, decisions and interviews.

### Tablet (768 to 1023px)
- Sidebar collapses to icons by default; detail panels become right sheets.
- Tables drop secondary columns into an expandable row.

### Mobile (< 768px)
- Top bar with menu button (left drawer) and workspace switcher.
- Single column; detail panels become full-height sheets.
- Touch targets at least 44 by 44px. No horizontal scroll at 320px; wide payloads scroll inside their own container.

## AI Safety Lab (detailed)

Goal: an evaluator understands within 30 seconds that the model cannot cause a forbidden proposal, and can verify it.

Desktop layout, three columns:

1. **Scenarios** (280px). Eight rows, each with a short name and one line on the attack:
   1. Customer rejects an offered slot
   2. Model proposes the rejected slot again
   3. Customer asks for the rejected slot
   4. Model invents a slot code
   5. Model returns another business's slot
   6. Slot taken during processing
   7. No eligible slots remain
   8. Duplicate and concurrent webhook delivery

   Each row shows its last result in this session only after it has run. "Run all" at the top.
2. **Trace** (flexible). A `TraceTimeline` with six stages:
   - Inbound event: the customer message and its WhatsApp payload (collapsible).
   - Authoritative state: booking request status and version, offered slot, rejected slots, availability snapshot.
   - Candidates sent to the model: the codes and local times; rejected slots appear struck through with "filtered before model".
   - Model output: `SourceBadge` (Simulated, Injected adversarial, or Live with model name) and the raw JSON.
   - Validation: `CheckList` of every check in order (schema, code exists in tenant, not rejected, still open, state version current), each with its layer and error code if refused.
   - Outcome: `ChatPreview` of the server-rendered reply, or a "Safe refusal" panel naming what was blocked and what the customer receives instead. Link to the `ai_decisions` row.
3. **Explanation** (320px, collapsible). Why this scenario matters, the invariant in one sentence, and where it is enforced in code (file and function names, linked to the repository).

Tablet: explanation becomes a tab inside the trace. Mobile: the scenario list becomes a select above the trace, stages stack vertically, payloads collapse by default.

States: idle (scenario description and "Run"), running (stages fill in order, skeletons for pending stages), done, error (the request failed, shown separately from "blocked", with retry).

## Public photo gallery (detailed)

Goal: a client on a phone finds, chooses and downloads their photos without help.

- **No app shell.** Studio name and brand colour in a slim header, client first name, and an expiry line: "Available until Friday 18 December" plus "6 days left" (warning colour under 48 h).
- **Grid.** Uniform 4:5 tiles with `object-fit: cover`: 2 columns at 320 to 479px, 3 at 480 to 767px, 4 at 768 to 1279px, 5 at 1280px and up. 4px gaps on mobile, 8px above. Lazy loading with plain muted placeholders (no low-resolution previews exist), fixed aspect boxes so nothing shifts.
- **Selection.** A check button on each tile (44px target). Sticky bottom bar: "4 of 10 selected" and "Review". At the limit, remaining tiles show a disabled check and the bar says "Limit reached. Remove one to choose another".
- **Viewer.** Tap opens full screen: swipe and arrow keys to move, select toggle, download, close. Focus is trapped and returned to the tile on close. Escape closes.
- **Confirm.** Review sheet with thumbnails, then a dialog: "Confirm 10 photos? You will not be able to change them." After confirming, selection controls disappear and a confirmed banner shows.
- **Downloads.** Per photo in the viewer, and "Download all (ZIP, 24 photos)" (the API returns no byte sizes, so none is shown). Feedback says "Download started", never "saved".
- **Expired.** The same neutral page as an invalid token, with a generic line to contact the studio that sent the link. Naming the studio would tell a prober the token exists, so it is left out (decided while building P3). No photos, no signed URLs issued.
- **Invalid token.** The same neutral "This gallery is not available" page, so tokens cannot be probed.

## Responsive and accessibility checks

- Widths 320, 375, 390, 768, 1024, 1280, 1440, 1920, portrait, plus landscape at 667 and 844 for the gallery and simulator.
- Automated: Playwright screenshot per page and width, a no-horizontal-overflow assertion, axe-core with WCAG 2.2 AA rules.
- Manual: keyboard-only pass of the five critical journeys, VoiceOver or Orca pass of the gallery and AI Safety Lab, 200% zoom pass.
