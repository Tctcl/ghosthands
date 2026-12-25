/** What Ghosthands downloads the first time an agent needs it. */
export type RecognitionPart = "text" | "speech";

export interface RecognitionState {
  readonly part: RecognitionPart;
  /** False when this PC can't run it. problem then says why. */
  readonly offered: boolean;
  readonly status: "missing" | "getting" | "ready";
  /** Size of the download. */
  readonly bytes: number;
  /** 0 to 1 while downloading. */
  readonly progress: number;
  readonly problem?: string;
}

/** One line of text on the screen. x and y are its middle, in screenshot pixels. */
export interface ScreenLine {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  /** 0 to 1, from the least certain letter. */
  readonly certainty: number;
}

export interface Transcript {
  /** Empty when nobody spoke. */
  readonly text: string;
  /** Two-letter code, when speech was found. */
  readonly language?: string;
  /** The words could be a mishearing of noise or music. */
  readonly unsure: boolean;
}
