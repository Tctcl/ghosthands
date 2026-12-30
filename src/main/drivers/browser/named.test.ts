import { describe, expect, it } from "vitest";
import { pickNamed } from "./named.js";

const item = (role: string, name: string, ref = 0) => ({ role, name, ref });

describe("pickNamed", () => {
  it("takes the whole name before a part of it, whatever the case and spaces", () => {
    const items = [item("button", "Add to cart, Lamp"), item("button", "Add  to cart", 1), item("heading", "Add to cart")];
    expect(pickNamed(items, "click", "add to Cart")).toEqual({ item: items[1] });
  });

  it("takes a part of a name when only one has it", () => {
    const items = [item("link", "PAC-MAN ghost light, changes colour"), item("link", "Other lamp"), item("text", "PAC-MAN")];
    expect(pickNamed(items, "click", "pac-man")).toEqual({ item: items[0] });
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
