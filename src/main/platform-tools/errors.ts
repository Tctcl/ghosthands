/** A platform-tools download or unpack problem, phrased so the user knows what to do next. */
export class PlatformToolsError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "PlatformToolsError";
  }
}
