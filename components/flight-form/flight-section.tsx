"use client";

/** The FLIGHT section: what the entry is, its day, aeroplane, ends and times. */
import { HOME_CLOCK } from "@/lib/utils/home-clock";
import { CODE_INPUT_PROPS } from "@/lib/utils/input-props";
import { FormSection } from "@/components/ui/form-section";
import { Fragment } from "react";
import { formatDay } from "@/lib/utils/date";
import { moveBetweenRadios } from "@/lib/utils/radio-keys";
import { Loader2, Search, Plane, PlaneTakeoff, PlaneLanding } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { FlightLog } from "@/lib/db";
import { PhotoTimesRow } from "@/components/photo-reader";
import { cn } from "@/lib/utils";
import { ENTRY_TYPES, getEntryType } from "@/lib/utils/entry-type";
import { getAirportDisplayCode } from "@/lib/utils/airport-display";
import { canLookUp } from "@/hooks/use-flight-suggestion";
import { ClashNote } from "@/components/clash-note";
import { AlsoSectorsNote } from "@/components/also-sectors-note";
import { RetimeNote } from "@/components/retime-note";
import { CancelledNote } from "@/components/cancelled-note";
import { DivertNote } from "@/components/divert-note";
import { OfpAircraftNote } from "@/components/ofp-aircraft-note";
import { DraftInput, toUpper } from "@/components/flight-form/draft-fields";
import { lookupSummary } from "@/components/flight-form/lookup-words";
import { SettingsRow, SwipeableRow } from "@/components/flight-form/rows";
import { ReportRow, TimeRow } from "@/components/flight-form/time-rows";
import type { FlightFormModel } from "@/components/flight-form/use-flight-form";

