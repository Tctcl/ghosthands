import { describe, expect, it } from "vitest";
import type { Crop } from "../../shared/adapters/readers.js";
import { findMove, legalMoves, moveName, placement, play, startPosition, type Position } from "../../shared/chess/rules.js";
import type { AdapterHands } from "../adapters/service.js";
import type { LookArea } from "../adapters/watcher.js";
import type { UiNode } from "../ui-tree.js";
import type { PieceLooks } from "./board-picture.js";
import { ChessHelper, type ChessHost } from "./chess-helper.js";
import { LICHESS, LICHESS_PACKAGE, readLichess } from "./lichess.js";

const SIZE = { width: 1080, height: 2340 };
const TOP = 0.33;

const node = (description: string): UiNode =>
  ({ packageName: LICHESS_PACKAGE, visibleToUser: true, text: "", description, clickable: false }) as Partial<UiNode> as UiNode;

/** A phone with a made-up chess app picture: every kind of piece is its own set of stripes. */
class FakePhone {
  position: Position = startPosition();
  names: string[] = [];
  opponent = ["BOT", "Stockfish level 3"];
  replies: string[] = [];
  turned = false;
  hideEarly = false;
  time = 0;
  taps: number[] = [];
  looks: PieceLooks = {};
  cards: { status: string; warning?: string | undefined; caught: readonly string[] }[] = [];

  move(name: string): void {
    const move = findMove(this.position, name);
    if (move === undefined) throw new Error(`${name} isn't legal`);
    this.names.push(moveName(this.position, move));
    this.position = play(this.position, move);
  }

  nodes(): UiNode[] {
    const list = this.names.flatMap((name, index) => (index % 2 === 0 ? [`${index / 2 + 1}.`, name] : [name]));
    return ["Play against computer", ...(this.hideEarly ? list.slice(-7) : list), ...this.opponent, "+3", "Menu"].map(node);
  }

  picture({ area: [left, top, w, h], width, height }: LookArea): Crop {
    const letters = placement(this.position.board);
    const data = new Uint8Array(width * height * 4);
    for (let row = 0; row < height; row++) {
      for (let column = 0; column < width; column++) {
        const x = (left + ((column + 0.5) / width) * w) * 8;
        const y = (((top + ((row + 0.5) / height) * h - TOP) * SIZE.height) / SIZE.width) * 8;
        let tone = 30;
        if (y >= 0 && y < 8) {
          tone = (Math.floor(x) + Math.floor(y)) % 2 === 0 ? 180 : 120;
          const seen = Math.floor(y) * 8 + Math.floor(x);
          const letter = letters[this.turned ? 63 - seen : seen] ?? ".";
          const [fx, fy] = [x % 1, y % 1];
          const stripes = "PNBRQK".indexOf(letter.toUpperCase()) + 1;
          if (letter !== "." && fx > 0.2 && fx < 0.8 && fy > 0.2 && fy < 0.8 && Math.floor(fy * stripes * 2) % 2 === 1) {
            tone = letter === letter.toUpperCase() ? 255 : 0;
          }
        }
        data.set([tone, tone, tone, 255], (row * width + column) * 4);
      }
    }
    return { width, height, data };
  }

  host(): ChessHost {
    return {
      now: () => this.time,
      sleep: async (ms) => void (this.time += ms),
      nodes: async () => this.nodes(),
      look: async (areas) => areas.map((area) => this.picture(area)),
      size: () => SIZE,
      show: (card) => void this.cards.push(card),
      looks: { get: () => this.looks, set: (looks) => void (this.looks = looks) },
    };
  }

  hands(): AdapterHands {
    const no = async (): Promise<void> => {
      throw new Error("not used");
    };
    return {
      check: () => undefined,
      exclusive: (work) => work(),
      tap: async ([x, y]) => {
        const seen = Math.floor((((y - TOP) * SIZE.height) / SIZE.width) * 8) * 8 + Math.floor(x * 8);
        this.taps.push(this.turned ? 63 - seen : seen);
        if (this.taps.length % 2 !== 0) return;
        const [from, to] = this.taps.slice(-2);
        const move = legalMoves(this.position).find((item) => item.from === from && item.to === to);
        if (move === undefined) return;
        this.move(moveName(this.position, move));
        const reply = this.replies.shift();
        if (reply !== undefined) this.move(reply);
      },
      hold: no,
      swipe: no,
      type: no,
      key: no,
      goTo: no,
    };
  }
}

