# What the FDP audit of Aug 2026 corrected

Every one of these was wrong in the permissive direction.

### Fixed in this pass (all were wrong in the permissive direction)

- **Rest sub-rules are CUMULATIVE, not alternatives.** Para 3(1) joins (a)–(d)
  with "and", so every applicable one must be met and the requirement is the
  LARGEST. Read as an if/else chain, an 11-hour duty followed by rest with no
  local night required only 3(c)'s 11 hours and ignored 3(b)'s 12.
- **Para 14(2) counts long sectorS, plural.** Only the longest was counted up,
  so a duty of two 8-hour sectors read as 3 effective sectors instead of 4 —
  an hour and a half of FDP the schedule does not allow. `calculateMaxFDP` now
  takes `sectorMinutes: number[]`; `longestSectorMinutes` remains for old
  callers.
- **Para 14(2) applies only to a crew that "only consists of 2 pilots".** The
  adjustment was being applied to augmented crews too (their ceiling comes from
  para 15) and is not named for Table C at all.
- **Para 15(3)(b): no extension without rest facilities.** The augmented
  extension was granted unconditionally. It now requires
  `inFlightRestFacilities === true` — unknown withholds it, because guessing in
  favour of a longer duty is the wrong way to be wrong. Nothing currently sets
  `augmentedCrew`, so this changes no existing figure.
- **A merged overnight duty dropped the long-sector adjustment.** The recompute
  in `mergeAdjacentDutyPeriods` had only the sector COUNT, so an over-long
  merged duty read as compliant. `DutyPeriod.sectorMinutes` now carries the
  lengths through the merge.
- **`includesLocalNight` was given the un-wrapped debrief date.** A duty
  crossing midnight debriefs the following day, and testing the night window
  against the wrong day picked the wrong rest rule (3a vs 3b).
- **The three First Schedule definitions above**, each of which shortened a
  required rest or raised an FDP maximum.
- **Paragraph 4 was not implemented at all.** A roster of consecutive early
  starts asked only for paragraph 3's 10 or 12 hours where the schedule
  requires 24 inclusive of a local night.
- **The FDP maximum was re-derived from the ACTUAL report time** by the merge
  and the acclimatisation pass, against para 10(a). Reported by the owner:
  10:15 shown on a duty entitled to 12:15, which also made a compliant 10:57
  duty read as an exceedance. Now one derivation (`deriveMaxFDP`) over one
  stored basis (`fdpStartLocal`).
- **A LOCAL_STATION schedule report's time was shifted by the departure
  offset**, double-counting it — eight hours, two bands of Table A, on a UTC+0
  departure.
- **A report before midnight UTC was clamped to 00:00Z.** The rostered report
  is the scheduled gate-out less an hour, and for a departure before 01:00Z it
  falls on the previous day — `Math.max(0, …)` moved it to midnight of the
  flight's date, dropping up to an hour of duty and entering Table A on the
  wrong local time (07:55 SGT read as 08:00 — across a band boundary). The duty
  now carries the date it was REPORTED for; its id stays on the flights' date.
- **`calculateRestUntilLegal` still had the if/else chain** the same pass fixed
  in `calculateRestPeriod` — so the countdown a pilot actually reads off the
  dashboard under-stated an 11-hour duty's rest by an hour, and measured the
  local night at home base rather than where the crew member was. It now builds
  the same candidate set, and folds in para 4 when the NEXT duty is known.
