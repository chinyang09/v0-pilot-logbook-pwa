/**
 * A NOTAM or a company bulletin DECIPHERED (the owner, 31 Dec 2026: "a smart
 * PWA that is able to decipher briefs well to inform user well"): the writer's
 * abbreviations spelled out (`plainWords`), and the one sentence in it that
 * asks something of this crew (`notamAsks`, `intamAsks`) — "POTENTIAL FOR MISSED ALTITUDE
 * CONSTRAINTS DURING ILS 25R APPROACH" is a title; what it asks is VH515 set to
 * "at 4500FT" in the FMS, nine lines down.
 *
 * Nothing is made up: the words are the writer's, each abbreviation as ICAO
 * Doc 8400 has it, and the text as issued is a tap under it. A name it does not
 * know stays in capitals. Where there is more than one thing to do the first is
 * shown and the rest are counted. Pure.
 */

import { stationsOf, type Briefing, type Intam, type Notam } from "./types"
import { notamBody, notamTitle, reflowLines, splitItem } from "./notam-text"

/** ICAO Doc 8400 (PANS-ABC), those met in the packages held. */
const WORDS: Record<string, string> = {
  ABM: "abeam", ABV: "above", ACFT: "aircraft", ACT: "active", AD: "aerodrome", ADJ: "adjacent", ADZ: "advised", AFT: "after", ALT: "altitude", ALTN: "alternate", AP: "airport",
  APCH: "approach", APN: "apron", APV: "approved", ARR: "arrival", ASSOC: "associated", AVBL: "available", AUTH: "authorised", BDRY: "boundary", BFR: "before", BLDG: "building", BLW: "below", BTN: "between", ATTN: "attention",
  CAL: "call", CHG: "change", CK: "check", CL: "centreline", CLR: "clearance", CLBR: "calibration", CLSD: "closed", CNL: "cancelled", CONC: "concrete", COND: "conditions", CONST: "construction", CONT: "continue", COORD: "coordinates", CTC: "contact", CTL: "control", CTN: "caution",
  DEP: "departure", DEST: "destination", DEV: "deviation", DIST: "distance", DLA: "delay", DCT: "direct", DLY: "daily", DRG: "during", DTRT: "deteriorated", ELEV: "elevation", EMERG: "emergency", ENG: "engine",
  EST: "estimated", ENR: "en route", EQPT: "equipment", EV: "every", EXC: "except", EXER: "exercise", EXP: "expect", EXTD: "extended", FAC: "facilities", FLT: "flight", FLTCK: "flight check", FLG: "flashing", FLW: "following",
  FM: "from", FRM: "from", FNA: "final approach", FREQ: "frequency", FRNG: "firing", GND: "ground", GP: "glide path", HGT: "height", HLDG: "holding", HR: "hours", INFO: "information", INSTL: "installation", INT: "intersection", INSTR: "instrument",
  INTL: "international", LDG: "landing", LGT: "lights", LGTS: "lights", LGTD: "lit", LTD: "limited", LVL: "level", MAINT: "maintenance", MIL: "military", MNM: "minimum", MNT: "monitor", MNTN: "maintain", MSG: "message", NGT: "night", NML: "normal", NR: "number", OBST: "obstacle",
  OPR: "operating", OPS: "operations", PAX: "passenger", POSN: "position", POSS: "possible", PRI: "primary", PWR: "power", PRKG: "parking", PROC: "procedure", PSG: "passing", PSN: "position", RCL: "centreline", REF: "reference", REQ: "request",
  RMK: "remarks", RQMNTS: "requirements", RTE: "route", RWY: "runway", RWYS: "runways", SDBY: "standby", SER: "service", SFC: "surface", SGL: "signal", SKED: "scheduled", SRY: "secondary", STD: "standard", SUP: "supplement", SVC: "service", TAX: "taxi", TEMPO: "temporarily", TFC: "traffic", THR: "threshold", THRU: "through",
  TIL: "until", TKOF: "take-off", TRG: "training", TWY: "taxiway", TWYS: "taxiways", TXL: "taxilane", "U/S": "out of service", UFN: "until further notice", VCY: "vicinity", VER: "vertical", VIS: "visibility", WI: "within",
  WIP: "work in progress", WO: "without", WPT: "waypoint", WRNG: "warning", WX: "weather", XBAR: "crossbar", XNG: "crossing",
}

