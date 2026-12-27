/**
 * How much is asked of the network at a time.
 *
 * A request is given up after 30 seconds, and the next one was the same size:
 * on roaming data slowed to 64 kbps two imported briefings (335KB) were sent
 * whole, given up and sent whole again for as long as the link was slow, with
 * the day's OUT and IN waiting behind them (27 Dec 2026). So a request that
 * got no answer is followed by a quarter of it, and it grows again only as far
 * as the last answer says the link has room for.
 */
export const FULL_PUSH_BYTES = 1_500_000
export const FULL_PULL_LIMIT = 500
const LEAST_PUSH_BYTES = 8_000
const LEAST_PULL_LIMIT = 8
/** What a request is sized to take, well inside the 30 seconds. */
const AIM_MS = 12_000
/** A pull says nothing of its bytes: only a quick one asks for more. */
const QUICK_MS = 3_000

export class SyncPace {
  pushBytes = FULL_PUSH_BYTES
  pullLimit = FULL_PULL_LIMIT

  /** No answer to a request carrying `sentBytes` (0 where it only asked). */
  failed(sentBytes: number) {
    if (sentBytes > 0) this.pushBytes = Math.max(LEAST_PUSH_BYTES, Math.min(this.pushBytes, sentBytes) / 4)
    this.pullLimit = Math.max(LEAST_PULL_LIMIT, Math.floor(this.pullLimit / 4))
  }

  /** `sentBytes` answered in `ms`. */
  answered(ms: number, sentBytes: number) {
    const room = (sentBytes * AIM_MS) / Math.max(ms, 1)
    this.pushBytes = Math.min(FULL_PUSH_BYTES, Math.max(this.pushBytes, Math.min(room, this.pushBytes * 4)))
    if (ms <= QUICK_MS) this.pullLimit = Math.min(FULL_PULL_LIMIT, this.pullLimit * 4)
  }
}
