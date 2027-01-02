/** The photo of the times: read, checked against the flight it is about to go into, and written. */
import { dateOn, shownDay } from "@/lib/utils/shown-time";
import type React from "react";
import { useState, useRef, useCallback, useEffect } from "react";
import { userDb } from "@/lib/db/user-db";
import { formatDay } from "@/lib/utils/date";
import { mutate } from "swr";
import { CACHE_KEYS } from "@/hooks/data";
import { type FlightLog, updateFlight, isLiveFlight } from "@/lib/db";
import { recalculateStoredFlight } from "@/lib/utils/recalculate-stored-flight";
import { type PhotoReadNotes, usePhotoReader } from "@/components/photo-reader";
import { type ReadPhoto, askPhotoFor, takePhotoIntent, onPhotoIntent } from "@/lib/ocr/photo-intent";
import type { PhotoAbout } from "@/components/photo-review";
import { photoSchedule, photoFlight } from "@/lib/utils/photo-flight";
import { dateForOut } from "@/lib/utils/flight-day";
import type { OooiField } from "@/lib/utils/oooi-sequence";
import { showToast, showUndoToast } from "@/lib/utils/undo-toast";
import type { DisplayPreferences } from "@/types/db/stores.types";
import type { ExtractedFlightData } from "@/lib/ocr";
import { getAirportDisplayCode } from "@/lib/utils/airport-display";
import { markTrackedConfirmed } from "@/lib/utils/tracked-times";
import type { FormRecord } from "@/components/flight-form/use-form-record";

