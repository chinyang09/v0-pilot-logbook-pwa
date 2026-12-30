"use client"

/**
 * Sends flights to somebody who is not here to sign them, and has no account
 * (`lib/signing/`; the owner, 30 Dec 2026). What the link opens with is said
 * before it is made, and the message is on screen before it goes.
 */

import { useState } from "react"
import { Copy, Link2, Loader2, Share2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { MODAL_SCRIM, RadialBlurBackdrop } from "@/components/ui/chrome-overlays"
import { refreshSignRequests } from "@/hooks/data/use-sign-requests"
import { usePersonnel } from "@/hooks/data"
import { cn } from "@/lib/utils"
import { formatDay, formatDayRange } from "@/lib/utils/date"
import { pickSelfCard } from "@/lib/utils/self-card"
import { shareText } from "@/lib/utils/share-flight"
import { plural } from "@/lib/utils/string"
import { showToast } from "@/lib/utils/undo-toast"
import { makeSignLink } from "@/lib/signing/client"
import { LINK_DAYS, MAX_FLIGHTS, normalizeCheck, signingMessage } from "@/lib/signing/rules"
import type { FlightLog, SignerRole } from "@/types/entities/flight.types"

export interface SendTo {
  flights: Pick<FlightLog, "id" | "date">[]
  signer: { personId: string; name: string; role: SignerRole }
}

export function SendToSign({ to, onClose }: { to: SendTo | null; onClose: () => void }) {
  return (
    <Dialog open={!!to} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="z-[110] flex max-h-[calc(100dvh-2rem)] max-w-[calc(100%-2rem)] flex-col gap-0 page-flat overflow-hidden rounded-3xl border-border p-0 shadow-2xl sm:max-w-md"
        overlayClassName={cn("z-[105]", MODAL_SCRIM)}
        backdropSlot={<RadialBlurBackdrop className="fixed inset-0 z-[106]" />}
        showCloseButton={false}
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          ;(e.currentTarget as HTMLElement).focus()
        }}
      >
        <DialogHeader className="space-y-0 px-5 pt-5 text-left">
          <DialogTitle className="text-base">Send to Sign</DialogTitle>
          <DialogDescription className="sr-only">Makes a link for somebody to check and sign these flights without an account</DialogDescription>
        </DialogHeader>
        {to && <Body to={to} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

type Made = Awaited<ReturnType<typeof makeSignLink>>

function Body({ to, onClose }: { to: SendTo; onClose: () => void }) {
  const { personnel } = usePersonnel()
  // The newest that fit on one link; the rest go on another once these are signed.
  const [flights] = useState(() => [...to.flights].sort((a, b) => b.date.localeCompare(a.date)).slice(0, MAX_FLIGHTS))
  const [made, setMade] = useState<Made | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const staff = personnel.find((p) => p.id === to.signer.personId)?.crewId?.trim() ?? ""
  const byStaff = made ? made.check.kind === "staff" : normalizeCheck(staff).length >= 3
  const dates = flights.map((f) => f.date).sort()
  const sent = made ? flights.filter((f) => made.request.flightIds.includes(f.id)) : flights
  const text = made
    ? signingMessage({ url: made.url, dates: sent.map((f) => f.date), pilot: pickSelfCard(personnel)?.name ?? "", check: made.check.kind, expiresAt: made.request.expiresAt })
    : ""

  const make = async () => {
    setBusy(true)
    setError(null)
    try {
      setMade(await makeSignLink(flights.map((f) => f.id), to.signer))
      void refreshSignRequests().catch(() => {})
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't make the link. Try again.")
    } finally {
      setBusy(false)
    }
  }
  const copy = async (what: string, said: string) => {
    try {
      await navigator.clipboard.writeText(what)
      showToast(said)
    } catch {
      showToast("Couldn't copy it")
    }
  }
  const share = async () => {
    const done = await shareText(text)
    if (done === "copied") showToast("Message copied")
    else if (done === "failed") showToast("Couldn't share it")
  }

  const row = (label: string, value: React.ReactNode) => (
    <div className="row-divider flex min-h-12 items-center justify-between gap-4 px-4 py-2.5">
      <span className="shrink-0">{label}</span>
      <span className="min-w-0 text-right tabular-nums text-muted-foreground">{value}</span>
    </div>
  )

  return (
    <>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pb-2 pt-3">
        <div className="tile-group">
          {row("To", to.signer.name)}
          {row("Flights", `${sent.length} · ${dates[0] === dates[dates.length - 1] ? formatDay(dates[0], { weekday: false }) : formatDayRange(dates[0], dates[dates.length - 1])}`)}
          {row("Opens With", byStaff ? `Their staff number${staff ? `, ${staff}` : ""}` : made ? "A code" : "A code you send them")}
          {made ? row("Works Until", formatDay(new Date(made.request.expiresAt).toISOString().slice(0, 10), { weekday: false })) : row("Works For", `${LINK_DAYS} days`)}
        </div>
        {made && !byStaff && (
          <div className="tile-group flex items-center justify-between gap-3 py-2 pl-4 pr-2">
            <div className="min-w-0">
              <p className="text-lg font-semibold tabular-nums tracking-wide" data-selectable>{made.check.value}</p>
              <p className="text-[13px] text-status-warning">Send this code separately, not with the link</p>
            </div>
            <Button variant="outline" onClick={() => void copy(made.check.value, "Code copied")}>Copy</Button>
          </div>
        )}
        {made ? (
          <p data-selectable className="tile-group select-text whitespace-pre-line px-4 py-3 text-[13px] leading-snug text-muted-foreground [overflow-wrap:anywhere]">{text}</p>
        ) : (
          <p className="px-4 text-[13px] leading-snug text-muted-foreground">No account needed. They see these flights only, never your remarks, and add their licence number and signature.</p>
        )}
        {made && made.left > 0 && <p className="px-4 text-[13px] text-status-warning">{plural(made.left, "flight")} left off: signed, locked or not flown.</p>}
        {to.flights.length > flights.length && <p className="px-4 text-[13px] text-status-warning">The newest {flights.length} of {to.flights.length}. Send the rest once these are signed.</p>}
        {error && <p role="alert" className="px-4 text-sm text-status-warning">{error}</p>}
      </div>
      <div className="flex flex-none gap-2 px-4 pb-4 pt-2">
        {made ? (
          <>
            <Button variant="outline" className="h-11 flex-1" onClick={() => void copy(text, "Message copied")}><Copy aria-hidden />Copy</Button>
            <Button className="h-11 flex-1" onClick={() => void share()}><Share2 aria-hidden />Share</Button>
          </>
        ) : (
          <>
            <Button variant="outline" className="h-11 flex-1" onClick={onClose}>Cancel</Button>
            <Button className="h-11 flex-1" disabled={busy} onClick={() => void make()}>
              {busy ? <Loader2 aria-hidden className="animate-spin" /> : <Link2 aria-hidden />}
              {busy ? "Making It…" : "Make Link"}
            </Button>
          </>
        )}
      </div>
    </>
  )
}
