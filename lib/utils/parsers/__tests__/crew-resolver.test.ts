/** The crew logbook report cuts a captain's name at 20 letters: whose it can be, and whose it cannot be told. */
import { describe, expect, it } from "vitest";
import { cardForMember, resolveCrewByName, type CrewResolveContext } from "../shared/crew-resolver";

const card = (id: string, name: string) => ({ id, name, createdAt: 0, syncStatus: "synced" }) as never;
const ctx = (names: string[], me = "Lim Chin Yang"): CrewResolveContext => ({
  existingCrew: names.map((n, i) => card(`p${i}`, n)),
  crewCache: new Map(),
  currentUserName: me,
  currentUserId: "me",
  newPersonnel: [],
});
const cut = (name: string) => name.slice(0, 20);

describe("a name cut at 20 letters", () => {
  it("is the one card it can be", () => {
    expect(resolveCrewByName(cut("Muhammad Faizal Bin Abdul Rahman"), ctx(["Yu Shuqing", "Muhammad Faizal Bin Abdul Rahman"]))).toMatchObject({ personnelId: "p1", resolvedName: "Muhammad Faizal Bin Abdul Rahman" });
  });

  it("names nobody where two cards could be meant, and makes no third", () => {
    const c = ctx(["Tan Ah Kow Benjamin Alexander", "Tan Ah Kow Benjamin Alistair"]);
    expect(resolveCrewByName(cut("Tan Ah Kow Benjamin Alistair"), c)).toMatchObject({ personnelId: "", resolvedName: "Tan Ah Kow Benjamin" });
    expect(c.newPersonnel).toEqual([]);
  });

  it("a card kept cut and the whole one are one person", () => {
    expect(resolveCrewByName("Siah Yang Tek, Timot", ctx(["Siah Yang Tek, Timothy", "Siah Yang Tek, Timothy James"]))).toMatchObject({ personnelId: "p1" });
  });

  it("is the pilot's own where theirs is the long one, and a short name is never a cut one", () => {
    const me = "Muhammad Faizal Bin Abdul Rahman";
    expect(resolveCrewByName(cut(me), ctx([], me))).toMatchObject({ personnelId: "me", isUser: true });
    expect(resolveCrewByName("Muhammad", ctx([], me)).isUser).toBe(false);
  });
});

describe("the card of a crew member the roster lists with a staff number", () => {
  const cards = (rows: [string, string, string?][]) => rows.map(([id, name, crewId]) => ({ id, name, crewId, createdAt: 0, syncStatus: "synced" }) as never);

  it("is the one with that number, whatever name is on it", () => {
    expect(cardForMember({ name: "Tan Wei Ming", crewId: "222" }, cards([["a", "Tan Wei Ming", "111"], ["b", "Ming", "222"]]))).toMatchObject({ id: "b" });
  });

  it("two people of one name are two", () => {
    expect(cardForMember({ name: "Tan Wei Ming", crewId: "333" }, cards([["a", "Tan Wei Ming", "111"]]))).toBeUndefined();
  });

  it("is a card with no number that is this name, or the start of it: never a bare surname or a blank", () => {
    expect(cardForMember({ name: "Siah Yang Tek, Timothy", crewId: "5" }, cards([["a", "Siah Yang Tek, Timot"]]))).toMatchObject({ id: "a" });
    for (const name of ["Tan", "", "Tan Wei Min"]) expect(cardForMember({ name: "Tan Wei Ming", crewId: "5" }, cards([["a", name]]))).toBeUndefined();
    expect(cardForMember({ name: "Tan Wei Ming", crewId: "5" }, cards([["a", "Tan Wei"]]))).toMatchObject({ id: "a" });
  });
});
