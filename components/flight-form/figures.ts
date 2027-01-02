/**
 * The figures a flight's own times, airports and crew come to: worked out
 * here, and laid over the form. Nothing of React: both are plain functions.
 */
import { useAirportByIcao } from "@/hooks/data";
import type { FlightLog } from "@/lib/db";
import {
  autoCategoryTimes,
  calculateBlockTime,
  airborneTimes,
  wheelsTimes,
  calculateFlightTime,
  calculateDayTime,
  hasCoordinates,
  calculateTakeoffsLandings,
  calculateRoleTimes,
  type BlockFollowingField,
  categoryState,
  ROLE_TIME_FIELDS,
  BLOCK_FOLLOWING_FIELDS,
} from "@/lib/utils/flight-calculations";
import { calculateNightTimeComplete } from "@/lib/utils/night-time";
import { isValidHHMM } from "@/lib/utils/time";
import { usePreferences } from "@/components/providers/preferences-provider";
import { getEntryType } from "@/lib/utils/entry-type";

/** What the figures are worked out from. */
export type FigureInputs = Pick<
  Partial<FlightLog>,
  | "date"
  | "outTime"
  | "offTime"
  | "onTime"
  | "inTime"
  | "departureIcao"
  | "arrivalIcao"
  | "flightNumber"
  | "departureIata"
  | "arrivalIata"
  | "importSource"
  | "aircraftType"
  | "picName"
  | "sicName"
  | "additionalCrew"
  | "nightTime"
  | "dayTakeoffs"
  | "dayLandings"
  | "nightTakeoffs"
  | "nightLandings"
  | "entryType"
  | "isSimulator"
>;

type FormAirport = NonNullable<ReturnType<typeof useAirportByIcao>> | null;

export type Figures = ReturnType<typeof figuresOf>;

