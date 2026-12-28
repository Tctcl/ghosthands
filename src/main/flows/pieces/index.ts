import type { PieceId } from "../../../shared/flows/pieces.js";
import type { PieceRunner } from "../types.js";
import { runAct } from "./act.js";
import { runAllInOrder } from "./all-in-order.js";
import { runChatModel } from "./chat-model.js";
import { runCheckDone } from "./check-done.js";
import { runDecisionModel } from "./decision-model.js";
import { runFirstThatWorks } from "./first-that-works.js";
import { runHandBack } from "./hand-back.js";
import { runListChoices } from "./list-choices.js";
import { runReadScreen } from "./read-screen.js";
import { runRepeat } from "./repeat.js";
import { runReplay } from "./replay.js";

/** One runner for every piece id. A missing piece is a type error. */
export const PIECE_RUNNERS: Record<PieceId, PieceRunner> = {
  first_that_works: runFirstThatWorks,
  all_in_order: runAllInOrder,
  repeat: runRepeat,
  replay: runReplay,
  read_screen: runReadScreen,
  check_done: runCheckDone,
  list_choices: runListChoices,
  decision_model: runDecisionModel,
  chat_model: runChatModel,
  act: runAct,
  hand_back: runHandBack,
};
