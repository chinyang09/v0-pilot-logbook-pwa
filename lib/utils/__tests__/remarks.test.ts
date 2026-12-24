import { describe, expect, it } from "vitest"
import { pilotRemarks } from "../remarks"

describe("the pilot's own remarks", () => {
  it("leaves out what an early build kept there", () => {
    expect(pilotRemarks("[TO/LDG decision recorded] 2026-06-16")).toBe("")
    expect(pilotRemarks("Draft from schedule: TR517\n[TO/LDG decision recorded] 2026-06-16")).toBe("")
    expect(pilotRemarks("Hail at FL340\n[TO/LDG decision recorded] 2026-04-15")).toBe("Hail at FL340")
  })
  it("leaves a remark with none of it as it is typed, to the last space", () => {
    expect(pilotRemarks("Go-around \n")).toBe("Go-around \n")
    expect(pilotRemarks("The draft from schedule: wrong gate")).toBe("The draft from schedule: wrong gate")
    expect(pilotRemarks(undefined)).toBe("")
  })
})