export function figuresOf(
  formData: FigureInputs,
  {
    formPilotFlying,
    formPilotRole,
    depAirport,
    arrAirport,
    airportsPending,
    autoFill,
  }: {
    formPilotFlying: boolean;
    formPilotRole: FlightLog["pilotRole"];
    depAirport: FormAirport;
    arrAirport: FormAirport;
    /** Still being looked up, which is not missing. */
    airportsPending: boolean;
    autoFill: ReturnType<typeof usePreferences>["preferences"]["autoFill"];
  },
) {
  // A simulator derives nothing from its OUT/IN: its duration is
  // `simulatedInstrumentTime`, and a block time computed here was written
  // back on every open — four hours of block, and four of SIC from it,
  // for every session the pilot looked at.
  // Nor does a positioning sector, which was not flown by this pilot at all:
  // no night, no takeoff or landing either.
  const entryType = getEntryType({ entryType: formData.entryType, isSimulator: formData.isSimulator });
  if (entryType !== "flight") {
    const positioning = entryType === "positioning";
    return {
      blockTime: "00:00",
      flightTime: "00:00",
      nightTime: positioning ? "00:00" : formData.nightTime || "00:00",
      dayTime: "00:00",
      dayTakeoffs: positioning ? 0 : formData.dayTakeoffs ?? 0,
      dayLandings: positioning ? 0 : formData.dayLandings ?? 0,
      nightTakeoffs: positioning ? 0 : formData.nightTakeoffs ?? 0,
      nightLandings: positioning ? 0 : formData.nightLandings ?? 0,
      picTime: "00:00",
      sicTime: "00:00",
      picusTime: "00:00",
      dualTime: "00:00",
      instructorTime: "00:00",
      // A session's simulated instrument time IS its length: not touched.
      filled: { crossCountryTime: "00:00", multiPilotTime: "00:00", soloTime: "00:00" } as ReturnType<typeof autoCategoryTimes>,
      placed: true,
    };
  }

  const blockTime =
    formData.outTime &&
    formData.inTime &&
    isValidHHMM(formData.outTime) &&
    isValidHHMM(formData.inTime)
      ? calculateBlockTime(formData.outTime, formData.inTime)
      : "00:00";

  // Off→on, or out→in when OFF/ON were not recorded (`airborneTimes`).
  const moved = {
    outTime: formData.outTime,
    offTime: formData.offTime,
    onTime: formData.onTime,
    inTime: formData.inTime,
    flightNumber: formData.flightNumber,
    departureIcao: formData.departureIcao,
    departureIata: formData.departureIata,
    arrivalIcao: formData.arrivalIcao,
    arrivalIata: formData.arrivalIata,
    blockTime,
    importSource: formData.importSource,
  };
  const airborne = airborneTimes(moved);
  // The sun's question is asked of the wheels, not the gate.
  const wheels = wheelsTimes(moved);
  const flightTime = airborne ? calculateFlightTime(airborne.off, airborne.on) : "00:00";

  let nightTime = "00:00";
  let dayTime = "00:00";
  const af = autoFill;

  const unplaced = (!!formData.departureIcao && !depAirport) || (!!formData.arrivalIcao && !arrAirport);
  if (airportsPending || af.night === false || (unplaced && formData.outTime && formData.inTime)) {
    // Hold what the flight already has until both airports are known — or
    // for good, at an airport this device does not have or with the rule off.
    nightTime = formData.nightTime || "00:00";
    dayTime = calculateDayTime(blockTime, nightTime);
  } else if (
    formData.date &&
    formData.outTime &&
    formData.inTime && // We only STRICTLY need Out and In for the calculation to proceed
    depAirport &&
    arrAirport &&
    isValidHHMM(formData.outTime) &&
    isValidHHMM(formData.inTime)
  ) {
    const depLat = depAirport.latitude ?? (depAirport as any).lat;
    const depLon = depAirport.longitude ?? (depAirport as any).lon;
    const arrLat = arrAirport.latitude ?? (arrAirport as any).lat;
    const arrLon = arrAirport.longitude ?? (arrAirport as any).lon;

    if (
      hasCoordinates({ latitude: depLat, longitude: depLon }) &&
      hasCoordinates({ latitude: arrLat, longitude: arrLon })
    ) {
      // Pass the EFFECTIVE times to the calculator
      const nightResult = calculateNightTimeComplete(
        formData.date,
        formData.outTime,
        formData.offTime ?? "", // Pass raw values, helper handles the fallback
        formData.onTime ?? "",
        formData.inTime,
        { lat: depLat, lon: depLon }, // Pass as object
        { lat: arrLat, lon: arrLon } // Pass as object
      );
      nightTime = nightResult.nightTimeHHMM;
      dayTime = nightResult.dayTimeHHMM;

    } else {
      // Airports are present but lack usable coordinates (a custom airport
      // saved blank reads 0°N 0°E): there is no night time to compute, so
      // keep the one the flight has rather than writing 00:00 over it, and
      // split day time from block − that.
      nightTime = formData.nightTime || "00:00";
      dayTime = calculateDayTime(blockTime, nightTime);
    }
  } else {
    // Fallback: calculate day as block - night
    dayTime = calculateDayTime(blockTime, nightTime);
  }

  const toLdg = airportsPending
    ? {
        dayTakeoffs: formData.dayTakeoffs ?? 0,
        dayLandings: formData.dayLandings ?? 0,
        nightTakeoffs: formData.nightTakeoffs ?? 0,
        nightLandings: formData.nightLandings ?? 0,
      }
    : formData.date && wheels
      ? calculateTakeoffsLandings(
          formData.date,
          wheels.off,
          wheels.on,
          depAirport,
          arrAirport,
          formPilotFlying,
          formData.outTime,
          {
            dayTakeoffs: formData.dayTakeoffs,
            nightTakeoffs: formData.nightTakeoffs,
            dayLandings: formData.dayLandings,
            nightLandings: formData.nightLandings,
          }
        )
      : {
          dayTakeoffs: 0,
          dayLandings: 0,
          nightTakeoffs: 0,
          nightLandings: 0,
        };

  const roleTimes = calculateRoleTimes(
    blockTime,
    formPilotRole
  );

  // A role whose switch is off is left as the flight has it.
  const gatedRoleTimes: Partial<typeof roleTimes> = {
    ...(af.pic !== false ? { picTime: roleTimes.picTime } : {}),
    ...(af.sic !== false ? { sicTime: roleTimes.sicTime } : {}),
    ...(af.p1us !== false ? { picusTime: roleTimes.picusTime } : {}),
    ...(af.dualRcvd !== false ? { dualTime: roleTimes.dualTime } : {}),
    ...(af.dualGiven !== false ? { instructorTime: roleTimes.instructorTime } : {}),
  };

  // The other categories, by the rule the store's recalculation has.
  const filled = autoCategoryTimes(
    {
      departureIcao: formData.departureIcao,
      arrivalIcao: formData.arrivalIcao,
      pilotRole: formPilotRole,
      aircraftType: formData.aircraftType,
      picName: formData.picName,
      sicName: formData.sicName,
      additionalCrew: formData.additionalCrew,
    },
    blockTime,
    flightTime,
    af,
  );

  return {
    blockTime,
    flightTime,
    nightTime,
    dayTime,
    ...toLdg,
    ...gatedRoleTimes,
    filled,
    placed: !airportsPending && !unplaced,
  };
}

