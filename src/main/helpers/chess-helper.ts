import { evaluate, parseExpression } from "../../shared/adapters/expression.js";
import type { Area } from "../../shared/adapters/schema.js";
import type { AdapterMoveResult, AdapterReading } from "../../shared/adapters/state.js";
import type { Crop } from "../../shared/adapters/readers.js";
import {
  boardFrom,
  boardText,
  checkMove,
  findMove,
  inCheck,
  legalMoves,
  material,
  moveName,
  placement,
  play,
  startPosition,
  type Move,
  type Position,
} from "../../shared/chess/rules.js";
import type { HelperArrow, HelperCard } from "../../shared/helpers.js";
import type { AdapterHands, AdapterMove } from "../adapters/service.js";
import type { LookArea } from "../adapters/watcher.js";
import type { UiNode } from "../ui-tree.js";
import { BOARD_PIXELS, findBoard, fits, knowsAll, learnPieces, namePieces, readCells, turned, type Cell, type PieceLooks } from "./board-picture.js";

/** What a chess app's text says. Everything else about chess is the same in every app. */
export interface ChessScreen {
  /** The computer opponent, or undefined when a person could be playing. */
  readonly computer: string | undefined;
  readonly moves: ReadonlyMap<number, string>;
  readonly message: string | undefined;
}

export interface ChessApp {
  readonly package: string;
  readonly name: string;
  read(nodes: readonly UiNode[]): ChessScreen;
}

export interface ChessHost {
  now(): number;
  sleep(ms: number): Promise<void>;
  nodes(): Promise<readonly UiNode[] | undefined>;
  look(areas: readonly LookArea[]): Promise<readonly Crop[]>;
  size(): { readonly width: number; readonly height: number } | undefined;
  show(card: Pick<HelperCard, "status" | "message" | "board" | "facts" | "warning" | "caught">): void;
  /** Told how long checking a move took. */
  checked?(ms: number): void;
  /** What the pieces look like, kept between games. */
  readonly looks: { get(): PieceLooks; set(looks: PieceLooks): void };
}

const FIND_WIDTH = 256;
const TRIES = 6;
const TRY_AGAIN_MS = 150;
const NOT_A_COMPUTER =
  "The chess helper only works in games against the app's own computer, because help isn't allowed against people. Open a game against the computer first.";

interface Game {
  readonly position: Position;
  /** Moves played so far, by both sides. */
  readonly plies: number;
  /** Seen from black's side. */
  readonly turned: boolean;
  readonly last: Move | undefined;
  readonly lastName: string | undefined;
  readonly computer: string;
  /** The picture agreed with the moves, or was read on its own. */
  readonly source: "picture and moves" | "picture" | "moves";
}

/** Keeps the board of one game against the computer, and checks moves before they are played. */
export class ChessHelper {
  private game: Game | undefined;
  private readonly names = new Map<number, string>();
  private boardArea: Area | undefined;
  private caught: string[] = [];
  private checkMs: number | undefined;

  constructor(
    readonly app: ChessApp,
    private readonly host: ChessHost,
  ) {}

  async read(check: () => void): Promise<AdapterReading> {
    const game = await this.observe(check);
    this.showReady(game);
    return this.reading(game);
  }

  /** Waits for a condition over the same names read returns, such as turn == "you". */
  async wait(condition: string, timeoutMs: number, check: () => void): Promise<{ readonly met: boolean; readonly waitedMs: number; readonly state: AdapterReading }> {
    const expression = parseExpression(condition);
    const started = this.host.now();
    for (;;) {
      const state = this.reading(await this.observe(check));
      const met = evaluate(expression, { value: (name) => state.values[name] ?? undefined, table: () => undefined }) === true;
      const waitedMs = this.host.now() - started;
      if (met || waitedMs >= timeoutMs) return { met, waitedMs, state };
      await this.host.sleep(200);
    }
  }

