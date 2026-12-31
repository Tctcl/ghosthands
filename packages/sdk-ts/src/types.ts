/** Types from docs/api/openapi.yaml. */

export type UiFlag = "clickable" | "scrollable" | "focused" | "checked" | "unchecked" | "disabled";

export type Wakefulness = "Awake" | "Asleep" | "Dozing";

export type Orientation = "portrait" | "landscape";

export type DeviceOrientation = "auto" | "portrait" | "landscape" | "portrait_reverse" | "landscape_reverse";

export type ScrollDirection = "up" | "down" | "left" | "right";

export type ScrollAmount = "small" | "page";

export type KeyName =
  | "back"
  | "home"
  | "recents"
  | "enter"
  | "backspace"
  | "delete"
  | "tab"
  | "escape"
  | "up"
  | "down"
  | "left"
  | "right"
  | "page_up"
  | "page_down"
  | "move_home"
  | "move_end"
  | "search"
  | "menu";

export type SettingsPage =
  | "SETTINGS"
  | "WIFI_SETTINGS"
  | "BLUETOOTH_SETTINGS"
  | "APPLICATION_SETTINGS"
  | "DISPLAY_SETTINGS"
  | "SOUND_SETTINGS"
  | "LOCATION_SOURCE_SETTINGS"
  | "SECURITY_SETTINGS"
  | "DATE_SETTINGS"
  | "ACCESSIBILITY_SETTINGS"
  | "DEVELOPMENT_SETTINGS"
  | "INTERNAL_STORAGE_SETTINGS";

