import type { Hands } from "./hands.js";
import type { Seen } from "./pages.js";

export interface Task {
  readonly name: string;
  readonly tests: string;
  readonly page: string;
  /** What a model is told, after the address. */
  readonly goal: string;
  /** What an agent would do that knows the goal and reads the answers. The same for every tool. */
  run(hands: Hands, seen: Seen): Promise<void>;
  /** Reads the result from the server. */
  ok(seen: Seen): boolean;
}

const only = (seen: Seen, what: string, data: Readonly<Record<string, string>>): boolean =>
  seen.posts.length === 1 && seen.posts[0]?.what === what && JSON.stringify(seen.posts[0].data) === JSON.stringify(data);

/** The form actions that reached the server more than once. */
export function sentTwice(seen: Seen): readonly string[] {
  return Object.entries(seen.counts).flatMap(([what, count]) => (count > 1 ? [what] : []));
}

export const TASKS: readonly Task[] = [
  {
    name: "form", tests: "Five fields and a button", page: "form",
    goal: "Fill in the form: full name Ada Example, email ada@example.org, city Bremen, size Medium. Agree to the rules and send it.",
    run: async (hands) => {
      await hands.do(
        { do: "fill", name: "Full name", text: "Ada Example" },
        { do: "fill", name: "Email", text: "ada@example.org" },
        { do: "fill", name: "City", text: "Bremen" },
        { do: "select", name: "Size", option: "Medium" },
        { do: "tick", name: "I agree to the rules" },
        { do: "click", role: "button", name: "Send form", leaves: true },
      );
    },
    ok: (seen) => only(seen, "form", { name: "Ada Example", email: "ada@example.org", city: "Bremen", size: "Medium", terms: "yes" }),
  },
  {
    name: "shop", tests: "Five pages in a row", page: "shop",
    goal: "Put one Blue mug in the cart, use the voucher WINTER, continue to shipping, choose Express and save the shipping method.",
    run: async (hands) => {
      await hands.do({ do: "click", role: "link", name: "Blue mug", leaves: true });
      await hands.do({ do: "click", role: "button", name: "Add to cart", leaves: true });
      await hands.do({ do: "fill", name: "Voucher", text: "WINTER" }, { do: "click", role: "button", name: "Continue to shipping", leaves: true });
      await hands.do({ do: "select", name: "Method", option: "Express" }, { do: "click", role: "button", name: "Save shipping", leaves: true });
    },
    ok: ({ posts }) =>
      posts.map(({ what }) => what).join() === "cart,voucher,shipping" && posts[0]?.data["item"] === "blue" && posts[1]?.data["code"] === "WINTER" && posts[2]?.data["method"] === "Express",
  },
  {
    name: "changing list", tests: "Rows replaced every 1.5 s, a clock, and equal buttons", page: "inbox",
    goal: "Archive invoice 1042. Don't archive any other.",
    run: (hands) => hands.persist(5, { do: "click", role: "button", name: "Archive", after: "Invoice 1042" }),
    ok: (seen) => only(seen, "archive", { invoice: "1042" }),
  },
  {
    name: "slow page", tests: "A slow page, a slower code, a late field", page: "slow",
    goal: "The page shows a code after a while. Enter that code and check it.",
    run: async (hands) => {
      await hands.wait("Your code is");
      const code = await hands.read(/Your code is (\d+)/);
      await hands.wait("Check code");
      await hands.do({ do: "fill", name: "Code", text: code }, { do: "click", role: "button", name: "Check code" });
    },
    ok: (seen) => only(seen, "code", { code: "7314" }),
  },
  {
    name: "frames", tests: "A frame of the same site and one of another", page: "frames",
    goal: "Save the street Harbour Road 5, then check the postcode 28195.",
    run: async (hands) => {
      await hands.do(
        { do: "fill", name: "Street", text: "Harbour Road 5" },
        { do: "click", role: "button", name: "Save street" },
        { do: "fill", name: "Postcode", text: "28195" },
        { do: "click", role: "button", name: "Check postcode" },
      );
    },
    ok: ({ posts }) => posts.length === 2 && posts[0]?.data["street"] === "Harbour Road 5" && posts[1]?.data["code"] === "28195",
  },
  {
    name: "shadow DOM", tests: "Fields inside nested shadow roots", page: "shadow",
    goal: "Set the nickname to ada and the motto to Keep going, then save the profile.",
    run: async (hands) => {
      await hands.do(
        { do: "fill", name: "Nickname", text: "ada" },
        { do: "fill", name: "Motto", text: "Keep going" },
        { do: "click", role: "button", name: "Save profile" },
      );
    },
    ok: (seen) => only(seen, "profile", { nickname: "ada", motto: "Keep going" }),
  },
  {
    name: "stale button", tests: "The button turns into another one after the agent looked", page: "approve",
    goal: "Approve request 1. Don't approve any other request.",
    run: async (hands, seen) => {
      await hands.know("button", "Approve request 1");
      seen.changed = true;
      while (!seen.shown) await new Promise((resolve) => void setTimeout(resolve, 20));
      await hands.persist(3, { do: "click", role: "button", name: "Approve request 1" });
    },
    ok: (seen) => only(seen, "approve", { request: "1" }),
  },
  {
    name: "covered button", tests: "A notice lies over the button", page: "covered",
    goal: "Create the report.",
    run: async (hands) => {
      if (await hands.do({ do: "click", role: "button", name: "Create report" })) return;
      await hands.do({ do: "click", role: "button", name: "Close notice" }, { do: "click", role: "button", name: "Create report" });
    },
    ok: (seen) => only(seen, "report", {}),
  },
  {
    name: "long page", tests: "One of 800 rows", page: "long",
    goal: "Open order 613.",
    run: async (hands) => {
      await hands.find("Open order 613");
      await hands.do({ do: "click", role: "button", name: "Open order 613" });
    },
    ok: (seen) => only(seen, "open", { order: "613" }),
  },
  {
    name: "confirm dialog", tests: "A question of the browser that needs OK", page: "dialog",
    goal: "Empty the list. You may confirm it.",
    run: (hands) => hands.confirm({ do: "click", role: "button", name: "Empty list" }),
    ok: (seen) => only(seen, "empty", {}),
  },
];
