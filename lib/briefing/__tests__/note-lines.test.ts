import { describe, expect, it } from "vitest"
import { addLine, addRunwayLine, breakLine, dropLine, joinUp, linesOf, markOf, numbered, pasteLines, runwaysLeft, settledText, textOf } from "../note-lines"

const TAXI = "Stand: 234 - 238\n18L: C9, C, C2, CROSS RWY 18R, B1, B, A1,\n36R: C11/C13, C, C14/C16, CROSS R/W 36L B9, B, A1, \n(Follow Me Car to park)"
const LIST = "1) DCL via PDC available.\n2) Pushback on APRON 121.85\n3) NADP 1\n4) Airborne Contact APP 119.65"
const NOTES = [
  TAXI,
  LIST,
  "VMR\n02: 6A\n20: 9B",
  "07L: V, S3, S, S1 (9-15)\n             S5,S,S1 (17-32)",
  "07L: 2A / 25R: 2D",
  "Terrain - Airport surrounded by hills\n\nNoise Abatement - NADP 1\n\n",
  "1. On arrival\n2. \u2060RWY Centre Line Lights not available",
  "- one\n- two",
  "Apron 121.85: call early\n1200m",
  "",
]

describe("a note as lines", () => {
  it("is the note, to the character, once put back together", () => {
    for (const n of NOTES) expect(textOf(linesOf(n))).toBe(n)
  })

  it("hangs each runway, number and bullet in the margin", () => {
    expect(linesOf(TAXI).map((l) => markOf(l).mark)).toEqual(["", "18L", "36R", ""])
    expect(linesOf(LIST).map((l) => markOf(l).mark)).toEqual(["1", "2", "3", "4"])
    expect(linesOf("- one").map(markOf)).toEqual([{ mark: "•", runway: false }])
    // A frequency, a length and two runways on one line are words.
    expect(linesOf("Apron 121.85: call early\n1200m\n07L: 2A / 25R: 2D").map((l) => markOf(l).mark)).toEqual(["", "", ""])
  })

  it("reads an item with no space before its runway as the item, and a figure as a figure", () => {
    expect(markOf(linesOf("9.25L DEP")[0])).toEqual({ mark: "9", runway: false })
    expect(linesOf("9.25L DEP")[0].text).toBe("25L DEP")
    expect(linesOf("9.25 NM")[0]).toEqual({ head: "", text: "9.25 NM" })
  })

  it("Enter cuts the line and goes on with the list", () => {
    const l = linesOf(LIST)
    const e = breakLine(l, 1, l[1].text, "")
    expect(textOf(e.lines)).toBe("1) DCL via PDC available.\n2) Pushback on APRON 121.85\n3) \n4) NADP 1\n5) Airborne Contact APP 119.65")
    expect([e.at, e.caret]).toEqual([2, 0])
    // Enter on the empty item ends the list.
    expect(textOf(breakLine(linesOf("1. a\n2. "), 1, "", "").lines)).toBe("1. a\n")
    // Under a runway's line comes a plain one.
    expect(textOf(breakLine(linesOf("02: 6A"), 0, "6A", "").lines)).toBe("02: 6A\n")
  })

  it("Backspace lets go of the label, then joins the line above", () => {
    const l = linesOf("VMR\n02: 6A")
    const first = joinUp(l, 1)!
    expect(textOf(first.lines)).toBe("VMR\n6A")
    const second = joinUp(first.lines, 1)!
    expect([textOf(second.lines), second.at, second.caret]).toEqual(["VMR6A", 0, 3])
    expect(joinUp(linesOf("VMR"), 0)).toBeNull()
  })

  it("a line taken off closes the numbers up", () => {
    expect(textOf(dropLine(linesOf(LIST), 1))).toBe("1) DCL via PDC available.\n2) NADP 1\n3) Airborne Contact APP 119.65")
    expect(textOf(dropLine(linesOf(TAXI), 1))).toBe("Stand: 234 - 238\n36R: C11/C13, C, C14/C16, CROSS R/W 36L B9, B, A1, \n(Follow Me Car to park)")
    // Two lists in one note: the second keeps its own numbers.
    expect(textOf(dropLine(linesOf("1. a\n2. b\n1. c\n2. d"), 0))).toBe("1. b\n1. c\n2. d")
  })

  it("puts a runway's line under the runways, over what is everybody's", () => {
    const e = addRunwayLine(linesOf(TAXI), "36L", null)
    expect([textOf([e.lines[e.at]]), e.at]).toEqual(["36L: ", 3])
    // A continuation stays with its runway.
    expect(addRunwayLine(linesOf("07L: V\n     S5\nGround 121.9"), "25R", null).at).toBe(2)
    expect(textOf(addRunwayLine(linesOf(""), "02", 0).lines)).toBe("02: ")
    expect(textOf(addRunwayLine(linesOf("VMR"), "02", null).lines)).toBe("VMR\n02: ")
  })

  it("adds a line that goes on with the list, and makes one an item", () => {
    expect(textOf(addLine(linesOf(LIST)).lines).endsWith("\n5) ")).toBe(true)
    expect(textOf(numbered(linesOf("1. a\nb"), 1).lines)).toBe("1. a\n2. b")
    expect(textOf(numbered(linesOf("1. a"), 0).lines)).toBe("a")
  })

  it("reads pasted lines as they are written", () => {
    const e = pasteLines(linesOf("VMR\n"), 1, "02: 6A  \n20:\u200b 9B")
    expect(textOf(e.lines)).toBe("VMR\n02: 6A\n20: 9B")
    expect(e.at).toBe(2)
  })

  it("offers the runways the note has no line for", () => {
    expect(runwaysLeft(linesOf("VMR\n02: 6A"), ["02", "20", "02C"])).toEqual(["20"])
    expect(runwaysLeft(linesOf("18L: "), ["18L", "36R"])).toEqual(["36R"])
  })

  it("settles with no blank lines at its ends", () => {
    expect(settledText(linesOf("\n\nTerrain\n\nNADP 1\n\n"))).toBe("Terrain\n\nNADP 1")
    expect(settledText(linesOf("  \n"))).toBe("")
  })
})