const nothing = (): void => undefined;

describe("readLichess", () => {
  it("numbers the moves it can see, also when the first are cut off", () => {
    const screen = readLichess(["Qc8+", "Qf8", "37.", "Qe8", "BOT", "Stockfish level 3"].map(node));
    expect([...screen.moves]).toEqual([[72, "Qf8"], [71, "Qc8+"], [73, "Qe8"]]);
    expect(screen.computer).toBe("Stockfish level 3");
  });

  it("finds no computer when a person plays, whatever they are called", () => {
    expect(readLichess(["Stockfish", "1.", "e4"].map(node)).computer).toBeUndefined();
    expect(readLichess(["BOT", "someone else", "1.", "e4"].map(node)).computer).toBeUndefined();
  });
});

describe("ChessHelper", () => {
  it("reads the board as text, plays a move and returns the answer", async () => {
    const phone = new FakePhone();
    phone.replies = ["e5"];
    const helper = new ChessHelper(LICHESS, phone.host());
    const before = await helper.read(nothing);
    expect(before.text).toContain("1 R N B Q K B N R");
    expect(before.values).toMatchObject({ you: "white", turn: "you", move: 1 });
    const { moves, state } = await helper.play([{ do: "play e4" }], 5000, phone.hands());
    expect(moves).toEqual([{ do: "play e4", ok: true, changed: ["Stockfish level 3 played e5"] }]);
    expect(state.values).toMatchObject({ turn: "you", move: 2, last: "e5" });
    expect(phone.cards.map(({ status }) => status)).toEqual(["ready", "checking", "playing", "waiting", "ready"]);
  });

  it("holds a losing move back until the agent insists", async () => {
    const phone = new FakePhone();
    for (const name of ["f3", "e5"]) phone.move(name);
    phone.replies = ["Qh4"];
    const helper = new ChessHelper(LICHESS, phone.host());
    const held = await helper.play([{ do: "play g4" }], 5000, phone.hands());
    expect(held.moves[0]?.problem).toContain("This allows checkmate after Qh4#.");
    expect(phone.taps).toEqual([]);
    expect(phone.cards.at(-1)?.warning).toBeDefined();
    const insisted = await helper.play([{ do: "play g4 anyway" }], 5000, phone.hands());
    expect(insisted.moves[0]?.ok).toBe(true);
    expect(insisted.state.values["result"]).toBe("Checkmate, the computer won.");
  });

  it("joins a running game by its picture alone, also from black's side", async () => {
    const phone = new FakePhone();
    await new ChessHelper(LICHESS, phone.host()).read(nothing);
    for (const name of ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "O-O", "Bc5", "d3"]) phone.move(name);
    phone.hideEarly = true;
    phone.turned = true;
    const state = await new ChessHelper(LICHESS, phone.host()).read(nothing);
    expect(state.values).toMatchObject({ you: "black", turn: "you", last: "d3" });
    expect(state.text).toContain("1 R N B Q . R K .");
  });

  it("refuses games against people and never touches the board", async () => {
    const phone = new FakePhone();
    phone.opponent = ["somebody"];
    const helper = new ChessHelper(LICHESS, phone.host());
    await expect(helper.play([{ do: "play e4" }], 5000, phone.hands())).rejects.toThrow("only works in games against");
    expect(phone.taps).toEqual([]);
  });

  it("says so when the picture and the moves differ", async () => {
    const phone = new FakePhone();
    const helper = new ChessHelper(LICHESS, phone.host());
    await helper.read(nothing);
    phone.names = ["e4"];
    await expect(helper.read(nothing)).rejects.toThrow("couldn't read the board for certain");
    expect(phone.cards.at(-1)?.status).toBe("unsure");
  });
});
