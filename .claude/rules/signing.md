---
paths:
  - "lib/signing/**"
  - "app/sign/**"
  - "app/api/sign/**"
  - "app/api/signatures/**"
  - "components/signing/**"
  - "components/signature-*.tsx"
  - "components/signed-since.tsx"
  - "lib/utils/signed-figures.ts"
  - "components/flight-form/*signature*"
  - "hooks/data/use-sign-requests.ts"
  - "lib/utils/signature-vector.ts"
  - "lib/utils/signer.ts"
---

# A captain's signature, in person and by link

## Signing by link (`lib/signing/`, 30 Dec 2026)

The owner: "I need to be able to send to people who have yet to sign my logbook …
they would likely not have an account … secure enough not for anyone to access,
yet easy enough … they need to add their licence number and sign as well." 104 of
the owner's PIC U/S sectors, under 50 captains, were unsigned.

| | Rule |
|---|---|
| sent from | Summary › Not Signed Yet, each captain (**Send to Sign**), and a flight's own form under its signature row (`SendFlightRow`; not a flight ahead, signed or locked). `SendToSign`: who, which flights, what it opens with, then the message itself before it goes (Copy / Share). Queued edits are pushed first (`makeSignLink`): the server is what the captain reads |
| the link | `/sign/<192 random bits>` (`signPath`, one page by a rewrite). It stood after a `#` until 31 Dec 2026: Telegram's preview card opens the address its own server was answered at, which never has the `#`, so the card said "Nothing to Open" and only the text above it worked (links sent that way still open: `tokenOf`). So it is in our request log; by itself it opens nothing, sends no referrer, and the worker never keeps it. Only its SHA-256 is kept (`signatureRequests`), so **Send Again** makes a new one, which takes the place of any it covers. 14 days, **Take Back** at any time |
| in person | the licence number is needed there too (the owner, 31 Dec 2026): Save asks for it and keeps what is drawn (`licenceProblem`, `signature-canvas.tsx`); it goes on their card, so once |
| opens with | the signer's STAFF NUMBER, off their crew card (every one of those 50 has it): nothing for the pilot to pass on. A card without one gets a six-digit code, sent apart from the link. Five wrong ones lock it; a try is counted BEFORE it is compared (30 at once: 5 compared), and the hash is salted with the link's own secret |
| reaches | the flights it was made for, of that pilot, and nothing else; read LIVE, so one put right is signed on the same link. In full (`entryOf`), never the remarks |
| the page | `app/sign`, `components/signing/sign-page.tsx`, a flight a card (`entry-card.tsx`): none of the app's machinery runs there (`isSignPath`: no sign-in guard or passkey sheet, no service worker, no database, zoom allowed). A card is in PAIRS, left and right: Out and In large, the two pilots with PF / PM beside their names, takeoff and landing, the role and the night. What is still needed stands over the button from the start ("Add your licence number, then sign"). Android draws its keyboard over the page: the page is made as tall as what is left and the field brought into it (`useOverKeyboard`). What is typed or marked is kept for the tab, a reload included |
| signed | name, licence number (required) and drawing, each checked on the SERVER (`readSignature`: bounded numbers, nothing else of what was sent). The figures shown are the ones signed: a digest a flight, and one changed meanwhile is shown again. Written as an ordinary field patch through `applyPush`, so every device pulls it, with `certified` and `link` (the form says "on a link sent to them"); a blank licence number on their card is filled, never one there |
| amended (`amend.ts`; the owner, 31 Dec 2026: "allow direct amendment and sign … it goes back to user to determine if to be accepted before going into the database") | **Amend** on a flight: Out, Off, On, In, who flew, takeoff and landing, P2 or PIC U/S, night, flight number, registration, each in its place; what follows is shown at once (block, role hours). It is signed WITH the changes, and the server keeps both on the request (`amended`), never on the flight. **Accept** (`AmendmentCard`, Discrepancies and the flight's own form) puts them on the flight with what follows and then the signature, on the device, with Undo (`accept.ts`); **Decline** leaves it unsigned, to be signed again on the same link. Not to be taken once the pilot has changed something else under it (`movedSince`). Every change checked by kind on the server (`readChanges`) |
| not signed | under Amend, **Don't Sign This**, with a line why: "Not my flight" |
| comes back | `SignatureWatch` asks every 3 minutes on screen while this device knows of a link that is out, else twice a day (sent from the phone, settled on the iPad). Simply signed: "6 signed by …", nothing to do. Amended or not signed: "1 amended, 5 signed by … · **Review**", to Discrepancies › **To Check** and its count, until it is settled |

Whether an authority takes a signature given this way could not be read
(caas.gov.sg refuses automated reads); it is the owner's to confirm.

## Things to avoid

- Do not accumulate a signature stroke in React state — `signature-canvas.tsx` keeps the in-progress stroke in a REF and repaints once per frame, handing React ONE update when the stroke ends. As state, every point copied the whole array, re-rendered, took a `getBoundingClientRect`, forced a style flush via `getComputedStyle`, and redrew every stroke — so the cost per point grew with the stroke and the line visibly trailed the finger. The box and the resolved colour are cached for the stroke's duration; neither can change while a finger is down
- Do not put a captain's signature on a sector they were not shown, one already signed, or a locked one (`signFlights`)
- Do not put a signature on a flight without the figures it was put to (`figuresToSign`)
- Do not put a signing link's secret after a `#` again (a message app's preview card loses it), let it by itself open anything, keep it or the staff number in the database, or let `/api/sign` read, write or name anything outside that link's own flights; and count a try before comparing it
- Do not pass on anything from the signer's page unread: `readSignature`, `cleanLine`, on the server
- Do not sign figures the signer was not shown (`digest`), or drop a flight they marked wrong because the page was reloaded
- Do not write what a signer changed onto a flight, or tell the pilot of a flight simply signed as something to do: a change is theirs to accept, and `accept.ts` is the one way in
- Do not say who flew by printing the name again: PF / PM beside the two pilots; and do not let two facts that belong together stand in different columns of a signer's card because one before them was blank
- Do not run the app's machinery on `/sign` (`isSignPath`), or lay a full-screen surface there clear of a sidebar that is not there (`SignatureDialog`'s `alone`)
- Do not refresh `useSignRequests` with a bare `mutate`: it asks whichever reader mounted first, which may only be listening (`refreshSignRequests`)
- Do not save a signature without a licence number, in person or by link; and do not lose the drawing to ask for one
- Do not show, print or count a signature over figures changed since without saying so (`isChangedSinceSigned`, `certifiedMinutes`: what it was put to, and the rest not signed)
- Do not put the unsigned captains by hours alone: whoever is flown with next leads (`UnsignedPanel`), since that is who can be asked
