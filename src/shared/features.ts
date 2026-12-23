/**
 * Build-time feature flags. Ghosthands ships one device kind per release: 1.0 is Android only, and
 * each later device turns on with its own release. Flags stay here so the UI, onboarding and canvas
 * read the same switch, and the gated code keeps shipping (and stays unit-tested) until it is turned on.
 */

/** Nintendo Switch support. Off for 1.0; turns on for 1.1 after testing on real hardware. */
export const SWITCH_ENABLED = false;