/** Said in capitals, as they are read. */
const CAPITALS = new Set(
  ("A B C D E F G H J K L M N P Q R S T U V W X Y Z ILS LOC DME VOR DVOR NDB RNAV RNP GPS GNSS PAPI ALS SFL REDL RCLL RVR ATIS D-ATIS ATC ATCS ATS ACC APP TWR FMS FCU MCDU FCOM MEL CDL PF PM PIC FO TCAS GPWS EGPWS " +
    "QNH AMSL AGL MSL MSA UTC AIP AIC SID STAR IAC IAP FIR TMA CTR CTOT TSAT EOBT ATFM VDGS APU GPU IOCC CAG FOPS MHZ NM FT KG KM IFR VFR VMC IMC CAT I II III IV HUD LVP TORA TODA ASDA LDA TDZ PCR PCN PDG RFF ACP NTLS ADS-B CPDLC " +
    "SPD MACH IRU PSR SSR AIRAC MET IATA ICAO RETIL RET TACAN METAR FPL FAP MOCA AFTN HKIA COBT GDP PBN IPA AR ATSU TR").split(" "),
)

/** Written with a capital, as places and makers are. */
const PROPER = new Set("HONG KONG SINGAPORE CHANGI MACAU MACAO THAILAND CAMBODIA VIETNAM MALAYSIA INDONESIA CHINA TAIWAN PHILIPPINES BRUNEI ZHUHAI GUANGZHOU SHENZHEN KUALA LUMPUR JAKARTA BANGKOK TAIPEI MANILA PHNOM PENH JOHOR BAHRU SENAI KOTA KINABALU BHARU TAWAU SABAH HANOI SANYA AIRBUS FLYSMART THAI CAMBODIAN CHINESE MONDAY TUESDAY WEDNESDAY THURSDAY FRIDAY SATURDAY SUNDAY SUN MON TUE WED THU FRI SAT JAN FEB MAR APR JUN JUL AUG SEP OCT NOV DEC JANUARY FEBRUARY APRIL JUNE JULY AUGUST SEPTEMBER OCTOBER NOVEMBER DECEMBER".split(" "))
const UNITS: Record<string, string> = { FT: "ft", M: "m", NM: "nm", KM: "km", KT: "kt", KTS: "kt", KG: "kg", MHZ: "MHz", KHZ: "kHz", DEG: "deg", CM: "cm" }
const FILLERS = new Set("IS ARE AND OR FOR ON AT IN OF TO BY NOT HAS WAS THE ALL WITH".split(" "))
/** After these a letter alone is a name: "TAXIWAY A". Elsewhere "A" is the article. */
const LETTERED = /^(?:TWYS?|TAXIWAYS?|TXL|STANDS?|POINT|ANNEX|ZONE|AREA|BAY|CODE|CAT|CLASS|ITEM|PIER|TERMINAL)$/

