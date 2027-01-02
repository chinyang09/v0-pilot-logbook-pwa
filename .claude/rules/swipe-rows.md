---
paths:
  - "components/swipeable-card.tsx"
  - "components/undo-toast.tsx"
  - "lib/utils/undo-toast.ts"
  - "components/flight-list.tsx"
  - "components/ui/settings-row.tsx"
---

# Swipe-to-reveal rows, and deleting in one tap

## Swipe-to-Reveal Rows (`components/swipeable-card.tsx`)

`SwipeableCard` is the single reusable swipe-to-reveal primitive used app-wide
(flight/crew/aircraft lists, the flight form's field rows, and the crew/aircraft
detail rows). Built on **framer-motion** (motion values → no per-frame React
re-renders).

- **Armed on first contact.** An unarmed row has no drag feature, no
  `dragControls` and no action panel — a row is mostly read, and the flight
  form's ~50 of them mounting all that on the tap that opened it was ~800ms at
  a 4× throttle. The first pointerdown (or focus) arms it and is handed to
  `dragControls.start` in a layout effect, so that same touch swipes. The
  content's `x` motion value is bound only while armed (`UNARMED_STYLE`): a
  bound value is a framer frame-loop render for every row as it mounts, and a
  fling mounts a dozen a frame (up to 47ms of a frame at 4×, gone).
- **Gesture:** `drag="x"` with `dragDirectionLock` + `touchAction: "pan-y"` — a
  vertical gesture scrolls the list natively and never fights the horizontal
  swipe. Release settles open on the panel curve (`SPRING`, a 240ms tween) and
  shut on the 180ms exit (`EXIT`); a fast flick opens via velocity.
