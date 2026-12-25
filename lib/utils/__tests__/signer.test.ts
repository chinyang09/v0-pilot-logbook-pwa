import { describe, expect, it } from "vitest"
import { likelySigner } from "../signer"

const pic = { id: "kao", role: "pic" as const }
const me = { id: "me", role: "sic" as const, self: true }

describe("likelySigner", () => {
  it("is the captain on a first officer's flight", () => {
    expect(likelySigner([pic, me])?.id).toBe("kao")
    expect(likelySigner([pic, me, { id: "so", role: "examiner" as const }])?.id).toBe("kao")
  })
  it("is the instructor where the pilot is in the left seat", () => {
    expect(likelySigner([{ ...me, role: "pic" as const }, { id: "sic", role: "sic" as const }, { id: "tri", role: "instructor" as const }])?.id).toBe("tri")
  })
  it("is asked where it could be either, and alone it is whoever is there", () => {
    expect(likelySigner([{ ...me, role: "pic" as const }, { id: "a", role: "sic" as const }, { id: "b", role: "examiner" as const }])).toBeNull()
    expect(likelySigner([me])?.id).toBe("me")
    expect(likelySigner([])).toBeNull()
  })
})