/** Common words of five letters: the length of a waypoint's name, which any other is taken to be. */
const FIVE = new Set(
  ("ABOUT ABOVE ABORT ADDED AFTER AGAIN ALERT ALLOW ALONG ALTER APRON AREAS ARISE ARRAY ASIDE AVERT AVOID AWARE BASED BASIC BASIS BEGIN BEING BELOW BIRDS BLANK BLAST BLOCK BOARD BOUND BRAKE BRIEF BRING BUILT CABIN CARRY CATCH CAUSE CHART CHECK CIVIL CLAIM CLASS CLEAN CLEAR CLIMB CLOCK CLOSE CODES COLOR COULD COUNT COVER CRANE CREWS CROSS DAILY DATED DELAY DEPTH DIRTY DRAWN DRIFT DRILL DRIVE DRONE EARLY EARTH EIGHT EMPTY ENDED ENTER ENTRY EQUAL ERROR EVENT EVERY EXACT EXIST EXITS EXTRA FALSE FAULT FENCE FIELD FINAL FIRES FIRST FIXED FIXES FLARE FLASH FLEET FLIES FLOOR FLOWN FORCE FOUND FRAME FRESH FRONT FULLY GATES GEARS GIVEN GLARE GLIDE GRADE GRASS GREEN GROUP GUARD GUIDE HAPPY HEADS HEAVY HILLY HOLDS HOURS HOVER INNER INPUT ISSUE ITEMS JOINT KITES KNOWN KNOTS LARGE LASER LATER LAYER LEAVE LEVEL LIGHT LIMIT LINES LINKS LOCAL LOWER MAJOR MAKES MARKS MATCH METAL METER METRE MIGHT MINOR MIXED MODEL MODES MOTOR MOUNT MOVED NEVER NIGHT NOISE NORTH NOTAM NOTED NOTES OCCUR OFFER ORDER OTHER OUTER PAINT PANEL PARTS PATCH PATHS PHASE PITCH PITOT PLACE PLAIN PLANE PLANS PLANT PLATE POINT PORTS POWER PRESS PRIOR PROBE PROOF QUICK QUIET RADAR RADIO RAISE RANGE RAPID RATES REACH READY REFER RESET RIGHT ROUTE RULES SAFER SCOPE SEVEN SHALL SHARP SHIFT SHIPS SHORT SHOWN SIDES SIGNS SIXTY SLOPE SMALL SMOKE SOLAR SOLID SOUND SOUTH SPACE SPEED STAFF STAGE STAND START STATE STEEL STEPS STILL STOPS STRIP STUDY SWING TABLE TAKEN TAKES TAXIS TERMS THEIR THERE THESE THING THIRD THOSE THREE TIMES TITLE TOTAL TOUCH TOWER TRACK TRAIL TRAIN TREAT TREES TRIAL TURNS TYPES UNDER UNITS UNTIL UPPER USAGE USERS USING USUAL VALID VISIT VITAL VOICE WAGON WATCH WATER WHEEL WHERE WHICH WHILE WHITE WHOLE WINDS WINGS WORKS WORLD WOULD WRONG ALARM APART AUDIO CARGO CEASE CYCLE EMAIL HOTEL HOUSE LEAST MERCY MONTH MULTI PILOT QUERY QUOTA RIGID SENSE SINCE STAKE STORM TONIC VALUE WIDTH SLABS ICING RADII VALVE BLEED TOWED BEACH METRO").split(" "),
)

/** The names this flight's papers use: its waypoints, procedures and airports. */
export function namesOf(b: Briefing): Set<string> {
  return new Set([...b.navlog.map((p) => p.name), ...(b.sid?.waypoints ?? []).map((p) => p.name), ...(b.star?.waypoints ?? []).map((p) => p.name), b.sid?.name ?? "", b.star?.name ?? "", b.flight.dep, b.flight.arr, b.flight.depIata, b.flight.arrIata, ...b.alternates.map((a) => a.icao), ...stationsOf(b).map((x) => x.icao)])
}

/**
 * Capitals into a sentence: "THE ILS APCH MODE SHALL NOT BE ACT TIL PSG WPT
 * TOPUN" → "The ILS approach mode shall not be active until passing waypoint
 * TOPUN". A code, a designator and a name stay as printed.
 */