  async play(moves: readonly AdapterMove[], timeoutMs: number, hands: AdapterHands): Promise<{ readonly moves: readonly AdapterMoveResult[]; readonly state: AdapterReading }> {
    const planned = moves.map(({ do: call, when }) => {
      const parsed = /^\s*play\s*[(\s]\s*["']?([\w=+#-]+)["']?\s*\)?(\s+anyway)?\s*$/.exec(call);
      if (parsed?.[1] === undefined) throw new Error('Chess has one action: play and a move, such as "play Nf3". Add "anyway" to play a move after a warning.');
      if (when !== undefined) throw new Error("play waits for your turn by itself. Leave out when.");
      return { name: parsed[1], anyway: parsed[2] !== undefined };
    });
    const until = this.host.now() + timeoutMs;
    const results: AdapterMoveResult[] = [];
    let game = await this.observe(hands.check);
    for (const { name, anyway } of planned) {
      if (!isOver(game) && !yourTurn(game)) game = await this.answer(game, until, hands.check);
      const result = await this.playOne(game, name, anyway, until, hands);
      results.push(result.move);
      game = result.game;
      if (!result.move.ok) break;
    }
    if (results.every(({ ok }) => ok)) this.showReady(game);
    return { moves: results, state: this.reading(game) };
  }

  private async playOne(game: Game, name: string, anyway: boolean, until: number, hands: AdapterHands): Promise<{ readonly move: AdapterMoveResult; readonly game: Game }> {
    const failed = (problem: string) => ({ move: { do: `play ${name}`, ok: false, problem, changed: [] }, game });
    if (isOver(game)) return failed("The game is over.");
    if (!yourTurn(game)) return failed("It isn't your turn yet.");
    const move = findMove(game.position, name);
    if (move === undefined) {
      const legal = legalMoves(game.position).map((other) => moveName(game.position, other));
      return failed(`That isn't possible here. These moves are: ${legal.join(", ")}.`);
    }
    const shown = moveName(game.position, move);
    this.show(game, "checking", `Checking ${shown}.`, [{ from: move.from, to: move.to, kind: "move" }]);
    const started = this.host.now();
    const { warning, reply } = checkMove(game.position, move);
    this.checkMs = this.host.now() - started;
    this.host.checked?.(this.checkMs);
    const arrows: HelperArrow[] = [{ from: move.from, to: move.to, kind: "move" }];
    if (warning !== undefined) {
      if (reply !== undefined) arrows.push({ from: reply.from, to: reply.to, kind: "reply" });
      if (!anyway) {
        this.show(game, "ready", `Held back ${shown}. The agent decides.`, arrows, warning);
        this.caught = [`${shown}: ${warning}`, ...this.caught].slice(0, 5);
        return failed(`${warning} Nothing was played. Choose another move, or call "play ${name} anyway" if you mean it.`);
      }
    }
    this.show(game, "playing", `Playing ${shown}.`, arrows, warning);
    await hands.exclusive(async () => {
      hands.check();
      await hands.tap(this.point(game, move.from), `play ${shown}`);
      await this.host.sleep(80);
      await hands.tap(this.point(game, move.to), `play ${shown}`);
      if (move.promotion !== 0) {
        // The choice opens over the last rank: queen, knight, rook, bishop, away from the edge.
        await this.host.sleep(350);
        const down = [5, 2, 4, 3].indexOf(move.promotion);
        await hands.tap(this.point(game, move.to + (game.position.white ? 8 : -8) * down), `play ${shown}`);
      }
    });
    const after: Game = { ...game, position: play(game.position, move), plies: game.plies + 1, last: move, lastName: shown, source: "moves" };
    const landed = await this.seen(after, Math.min(until, this.host.now() + 4000), hands.check);
    if (!landed) return failed(`${shown} didn't arrive on the board. Look at the screen with a screenshot.`);
    this.game = after;
    this.names.set(after.plies, shown);
    if (isOver(after)) return { move: { do: `play ${shown}`, ok: true, changed: [outcome(after)] }, game: after };
    const answered = await this.answer(after, until, hands.check);
    const changed = answered.plies > after.plies ? [`${game.computer} played ${answered.lastName ?? "a move"}`] : ["no answer yet"];
    return { move: { do: `play ${shown}`, ok: true, changed }, game: answered };
  }

  /** Waits until the app lists the move. */
  private async seen(game: Game, until: number, check: () => void): Promise<boolean> {
    for (;;) {
      check();
      const screen = this.app.read((await this.host.nodes()) ?? []);
      const listed = screen.moves.get(game.plies);
      if (listed !== undefined) return same(listed, game.lastName ?? "");
      if (isOver(game) && screen.message !== undefined) return true;
      if (this.host.now() >= until) return false;
      await this.host.sleep(60);
    }
  }

  private async answer(game: Game, until: number, check: () => void): Promise<Game> {
    this.show(game, "waiting", `Waiting for ${game.computer}.`, lastArrow(game));
    while (this.host.now() < until) {
      check();
      const screen = this.app.read((await this.host.nodes()) ?? []);
      if (Math.max(0, ...screen.moves.keys()) > game.plies) return this.observe(check);
      if (screen.computer === undefined) return this.observe(check);
      await this.host.sleep(100);
    }
    return game;
  }

  /** Reads the board. The picture and the list of moves have to tell the same story. */
  private async observe(check: () => void): Promise<Game> {
    let problem = "";
    for (let tries = 0; tries < TRIES; tries++) {
      check();
      if (tries > 0) await this.host.sleep(TRY_AGAIN_MS);
      const nodes = await this.host.nodes();
      if (nodes === undefined) {
        problem = "The phone didn't give the text on its screen.";
        continue;
      }
      const screen = this.app.read(nodes);
      if (screen.computer === undefined) {
        // The message at the end covers the names. The board is known until then.
        if (this.game !== undefined && isOver(this.game)) return this.game;
        if (screen.message !== undefined) throw new Error(`The app shows a message: ${screen.message}. Close it first.`);
        // A game that is still opening has no names yet.
        problem = NOT_A_COMPUTER;
        continue;
      }
      const plies = Math.max(0, ...screen.moves.keys());
      const followed = this.follow(screen, plies);
      const cells = await this.cells(tries > 2);
      if (cells === undefined) {
        problem = "The board isn't fully visible.";
        continue;
      }
      const game = this.compare(followed, cells, screen, plies);
      if (game !== undefined) {
        this.game = game;
        return game;
      }
      problem = "The picture and the list of moves don't fit together.";
    }
    if (problem === NOT_A_COMPUTER) {
      if (this.game !== undefined) this.show(this.game, "stopped", "The game against the computer isn't open.", []);
      this.game = undefined;
      throw new Error(problem);
    }
    if (this.game !== undefined) this.show(this.game, "unsure", `${problem} This is the board as last read.`, []);
    this.game = undefined;
    throw new Error(`The chess helper couldn't read the board for certain. ${problem} Look with a screenshot and try again.`);
  }

  /** The position from the moves alone, when none is missing. */
  private follow(screen: ChessScreen, plies: number): Pick<Game, "position" | "last" | "lastName"> | undefined {
    const known = this.game;
    const fresh = known === undefined || plies < known.plies || [...screen.moves].some(([ply, name]) => !same(this.names.get(ply) ?? name, name));
    if (fresh) {
      this.names.clear();
      this.caught = [];
    }
    let position = fresh ? startPosition() : known.position;
    let last = fresh ? undefined : known.last;
    let lastName = fresh ? undefined : known.lastName;
    for (let ply = fresh ? 1 : known.plies + 1; ply <= plies; ply++) {
      const name = screen.moves.get(ply);
      const move = name === undefined ? undefined : findMove(position, name);
      if (move === undefined) return undefined;
      lastName = moveName(position, move);
      this.names.set(ply, lastName);
      position = play(position, move);
      last = move;
    }
    return { position, last, lastName };
  }

  private compare(
    followed: Pick<Game, "position" | "last" | "lastName"> | undefined,
    cells: readonly Cell[],
    screen: ChessScreen,
    plies: number,
  ): Game | undefined {
    const looks = this.host.looks.get();
    const computer = screen.computer ?? "";
    if (followed !== undefined) {
      const letters = placement(followed.position.board);
      const upright = fits(cells, letters);
      const around = fits(turned(cells), letters);
      if (Math.max(upright, around) < 63) return undefined;
      const isTurned = around > upright;
      const learned = learnPieces(looks, isTurned ? turned(cells) : cells, letters);
      if (JSON.stringify(learned) !== JSON.stringify(looks)) this.host.looks.set(learned);
      return { ...followed, plies, turned: isTurned, computer, source: "picture and moves" };
    }
    if (!knowsAll(looks)) {
      throw new Error("The chess helper hasn't seen this app's pieces yet. Start a new game against the computer once, then it can join any game.");
    }
    const lastName = screen.moves.get(plies);
    for (const isTurned of [this.game?.turned ?? false, !(this.game?.turned ?? false)]) {
      const letters = namePieces(isTurned ? turned(cells) : cells, looks);
      if (letters === undefined) return undefined;
      const position: Position = { board: boardFrom(letters), white: plies % 2 === 0, castling: rights(letters), passant: -1 };
      // The last move shows which way round the board is: its piece has to stand where it went.
      if (!fitsLastMove(letters, lastName, !position.white) || inCheck(position, !position.white)) continue;
      if (lastName !== undefined) this.names.set(plies, lastName);
      return { position, plies, turned: isTurned, last: undefined, lastName, computer, source: "picture" };
    }
    return undefined;
  }

  private async cells(again: boolean): Promise<readonly Cell[] | undefined> {
    const size = this.host.size();
    if (size === undefined || size.width >= size.height) return undefined;
    if (this.boardArea === undefined || again) {
      const height = Math.round((FIND_WIDTH * size.height) / size.width);
      const [whole] = await this.host.look([{ area: [0, 0, 1, 1], width: FIND_WIDTH, height, smooth: true }]);
      const top = whole === undefined ? undefined : findBoard(whole);
      if (top === undefined) return undefined;
      this.boardArea = [0, top / height, 1, FIND_WIDTH / height];
    }
    const [board] = await this.host.look([{ area: this.boardArea, width: BOARD_PIXELS, height: BOARD_PIXELS, smooth: true }]);
    return board === undefined ? undefined : readCells(board);
  }

  private point(game: Game, square: number): readonly [number, number] {
    const [, top, , height] = this.boardArea ?? [0, 0, 1, 1];
    const seen = game.turned ? 63 - square : square;
    return [((seen & 7) + 0.5) / 8, top + (((seen >> 3) + 0.5) / 8) * height];
  }

  private showReady(game: Game): void {
    if (isOver(game)) this.show(game, "done", outcome(game), lastArrow(game));
    else if (yourTurn(game)) this.show(game, "ready", "The agent is choosing a move.", lastArrow(game));
    else this.show(game, "waiting", `Waiting for ${game.computer}.`, lastArrow(game));
  }

  private show(game: Game, status: HelperCard["status"], message: string, arrows: readonly HelperArrow[], warning?: string): void {
    this.host.show({
      status,
      message,
      board: { pieces: placement(game.position.board), turned: game.turned, arrows },
      facts: [
        { name: "Move", value: String(Math.floor(game.plies / 2) + 1) },
        { name: "Material", value: materialText(game) },
        { name: "Read from", value: game.source },
        ...(this.checkMs === undefined ? [] : [{ name: "Last check", value: `${this.checkMs} ms` }]),
      ],
      ...(warning === undefined ? {} : { warning }),
      caught: this.caught,
    });
  }

  private reading(game: Game): AdapterReading {
    const over = isOver(game);
    const you = game.turned ? "black" : "white";
    return {
      package: this.app.package,
      screen: "chess",
      stop: false,
      values: {
        you,
        turn: over ? "over" : yourTurn(game) ? "you" : "computer",
        move: Math.floor(game.plies / 2) + 1,
        material: materialText(game),
        check: inCheck(game.position),
        ...(game.lastName === undefined ? {} : { last: game.lastName }),
        ...(over ? { result: outcome(game) } : {}),
      },
      actions: over ? [] : ["play(a move, such as Nf3)"],
      changes: [],
      text: `${boardText(game.position)}\nWhite is upper case. play waits for the answer and returns the new board.`,
    };
  }
}

const same = (a: string, b: string): boolean => a.replace(/[+#]+$/, "") === b.replace(/[+#]+$/, "");
const yourTurn = (game: Game): boolean => game.position.white !== game.turned;
const isOver = (game: Game): boolean => legalMoves(game.position).length === 0;
const lastArrow = (game: Game): HelperArrow[] => (game.last === undefined ? [] : [{ from: game.last.from, to: game.last.to, kind: "last" }]);

function outcome(game: Game): string {
  if (!inCheck(game.position)) return "Stalemate, a draw.";
  return yourTurn(game) ? "Checkmate, the computer won." : "Checkmate, the agent won.";
}

function materialText(game: Game): string {
  const ahead = yourTurn(game) ? material(game.position) : -material(game.position);
  return ahead === 0 ? "even" : ahead > 0 ? `+${ahead}` : String(ahead);
}

/** Without the moves nobody knows whether a king went away and came back, so its start square has to do. */
function rights(letters: string): string {
  const stands = (square: number, letter: string): boolean => letters[square] === letter;
  return [
    stands(60, "K") && stands(63, "R") ? "K" : "",
    stands(60, "K") && stands(56, "R") ? "Q" : "",
    stands(4, "k") && stands(7, "r") ? "k" : "",
    stands(4, "k") && stands(0, "r") ? "q" : "",
  ].join("");
}

function fitsLastMove(letters: string, name: string | undefined, white: boolean): boolean {
  if (name === undefined) return true;
  const castled = name.startsWith("O-O");
  const target = castled ? `${name.startsWith("O-O-O") ? "c" : "g"}${white ? 1 : 8}` : /([a-h][1-8])(?:=[QRBN])?[+#]?$/.exec(name)?.[1];
  if (target === undefined) return false;
  const kind = castled ? "K" : (/=([QRBN])/.exec(name)?.[1] ?? /^[KQRBN]/.exec(name)?.[0] ?? "P");
  const square = (8 - Number(target[1])) * 8 + "abcdefgh".indexOf(target[0] ?? "");
  return letters[square] === (white ? kind : kind.toLowerCase());
}