/** The form with its figures as worked out, the pilot's own left alone; the SAME form where nothing differs. */
export function withFigures(
  prev: Partial<FlightLog>,
  calculatedFields: Figures,
  manualOverrides: FlightLog["manualOverrides"],
): Partial<FlightLog> {
  const updates: Partial<FlightLog> = {};

  if (prev.blockTime !== calculatedFields.blockTime) updates.blockTime = calculatedFields.blockTime;
  if (prev.flightTime !== calculatedFields.flightTime) updates.flightTime = calculatedFields.flightTime;

  if (!manualOverrides.nightTime) {
    if (prev.nightTime !== calculatedFields.nightTime) updates.nightTime = calculatedFields.nightTime;
    if (prev.dayTime !== calculatedFields.dayTime) updates.dayTime = calculatedFields.dayTime;
  } else {
    // A pinned night time still leaves DAY time derived: it is the rest of
    // the block. Skipping it with the night meant an edited IN changed the
    // block and left day + night no longer adding up to it.
    const day = calculateDayTime(calculatedFields.blockTime, prev.nightTime || "00:00");
    if (prev.dayTime !== day) updates.dayTime = day;
  }

  if (!manualOverrides.dayTakeoffs && !manualOverrides.nightTakeoffs) {
    if (prev.dayTakeoffs !== calculatedFields.dayTakeoffs) updates.dayTakeoffs = calculatedFields.dayTakeoffs;
    if (prev.nightTakeoffs !== calculatedFields.nightTakeoffs) updates.nightTakeoffs = calculatedFields.nightTakeoffs;
  }
  if (!manualOverrides.dayLandings && !manualOverrides.nightLandings) {
    if (prev.dayLandings !== calculatedFields.dayLandings) updates.dayLandings = calculatedFields.dayLandings;
    if (prev.nightLandings !== calculatedFields.nightLandings) updates.nightLandings = calculatedFields.nightLandings;
  }

  // The hour categories, on the rule the store's recalculation uses
  // (`categoryState`): unset → its auto-fill rule; set to the block
  // ("USE") → follows the block as OUT/IN move; any other figure → the
  // pilot's, left alone. A real pin on one role time owns the whole split.
  const stateOf = (f: BlockFollowingField) => categoryState(prev, f, manualOverrides);
  const rolePinned = ROLE_TIME_FIELDS.some((f) => stateOf(f) === "pinned");
  const computed: Partial<Record<BlockFollowingField, string | null>> = { ...calculatedFields.filled };
  for (const f of ROLE_TIME_FIELDS) computed[f] = rolePinned ? null : (calculatedFields[f] ?? null);
  for (const f of BLOCK_FOLLOWING_FIELDS) {
    const state = stateOf(f);
    const next = state === "block" ? calculatedFields.blockTime : state === "pinned" ? null : (computed[f] ?? null);
    if (next !== null && prev[f] !== next) updates[f] = next;
  }

  // Nothing changed — return same reference so React skips the re-render
  if (Object.keys(updates).length === 0) return prev;
  return { ...prev, ...updates };
}
