"""Types from docs/api/openapi.yaml."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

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