export function plainWords(text: string, names: ReadonlySet<string> = new Set()): string {
  // "RWY34L": the word from its number; "IMPLEMENTED,PILOTS"; a closure that is temporary.
  const t = text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b(RWYS?|TWYS?|TXL)(?=\d)/g, "$1 ")
    .replace(/,(?=[A-Z]{2})/g, ", ")
    .replace(/\bTEMPO(?:RARILY)? (?=(?:CLOSURE|CHANGES?|RESTRICTED|AREA|WORKS?|CRANES?|OBST|FIXED|DISPLACE)\b)/g, "TEMPORARY ")
  let before = ""
  const word = (p: string, last: string): string => {
    if (names.has(p) || (/^(?:WPT|WAYPOINT|FIX)$/.test(last) && /^(?:[A-Z]{5}|[A-Z]+\d+[A-Z]?)$/.test(p))) return p
    // A navaid by its letters: "VOR/DME BTM".
    if (/^[A-Z]{2,3}$/.test(p) && /(?:VOR|NDB|DME)$/.test(last) && !WORDS[p] && !FILLERS.has(p)) return p
    if (p === "A") return LETTERED.test(last) ? "A" : "a"
    if (WORDS[p]) return WORDS[p]
    if (CAPITALS.has(p)) return p
    if (PROPER.has(p)) return p[0] + p.slice(1).toLowerCase()
    const unit = p.match(/^(\d+)([A-Z]{1,3})$/)
    if (unit && UNITS[unit[2]]) return `${unit[1]} ${UNITS[unit[2]]}`
    const make = p.match(/^(A\d{3})(NEO|CEO)$/)
    if (make) return make[1] + make[2].toLowerCase()
    if (/\d/.test(p)) return p
    if (p.includes("-")) return p.split("-").map((x) => word(x, "TWY")).join("-")
    // A region's letters: an airport or a FIR ("VTBB", "ZGHA").
    if (/^(?:WS|WM|WB|VV|VT|VD|VH|VM|VL|VY|VO|Z[BGHJLPSUWY]|RP|RC|RJ|RK)[A-Z]{2}$/.test(p)) return p
    // Any other name of five letters is a waypoint's, or a word not known here: in capitals either way.
    if (/^[A-Z]{5}$/.test(p) && !FIVE.has(p) && !/(?:ED|S|LY|ER|ING)$/.test(p)) return p
    return p.toLowerCase()
  }
  const out = t.replace(/'[A-Z]{2,3}'|U\/S\b|[A-Z0-9][A-Z0-9'-]*(?:\/[A-Z0-9]+)*/g, (w, at: number) => {
    const last = before
    before = w
    // "AIP … AD 2.24" is the AIP's own part.
    return w[0] === "'" || (w === "AD" && /^\s*\d/.test(t.slice(at + 2))) ? w : w === "U/S" ? WORDS[w] : w.split("/").map((p) => word(p, last)).join("/")
  })
  return out.replace(/^(["'(]?)([a-z])/, (_, q: string, c: string) => q + c.toUpperCase()).replace(/(?<!etc)(\.\s+)([a-z])/g, (_, s: string, c: string) => s + c.toUpperCase())
}

/** A NOTAM's first line in plain words — with what it runs into where it ends on a colon ("FLW SID PROCEDURE U/S:" says nothing by itself). */
export function plainLine(n: Pick<Notam, "text" | "location">, names?: ReadonlySet<string>): string {
  const title = notamTitle(n)
  const under = /:$/.test(title.trim()) ? notamBody(n).filter((x) => x.kind !== "rule").slice(0, 3).map((x) => splitItem(x.text)?.text ?? x.text).join("; ") : ""
  return plainWords(under ? `${title} ${under}` : title, names).replace(/[.;]$/, "")
}

/* ── what it asks ────────────────────────────────────────────────────────── */

const ASKS = /\b(?:SHALL|MUST|SHOULD(?! READ)|ARE TO|DO NOT(?! (?:HAVE|INDICATE|EXIST|MEET|PROVIDE|COINCIDE|REFLECT))|NOT ALLOWED|NOT PERMITTED|NOT AUTHORI[SZ]ED|PROHIBITED|EXER(?:CISE)?\s+(?:EXTREME\s+)?(?:CTN|CAUTION|VIGILANCE)|CAUTIONED|(?<!TO )ENSURE|(?<!TO )AVOID|(?:REQUIRED|ADVISED|ADZ|REMINDED) TO)\b/
/** Said to somebody else, or of the paper itself. */
const NOT_THE_CREW =
  /FAMILIARI[SZ]E|FAMILIARITY|TO INFORM ALL|FAMILIAR WITH|IN CONJUNCTION|COGNI[SZ]ANT|\bAIS\b|SUPERSEDED|NOTIFIED|PUBLISHED|\bREVIEW\b|\bREFER TO\b|(?:AIRLINE|AIRSPACE|AIRCRAFT|ACFT) (?:OPERATORS?|USERS?)|\bOPERATORS? (?:SHALL|MUST|SHOULD|ARE)|VEHICLES? (?:SHALL|MUST|ARE)|EQUIPMENT (?:SHALL|MUST)|FLIGHT PLANN?ING|\bFPL\b|\bGA\b|HELICOPTER|GLIDER|\bVFR\b|\bUAS?\b|DRONE|STUDENT|WIDE ?-?BODY|\bB7[478]\d|\bA3[3-8]\d\b|CODE [D-F]\b|PERSONNEL (?:SHALL|MUST)|WILL BE|SITUATIONAL AWARENESS/
const DIGIT_OR_NAME = /\d|\b(?:WPT|WAYPOINT)\b/

const sentences = (blocks: readonly { kind: string; text: string }[]): string[] => {
  const out: string[] = []
  const said = blocks.filter((x) => x.kind !== "rule").map((x) => ({ item: x.kind === "item", text: (splitItem(x.text)?.text ?? x.text).replace(/^RMK\s*[:/]\s*-?\s*/, "") }))
  said.forEach((x, i) => {
    let text = x.text
    // "… ADHERE STRICTLY TO THE FOLLOWING:" is its items.
    if (/:$/.test(text)) {
      const items: string[] = []
      for (let k = i + 1; k < said.length && said[k].item; k++) items.push(said[k].text.replace(/\.$/, ""))
      const list = items.join("; ")
      if (!ASKS.test(text) || NOT_THE_CREW.test(text)) return
      if (!items.length || list.length > 220) return void out.push(text.slice(0, -1))
      // Its own words too where they turn the list round ("DO NOT USE …:"), or are few.
      if (/\bNOT\b|PROHIBITED/.test(text) || text.length <= 60) text = `${text} ${list}`
      else text = list
      out.push(`\u0001${text}`)
      return
    }
    // Not at "ETC.", nor inside "4.5".
    for (const s of text.split(/(?<!\b(?:ETC|NO|NR|E\.G|I\.E))\.(?:\s+|$)|;\s+(?=[A-Z])/)) if (s.trim()) out.push(s.trim())
  })
  return out
}

export interface Ask {
  /** In plain words, the writer's own. */
  text: string
  /** How many other things it asks. */
  more: number
}

/** The subject dropped where it is the reader: "FLIGHT CREW SHALL MODIFY …" → "Modify …". */
const toReader = (s: string) =>
  s
    .replace(/^(?:THEREFORE|HOWEVER),?\s+/, "")
    .replace(/^(?:ALL )?(?:FLIGHT CREWS?|FLT CREWS?|CREWS?|PILOTS?|ACFT|AIRCRAFT)\s+(?:SHALL|MUST|ARE TO|ARE (?:REMINDED|ADVISED|ADZ|REQUIRED|REQUESTED) TO)\s+/, "")
    .replace(/^NOT (?=[A-Z])/, "DO NOT ")

/** Whether a sentence names a runway, and none of them is ours. */
const elsewhere = (s: string, runway: string) => {
  if (!runway) return false
  const ids = [...s.matchAll(/\b(?:R(?:WY|UNWAY)S?|ILS)\s*(\d{2}[LCR]?)(?:\s*\/\s*(\d{2}[LCR]?|[LCR]\b))?/g)].flatMap((m) => [m[1], m[2] ? (/^\d/.test(m[2]) ? m[2] : m[1].slice(0, 2) + m[2]) : ""]).filter(Boolean)
  return ids.length > 0 && !ids.some((id) => id === runway || id === runway.replace(/[LCR]$/, "") || (id.length === 2 && runway.startsWith(id)))
}

function pick(list: readonly string[], runway: string, names: ReadonlySet<string>, said: string): Ask | null {
  const asks = list.filter((s) => (s[0] === "\u0001" || ASKS.test(s)) && !NOT_THE_CREW.test(s) && !elsewhere(s, runway)).map((s) => s.replace("\u0001", ""))
  if (!asks.length) return null
  const score = (s: string) =>
    (runway && new RegExp(`\\b${runway}\\b`).test(s) ? 2 : 0) + (/\bNOT\b|PROHIBITED|\bONLY\b/.test(s) ? 2 : 0) + (DIGIT_OR_NAME.test(s) ? 2 : 0) + (/\b(?:SHALL|MUST|DO NOT)\b/.test(s) ? 1 : 0) - (/AT ALL TIMES|ADHERE TO ALL|COMPLIANCE|APPROPRIATE/.test(s) ? 2 : 0) - (s.length > 190 ? 4 : 0)
  const best = asks.reduce((a, s) => (score(s) > score(a) ? s : a))
  if (best.length > 260) return null
  const text = plainWords(toReader(best), names).replace(/[.;]$/, "")
  return text.toUpperCase() === said.toUpperCase().replace(/\.$/, "") ? null : { text, more: asks.length - 1 }
}

/** What a NOTAM asks of the crew; null where it asks nothing, or only what its title already says. */
export function notamAsks(n: Pick<Notam, "text" | "location">, runway: string, names?: ReadonlySet<string>): Ask | null {
  const title = notamTitle(n)
  return pick(sentences([...(title.endsWith("…") ? [] : [{ kind: "para", text: title }]), ...notamBody(n)]), runway, names ?? new Set(), plainWords(title, names))
}

/** What a company bulletin asks. */
export const intamAsks = (i: Intam, names?: ReadonlySet<string>): Ask | null => pick(sentences(reflowLines(i.body.split("\n"))), "", names ?? new Set(), "")
