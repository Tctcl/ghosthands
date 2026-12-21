/** Types from docs/api/openapi.yaml. */

export type UiFlag = "clickable" | "scrollable" | "focused" | "checked" | "unchecked" | "disabled";

export type Wakefulness = "Awake" | "Asleep" | "Dozing";

export type Orientation = "portrait" | "landscape";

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

export interface ActionResult {
  readonly device: Device;
  readonly ui_tree?: string;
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

export interface SetClipboardRequest extends SerialQuery {
  readonly display?: string;
  readonly room?: string;
  readonly text: string;
}