export function FlightSection({ form, onDivert, onCancelled }: { form: FlightFormModel; onDivert?: (flightId: string) => void; onCancelled?: (flightId: string) => void }) {
  const {
    formData,
    updateField,
    commitFlightNumber,
    zulu,
    shownDate,
    otherDay,
    entryKind,
    airline,
    flightNumberRef,
    applyLookup,
    runLookup,
    lookupState,
    lookupEnabled,
    lookupDiffers,
    photo,
    photoRowRef,
    photoRowLit,
    setEntryType,
    clearField,
    withUndo,
    identityEndRef,
    openAirportPicker,
    openAircraftPicker,
    canStampNow,
    setNowTime,
    wheels,
    sim,
    nextStamp,
    trackedFields,
    toConfirm,
    confirmTracked,
    oooi,
    scheduled,
    photoRowShown,
    timeNote,
    rosteredReport,
    preferences,
    clockSeparator,
    airportPref,
    activeTimePicker,
    timePickerFrame,
    openTimePicker,
    setDatePickerOpen,
  } = form;
  return (
    <FormSection title={sim ? "Session" : "Flight"}>

      {/* Entry type — first row, above the date, because it decides what
          the rest of the form means. A simulator session is logged here
          like a flight but must never reach flight-hour totals. */}
      <SettingsRow label="Type">
        <div role="radiogroup" aria-label="Type" onKeyDown={moveBetweenRadios} className="flex -my-0.5 items-center gap-1">
          {ENTRY_TYPES.map(({ value, label }) => {
            const active = getEntryType(formData) === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={active}
                tabIndex={active ? 0 : -1}
                onClick={() => setEntryType(value)}
                className={cn(
                  "relative rounded-full px-3 py-1 text-sm font-medium max-[350px]:px-1.5 max-[350px]:text-[13px] transition-colors after:absolute after:-inset-y-2.5 after:inset-x-0 after:content-['']",
                  active
                    ? "bg-primary/15 text-primary"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </SettingsRow>

      {/* No Clear: a flight always has a day. Without one it fell to the
          foot of the logbook, out of every total by date (Dec 2026). */}
        {/* The day on the pilot's clock, NAMED: a UTC day between 0000 and
            0800 in Singapore is yesterday's (the audit, 21 Dec 2026). */}
        <SettingsRow
          label={`Date (${zulu ? "UTC" : HOME_CLOCK})`}
          description={otherDay}
          value={
            shownDate ? formatDay(shownDate) : undefined
          }
          onClick={() => setDatePickerOpen(true)}
        />

      {/* A session is named by its CODE and its device, not by a flight
          number and a tail: the code an import brought in was nowhere on
          this form, and Aircraft read "Select" over a type it held. */}
      {sim && (
        <>
          <SwipeableRow onClear={() => withUndo("Session", ["simSessionCode"], () => clearField("simSessionCode"))}>
            <SettingsRow label="Session">
              <DraftInput
                type="text"
                className="w-40 min-w-0 bg-transparent text-right text-foreground outline-none placeholder:text-muted-foreground"
                placeholder="EBT, OPC, LOFT…"
                aria-label="Session"
                {...CODE_INPUT_PROPS}
                value={formData.simSessionCode || ""}
                transform={toUpper}
                onCommit={(v) => updateField("simSessionCode", v)}
              />
            </SettingsRow>
          </SwipeableRow>
          <SwipeableRow onClear={() => withUndo("Device", ["aircraftType"], () => clearField("aircraftType"))}>
            <SettingsRow label="Device">
              <DraftInput
                type="text"
                className="w-28 min-w-0 bg-transparent text-right text-foreground outline-none placeholder:text-muted-foreground"
                placeholder="A320"
                aria-label="Device type"
                {...CODE_INPUT_PROPS}
                value={formData.aircraftType || ""}
                transform={toUpper}
                onCommit={(v) => updateField("aircraftType", v)}
              />
            </SettingsRow>
          </SwipeableRow>
        </>
      )}

      {(!sim || formData.flightNumber) && (
      <SwipeableRow onClear={() => withUndo("Flight number", ["flightNumber"], () => clearField("flightNumber"))}>
        <SettingsRow label="Flight #">
          <DraftInput
            ref={flightNumberRef}
            type="text"
            className="text-right bg-transparent outline-none text-foreground w-28 min-w-0 placeholder:text-muted-foreground"
            placeholder="Optional"
            aria-label="Flight number"
            {...CODE_INPUT_PROPS}
            value={formData.flightNumber || ""}
            prefill={getEntryType(formData) === "simulator" ? undefined : airline ?? undefined}
            transform={toUpper}
            onCommit={commitFlightNumber}
            onKeyDown={(e) => {
              if (e.key === "Enter" && lookupEnabled) {
                e.preventDefault();
                runLookup();
              }
            }}
          />
          {lookupEnabled && (
            <Button
              variant="ghost"
              size="sm"
              // 36px to hit, without the row standing taller than the ones round it.
              className="-my-1.5 h-9 w-9 shrink-0 p-0 text-primary"
              aria-label="Look up this flight"
              disabled={!canLookUp(formData.flightNumber, formData.date) || lookupState?.status === "loading"}
              onClick={(e) => {
                e.stopPropagation();
                runLookup();
              }}
              onKeyDown={(e) => e.stopPropagation()}
            >
              {lookupState?.status === "loading" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            </Button>
          )}
        </SettingsRow>
      </SwipeableRow>
      )}

      {!sim && formData.id && <ClashNote flight={formData as FlightLog} />}

      {/* What the lookup found. It has already written the blanks (and
          what the last lookup wrote); a value the pilot entered is kept
          until they replace it. Wraps rather than truncating — it is the
          one line that says what the rows below now hold. */}
      {lookupState && (
        <div className="px-4 py-2.5 row-divider" role="status">
          <p className="text-sm text-muted-foreground">
            {lookupSummary(lookupState, preferences.display.airportIdentifier, preferences.display).map((part, i) => (
              // Each part keeps together; the line breaks after a "·", so
              // a registration or a route never splits across lines.
              <Fragment key={i}>
                {i > 0 && "\u00a0· "}
                <span className="whitespace-nowrap">{part}</span>
              </Fragment>
            ))}
          </p>
          {lookupDiffers.length > 0 && (
            <div className="mt-2 flex items-center justify-between gap-3">
              <span className="min-w-0 text-xs text-muted-foreground">Kept yours: {lookupDiffers.join(", ")}</span>
              <Button
                size="sm"
                variant="outline"
                className="shrink-0"
                onClick={() => lookupState?.status === "found" && applyLookup(lookupState.suggestion, undefined, true)}
              >
                Replace
              </Button>
            </div>
          )}
        </div>
      )}

      {(!sim || formData.aircraftReg) && (
      <SwipeableRow
        onClear={() => withUndo("Aircraft", ["aircraftReg", "aircraftType"], () => {
          updateField("aircraftReg", "");
          updateField("aircraftType", "");
        })}
      >
        <SettingsRow
          label="Aircraft"
          value={
            formData.aircraftReg
              ? formData.aircraftType
                ? `${formData.aircraftReg} (${formData.aircraftType})`
                : formData.aircraftReg
              : undefined
          }
          placeholder="Select"
          onClick={openAircraftPicker}
          showChevron
          icon={<Plane className="h-4 w-4" />}
        />
      </SwipeableRow>
      )}
      {entryKind === "flight" && (
        <OfpAircraftNote
          flight={formData as FlightLog}
          onUse={(reg, type) => {
            updateField("aircraftReg", reg);
            if (type) updateField("aircraftType", type);
          }}
        />
      )}
      {!sim && <AlsoSectorsNote flightId={formData.id} kind="aircraft" />}

      {(!sim || formData.departureIcao || formData.arrivalIcao) && (
      <>
      <SwipeableRow
        onClear={() => withUndo("From", ["departureIcao", "departureIata"], () => {
          updateField("departureIcao", "");
          updateField("departureIata", "");
        })}
      >
        <SettingsRow
          label="From"
          value={getAirportDisplayCode(formData.departureIcao, formData.departureIata, airportPref)}
          placeholder="Select"
          onClick={() => openAirportPicker("departureIcao")}
          showChevron
          icon={<PlaneTakeoff className="h-4 w-4" />}
        />
      </SwipeableRow>

      <SwipeableRow
        onClear={() => withUndo("To", ["arrivalIcao", "arrivalIata"], () => {
          updateField("arrivalIcao", "");
          updateField("arrivalIata", "");
        })}
      >
        <SettingsRow
          rowRef={identityEndRef}
          label="To"
          value={getAirportDisplayCode(formData.arrivalIcao, formData.arrivalIata, airportPref)}
          placeholder="Select"
          onClick={() => openAirportPicker("arrivalIcao")}
          showChevron
          icon={<PlaneLanding className="h-4 w-4" />}
        />
      </SwipeableRow>
      </>
      )}
      {entryKind !== "simulator" && formData.id && <DivertNote flight={formData as FlightLog} onDivert={onDivert} />}

      {(!sim || formData.reportTime) && (
      <SwipeableRow onClear={() => withUndo("Report", ["reportTime"], () => clearField("reportTime"))}>
        <ReportRow
          // Its own per flight: a live query keeps the LAST flight's answer
          // until the next one's is in.
          key={formData.id}
          flight={formData as FlightLog}
          utcValue={formData.reportTime || ""}
          derivedValue={rosteredReport}
          onTap={(frame) => openTimePicker("reportTime", frame)}
          openFrame={activeTimePicker === "reportTime" ? timePickerFrame : null}
          onNow={() => setNowTime("reportTime")}
          showNow={canStampNow}
          clockSeparator={clockSeparator}
        />
      </SwipeableRow>
      )}

      {(!sim || formData.scheduledOut) && (
      <SwipeableRow onClear={() => withUndo("Scheduled Out", ["scheduledOut"], () => clearField("scheduledOut"))}>
        <TimeRow
          label="Scheduled Out"
          utcValue={formData.scheduledOut || ""}
          onTap={(frame) => openTimePicker("scheduledOut", frame)}
          openFrame={activeTimePicker === "scheduledOut" ? timePickerFrame : null}
          onNow={() => setNowTime("scheduledOut")}
          // A schedule is published, not stamped: NOW is for the times
          // that happen (report, OOOI), and five of them down an empty
          // form read as five things to press.
          showNow={false}
          clockSeparator={clockSeparator}
        />
      </SwipeableRow>
      )}
      {!sim && <RetimeNote flightId={formData.id} />}

      {(!sim || formData.scheduledIn) && (
      <SwipeableRow onClear={() => withUndo("Scheduled In", ["scheduledIn"], () => clearField("scheduledIn"))}>
        <TimeRow
          label="Scheduled In"
          utcValue={formData.scheduledIn || ""}
          onTap={(frame) => openTimePicker("scheduledIn", frame)}
          openFrame={activeTimePicker === "scheduledIn" ? timePickerFrame : null}
          nextDay={!!scheduled.nextDay.inTime}
          nextDayHome={!!scheduled.nextDayHome.inTime}
          onNow={() => setNowTime("scheduledIn")}
          // A schedule is published, not stamped: NOW is for the times
          // that happen (report, OOOI), and five of them down an empty
          // form read as five things to press.
          showNow={false}
          clockSeparator={clockSeparator}
        />
      </SwipeableRow>
      )}

      {/* The photo, right above the four times it fills — the form's
          first offer for them while any is missing (the re-audit, 22 Dec
          2026: the founding action was a camera icon in the header). A
          flight only: positioning is flown from the cabin. */}
      {photoRowShown && (
          <PhotoTimesRow
            onFile={photo.read}
            busy={photo.busy}
            rowRef={photoRowRef}
            lit={photoRowLit}
            photo={entryKind === "flight"}
            onConfirm={toConfirm ? confirmTracked : undefined}
            confirmLabel={[...trackedFields.values()].some((t) => t.kind === "estimated") ? "Confirm estimated and tracked times" : "Confirm tracked times"}
          />
        )}

      <SwipeableRow onClear={() => withUndo(sim ? "Start" : "Out", ["outTime"], () => clearField("outTime"))}>
        <TimeRow
          label={sim ? "Start" : "Out"}
          utcValue={formData.outTime || ""}
          onTap={(frame) => openTimePicker("outTime", frame)}
          openFrame={activeTimePicker === "outTime" ? timePickerFrame : null}
          onNow={() => setNowTime("outTime")}
          showNow={canStampNow}
          nextUp={nextStamp === "outTime"}
          tracked={trackedFields.get("outTime")}
          nextDay={!!oooi.nextDay.outTime}
          nextDayHome={!!oooi.nextDayHome.outTime}
          note={timeNote("outTime")}
        clockSeparator={clockSeparator}
        />
      </SwipeableRow>

      {(wheels || formData.offTime) && (
      <SwipeableRow onClear={() => withUndo("Off", ["offTime"], () => clearField("offTime"))}>
        <TimeRow
          label="Off"
          utcValue={formData.offTime || ""}
          onTap={(frame) => openTimePicker("offTime", frame)}
          openFrame={activeTimePicker === "offTime" ? timePickerFrame : null}
          onNow={() => setNowTime("offTime")}
          showNow={canStampNow}
          nextUp={nextStamp === "offTime"}
          tracked={trackedFields.get("offTime")}
          nextDay={!!oooi.nextDay.offTime}
          nextDayHome={!!oooi.nextDayHome.offTime}
          note={timeNote("offTime")}
        clockSeparator={clockSeparator}
        />
      </SwipeableRow>
      )}

      {(wheels || formData.onTime) && (
      <SwipeableRow onClear={() => withUndo("On", ["onTime"], () => clearField("onTime"))}>
        <TimeRow
          label="On"
          utcValue={formData.onTime || ""}
          onTap={(frame) => openTimePicker("onTime", frame)}
          openFrame={activeTimePicker === "onTime" ? timePickerFrame : null}
          onNow={() => setNowTime("onTime")}
          showNow={canStampNow}
          nextUp={nextStamp === "onTime"}
          tracked={trackedFields.get("onTime")}
          nextDay={!!oooi.nextDay.onTime}
          nextDayHome={!!oooi.nextDayHome.onTime}
          note={timeNote("onTime")}
        clockSeparator={clockSeparator}
        />
      </SwipeableRow>
      )}

      <SwipeableRow onClear={() => withUndo(sim ? "End" : "In", ["inTime"], () => clearField("inTime"))}>
        <TimeRow
          label={sim ? "End" : "In"}
          utcValue={formData.inTime || ""}
          onTap={(frame) => openTimePicker("inTime", frame)}
          openFrame={activeTimePicker === "inTime" ? timePickerFrame : null}
          onNow={() => setNowTime("inTime")}
          showNow={canStampNow}
          nextUp={nextStamp === "inTime"}
          tracked={trackedFields.get("inTime")}
          nextDay={!!oooi.nextDay.inTime}
          nextDayHome={!!oooi.nextDayHome.inTime}
          note={timeNote("inTime")}
        clockSeparator={clockSeparator}
        />
      </SwipeableRow>
      {/* Under the four times, not over them: it goes once an Out is in,
          and a row leaving above them would move Out under the thumb. */}
      {entryKind !== "simulator" && formData.id && onCancelled && <CancelledNote flight={formData as FlightLog} onCancelled={onCancelled} />}
    </FormSection>
  );
}
