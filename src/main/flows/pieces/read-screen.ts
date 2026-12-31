import { screenTexts } from "../../picker/choices.js";
import { MAX_READS, MAX_SCREEN_TEXTS } from "../../../shared/flows/recording.js";
import { readScreenSettingsSchema } from "../../../shared/flows/pieces.js";
import type { PieceRunner } from "../types.js";
import { clampInt, errorMessage } from "./helpers.js";

const PICTURE = /^[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i;
const WINDOWS_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function validPicture(picture: string | undefined): string | undefined {
  if (picture === undefined || picture.length > 200 || !PICTURE.test(picture)) return undefined;
  const dot = picture.lastIndexOf(".");
  if (dot <= 0 || WINDOWS_NAME.test(picture.slice(0, dot))) return undefined;
  return picture;
}

/** Reads the screen through the host. */
export const runReadScreen: PieceRunner = async (context) => {
  const settings = readScreenSettingsSchema.parse(context.node.settings ?? {});
  let result;
  try {
    result = await context.host.read({ waitForPage: settings.wait_for_page, signal: context.signal });
  } catch (error) {
    if (context.signal?.aborted === true) {
      return {
        outcome: { kind: "ended", state: "cancelled" },
        event: { status: "cancelled", data: { reads: 0, changed: false, texts: [] } },
      };
    }
    return {
      outcome: { kind: "failed", error: errorMessage(error) },
      event: { status: "error", data: { reads: 0, changed: false, texts: [] } },
    };
  }
  context.state.nodes = result.nodes;
  const texts = screenTexts(result.nodes);
  context.state.screenText = texts;
  const picture = validPicture(result.picture);
  const data = {
    ...(picture === undefined ? {} : { picture }),
    reads: clampInt(result.reads, 0, MAX_READS),
    changed: result.changed === true,
    texts: texts.slice(0, MAX_SCREEN_TEXTS),
  };
  return { outcome: { kind: "worked" }, event: { status: "ok", data } };
};
