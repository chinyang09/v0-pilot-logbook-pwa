"use client"

/** The Flight & Crew tile: which of the leg's faces fits the tile it was given. */

import { cn } from "@/lib/utils"
import { WidgetLabel } from "./widget"
import type { FlightBrief } from "./model"
import { type TileSize, FACE_WIDE_COLS } from "@/lib/utils/dashboard/bento"
import { TileRows } from "./tile-rows"
import { useRememberedPage, Pager, PagerDots } from "./pager"
import { CrewStrip, CREW_LINE_PX } from "./crew-rows"
import { useBox } from "./currency-face"
import { LegCardBody, LegPage, type LegCardVariant, type CardDate } from "./leg-card"
import { legNow, chainOf, dutyWord, legConcern, legFootLine, legAircraft } from "./leg-facts"
import { legRows } from "./leg-rows"

/**
 * FLIGHT & CREW — the chosen duty's legs (the owner, round 50: the duty is a
 * tile of its own again, and the crew back on the right). Its eyebrow (Now /
 * Next / Later / Flown · the day, "Leg 1/2"), then a leg a page — route with
 * its gates, number and times, the aeroplane, the inbound or the flight after
 * — and the leg's flight crew on a panel at the right (`CrewPanel`).
 *
 * It fits its size (`FlightFaceSize`): one row tall it is the route and the
 * number line, the crew as initials; narrower than a phone's half, no panel.
 */