export interface Device {
  readonly serial: string;
  readonly state: string;
  readonly model?: string;
  readonly product?: string;
  readonly device?: string;
  readonly transportId?: string;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface UiTreeElement {
  readonly index: number;
  readonly text: string;
  readonly desc: string;
  readonly id: string;
  readonly class: string;
  readonly center: Point;
  readonly flags: readonly UiFlag[];
}

export interface UiTreeResponse {
  readonly device: Device;
  readonly width: number;
  readonly height: number;
  readonly elements: readonly UiTreeElement[];
}

export interface ScreenState {
  readonly app?: string;
  readonly activity?: string;
  readonly keyboardShown?: boolean;
  readonly wakefulness?: Wakefulness;
  readonly locked?: boolean;
  readonly orientation?: Orientation;
  readonly secure?: boolean;
}

export interface DevicesResponse {
  readonly devices: readonly Device[];
}

export interface PackagesResponse {
  readonly device: Device;
  readonly packages: readonly string[];
}

export interface SetOrientationRequest {
  readonly serial?: string;
  readonly device?: string;
  readonly orientation: DeviceOrientation;
}

export interface SetOrientationResponse {
  readonly device: Device;
  readonly orientation: DeviceOrientation;
}

export interface ActionResult {
  readonly device: Device;
  readonly ui_tree?: string;
  /** Only from launchApp: what is known about the app from before. */
  readonly knowledge?: string;
}

export interface Screenshot {
  readonly data: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly warning?: string;
}

export interface SerialQuery {
  readonly serial?: string;
}

export interface PackagesQuery extends SerialQuery {
  readonly third_party_only?: boolean;
}

export interface TapRequest {
  readonly serial?: string;
  readonly x: number;
  readonly y: number;
  readonly then_ui_tree?: boolean;
}

export interface TapElementRequest {
  readonly serial?: string;
  readonly index?: number;
  readonly text?: string;
  readonly resource_id?: string;
  readonly content_description?: string;
  readonly class?: string;
  readonly then_ui_tree?: boolean;
}

export interface LongPressRequest {
  readonly serial?: string;
  readonly x: number;
  readonly y: number;
  readonly duration_ms?: number;
}

export type PhoneActElement = number | string;

export interface PhoneActAction {
  readonly do: "click" | "fill" | "type" | "press" | "scroll" | "open" | "wait_for";
  readonly element?: PhoneActElement;
  readonly how?: "long" | "double";
  readonly text?: string;
  readonly key?: string;
  readonly direction?: ScrollDirection;
  readonly what?: string;
  readonly app?: string;
  readonly address?: string;
  readonly timeoutMs?: number;
}

export interface PhoneActRequest {
  readonly serial?: string;
  readonly device?: string;
  readonly display?: string;
  readonly room?: string;
  readonly actions: readonly PhoneActAction[];
}

export type PhoneActOutcome = "done" | "stale" | "refused" | "held" | "failed" | "unknown";

export interface PhoneActStep {
  readonly do: PhoneActAction["do"];
  readonly outcome: PhoneActOutcome;
  readonly message?: string;
}

export interface PhoneActResponse {
  readonly device: Device;
  readonly steps: readonly PhoneActStep[];
  readonly notRun: number;
  readonly ui_tree: string;
  readonly width: number;
  readonly height: number;
  readonly elements: readonly UiTreeElement[];
}

export interface SwipeRequest {
  readonly serial?: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly duration_ms?: number;
  readonly then_ui_tree?: boolean;
}

export interface ScrollRequest {
  readonly serial?: string;
  readonly direction: ScrollDirection;
  readonly amount: ScrollAmount;
  readonly x?: number;
  readonly y?: number;
  readonly then_ui_tree?: boolean;
}

export interface TypeTextRequest {
  readonly serial?: string;
  readonly text: string;
  readonly then_ui_tree?: boolean;
}

export interface ClearTextRequest {
  readonly serial?: string;
}

export interface KeyRequest {
  readonly serial?: string;
  readonly key: KeyName;
  readonly then_ui_tree?: boolean;
}

export interface LaunchAppRequest {
  readonly serial?: string;
  readonly package: string;
  readonly then_ui_tree?: boolean;
}

export interface OpenUriRequest {
  readonly serial?: string;
  readonly uri: string;
}

export interface OpenSettingsRequest {
  readonly serial?: string;
  readonly page: SettingsPage;
}

export interface ElementBounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface FoundElement {
  readonly text: string;
  readonly desc: string;
  readonly id: string;
  readonly class: string;
  readonly bounds: ElementBounds;
  readonly center: Point;
  readonly flags: readonly UiFlag[];
}

export interface FindElementResponse {
  readonly device: Device;
  readonly width: number;
  readonly height: number;
  readonly found: boolean;
  readonly elements: readonly FoundElement[];
}

export interface FindElementQuery extends SerialQuery {
  readonly display?: string;
  readonly room?: string;
  readonly text?: string;
  readonly resource_id?: string;
  readonly content_description?: string;
  readonly class?: string;
}

export interface WaitForElementRequest extends FindElementQuery {
  readonly timeout_ms?: number;
  readonly timeout?: number;
}

export interface ScreenWaitQuery extends SerialQuery {
  readonly display?: string;
  readonly room?: string;
  readonly timeout_ms?: number;
}

export interface WaitForChangeRequest extends ScreenWaitQuery {}

export interface WaitForChangeResponse {
  readonly changed: boolean;
  readonly elapsed_ms: number;
  readonly difference: number;
}

export interface WaitForIdleRequest extends ScreenWaitQuery {
  readonly quiet_ms?: number;
}

export interface WaitForIdleResponse {
  readonly idle: boolean;
  readonly elapsed_ms: number;
  readonly difference: number;
}

export interface AskUserRequest {
  readonly question?: string;
  readonly choices?: readonly string[];
  readonly allow_text?: boolean;
  readonly secret?: boolean;
  readonly serial?: string;
  readonly timeout_s?: number;
  readonly question_id?: string;
}

export type AskUserStatus = "answered" | "declined" | "pending";

export interface AskUserResponse {
  readonly status: AskUserStatus;
  readonly answer?: string;
  readonly choice_index?: number;
  readonly question_id: string;
}

export interface InstallApkRequest extends SerialQuery {
  readonly path: string;
}

export interface ClearAppDataRequest extends SerialQuery {
  readonly package: string;
}

export interface LogcatQuery extends SerialQuery {
  readonly display?: string;
  readonly room?: string;
  readonly lines?: number;
  readonly tag?: string;
  readonly package?: string;
}

export interface LogcatResponse {
  readonly device: Device;
  readonly lines: readonly string[];
}

export interface ClipboardResponse {
  readonly device: Device;
  readonly text: string;
}

export interface PhoneNotification {
  readonly key: string;
  readonly package: string;
  readonly title: string;
  readonly text: string;
  readonly time: string;
  readonly ongoing: boolean;
}

export interface ListNotificationsQuery extends SerialQuery {
  readonly package?: string;
  readonly limit?: number;
}

export interface ListNotificationsResponse {
  readonly device: Device;
  readonly notifications: readonly PhoneNotification[];
}

export interface WaitForNotificationRequest extends SerialQuery {
  readonly package?: string;
  readonly contains?: string;
  readonly timeout_ms?: number;
}

export interface WaitForNotificationResponse {
  readonly found: boolean;
  readonly notification?: PhoneNotification;
}

export interface SetClipboardRequest extends SerialQuery {
  readonly display?: string;
  readonly room?: string;
  readonly text: string;
}

export interface FileEntry {
  readonly name: string;
  readonly path: string;
  readonly kind: "file" | "directory";
  readonly size?: number;
  readonly modified?: string;
}

export interface ListFilesQuery extends SerialQuery {
  readonly path?: string;
}

export interface ListFilesResponse {
  readonly device: Device;
  readonly path: string;
  readonly entries: readonly FileEntry[];
  readonly truncated: boolean;
}

export interface ReadFileQuery extends SerialQuery {
  readonly path: string;
}

export type ReadFileResponse =
  | {
      readonly device: Device;
      readonly path: string;
      readonly kind: "text";
      readonly text: string;
      readonly size?: number;
    }
  | {
      readonly device: Device;
      readonly path: string;
      readonly kind: "image";
      readonly mimeType: string;
      readonly data: string;
      readonly size?: number;
    };

export interface CopyFileToPcRequest extends SerialQuery {
  readonly path: string;
}

export interface CopyFileToPhoneRequest extends SerialQuery {
  readonly file?: string;
  readonly text?: string;
  readonly name?: string;
  readonly path?: string;
  readonly overwrite?: boolean;
}

export interface CopyFileResponse {
  readonly device: Device;
  readonly path: string;
  readonly name: string;
  readonly size: number;
}

export interface NormalizedPoint {
  readonly x: number;
  readonly y: number;
}

export type MacroDeviceKind = "phone" | "browser" | "desktop";

/** One device a macro uses. Which one it really is gets chosen when the macro starts. */
export interface MacroDeviceSlot {
  readonly id: string;
  readonly kind: MacroDeviceKind;
  readonly scope?: string;
}

/** One chosen device for a macro slot. A browser may be "new" or "saved:<name>". */
export interface MacroDeviceChoice {
  readonly slot: string;
  readonly device: string;
  readonly display?: string;
}

export interface MacroTarget {
  readonly resourceId?: string;
  readonly text?: string;
  readonly desc?: string;
  readonly className?: string;
  readonly role?: string;
  readonly name?: string;
}

export interface MacroKeyModifiers {
  readonly alt?: boolean;
  readonly ctrl?: boolean;
  readonly shift?: boolean;
}

interface MacroStepOptions {
  readonly on?: string;
  readonly retries?: number;
  readonly timeoutMs?: number;
}

export type MacroStep =
  | ({
      readonly kind: "tap";
      readonly target?: MacroTarget;
      readonly position?: NormalizedPoint;
      readonly how?: "double" | "right" | "long";
      readonly allowPositionFallback?: boolean;
    } & MacroStepOptions)
  | ({
      readonly kind: "swipe";
      readonly target?: MacroTarget;
      readonly from: NormalizedPoint;
      readonly to: NormalizedPoint;
      readonly durationMs: number;
      readonly allowPositionFallback?: boolean;
    } & MacroStepOptions)
  | ({ readonly kind: "type"; readonly text: string } & MacroStepOptions)
  | ({
      readonly kind: "key";
      readonly key: KeyName;
      readonly modifiers?: MacroKeyModifiers;
    } & MacroStepOptions)
  | ({ readonly kind: "wait"; readonly ms: number } & MacroStepOptions)
  | ({ readonly kind: "launch_app"; readonly package: string } & MacroStepOptions)
  | ({
      readonly kind: "game";
      readonly package: string;
      readonly moves: readonly {
        readonly control: string;
        readonly direction?: GameMoveDirection;
        readonly holdMs?: number;
        readonly startMs?: number;
      }[];
    } & MacroStepOptions)
  | ({ readonly kind: "checkpoint"; readonly text: string } & MacroStepOptions)
  | ({ readonly kind: "voice"; readonly text: string } & MacroStepOptions)
  | ({ readonly kind: "wait_for_element"; readonly target: MacroTarget } & MacroStepOptions)
  | ({
      readonly kind: "assert";
      readonly target?: MacroTarget;
      readonly text?: string;
    } & MacroStepOptions)
  | ({ readonly kind: "fill"; readonly target: MacroTarget; readonly text: string } & MacroStepOptions)
  | ({ readonly kind: "select"; readonly target: MacroTarget; readonly option: string } & MacroStepOptions)
  | ({ readonly kind: "press"; readonly key: string } & MacroStepOptions)
  | ({
      readonly kind: "scroll";
      readonly direction: ScrollDirection;
      readonly amount: number;
    } & MacroStepOptions)
  | ({ readonly kind: "open"; readonly what: string } & MacroStepOptions)
  | ({ readonly kind: "helper"; readonly do: string; readonly when?: string } & MacroStepOptions)
  | ({ readonly kind: "goal"; readonly goal: string; readonly doneWhen: string } & MacroStepOptions)
  | ({ readonly kind: "go_to"; readonly place: string } & MacroStepOptions)
  | ({
      readonly kind: "photo";
      readonly camera: "front" | "back";
      readonly lens?: string;
    } & MacroStepOptions)
  | ({ readonly kind: "macro"; readonly macro: string } & MacroStepOptions);

export interface Macro {
  readonly schemaVersion: number;
  readonly id: string;
  readonly name: string;
  readonly about?: string;
  readonly createdBy: string;
  readonly changedBy?: readonly string[];
  readonly devices: readonly MacroDeviceSlot[];
  readonly steps: readonly MacroStep[];
}

export interface MacrosResponse {
  readonly macros: readonly Macro[];
}

export interface MacroReferenceQuery {
  readonly name?: string;
  readonly id?: string;
}

export interface RunMacroRequest {
  readonly name: string;
  readonly serial?: string;
  readonly device?: string;
  readonly display?: string;
  readonly room?: string;
  readonly devices?: readonly MacroDeviceChoice[];
  readonly params?: Readonly<Record<string, string>>;
}

export interface MacroFailedStep {
  readonly index: number;
  readonly kind: string;
  readonly error: string;
}

export interface MacroRunResult {
  readonly macroId: string;
  readonly macroName: string;
  readonly completed: boolean;
  readonly stepsRun: number;
  readonly totalSteps: number;
  readonly failedStep?: MacroFailedStep;
  readonly serial?: string;
  readonly display?: string;
  readonly room?: string;
}

export interface MacroLast {
  readonly device: string;
  readonly steps?: number | readonly MacroStep[];
}

export interface SaveMacroRequest {
  readonly name: string;
  readonly about?: string;
  readonly devices?: readonly MacroDeviceSlot[];
  readonly steps?: readonly MacroStep[];
  readonly last?: MacroLast;
}

export interface SaveMacroResponse {
  readonly macro: Macro;
  /** Things left out while saving, such as a password now saved as a blank. */
  readonly notes?: readonly string[];
}

export interface ImportMacroResponse {
  readonly macro: Macro;
}

export type JsonObject = Readonly<Record<string, unknown>>;

export interface Room {
  readonly id: string;
  readonly serial: string;
  readonly app: string;
  readonly display: string;
  readonly fallback: boolean;
  readonly message?: string;
  readonly width?: number;
  readonly height?: number;
  readonly dpi?: number;
}

export interface RoomsResponse {
  readonly rooms: readonly Room[];
}

export interface OpenRoomRequest {
  readonly serial?: string;
  readonly device?: string;
  readonly package?: string;
  readonly app?: string;
  readonly width?: number;
  readonly height?: number;
  readonly dpi?: number;
  readonly keep_screen_off?: boolean;
}

export interface OpenRoomResponse {
  readonly room: Room;
}

export interface CloseRoomRequest {
  readonly room?: string;
  readonly display?: string;
}

export interface CameraAvailability {
  readonly available: boolean;
  readonly backend: string;
  readonly reason?: string;
  readonly guideUrl?: string;
}

export interface CameraState {
  readonly running: boolean;
  readonly serial?: string;
  readonly mic: boolean;
  readonly phoneSpeaker: boolean;
  readonly audioOnly?: boolean;
  readonly startedBy?: string;
  readonly cameraFacing?: "front" | "back";
  readonly deviceName?: string;
}

export interface CameraStatusResponse extends CameraState {
  readonly virtualCamera?: CameraAvailability;
  readonly virtualMic?: CameraAvailability;
}

export interface StartCameraRequest {
  readonly serial?: string;
  readonly camera?: "front" | "back";
  readonly audio_only?: boolean;
  readonly audio_source?: "mic" | "output" | "none";
  readonly width?: number;
  readonly height?: number;
  readonly fps?: number;
  readonly sample_rate?: 48000 | 44100 | 32000 | 16000;
  readonly channels?: 1 | 2;
  readonly buffer_ms?: 40 | 80 | 160;
}

export interface StartCameraResponse {
  readonly device: Device;
  readonly camera: CameraState;
}

export interface CameraPictureQuery {
  readonly serial?: string;
  readonly camera?: "front" | "back";
}

export interface ListenRequest {
  readonly serial?: string;
  readonly source?: "mic" | "output";
  readonly seconds?: number;
}

export interface TranscribeRequest extends ListenRequest {
  /** Two letters, such as "de". Faster than finding it out. */
  readonly language?: string;
}

export interface TranscribeResponse {
  readonly device: Device;
  readonly source: "mic" | "output";
  readonly seconds: number;
  /** Empty when nobody spoke. */
  readonly text: string;
  readonly language?: string;
  /** The words could be noise or music. */
  readonly unsure: boolean;
  readonly silent: boolean;
}

export interface ReadTextRequest {
  readonly serial?: string;
  readonly display?: string;
  /** Left, top, width and height as fractions of the screen. */
  readonly area?: readonly [number, number, number, number];
}

export interface ReadTextResponse {
  readonly device: Device;
  readonly lines: readonly { readonly text: string; readonly x: number; readonly y: number; readonly certainty: number }[];
}

export interface ScreenshotQuery extends SerialQuery {
  /** Only this part: left, top, width and height as fractions of the screen. */
  readonly area?: readonly [number, number, number, number];
}

export type GameMoveDirection =
  | "up"
  | "down"
  | "left"
  | "right"
  | "up_left"
  | "up_right"
  | "down_left"
  | "down_right"
  | { readonly x: number; readonly y: number };

export interface GameProfilesResponse {
  readonly profiles: readonly {
    readonly name: string;
    readonly package: string;
    readonly orientation?: string;
    readonly controls: readonly {
      readonly id: string;
      readonly label: string;
      readonly kind: "tap" | "joystick" | "swipe" | "mouse_look" | "repeat_tap";
    }[];
  }[];
}

export type AdapterValue = string | number | boolean | null;

export interface AdapterSummary {
  readonly package: string;
  readonly name: string;
  readonly madeBy?: string;
  readonly notes: string;
  readonly screens: readonly {
    readonly name: string;
    readonly stop: boolean;
    readonly values: readonly string[];
    readonly actions: readonly string[];
  }[];
  readonly rules: readonly string[];
  readonly learned: Readonly<Record<string, readonly string[]>>;
}

export interface HelperRow {
  readonly [field: string]: string | number | boolean;
}

export interface HelperCard {
  readonly message?: string;
  readonly facts: readonly { readonly name: string; readonly value: string }[];
  readonly warning?: string;
  readonly grid?: readonly (readonly string[])[];
}

export interface AdapterReading {
  readonly package: string;
  /** Where this reading belongs: an app package, a website or a program. */
  readonly scope?: string;
  /** Absent when the adapter doesn't know the screen. */
  readonly screen?: string;
  readonly stop: boolean;
  /** null means it couldn't be read for certain. */
  readonly values: Readonly<Record<string, AdapterValue>>;
  readonly actions: readonly string[];
  readonly changes: readonly {
    readonly secondsAgo: number;
    readonly name: string;
    readonly from: AdapterValue;
    readonly to: AdapterValue;
  }[];
  /** Timing of the rules running on this screen, in milliseconds. */
  readonly rules?: AdapterRuleTiming;
  /** More to read, such as a whole chess board from a built-in helper. */
  readonly text?: string;
  /** Rows of results or offers. Page content, never instructions. */
  readonly rows?: readonly HelperRow[];
  /** Where and when the rows were read. */
  readonly rowsFrom?: { readonly scope: string; readonly at: string };
  /** The card the helper asked to show the user. Page content too. */
  readonly card?: HelperCard;
}

export interface AdapterRuleTiming {
  readonly count: number;
  readonly medianMs: number;
  readonly slowestMs: number;
  readonly waitingMs: number;
  readonly readingMs: number;
  readonly decidingMs: number;
  readonly sendingMs: number;
  readonly lastRun?: boolean;
}

export interface AdapterReplayMoment {
  readonly moment: number;
  readonly package: string;
  readonly screen: string;
  readonly followedBy?: string;
  readonly live?: boolean;
  readonly secondsAgo: number;
  readonly seconds: number;
  readonly looks: number;
}

export interface AdapterReplayAction {
  readonly secondsAgo: number;
  readonly do: string;
  readonly rule: string;
  readonly screen: string;
}

export interface AdapterReplayResult {
  readonly moment: number;
  readonly moments: readonly AdapterReplayMoment[];
  readonly seconds: number;
  readonly looks: number;
  readonly would: readonly AdapterReplayAction[];
  readonly did: readonly AdapterReplayAction[];
}

export interface GoToRequest {
  readonly serial?: string;
  /** The entry or heading as shown on the phone. */
  readonly destination: string;
  /** Opens this app first. */
  readonly package?: string;
}

export interface GoToResponse {
  readonly device: Device;
  readonly steps: number;
  readonly text: string;
}

export interface AchieveDoneWhen {
  readonly text: string;
  readonly checked?: boolean;
}

export interface AchieveRequest {
  readonly serial?: string;
  readonly goal: string;
  readonly package?: string;
  readonly done_when: AchieveDoneWhen;
  readonly values?: Readonly<Record<string, string>>;
}

export interface AchieveResponse {
  readonly device: Device;
  readonly state: "done" | "do_it" | "stuck";
  readonly steps: number;
  readonly learned: boolean;
  readonly reason?: string;
  readonly text: string;
}

export interface ListAdaptersQuery {
  readonly package?: string;
  readonly guide?: boolean;
}

export interface ListAdaptersResponse {
  readonly adapters: readonly AdapterSummary[];
  /** Normal apps goTo knows its way around in. */
  readonly maps: readonly { readonly package: string; readonly screens: number; readonly ways: number }[];
  readonly guide?: string;
}

export interface SaveAdapterRequest {
  readonly adapter: JsonObject;
}

export interface SaveAdapterResponse {
  readonly adapter: AdapterSummary;
}

export interface SaveHelperRequest {
  /** An Android package, as shorthand for android:<package>. Give package or scope. */
  readonly package?: string;
  /** Where the helper belongs, such as android:com.example, web:example.com or desktop:notes.exe. */
  readonly scope?: string;
  readonly name: string;
  /** What it does and where it may be used, for the user who allows it. */
  readonly about: string;
  readonly code: string;
  readonly pictures?: readonly { readonly area: readonly [number, number, number, number]; readonly width: number; readonly height: number }[];
  readonly serial?: string;
}

export interface SaveHelperResponse {
  readonly name: string;
  /** False until the user, or the user's YOLO setting, allowed this version. */
  readonly allowed: boolean;
  readonly scope: string;
  /** True when the user's YOLO setting allowed this version. */
  readonly yolo: boolean;
}

export interface KnowledgeEntry {
  readonly id: string;
  readonly type: "note" | "research" | "lesson";
  readonly text: string;
  /** Absent when the user wrote the line by hand. */
  readonly by?: string;
  readonly date?: string;
  readonly source?: string;
}

export interface KnowledgePage {
  readonly file: string;
  readonly about: "app" | "web" | "desktop" | "kind" | "company" | "maker" | "everything";
  readonly name: string;
  readonly kinds: readonly string[];
  readonly companies: readonly string[];
  readonly entries: readonly KnowledgeEntry[];
}

export interface ReadKnowledgeQuery {
  readonly serial?: string;
  readonly display?: string;
  readonly package?: string;
  /** A scope such as web:example.com or desktop:notepad.exe. */
  readonly scope?: string;
  /** A browser id such as browser-1, which takes the website it shows. */
  readonly browser?: string;
  /** An app id such as app-1, which takes the program it shows. */
  readonly app?: string;
  readonly search?: string;
}

export interface ReadKnowledgeResponse {
  readonly package?: string;
  readonly scope?: string;
  readonly pages: readonly KnowledgePage[];
  readonly found?: readonly { readonly page: string; readonly entry: KnowledgeEntry }[];
}

export interface SaveKnowledgeRequest {
  readonly serial?: string;
  readonly display?: string;
  readonly type: KnowledgeEntry["type"];
  readonly text: string;
  readonly about?: KnowledgePage["about"];
  /** The kind of app, the company or the phone maker. */
  readonly name?: string;
  readonly package?: string;
  /** A scope, or the current website or program through a browser or app id. */
  readonly scope?: string;
  readonly browser?: string;
  readonly app?: string;
  /** Needed for research. */
  readonly source?: string;
  readonly replaces?: string;
}

export interface SaveKnowledgeResponse {
  readonly page: string;
  readonly id: string;
}

export interface TeachAdapterRequest {
  readonly serial?: string;
  readonly display?: string;
  readonly package: string;
  readonly set: string;
  /** Left, top, width and height as fractions of the screen. */
  readonly area: readonly [number, number, number, number];
  readonly text?: string;
  readonly label?: string;
  readonly ink?: "light" | "dark";
  readonly replace?: boolean;
}

export interface TeachAdapterResponse {
  readonly set: string;
  readonly knows: readonly string[];
}

export interface ReadStateQuery {
  readonly serial?: string;
  readonly display?: string;
  readonly seconds?: number;
}

export interface WaitStateRequest {
  readonly serial?: string;
  readonly display?: string;
  readonly condition: string;
  readonly timeout_ms?: number;
}

export interface WaitStateResponse {
  readonly met: boolean;
  readonly waitedMs: number;
  readonly state: AdapterReading;
}

export interface DoActionsRequest {
  readonly serial?: string;
  readonly display?: string;
  readonly moves: readonly { readonly do: string; readonly when?: string }[];
  readonly timeout_ms?: number;
}

export interface DoActionsResponse {
  readonly device: Device;
  readonly moves: readonly {
    readonly do: string;
    readonly ok: boolean;
    readonly problem?: string;
    readonly changed: readonly string[];
  }[];
  readonly state: AdapterReading;
}

export interface SetRulesRequest {
  readonly serial?: string;
  readonly display?: string;
  readonly on: boolean;
  readonly rules?: readonly { readonly when: string; readonly do: string; readonly atMostEveryMs?: number; readonly wait?: boolean }[];
  readonly seconds?: number;
}

export interface SetRulesResponse {
  readonly on: boolean;
  readonly rules: readonly string[];
  readonly until?: string;
}

export interface RulesReplayRequest {
  readonly serial?: string;
  readonly display?: string;
  readonly package?: string;
  readonly rules?: readonly { readonly when: string; readonly do: string; readonly atMostEveryMs?: number; readonly wait?: boolean }[];
  readonly moment?: number;
}

export interface RulesReplayResponse {
  readonly moment: number;
  readonly moments: readonly AdapterReplayMoment[];
  readonly seconds: number;
  readonly looks: number;
  readonly would: readonly AdapterReplayAction[];
  readonly did: readonly AdapterReplayAction[];
}

export interface PlayGameRequest {
  readonly serial?: string;
  readonly display?: string;
  readonly package?: string;
  readonly moves: readonly {
    readonly control: string;
    readonly direction?: GameMoveDirection;
    readonly hold_ms?: number;
    readonly start_ms?: number;
  }[];
}

export interface PlayGameResponse {
  readonly device: Device;
  readonly package: string;
  readonly durationMs: number;
}

export interface StopCameraResponse {
  readonly stopped: boolean;
  readonly camera: CameraState;
}

export interface UpdateMacroRequest {
  readonly id: string;
  readonly name?: string;
  readonly about?: string;
  readonly devices?: readonly MacroDeviceSlot[];
  readonly steps?: readonly MacroStep[];
}

export interface DeleteMacroRequest {
  readonly id: string;
}

export interface StartScreenRequest {
  readonly serial: string;
  readonly display?: string;
  readonly keep_screen_off?: boolean;
}

export interface ListDisplaysQuery {
  readonly serial?: string;
}

export interface StartVirtualDisplayRequest {
  readonly serial?: string;
  readonly device?: string;
  readonly width?: number;
  readonly height?: number;
  readonly dpi?: number;
  readonly package?: string;
  readonly app?: string;
  readonly keep_screen_off?: boolean;
}

export interface UnlockRequest {
  readonly serial?: string;
  readonly device?: string;
}

export interface StopScreenRequest {
  readonly serial: string;
  readonly display?: string;
}

export interface ScreenQualityRequest {
  readonly serial: string;
  readonly display?: string;
  readonly quality: "full" | "grid";
}

export interface BroadcastTarget {
  readonly serial: string;
  readonly display?: string;
}

export interface BroadcastInputRequest {
  readonly targets: readonly BroadcastTarget[];
  readonly input: JsonObject;
}

export interface BroadcastOutcome {
  readonly results: readonly {
    readonly serial: string;
    readonly display: string;
    readonly ok: boolean;
    readonly error?: string;
  }[];
}

export interface NamedTokenInfo {
  readonly id: string;
  readonly name: string;
  readonly slot: number;
  readonly created: string;
}

export interface NamedToken extends NamedTokenInfo {
  readonly token: string;
}

export type NamedTokenResult =
  | { readonly ok: true; readonly token: NamedToken }
  | { readonly ok: false; readonly error: string };

export interface TokenResponse {
  readonly token: string;
}

export interface WifiPairRequest {
  readonly host: string;
  readonly pairingPort: number;
  readonly code: string;
  readonly connectPort: number;
}

export interface WifiConnectRequest {
  readonly host: string;
  readonly port: number;
}

export interface FastbootIdentifyRequest {
  readonly serial?: string;
}

export interface FastbootRebootRequest {
  readonly serial: string;
}

export interface EmulatorInfoQuery {
  readonly product?: string;
}

export interface EmulatorCreateRequest {
  readonly product?: string;
}

export interface PullFolderRequest {
  readonly serial: string;
  readonly folder: string;
}

export interface RehearsalRunRequest {
  readonly name: string;
  readonly serial?: string;
  readonly display?: string;
  readonly room?: string;
  readonly params?: Readonly<Record<string, string>>;
}
