/**
 * Pairing an imported sector with the flight it actually is.
 *
 * The naive approach — walk the sectors, take the first unclaimed flight that
 * matches on date + route — is wrong whenever a day repeats a route, because
 * the answer then depends entirely on the order the two lists happen to be in.
 * A four-leg SIN→PEN→SIN→PEN→SIN day with the report ascending by time and the
 * stored flights descending pairs EVERY leg with the wrong one, and the import
 * proposes swapping all their times.
 *
 * So pairing is decided globally instead: score every plausible pair, sort by
 * score, and claim greedily from the sorted list. An exact time agreement
 * (score 0) is taken before anything else, whatever order the inputs arrive
 * in, and each side is used at most once.
 */

/** Minutes between two HH:MM clock times, wrapping at midnight (0–720). */
export function minutesApart(
  a: string | undefined,
  b: string | undefined
): number | null {
  if (!a || !b) return null;
  const toMin = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
  };
  const ma = toMin(a);
  const mb = toMin(b);
  if (ma === null || mb === null) return null;
  const raw = Math.abs(ma - mb);
  return raw > 720 ? 1440 - raw : raw;
}

/**
 * How far apart one endpoint (departure or arrival) is, comparing whichever
 * times both sides actually carry.
 *
 * Actual-vs-actual and scheduled-vs-scheduled are both tried, and the better
 * agreement wins — a report row carrying only a scheduled time still pairs
 * correctly against a flight that has flown, and vice versa. `null` means
 * neither side offered a comparable time.
 */
export function endpointDelta(
  sectorActual: string | undefined,
  sectorScheduled: string | undefined,
  flightActual: string | undefined,
  flightScheduled: string | undefined
): number | null {
  const options = [
    minutesApart(sectorActual, flightActual),
    minutesApart(sectorScheduled, flightScheduled),
    // `||`: a flight not logged yet holds "", which is no time. Kept, it was no
    // comparison at all, and a repeated route was paired by list order.
    minutesApart(sectorActual || sectorScheduled, flightActual || flightScheduled),
  ].filter((n): n is number => n !== null);
  return options.length > 0 ? Math.min(...options) : null;
}

export interface ScoredPair {
  /** Index into the left-hand list (sectors). */
  left: number;
  /** Index into the right-hand list (flights). */
  right: number;
  /** Lower is a better pairing. */
  cost: number;
}

/** Both ends within ten minutes: the same leg, whatever the others would gain. */
const SURE = 20;

/**
 * Claim pairs cheapest-first, each index used at most once — then exchange two
 * pairs wherever that agrees better OVERALL. On a repeated route running more
 * than half a turnaround late, the first row is nearer the SECOND leg's
 * schedule: cheapest-first took it, and left the other pair hours apart.
 *
 * Ties break on the indices so the result is deterministic regardless of the
 * order pairs were generated in — the whole point of the exercise.
 */
export function assignByCost(pairs: ScoredPair[]): Map<number, number> {
  const sorted = [...pairs].sort(
    (a, b) => a.cost - b.cost || a.left - b.left || a.right - b.right
  );
  const usedLeft = new Set<number>();
  const usedRight = new Set<number>();
  const assignment = new Map<number, number>();

  for (const pair of sorted) {
    if (usedLeft.has(pair.left) || usedRight.has(pair.right)) continue;
    usedLeft.add(pair.left);
    usedRight.add(pair.right);
    assignment.set(pair.left, pair.right);
  }

  const costs = new Map(pairs.map((p) => [`${p.left}|${p.right}`, p.cost]));
  // Squared: two legs each six hours late, not one an hour out and one twelve.
  const cost = (left: number, right: number) => (costs.get(`${left}|${right}`) ?? Infinity) ** 2;
  const owner = new Map([...assignment].map(([left, right]) => [right, left]));
  for (let changed = true; changed; ) {
    changed = false;
    for (const { left, right } of sorted) {
      const mine = assignment.get(left);
      const other = owner.get(right);
      if (mine === undefined || other === undefined || other === left) continue;
      const now = [cost(left, mine), cost(other, right)];
      if (Math.min(...now) <= SURE ** 2 || cost(left, right) + cost(other, mine) >= now[0] + now[1]) continue;
      assignment.set(left, right).set(other, mine);
      owner.set(right, left).set(mine, other);
      changed = true;
    }
  }

  return assignment;
}
