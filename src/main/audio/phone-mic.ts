import type { PhoneMicState } from "../../shared/audio.js";
import type { AudioSinkBackend } from "../camera/backend.js";
import type { CameraSessionEvent, CameraSessionOptions } from "../scrcpy/camera-session.js";

export interface PhoneMicSession {
  start(): void | Promise<void>;
  stop(): void;
}

export type PhoneMicSessionFactory = (
  serial: string,
  options: CameraSessionOptions,
  onEvent: (event: CameraSessionEvent) => void,
) => PhoneMicSession;

export interface PhoneMicServiceDeps {
  /** Creates the PC-side sink for one Phone mic session, such as CABLE Input. */
  readonly createBackend: () => AudioSinkBackend;
  readonly sessionFactory: PhoneMicSessionFactory;
  /** Name shown in the app and returned in state, such as "Phone mic". */
  readonly sinkName: string;
  readonly log?: (line: string) => void;
  readonly onState?: (state: PhoneMicState) => void;
}

/**
 * Phone mic: streams scrcpy's raw microphone audio and routes it to VB-Cable's
 * CABLE Input on Windows or the "Ghosthands phone mic" PipeWire source on Linux.
 */
export class PhoneMicService {
  private session: PhoneMicSession | undefined;
  private backend: AudioSinkBackend | undefined;
  private serial: string | undefined;
  private startedBy: string | undefined;
  private stopping = false;
  private running = false;

  constructor(private readonly deps: PhoneMicServiceDeps) {}

  state(): PhoneMicState {
    return {
      running: this.running,
      ...(this.serial === undefined ? {} : { serial: this.serial }),
      ...(this.startedBy === undefined ? {} : { startedBy: this.startedBy }),
      sink: this.deps.sinkName,
    };
  }

  async start(serial: string, startedBy?: string): Promise<PhoneMicState> {
    if (this.running || this.session !== undefined) {
      throw new Error(`Phone mic is already running on ${this.serial ?? "a phone"}. Stop it first.`);
    }
    const backend = this.deps.createBackend();
    const availability = await backend.available();
    if (!availability.available) {
      throw new Error(availability.reason ?? "Phone mic is not available on this computer.");
    }
    const format = {
      sampleRate: 48_000,
      channels: 2,
      encoding: "s16le" as const,
      bufferMs: 80,
      name: this.deps.sinkName,
    };
    try {
      await backend.start(format);
    } catch (error) {
      throw error instanceof Error ? error : new Error(String(error));
    }

    let failure: string | undefined;
    const options: CameraSessionOptions = {
      video: false,
      camera: { kind: "facing", facing: "back" },
      width: 1280,
      height: 720,
      fps: 30,
      audioSource: "mic",
      audioBufferMs: 80,
    };
    let session: PhoneMicSession;
    try {
      session = this.deps.sessionFactory(serial, options, (event) => {
        this.onSessionEvent(session, event, (message) => {
          failure = message;
        });
      });
    } catch (error) {
      try {
        await backend.stop();
      } catch {
        // Keep the original start error.
      }
      throw error instanceof Error ? error : new Error(String(error));
    }

    this.session = session;
    this.backend = backend;
    this.serial = serial;
    this.startedBy = startedBy;
    this.stopping = false;
    try {
      await session.start();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.cleanup();
      throw new Error(message, { cause: error });
    }
    if (this.session !== session) {
      const message = failure ?? "Phone mic stopped while it was starting.";
      throw new Error(message);
    }
    if (failure !== undefined) {
      this.cleanup();
      throw new Error(failure);
    }
    this.running = true;
    this.emitState();
    return this.state();
  }

  async stop(): Promise<PhoneMicState> {
    if (this.session === undefined) return this.state();
    this.stopping = true;
    this.cleanup();
    this.stopping = false;
    return this.state();
  }

  stopAll(): void {
    void this.stop();
  }

  private onSessionEvent(
    session: PhoneMicSession,
    event: CameraSessionEvent,
    onFailure: (message: string) => void,
  ): void {
    if (this.session !== session) return;
    switch (event.type) {
      case "audio": {
        const backend = this.backend;
        if (backend === undefined) return;
        try {
          backend.pushFrame({ data: event.pcm, pts: event.pts });
        } catch (error) {
          this.deps.log?.(`Phone mic audio could not be routed: ${error instanceof Error ? error.message : String(error)}`);
        }
        break;
      }
      case "audioError":
        this.deps.log?.(`Phone mic audio: ${event.message}`);
        break;
      case "status":
        if (event.status === "error") {
          const message = event.message ?? "Phone mic could not start.";
          onFailure(message);
          this.deps.log?.(`Phone mic stopped: ${message}`);
          if (!this.stopping && this.session === session) {
            this.cleanup();
          }
        } else if (event.status === "stopped" && !this.stopping && this.session === session) {
          this.cleanup();
        }
        break;
      default:
        break;
    }
  }

  private cleanup(): void {
    const session = this.session;
    const backend = this.backend;
    this.session = undefined;
    this.backend = undefined;
    this.running = false;
    this.serial = undefined;
    this.startedBy = undefined;
    try {
      session?.stop();
    } catch (error) {
      this.deps.log?.(`Phone mic session did not stop cleanly: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (backend !== undefined) {
      try {
        const result = backend.stop();
        if (result !== undefined) {
          void result.catch((error: unknown) => {
            this.deps.log?.(`Phone mic backend did not stop cleanly: ${error instanceof Error ? error.message : String(error)}`);
          });
        }
      } catch (error) {
        this.deps.log?.(`Phone mic backend did not stop cleanly: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    this.emitState();
  }

  private emitState(): void {
    this.deps.onState?.(this.state());
  }
}
