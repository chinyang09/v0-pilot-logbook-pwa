"use client"

import { useState } from "react"
import { ChevronRight } from "lucide-react"
import dynamic from "next/dynamic"
import type { SignatureCrewMember } from "@/components/signature-canvas"
import { linkFor, useAmended, useSignRequests } from "@/hooks/data/use-sign-requests"
import { canBeSent } from "@/lib/signing/rules"
import { likelySigner } from "@/lib/utils/signer"
import type { FlightLog } from "@/types/entities/flight.types"
import { AmendmentCard } from "./amendment-card"
import { linkWords } from "./link-status"
import type { SendTo } from "./send-to-sign"

const SendToSign = dynamic(() => import("./send-to-sign").then((m) => m.SendToSign), { ssr: false })

/** Under a flight's signature row: for a signer who is not here to sign. Nothing to send to where the pilot is alone, or it is not flown. */
export function SendFlightRow({ flight, crew }: { flight: Partial<FlightLog>; crew: SignatureCrewMember[] }) {
  const [sending, setSending] = useState<SendTo | null>(null)
  const requests = useSignRequests()
  const amended = useAmended().find((a) => a.flight.id === flight.id)
  const signer = likelySigner(crew)
  const { id, date } = flight
  if (amended && !flight.signature) return <AmendmentCard a={amended} />
  if (!id || !date || !signer || signer.self || !canBeSent(flight)) return null
  const link = linkFor(requests, [id])
  const words = link && linkWords(link)
  return (
    <>
      <button
        type="button"
        onClick={() => setSending({ flights: [{ id, date }], signer: { personId: signer.id, name: signer.name, role: signer.role } })}
        className="row-divider flex min-h-14 w-full items-center justify-between gap-3 px-4 py-2 text-left transition-colors active:bg-secondary/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <span className="min-w-0">
          <span className="block">{link ? "Send Again" : "Send to Sign"}</span>
          <span className={words?.warn ? "block truncate text-xs text-status-warning" : "block truncate text-xs text-muted-foreground"}>{words ? words.text : signer.name}</span>
        </span>
        <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {sending && <SendToSign to={sending} onClose={() => setSending(null)} />}
    </>
  )
}