export function FlightFace({
  brief,
  size,
  inCard = false,
  fill = false,
}: {
  brief: FlightBrief
  size: TileSize
  inCard?: boolean
  fill?: boolean
}) {
  const { duty, day } = brief
  const count = duty.legs.length
  const [page, setPage] = useRememberedPage(`flight:${duty.atMs}`, legNow(brief), count)
  // The logbook card's lines by the tile's MEASURED height: a 6 × 2 is 126px
  // on a 412px phone and 109px on a 360px one, the same size in face units.
  const [boxRef, box] = useBox<HTMLDivElement>()
  if (duty.atMs === null || duty.standby)
    return (
      <div className="flex min-w-0 flex-1 flex-col">
        <WidgetLabel title>Flight</WidgetLabel>
        <p className="text-[15px] font-semibold text-muted-foreground">{duty.standby ? duty.standby.code : "Nothing rostered"}</p>
        {!duty.standby && <p className="mt-0.5 truncate text-[12px] text-muted-foreground">Import your next roster</p>}
      </div>
    )
  const sized = flightFaceSize(size, inCard, fill)
  const fit = sized.card && sized.card !== "card" && box ? { ...sized, ...cardFitFor(box.h) } : sized
  // A WIDE tile (a desktop's full width) lays its legs side by side — each
  // about a phone third and a half (a phone's row, as the logbook's card) —
  // over the crew.
  const room = size.cols
  const beside = fit.wide ? Math.max(1, Math.min(count, Math.floor(room / (fit.card ? 3 : LEG_COLS)))) : 1
  // A TALL one (an iPad held upright) puts them one under the other: one leg left its lower half empty.
  const under = beside === 1 && fit.card === "foot" && box ? Math.max(1, Math.min(count, Math.floor((box.h - STACK_CREW_PX) / STACK_LEG_PX))) : 1
  const per = beside * under
  // The crew of the leg on show — of the first leg on show, side by side.
  const first = per > 1 ? Math.floor(page / per) * per : page
  const crew = count ? (brief.legCrew[first] ?? brief.crew) : brief.crew
  const { legs, route } = chainOf(brief)
  const stops = legs.length ? [legs[0].from, ...legs.map((l) => l.to)] : (route ?? "").split("-").filter(Boolean)
  const shownTo = Math.min(count, first + per)
  const legLabel = per > 1 ? (count > per ? `Legs ${first + 1}–${shownTo}/${count}` : null) : `Leg ${page + 1}/${count}`
  return (
    <div ref={boxRef} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {fit.eyebrow && (
          <WidgetLabel
            right={
              count > 1 && legLabel ? (
                <span className="shrink-0 text-[11px] font-semibold tabular-nums text-muted-foreground" data-morph="fl-legn">
                  {fit.gates ? legLabel : legLabel.replace(/^Legs? /, "")}
                </span>
              ) : undefined
            }
          >
            <span suppressHydrationWarning>
              {dutyWord(brief)} · {fit.gates ? day(duty.atMs) : day(duty.atMs).replace(/^\w+,?\s*/, "")}
            </span>
          </WidgetLabel>
        )}
        {/* A container: beside the crew the leg has ~200px of a phone, and a
            three-stop route at 21px does not fit it (measured at 360). */}
        <div className="@container flex min-h-0 min-w-0 flex-1 flex-col">
          {count === 0 ? (
            <p className="truncate text-[17px] font-bold leading-tight tracking-tight text-foreground @[15rem]:text-[21px]" data-morph="fl-route">
              {stops.join(stops.length > 2 ? "–" : " – ") || "—"}
            </p>
          ) : (
            // The dots at the tile's FOOT whatever the leg says (the owner, Dec
            // 2026: "pagination dot should be at bottom of widget and card").
            fit.card ? (
              // The logbook's card, a leg a page; the dots under the day, where
              // the card has room beside its lines (the owner's 6 × 2 has none under them).
              <div className="relative flex min-h-0 flex-1 flex-col">
                <Pager count={count} page={page} onPage={setPage} morph="fl" perPage={per} stacked={under > 1} fill dots={count > per && per > 1} dotTone={(i) => (legConcern(brief, i) ? "caution" : undefined)}>
                  {(i) => (
                    <>
                      <LegCardBody brief={brief} i={i} variant={fit.card!} cities={fit.cities} date={fit.date} crew={brief.legCrew[i] ?? brief.crew} />
                      {/* A tall wide tile: the leg's own rows the card has not said. */}
                      {fill && under === 1 && (
                        <TileRows
                          rows={legRows(brief, i)
                            // Not what the card's lines already say: its foot line, the aeroplane.
                            .filter((r) => r.morph !== legFootLine(brief, i)?.morph && !(r.label === "Aircraft" && (!r.sub || legAircraft(brief, i).other)))
                            // The late inbound's landing is said beside the report: the row keeps the rest.
                            .map((r) => (r.label === "Inbound" && r.sub && legFootLine(brief, i)?.late ? { key: r.label, label: r.label, value: r.sub } : { key: r.label, label: r.label, value: r.value, sub: r.sub, tone: r.tone }))}
                        />
                      )}
                    </>
                  )}
                </Pager>
                {per === 1 && (
                  <span
                    className={cn(
                      "pointer-events-none absolute flex justify-center",
                      // With no day, at the tile's top right, over the times' line.
                      fit.date === "none" ? "-top-1 right-0" : fit.date === "small" ? "left-0 w-11" : "left-0 w-[4.75rem]",
                    )}
                    // Right under the day and month (their height in each variant), not at the tile's foot.
                    style={fit.date === "none" ? undefined : { top: fit.date === "small" ? 66 : fit.card === "short" ? 70 : 86 }}
                  >
                    <PagerDots count={count} page={page} morph="fl" tone={(i) => legConcern(brief, i)} />
                  </span>
                )}
              </div>
            ) : (
              <Pager count={count} page={page} onPage={setPage} morph="fl" perPage={per} fill dots={fit.dots} dotTone={(i) => (legConcern(brief, i) ? "caution" : undefined)}>
                {(i) => <LegPage brief={brief} i={i} more={fill} lines={fit.lines} gates={fit.gates} compactLine={!fit.wide} ticket={fit.ticket} />}
              </Pager>
            )
          )}
        </div>
      </div>
      {fit.crew && (
        <CrewStrip
          brief={brief}
          crew={crew}
          mode={fit.crew}
          tall={fit.crewTall}
          cols={size.cols}
          rows={box ? Math.floor((box.h - (under > 1 ? under * STACK_LEG_PX : CARD_FOOT_BODY_PX + 8)) / CREW_LINE_PX) : 2}
        />
      )}
    </div>
  )
}

/**
 * What the flights face has room for at a size (a face's size: columns in
 * thirds of a phone's row, rows in the old grid's ~164px rows). Each step
 * drops what matters least first: the eyebrow (the timeline names the duty),
 * then the line under the aeroplane, then the aeroplane; the crew from names
 * to initials to none.
 */
