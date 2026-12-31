import { describe, expect, it } from "vitest";
import { Early, pickNamed } from "./named.js";

const item = (role: string, name: string, ref = 0) => ({ role, name, ref });

describe("pickNamed", () => {
  it("takes the whole name before a part of it, whatever the case and spaces", () => {
    const items = [item("button", "Add to cart, Lamp"), item("button", "Add  to cart", 1), item("heading", "Add to cart")];
    expect(pickNamed(items, "click", "add to Cart")).toEqual({ item: items[1], whole: true });
  });

  it("takes a part of a name when only one has it", () => {
    const items = [item("link", "PAC-MAN ghost light, changes colour"), item("link", "Other lamp"), item("text", "PAC-MAN")];
    expect(pickNamed(items, "click", "pac-man")).toEqual({ item: items[0], whole: false });
  });

  it("never guesses between several", () => {
    expect(pickNamed([item("button", "Delete"), item("button", "Delete")], "click", "Delete")).toEqual({ several: ['button "Delete"', 'button "Delete"'] });
    expect(pickNamed([item("button", "Buy now"), item("link", "Buy again")], "click", "buy")).toHaveProperty("several");
  });

  it("takes the first of links with the same name", () => {
    const items = [item("link", "Lamp", 1), item("link", "Lamp", 2)];
    expect(pickNamed(items, "click", "Lamp")).toMatchObject({ item: { ref: 1 } });
  });

  it("only fills fields and only chooses from lists", () => {
    const items = [item("button", "Search"), item("searchbox", "Search", 1), item("combobox", "Search in", 2)];
    expect(pickNamed(items, "fill", "Search")).toMatchObject({ item: { ref: 1 } });
    expect(pickNamed(items, "select", "Search")).toMatchObject({ item: { ref: 2 } });
    expect(pickNamed(items, "fill", " ")).toBeUndefined();
  });
});

describe("Early", () => {
  const found = (ref: number, whole = true) => ({ item: { ref }, whole });

  it("lets a whole name through once it stayed the same for a moment", () => {
    const early = new Early(true);
    expect([early.ready(found(1), 0), early.ready(found(1), 150), early.ready(found(2), 210), early.ready(found(2), 400), early.ready(found(2), 410)]).toEqual([false, false, false, false, true]);
  });

  it("never lets a part of a name through, or a step that leads nowhere", () => {
    const part = new Early(true);
    const stays = new Early(false);
    expect([part.ready(found(1, false), 0), part.ready(found(1, false), 900), stays.ready(found(1), 0), stays.ready(found(1), 900)]).toEqual([false, false, false, false]);
  });
});
