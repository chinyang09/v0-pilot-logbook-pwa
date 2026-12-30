import { describe, expect, it } from "vitest"
import { isIPad, parseUserAgent } from "../user-agent"

// As the owner's own sessions carry them.
const MAC_OR_IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.6 Safari/605.1.15"
const PIXEL = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36"

describe("which device a session is", () => {
  it("calls an iPad an iPad, which its user agent does not", () => {
    expect(isIPad({ userAgent: MAC_OR_IPAD, maxTouchPoints: 5 })).toBe(true)
    expect(isIPad({ userAgent: MAC_OR_IPAD, maxTouchPoints: 0 })).toBe(false)
    expect(isIPad({ userAgent: PIXEL, maxTouchPoints: 5 })).toBe(false)
    expect(parseUserAgent(MAC_OR_IPAD, "iPad").deviceName).toBe("Safari on iPad")
    expect(parseUserAgent(MAC_OR_IPAD).deviceName).toBe("Safari on Mac")
    expect(parseUserAgent("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-Agent/1.0) Chrome/158.0.0.0 Safari/537.36").deviceName).toBe("Claude on Linux")
    expect(parseUserAgent(PIXEL, null).deviceName).toBe("Chrome on Android")
  })
})