- **Actions** (`SwipeAction[]`): `onClick` receives the BUTTON's own box, for
  an action that anchors something to it, and the panel closes after every
  tap (`keepOpen` went with the flight card's `…` cascade, Dec 2026). Every
  action FIRES ON THE LIFT (`fireOnPointerUp`, on by default; `false` opts
  out), not on the click: straight after a swipe the click is lost on device,
  so Delete took two taps where an action on the lift took one. The lift
  counts only for a press that STARTED on that button (and that press's own
  click is swallowed: the row gone, it landed on what had moved up under the
  finger, and clearing an approach added one) — a swipe released
  over Delete never deletes — and a keyboard click (`detail === 0`) still
  fires. Rendered
  as **separate CAPSULES on the action surface** (`.control-surface`; a
  destructive one red) that
  **scale/pop in** read straight off the drag (staggered, trailing first — no
  spring of their own) and fill the row height.
  Buttons rest at `opacity 0` when closed so nothing peeks at the edge. The
  trailing button sits **flush** with the card's right edge; the left gap comes
  from `openWidth` via `justify-end` (the panel has no padding, so it collapses
  to true 0 width when closed). `icon` is optional (label-only actions like
  "Clear" are allowed). Destructive **delete/logout** actions are **icon-only**
  app-wide — omit `label` and set `ariaLabel` for accessibility (don't reintroduce
  visible "Delete"/"Revoke" text).
- **Variants:** `variant="card"` (default — standalone rounded card) and
  `variant="row"` (inline divider row inside a grouped `FormSection`). A
  swiped `row` **morphs** into a rounded, lifted card (`bg-secondary`).
- **Dividers** (`separated` prop): inset `.row-divider` pseudo-element (see
  `globals.css`) aligned to the row's `px-4` text, **not** full width. On morph,
  the dividers directly above and below the swiped row fade out via
  `[data-swipe-active]` + `:has(+ …)` rules. The pseudo-element uses `z-index:2`
  so it shows above the `z-[1]` swipeable content (otherwise wrapped/editable
  rows would hide it).
- **Tap vs drag:** a capture-phase guard swallows the click synthesised at the
  end of a drag and closes an open row instead of navigating. On a clean tap with
  no `onClick`, the card focuses a blended inline `input`/`textarea` inside it
  (those inputs are `pointer-events:none` via the `[data-swipe-row] input` rule,
  so a swipe can start over them) with the caret at the END — and once focused
  the field takes pointers again (`:focus`), so a tap moves the caret and a
  hold selects. `focus()` left a textarea's caret at the start, where nothing
  could move it, so remarks could not be deleted (the owner's report).
- **Leading actions** (`leadingActions`): revealed by a swipe RIGHT, out of
  the row's left edge — the flight card's Briefing. Same buttons and rules;
  the drag's right constraint is their width.
- **Multi-card:** opening/tapping one card closes others via the
  `swipe-card-close-others` window event — and a row already shut IGNORES it
  (every row hears it on every swipe start and tap; each used to spring to 0
  and set two states, a screen of re-renders on a swipe's first frame).
- **A press anywhere outside the open row closes it** (`openRow`, one document
  listener; the owner, Nov 2026): the header, the calendar, the page. A press
  on ANOTHER swipeable row (`[data-swipe-card]`) only closes — its click is
  swallowed, so the first tap closes and the second opens, as a native list
  does. While a menu is up (`menu-lock` — the context preview) it owns the taps.
  A TAP on the open row's own content closes it on the LIFT (within
  `TAP_SLOP_PX`), and its click is swallowed — the click straight after a
  swipe is lost on device, so it took two taps on the row itself (the owner's
  report). It is decided at the DOCUMENT, in the same capture listeners as a
  press outside (`selfPress`, then the lift), never by the row's own pointer
  handlers: those still missed the first tap on an iPhone.
- **A tap that drifted is still a tap.** Framer starts a drag at ~3px, so a
  tap on the open row with a few pixels of drift ran `handleDragEnd` AFTER
  the document's lift had closed it, read the row as open and settled it
  open again — "sometimes one tap, sometimes two" on the owner's Pixel. A
  drag that ends within `TAP_SLOP_PX` closes the row.
- **No full-swipe:** there is intentionally **no** "swipe past N% to auto-trigger
  the primary action" behaviour — it was removed. Actions fire only on button tap.

## Destructive Actions: No Confirmation, but Recoverable

Deleting is **one tap**. There is no dialog, no press-and-hold, and no armed
countdown — the undo is `Recently Deleted`, which holds the row for 30 days.

That is a better trade than the countdown it replaced. A timed arm charged you
ten seconds every time you deleted something on purpose, and gave you nothing
at all once the ten seconds were up; a holding area costs nothing on the way
out and is still there tomorrow.

**A locked flight opens its context preview on tap**, not nothing. It cannot be
edited, but a dead tap gave no feedback and no way to READ the entry short of
unlocking it; the preview shows the full detail and carries Unlock in its
action row.

**Every delete says so, with an Undo** (`lib/utils/undo-toast.ts`, rendered by
`UndoToastHost` in the app layout). A row that simply vanished gave no sign the
tap had landed or where the thing went, and a holding area nobody knows about
is not much of an undo. For `UNDO_TOAST_MS` (5s) "TR600 deleted · Undo" sits
above the bottom nav; Undo runs the same `restore*` Recently Deleted uses, plus
the page's own refresh. It is NOT a confirmation — the delete has already
happened — so it does not reopen the countdown question. A new delete path
calls `showUndoToast` after the soft delete succeeds.

The toast behaves like a Material snackbar (design audit, Dec 2026): its timer
is HELD while a finger is on it and while the app is in the background
(`holdUndoToast` / `releaseUndoToast`, counted), it gets at least 1.5s more
once let go, a sideways swipe sends it away, and an Undo that FAILS replaces it
with "Couldn't restore. It's still in the Bin." — it used to close as if the
flight were back.

**"Sign out of all devices"** (`app/(app)/account/page.tsx`) is not a delete:
nothing is recoverable afterwards — the only undo is signing back in on each
device. It asks ONCE, through `appConfirm` (destructive, so it starts on
Cancel, which is the bold answer), saying every device will need to sign in
again (design audit, the owner's call, Dec 2026: "Both cuts"). It was the last
user of a 10-second countdown confirm (`CountdownConfirmButton`,
`useCountdownConfirm`, `HoldProgressBorder`, `SwipeableCard`'s
`holdToConfirm` and the `pending-actions` registry), the one place in the app
that asked you to wait out a timer; all of that is gone. Do not bring a timed
confirm back.

## Files that matter most here

- `components/swipeable-card.tsx` — The single swipe-to-reveal primitive (framer-motion). Used by all lists, the flight form rows, and the crew/aircraft detail rows.
- `components/ui/form-section.tsx` — Shared grouped section card + header.
- `components/ui/settings-row.tsx` — Shared `SettingsRow`/`ToggleRow`/`ReadOnlyRow` (inset divider, blended inline inputs, swipe-to-clear).
- `hooks/use-crew-form.tsx` + `components/crew-form-body.tsx` — Shared crew form state + body (crew detail panel and `[id]` page are thin wrappers).
- `app/globals.css` — `.row-divider` inset divider rules, `[data-swipe-active]` morph rules, and `[data-swipe-row] input` pointer-events rule (changing these affects every swipe row).

## Things to avoid

- Do not re-add swipe "full-swipe to auto-trigger the primary action" to `SwipeableCard` — it was intentionally removed; actions fire only on button tap
- Do not add a delete path without `showUndoToast` after it — the toast is how a one-tap delete tells the user it happened and how to take it back. It runs AFTER the soft delete; it is never a gate in front of one
- Do not put a confirmation in front of a delete — not a dialog, not a hold, not an armed countdown. Deleting is one tap and `Recently Deleted` is the undo (30 days). "Sign out of all devices", which genuinely has no undo, asks once through `appConfirm`; there is no timed confirm anywhere in the app (the countdown machinery was removed, Dec 2026)
- Always pass a **data-derived `id`** to a `SwipeableCard` in a virtualised list — the `useId()` fallback changes when the list recycles the row
- Do not give `SwipeableCard` action panels horizontal padding — the panel must collapse to 0 width when closed (the left gap comes from `openWidth`/`justify-end`), otherwise a sliver of the action button peeks at the card edge
- Do not let a swiped-open row survive a press elsewhere, or let a press on another row both close it and open that row — `openRow` and its document listener in `swipeable-card.tsx`
- Do not fire a swipe action on the CLICK alone — the click straight after a swipe is lost on device (Delete took two taps). Actions fire on the lift (`fireOnPointerUp`, default on), and only for a press that started on the button
- Do not arm a `SwipeableCard` row on pointerdown or on an ordinary focus, and do not leave it armed — it arms on a sideways move past `ARM_SLOP` (the move starts the drag), on focus of its keyboard stand-in only, and disarms once it has settled shut. An armed row carries framer's drag feature AND the layout-projection node drag brings; every render of it then reads the document's scroll, a forced layout of the app — ~210ms of the tap that opened a flight, and once per keystroke in a flight-form row that had been tapped
- Do not leave an unarmed `SwipeableCard` row without its keyboard stand-in. The action panel only mounts once the row is armed, and most rows' content is not focusable, so without the `sr-only` "Show actions" button Tab could never reach Delete or `…`. Focusing it arms the row and hands focus to the first real button a TASK later — the arming render commits inside Tab's own focus change, so a synchronous `focus()` there is overridden and focus lands on `<body>`. The flag is set in the ROOT's `onFocusCapture`, because the stand-in is removed before its own `onFocus` can run
- Do not pass `dragControls` (or `drag`) to an unarmed `SwipeableCard` row — framer mounts its whole drag feature for EITHER prop, and fifty rows of it plus their action panels was ~800ms of the tap that opens a flight. The row arms on first pointerdown/focus and hands that pointerdown to the drag controls, so the first swipe still swipes
- Do not let an action that fires on the lift leave its click behind: what it removed has moved, and the click lands on its neighbour (`swallowClick`)
- Do not put `onClick` on a `SwipeableCard` with no button inside it without `openLabel`