export function useFormPhoto(
  { formData, setFormData, formDataRef, updateField, sealedRef, zulu }: FormRecord,
  airportPref: DisplayPreferences["airportIdentifier"],
  aliveRef: React.RefObject<boolean>,
) {
  // Handle OCR data extraction and populate form
  // What the last photo read wrote, and the times it was unsure of — marked
  // "From photo · check" until the pilot changes them (Muse audit, Dec 2026).
  const [photoRead, setPhotoRead] = useState<{ values: Partial<Record<OooiField, string>>; unsure: OooiField[] } | null>(null);
  /** The flight the photo being checked was put to — a read is never written onto another one opened meanwhile. */
  const photoForRef = useRef<string | null>(null);
  const handleOCRDataExtracted = useCallback((data: ExtractedFlightData, notes: PhotoReadNotes) => {
    const about = formDataRef.current;
    if (photoForRef.current && photoForRef.current !== about.id) {
      showToast("Another flight was opened · no times written");
      return;
    }
    if (sealedRef.current) {
      showToast(`${about.flightNumber || "This flight"} is ${about.isLocked ? "locked" : "signed"} · no times written`);
      return;
    }
    // The fields the read is about to write, as they stood — the toast's Undo
    // puts them back.
    const prev = formDataRef.current;
    const schedule = photoSchedule(data, prev);
    const before: Partial<FlightLog> = {};
    for (const k of ["outTime", "offTime", "onTime", "inTime", "blockTime", "flightTime"] as const) {
      if (data[k]) before[k] = prev[k];
    }
    for (const k of Object.keys(schedule) as (keyof typeof schedule)[]) before[k] = prev[k];
    before.trackedTimes = prev.trackedTimes;
    // The day with them: an OUT past midnight moves it as it is saved.
    before.date = prev.date;
    const timesCount = (["outTime", "offTime", "onTime", "inTime"] as const).filter((k) => data[k]).length;
    setPhotoRead({
      values: { outTime: data.outTime, offTime: data.offTime, onTime: data.onTime, inTime: data.inTime },
      unsure: notes.unsure,
    });
    showUndoToast(
      `${timesCount} ${timesCount === 1 ? "time" : "times"} read from the photo${notes.unsure.length ? ` · ${notes.unsure.length} to check` : ""}`,
      async () => {
        if (aliveRef.current && formDataRef.current.id === prev.id) {
          setFormData((cur) => ({ ...cur, ...before }));
          setPhotoRead(null);
        } else if (prev.id) {
          // Another flight, or none, is on screen: not that one's times.
          await updateFlight(prev.id, before);
          await recalculateStoredFlight(prev.id);
          await mutate(CACHE_KEYS.flights);
        }
      },
    );
    // Update form fields with extracted data
    if (schedule.scheduledOut) {
      updateField("scheduledOut", schedule.scheduledOut);
    }
    if (schedule.scheduledIn) {
      updateField("scheduledIn", schedule.scheduledIn);
    }
    if (data.outTime) {
      updateField("outTime", data.outTime);
    }
    // Its first time: the date so far is the day at home the pilot chose.
    const first = schedule.scheduledOut || data.outTime;
    if (first && !prev.outTime && !prev.scheduledOut) {
      const day = dateOn(prev.date || "", first, zulu);
      updateField("date", schedule.scheduledOut && data.outTime ? dateForOut({ date: day, scheduledOut: schedule.scheduledOut }, data.outTime) : day);
    }
    if (data.offTime) {
      updateField("offTime", data.offTime);
    }
    if (data.onTime) {
      updateField("onTime", data.onTime);
    }
    if (data.inTime) {
      updateField("inTime", data.inTime);
    }
    if (data.blockTime) {
      updateField("blockTime", data.blockTime);
    }
    if (data.flightTime) {
      updateField("flightTime", data.flightTime);
    }
    // The pilot has checked these against the photo: what tracking held is
    // settled, and its marks go (its distance check stays).
    if (timesCount > 0) {
      setFormData((cur) => ({ ...cur, ...(markTrackedConfirmed(cur as FlightLog, Date.now()) ?? {}) }));
    }
  }, [aliveRef, formDataRef, sealedRef, setFormData, updateField, zulu]);

  // ONE photo reader for the form: the header's camera, the row above the
  // times and a photo asked for from outside all read through it.
  const photoAbout = useCallback(async (read: ExtractedFlightData): Promise<PhotoAbout> => {
    const f = formDataRef.current as FlightLog;
    photoForRef.current = f.id ?? null;
    const t = f.trackedTimes;
    const title = (x: FlightLog) =>
      [
        x.flightNumber,
        x.departureIcao && x.arrivalIcao
          ? `${getAirportDisplayCode(x.departureIcao, x.departureIata, airportPref)}–${getAirportDisplayCode(x.arrivalIcao, x.arrivalIata, airportPref)}`
          : "",
        x.date ? formatDay(shownDay(x, zulu)) : "",
      ]
        .filter(Boolean)
        .join(" · ");
    // Its neighbours, two days either way: the photo may be of one of them.
    const day = (n: number) => new Date(Date.parse(`${f.date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const near = f.date
      ? (await userDb.flights.where("date").between(day(-2), day(2), true, true).toArray()).filter(isLiveFlight)
      : [];
    const other = f.date ? photoFlight(read, f, near, Date.now()) : null;
    return {
      name: f.flightNumber || "This flight",
      title: title(f),
      tracked: t ? { outTime: t.outTime, offTime: t.offTime, onTime: t.onTime, inTime: t.inTime } : undefined,
      movesTo: (out) => {
        const sched = read.scheduledOut || f.scheduledOut;
        const d = shownDay({ date: f.outTime || sched ? dateForOut(f, out, sched) : dateOn(f.date, out, zulu), outTime: out }, zulu);
        return d && d !== shownDay(f, zulu) ? formatDay(d) : null;
      },
      other: other ? { id: other.id, name: other.flightNumber || "another flight", title: title(other) } : undefined,
    };
  }, [airportPref, formDataRef, zulu]);
  // The photo is of another flight: handed to that one's form, which the check
  // opens (`photo-review.tsx`), to be checked there.
  const photoToOther = useCallback((flightId: string, read: ReadPhoto) => askPhotoFor(flightId, null, Date.now(), read), []);
  const photo = usePhotoReader(handleOCRDataExtracted, photoAbout, photoToOther);
  const photoRead_ = photo.read;
  const photoCheck = photo.check;
  // A photo asked for from OUTSIDE the form (the Capture Times shortcut, a
  // deck card, a photo shared into the app — `photo-intent.ts`): with the
  // photo, read it now; without, bring the photo row into view, lit, for the
  // tap that opens the camera (only a tap may, on iOS).
  const photoRowRef = useRef<HTMLDivElement>(null);
  const [photoRowLit, setPhotoRowLit] = useState(false);
  const shownFlightId = formData.id;
  useEffect(() => {
    if (!shownFlightId) return;
    const take = () => {
      const intent = takePhotoIntent(shownFlightId);
      if (!intent) return;
      if (intent.done) {
        void photoCheck(intent.done);
        return;
      }
      if (intent.file) {
        void photoRead_(intent.file);
        return;
      }
      setPhotoRowLit(true);
      // After the lower sections may have mounted: the row sits under the
      // schedule, below a phone's first screen on a long form.
      requestAnimationFrame(() =>
        photoRowRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }),
      );
    };
    take();
    return onPhotoIntent(take);
  }, [shownFlightId, photoRead_, photoCheck]);
  useEffect(() => {
    if (!photoRowLit) return;
    const id = window.setTimeout(() => setPhotoRowLit(false), 2400);
    return () => window.clearTimeout(id);
  }, [photoRowLit]);

  return { photo, photoRead, photoRowRef, photoRowLit };
}
