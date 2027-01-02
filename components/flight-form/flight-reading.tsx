"use client";

/**
 * A finished flight, to READ: the card it is in the logbook, the four times,
 * who flew it, the signature and the hours on one screen. The form of it is a
 * tap away (Edit, in the header). An unsigned one is signed from here.
 */
import { Fragment } from "react";
import { ClashNote } from "@/components/clash-note";
import { FlightCardBody } from "@/components/flight-card-body";
import { SignatureSection } from "@/components/flight-form/signature-section";
import type { FlightFormModel } from "@/components/flight-form/use-flight-form";
import { SignatureMark } from "@/components/signature-mark";
import { SignedSince } from "@/components/signed-since";
import { ClockText } from "@/components/ui/clock-text";
import { FormSection } from "@/components/ui/form-section";
import { NextDay } from "@/components/ui/next-day";
import type { FlightLog } from "@/lib/db";
import { formatDayAt } from "@/lib/utils/date";
import { dayNight } from "@/lib/utils/day-night-counts";
import { TIME_CATEGORIES, categoryLabel, roleLabel } from "@/lib/utils/logbook-rules";
import { pilotRemarks } from "@/lib/utils/remarks";
import { shownClock } from "@/lib/utils/shown-time";
import { formatHHMMDisplay } from "@/lib/utils/time";

const TIMES = [
  ["outTime", "Out", "scheduledOut"],
  ["offTime", "Off", null],
  ["onTime", "On", null],
  ["inTime", "In", "scheduledIn"],
] as const;

const zero = (v?: string) => !v || /^0{1,2}:00$/.test(v);

/** What a figure is, over what it came to. */
function Figures({ rows }: { rows: (readonly [string, string])[] }) {
  return (
    <dl className="row-divider grid grid-cols-3 gap-x-3 gap-y-3 px-4 py-3.5 max-[350px]:grid-cols-2 @lg:grid-cols-4">
      {rows.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="break-words text-[15px] font-medium leading-snug tabular-nums text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function FlightReading({ form }: { form: FlightFormModel }) {
  const { formData, preferences, authority, zulu, oooi, identityEndRef } = form;
  const flight = formData as FlightLog;
  const { display } = preferences;
  const from = flight.outTime || flight.scheduledOut;
  const clock = (v?: string) => (v ? shownClock(flight.date, v, display, from) : "");
  const after = zulu ? oooi.nextDay : oooi.nextDayHome;
  const hours = (v?: string) => formatHHMMDisplay(v, display.timeFormat);

  // The seats as the form names them, then whoever else was aboard.
  const crew = [
    ["PIC / P1", flight.picName],
    ["SIC / P2", flight.sicName],
    ...(flight.additionalCrew ?? []).map((c) => [c.role, c.name] as const),
  ].filter((c): c is [string, string] => !!c[1]);
  const facts = (
    [
      ["Flown As", [flight.pilotRole && roleLabel(flight.pilotRole, authority), flight.pilotFlying ? "PF" : "PM"].filter(Boolean).join(" · ")],
      ["Approach", (flight.approaches ?? []).map((a) => [a.type, a.runway].filter(Boolean).join(" ")).join(", ")],
      ["Takeoff", dayNight(flight.dayTakeoffs, flight.nightTakeoffs)],
      ["Landing", [dayNight(flight.dayLandings, flight.nightLandings), flight.autolands ? "Autoland" : ""].filter((v) => v && v !== "—").join(" · ")],
      ["Report", clock(flight.reportTime)],
    ] as const
  ).filter(([, v]) => v && v !== "—");
  const figures = [
    ["Block", zero(flight.blockTime) ? "" : hours(flight.blockTime)] as const,
    ["Flight", zero(flight.flightTime) ? "" : hours(flight.flightTime)] as const,
    ...TIME_CATEGORIES.filter((c) => !zero(flight[c.field])).map((c) => [categoryLabel(c, authority).label, hours(flight[c.field])] as const),
  ].filter(([, v]) => v);
  const remarks = pilotRemarks(flight.remarks);

  return (
    <div className="@container space-y-6">
      <div className="tile-group">
        {/* What it is: under the header, the header says it. */}
        <div ref={identityEndRef} className="row-divider px-4 py-3 max-[350px]:px-3">
          <FlightCardBody flight={flight} displayPrefs={display} />
        </div>
        <ClashNote flight={flight} />
        <dl className="row-divider grid grid-cols-4 gap-x-2 gap-y-3 px-4 py-3.5 max-[350px]:grid-cols-2">
          {TIMES.map(([field, label, planned]) => (
            <div key={field} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="whitespace-nowrap text-[17px] font-semibold tabular-nums text-foreground">
                {flight[field] ? <ClockText text={clock(flight[field])} /> : "—"}
                {after[field] && <NextDay />}
              </dd>
              {planned && flight[planned] && <dd className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">Sch {clock(flight[planned])}</dd>}
            </div>
          ))}
        </dl>
        <Figures rows={facts} />
      </div>

      {crew.length > 0 && (
        <FormSection title="Crew">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 px-4 py-3.5 text-[15px] leading-snug">
            {crew.map(([role, name], i) => (
              <Fragment key={i}>
                <dt className="text-muted-foreground">{role}</dt>
                <dd className="break-words text-right text-foreground">{name}</dd>
              </Fragment>
            ))}
          </dl>
        </FormSection>
      )}

      {flight.signature ? (
        <FormSection title="Signature">
          <div className="px-4 py-3">
            {flight.signature.strokes?.length !== 0 && <SignatureMark signature={flight.signature} height={52} />}
            <p className="mt-1 text-[15px] font-medium text-foreground">
              {flight.signature.signerName || "Signed"}
              {flight.signature.signerRole && <span className="ml-1.5 text-xs font-normal text-muted-foreground">({flight.signature.signerRole.toUpperCase()})</span>}
            </p>
            <p className="text-xs text-muted-foreground">
              Signed {formatDayAt(flight.signature.capturedAt)}
              {flight.signature.link && " · on a link sent to them"}
            </p>
            <SignedSince flight={flight} />
          </div>
        </FormSection>
      ) : (
        !flight.isLocked && <SignatureSection form={form} />
      )}

      {figures.length > 0 && (
        <FormSection title="Time">
          <Figures rows={figures} />
        </FormSection>
      )}

      {remarks && (
        <FormSection title="Remarks">
          <p data-selectable className="whitespace-pre-wrap break-words px-4 py-3 text-[15px] leading-snug text-foreground">{remarks}</p>
        </FormSection>
      )}
    </div>
  );
}
