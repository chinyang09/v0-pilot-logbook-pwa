import { describe, expect, it } from "vitest"
import { nextTimeField, startOf, typeDigit, typedTime, untypeDigit } from "../time-entry"

const type = (s: string) => [...s].reduce<string>((d, c) => typeDigit(d, c) ?? d, "")

describe("where a blank time starts", () => {
  // The owner's TR125, 23 Dec 26: scheduled 1605–2050, off blocks 1707.
  const late = { scheduledOut: "16:05", scheduledIn: "20:50", outTime: "17:07" }
  it("beside the times already in", () => {
    expect(startOf(late, "offTime")).toBe("17:22")
    expect(startOf({ ...late, onTime: "21:30" }, "inTime")).toBe("21:35")
    expect(startOf({ offTime: "00:05" }, "outTime")).toBe("23:50")
    expect(startOf({ inTime: "00:02" }, "onTime")).toBe("23:57")
  })
  it("else the schedule, moved by how late it left", () => {
    expect(startOf(late, "inTime")).toBe("21:52")
    expect(startOf(late, "onTime")).toBe("21:47")
    expect(startOf({ scheduledOut: "16:05" }, "outTime")).toBe("16:05")
  })
  it("nothing where nothing says", () => {
    for (const f of ["outTime", "offTime", "onTime", "inTime", "scheduledOut", "scheduledIn", "nightTime"]) expect(startOf({}, f)).toBe("")
    expect(startOf({ outTime: "" }, "offTime")).toBe("")
  })
})

describe("the next time", () => {
  it("walks the blanks in order", () => {
    expect(nextTimeField({}, "outTime")).toBe("offTime")
    expect(nextTimeField({ offTime: "01:00" }, "outTime")).toBe("onTime")
    expect(nextTimeField({}, "inTime")).toBeNull()
    expect(nextTimeField({}, "scheduledOut")).toBe("scheduledIn")
  })
  it("stops where the rest are in, and has no wheels for a passenger", () => {
    expect(nextTimeField({ offTime: "01:00", onTime: "02:00", inTime: "02:05" }, "outTime")).toBeNull()
    expect(nextTimeField({}, "outTime", false)).toBe("inTime")
    expect(nextTimeField({}, "reportTime")).toBeNull()
  })
})

describe("typing a time", () => {
  it("as it is written, or as it is said", () => {
    expect(typedTime(type("0456"))).toBe("04:56")
    expect(typedTime(type("745"))).toBe("07:45")
    expect(typedTime(type("2359"))).toBe("23:59")
    expect(typedTime(type("045"))).toBeNull()
  })
  it("takes no digit that cannot follow", () => {
    expect(typeDigit("2", "4")).toBeNull()
    expect(typeDigit("12", "6")).toBeNull()
    expect(typeDigit("1234", "5")).toBeNull()
  })
  it("never makes a time that is not one, whatever is pressed", () => {
    for (let n = 0; n < 10000; n++) {
      const t = typedTime(type(String(n).padStart(4, "0") + "000"))
      expect(t && Number(t.slice(0, 2)) < 24 && Number(t.slice(3)) < 60).toBe(true)
    }
  })
  it("takes one back, the app's own zero with it", () => {
    expect(untypeDigit("07")).toBe("")
    expect(untypeDigit("02")).toBe("0")
    expect(untypeDigit("0745")).toBe("074")
  })
})