export interface FlightFaceFit {
  eyebrow: boolean
  /** Lines of the leg below the route: 1 the number, 2 + the aeroplane, 3 + the inbound / onward. */
  lines: 1 | 2 | 3
  /** The crew at the foot: a line each (`list`), chips with names (with the seat), initials, or none. */
  crew: "list" | "names" | "initials" | null
  /** Each name over its seat and how often flown together; else name and seat on one line. */
  crewTall: boolean
  dots: boolean
  wide: boolean
  /** The gates beside the route: only where the route keeps its room (half a phone's row and wider has none to spare). */
  gates: boolean
  /** Tall enough for the leg as a ticket (`LegTicket`): each end under its airport. */
  ticket: boolean
  /**
   * A phone's full width (or most of it): the leg as the LOGBOOK draws a
   * flight (`LegCardBody`), in the variant the height allows; null narrower.
   */
  card: LegCardVariant | null
  /** The card's leg: each airport's city under its code. */
  cities: boolean
  /**
   * The card's DAY at the left: large from a phone's five columns, smaller at
   * four, none at three — the same card, narrowed (the owner, Dec 2026: "4x2
   * we can exclude date on the left or make it smaller, but not make it
   * totally different").
   */
  date?: CardDate
}

export function flightFaceSize(size: TileSize, inCard = false, fill = false): FlightFaceFit {
  if (inCard) return { eyebrow: true, lines: 3, crew: null, crewTall: false, dots: true, wide: false, gates: true, ticket: true, card: "card", cities: true, date: "full" }
  const short = size.rows < 0.75
  const low = size.rows < 1.1
  // Three square cells tall on the narrowest phone read as one old row (164px): room for the ticket.
  const ticket = size.rows >= 1 && size.cols >= 2
  // The logbook's card from HALF a phone's row: its day large from five of
  // six columns (~290px), smaller at four, gone at three — one template at
  // every width. The crew is its fourth line at 6 × 2, the list under it from
  // three rows tall.
  if (size.cols >= 1.5) {
    const card: LegCardVariant = short ? "short" : low ? "crew" : "foot"
    return {
      eyebrow: false,
      lines: 3,
      crew: card === "foot" ? "list" : null,
      crewTall: size.rows >= 1.4,
      dots: true,
      wide: size.cols >= FACE_WIDE_COLS,
      gates: true,
      ticket: false,
      card,
      cities: card === "foot",
      date: size.cols >= 2.5 ? "full" : size.cols >= 2 ? "small" : "none",
    }
  }
  return {
    card: null,
    cities: false,
    eyebrow: !low || fill || ticket,
    lines: short ? 1 : low ? 2 : 3,
    // Across the foot: names from a phone's full width (two to a row), the
    // initials from half of it; none on a short tile narrower than that.
    crew: size.cols >= 2.5 ? (short ? "initials" : "names") : size.cols >= 1.5 ? "initials" : null,
    crewTall: size.rows >= 1.4,
    dots: !short,
    wide: size.cols >= FACE_WIDE_COLS,
    gates: size.cols >= 2.5,
    ticket,
  }
}

/**
 * The logbook card's variant by the face's height in px: its three lines need
 * ~76px, the crew's fourth ~92, the cities and the foot line with the crew
 * strip under them ~150 (measured at 360 and 412).
 */
export function cardFitFor(h: number): Pick<FlightFaceFit, "card" | "crew" | "cities"> {
  const card: LegCardVariant = h >= CARD_FOOT_PX ? "foot" : h >= CARD_CREW_PX ? "crew" : "short"
  return { card, crew: card === "foot" ? "list" : null, cities: card === "foot" || h >= CARD_CITIES_PX }
}
const CARD_CREW_PX = 92
/** The crew line and each city under its code (a 6 × 2 from a 360px phone's 109px). */
const CARD_CITIES_PX = 106
const CARD_FOOT_PX = 150
/** The `foot` card's lines over the crew list, and a line of the list (measured). */
const CARD_FOOT_BODY_PX = 108
/** A leg's card and the gap over it, and the crew's line under them, where legs stand one under the other. */
const STACK_LEG_PX = CARD_FOOT_BODY_PX + 12
const STACK_CREW_PX = CREW_LINE_PX + 9

/** The width one leg takes side by side on a wide tile, in thirds of a phone's row. */
const LEG_COLS = 1.5
