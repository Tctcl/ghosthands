export interface Outcome {
  readonly ok: boolean;
  readonly error?: string;
  readonly cancelled?: boolean;
}

/** Runs a change, shows how it went at the top of the page and loads everything again. */
export type Run = (work: () => Promise<Outcome>, done: string) => Promise<boolean>;
