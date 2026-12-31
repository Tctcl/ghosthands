"""Types from docs/api/openapi.yaml."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, TypedDict

UiFlag = Literal["clickable", "scrollable", "focused", "checked", "unchecked", "disabled"]

Wakefulness = Literal["Awake", "Asleep", "Dozing"]

Orientation = Literal["portrait", "landscape"]

DeviceOrientation = Literal["auto", "portrait", "landscape", "portrait_reverse", "landscape_reverse"]

ScrollDirection = Literal["up", "down", "left", "right"]

ScrollAmount = Literal["small", "page"]

KeyName = Literal[
    "back",
    "home",
    "recents",
    "enter",
    "backspace",
    "delete",
    "tab",
    "escape",
    "up",
    "down",
    "left",
    "right",
    "page_up",
    "page_down",
    "move_home",
    "move_end",
    "search",
    "menu",
]

SettingsPage = Literal[
    "SETTINGS",
    "WIFI_SETTINGS",
    "BLUETOOTH_SETTINGS",
    "APPLICATION_SETTINGS",
    "DISPLAY_SETTINGS",
    "SOUND_SETTINGS",
    "LOCATION_SOURCE_SETTINGS",
    "SECURITY_SETTINGS",
    "DATE_SETTINGS",
    "ACCESSIBILITY_SETTINGS",
    "DEVELOPMENT_SETTINGS",
    "INTERNAL_STORAGE_SETTINGS",
]


@dataclass(frozen=True)
class Device:
    serial: str
    state: str
    model: str | None = None
    product: str | None = None
    device: str | None = None
    transport_id: str | None = None


@dataclass(frozen=True)
class Point:
    x: int
    y: int


@dataclass(frozen=True)
class UiTreeElement:
    index: int
    text: str
    desc: str
    id: str
    class_name: str
    center: Point
    flags: list[UiFlag]


@dataclass(frozen=True)
class UiTreeResponse:
    device: Device
    width: int
    height: int
    elements: list[UiTreeElement]


@dataclass(frozen=True)
class ScreenState:
    app: str | None = None
    activity: str | None = None
    keyboard_shown: bool | None = None
    wakefulness: Wakefulness | None = None
    locked: bool | None = None
    orientation: Orientation | None = None
    secure: bool | None = None


@dataclass(frozen=True)
class DevicesResponse:
    devices: list[Device]


@dataclass(frozen=True)
class PackagesResponse:
    device: Device
    packages: list[str]


@dataclass(frozen=True)
class ActionResult:
    device: Device
    ui_tree: str | None = None


@dataclass(frozen=True)
class Screenshot:
    data: bytes
    width: int
    height: int
    warning: str | None = None


@dataclass(frozen=True)
class ElementBounds:
    left: int
    top: int
    right: int
    bottom: int


@dataclass(frozen=True)
class FoundElement:
    text: str
    desc: str
    id: str
    class_name: str
    bounds: ElementBounds
    center: Point
    flags: list[UiFlag]


@dataclass(frozen=True)
class FindElementResponse:
    device: Device
    width: int
    height: int
    found: bool
    elements: list[FoundElement]


@dataclass(frozen=True)
class WaitForChangeResponse:
    changed: bool
    elapsed_ms: int
    difference: float


@dataclass(frozen=True)
class WaitForIdleResponse:
    idle: bool
    elapsed_ms: int
    difference: float


@dataclass(frozen=True)
class LogcatResponse:
    device: Device
    lines: list[str]


@dataclass(frozen=True)
class ClipboardResponse:
    device: Device
    text: str


@dataclass(frozen=True)
class PhoneNotification:
    key: str
    package: str
    title: str
    text: str
    time: str
    ongoing: bool


@dataclass(frozen=True)
class ListNotificationsResponse:
    device: Device
    notifications: list[PhoneNotification]


@dataclass(frozen=True)
class WaitForNotificationResponse:
    found: bool
    notification: PhoneNotification | None = None


@dataclass(frozen=True)
class FileEntry:
    name: str
    path: str
    kind: str
    size: int | None = None
    modified: str | None = None


@dataclass(frozen=True)
class ListFilesResponse:
    device: Device
    path: str
    entries: list[FileEntry]
    truncated: bool


@dataclass(frozen=True)
class ReadFileResponse:
    device: Device
    path: str
    kind: str
    text: str | None = None
    mime_type: str | None = None
    data: str | None = None
    size: int | None = None


@dataclass(frozen=True)
class CopyFileResponse:
    device: Device
    path: str
    name: str
    size: int


MacroDeviceKind = Literal["phone", "browser", "desktop"]


class NormalizedPoint(TypedDict):
    x: float
    y: float


class _MacroDeviceSlotRequired(TypedDict):
    id: str
    kind: MacroDeviceKind


class MacroDeviceSlot(_MacroDeviceSlotRequired, total=False):
    scope: str


class _MacroDeviceChoiceRequired(TypedDict):
    slot: str
    device: str


class MacroDeviceChoice(_MacroDeviceChoiceRequired, total=False):
    display: str


class PhoneActAction(TypedDict, total=False):
    do: Literal["click", "fill", "type", "press", "scroll", "open", "wait_for"]
    element: int | str
    how: Literal["long", "double"]
    text: str
    key: str
    direction: ScrollDirection
    what: str
    app: str
    address: str
    timeoutMs: int


class PhoneActRequest(TypedDict, total=False):
    serial: str
    device: str
    display: str
    room: str
    actions: list[PhoneActAction]


class PhoneActStep(TypedDict, total=False):
    do: str
    outcome: Literal["done", "stale", "refused", "held", "failed", "unknown"]
    message: str


class PhoneActResponse(TypedDict, total=False):
    device: Device
    steps: list[PhoneActStep]
    notRun: int
    ui_tree: str
    width: int
    height: int
    elements: list[UiTreeElement]


class MacroTarget(TypedDict, total=False):
    resourceId: str
    text: str
    desc: str
    className: str
    role: str
    name: str


class MacroKeyModifiers(TypedDict, total=False):
    alt: bool
    ctrl: bool
    shift: bool


class _MacroStepOptions(TypedDict, total=False):
    on: str
    retries: int
    timeoutMs: int


class MacroGameMove(TypedDict, total=False):
    control: str
    direction: str | dict[str, float]
    holdMs: int
    startMs: int


class MacroTapStep(_MacroStepOptions, total=False):
    kind: Literal["tap"]
    target: MacroTarget
    position: NormalizedPoint
    how: Literal["double", "right", "long"]
    allowPositionFallback: bool


MacroSwipeStep = TypedDict(
    "MacroSwipeStep",
    {
        "kind": Literal["swipe"],
        "target": MacroTarget,
        "from": NormalizedPoint,
        "to": NormalizedPoint,
        "durationMs": int,
        "allowPositionFallback": bool,
        "on": str,
        "retries": int,
        "timeoutMs": int,
    },
    total=False,
)


class MacroTypeStep(_MacroStepOptions, total=False):
    kind: Literal["type"]
    text: str


class MacroKeyStep(_MacroStepOptions, total=False):
    kind: Literal["key"]
    key: KeyName
    modifiers: MacroKeyModifiers


class MacroWaitStep(_MacroStepOptions, total=False):
    kind: Literal["wait"]
    ms: int


class MacroLaunchAppStep(_MacroStepOptions, total=False):
    kind: Literal["launch_app"]
    package: str


class MacroCheckpointStep(_MacroStepOptions, total=False):
    kind: Literal["checkpoint"]
    text: str


class MacroVoiceStep(_MacroStepOptions, total=False):
    kind: Literal["voice"]
    text: str


class MacroWaitForElementStep(_MacroStepOptions, total=False):
    kind: Literal["wait_for_element"]
    target: MacroTarget


class MacroAssertStep(_MacroStepOptions, total=False):
    kind: Literal["assert"]
    target: MacroTarget
    text: str


class MacroGameStep(_MacroStepOptions, total=False):
    kind: Literal["game"]
    package: str
    moves: list[MacroGameMove]


class MacroFillStep(_MacroStepOptions, total=False):
    kind: Literal["fill"]
    target: MacroTarget
    text: str


class MacroSelectStep(_MacroStepOptions, total=False):
    kind: Literal["select"]
    target: MacroTarget
    option: str


class MacroPressStep(_MacroStepOptions, total=False):
    kind: Literal["press"]
    key: str


class MacroScrollStep(_MacroStepOptions, total=False):
    kind: Literal["scroll"]
    direction: ScrollDirection
    amount: float


class MacroOpenStep(_MacroStepOptions, total=False):
    kind: Literal["open"]
    what: str


class MacroHelperStep(_MacroStepOptions, total=False):
    kind: Literal["helper"]
    do: str
    when: str


class MacroGoalStep(_MacroStepOptions, total=False):
    kind: Literal["goal"]
    goal: str
    doneWhen: str


class MacroGoToStep(_MacroStepOptions, total=False):
    kind: Literal["go_to"]
    place: str


class MacroPhotoStep(_MacroStepOptions, total=False):
    kind: Literal["photo"]
    camera: Literal["front", "back"]
    lens: str


class MacroMacroStep(_MacroStepOptions, total=False):
    kind: Literal["macro"]
    macro: str


MacroStep = (
    MacroTapStep
    | MacroSwipeStep
    | MacroTypeStep
    | MacroKeyStep
    | MacroWaitStep
    | MacroLaunchAppStep
    | MacroCheckpointStep
    | MacroVoiceStep
    | MacroWaitForElementStep
    | MacroAssertStep
    | MacroGameStep
    | MacroFillStep
    | MacroSelectStep
    | MacroPressStep
    | MacroScrollStep
    | MacroOpenStep
    | MacroHelperStep
    | MacroGoalStep
    | MacroGoToStep
    | MacroPhotoStep
    | MacroMacroStep
)


class _MacroRequired(TypedDict):
    schemaVersion: int
    id: str
    name: str
    createdBy: str
    devices: list[MacroDeviceSlot]
    steps: list[MacroStep]


class Macro(_MacroRequired, total=False):
    about: str
    changedBy: list[str]


class MacrosResponse(TypedDict):
    macros: list[Macro]


class MacroLast(TypedDict, total=False):
    device: str
    steps: int | list[MacroStep]


class _SaveMacroResponseRequired(TypedDict):
    macro: Macro


class SaveMacroResponse(_SaveMacroResponseRequired, total=False):
    notes: list[str]


class ImportMacroResponse(TypedDict):
    macro: Macro


class MacroFailedStep(TypedDict):
    index: int
    kind: str
    error: str


class MacroRunResult(TypedDict, total=False):
    macroId: str
    macroName: str
    completed: bool
    stepsRun: int
    totalSteps: int
    failedStep: MacroFailedStep
    serial: str
    display: str
    room: str
