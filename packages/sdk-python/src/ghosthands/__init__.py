"""Typed Python client for the Ghosthands script API."""

from .client import (
    DEFAULT_BASE_URL,
    Ghosthands,
    Transport,
    TransportRequest,
    TransportResponse,
)
from .errors import ErrorCode, GhosthandsError
from .types import (
    ActionResult,
    Device,
    DevicesResponse,
    KeyName,
    Orientation,
    PackagesResponse,
    Point,
    Screenshot,
    ScreenState,
    ScrollAmount,
    ScrollDirection,
    SettingsPage,
    UiFlag,
    UiTreeElement,
    UiTreeResponse,
    Wakefulness,
)

__all__ = [
    "ActionResult",
    "DEFAULT_BASE_URL",
    "Device",
    "DevicesResponse",
    "ErrorCode",
    "Ghosthands",
    "GhosthandsError",
    "KeyName",
    "Orientation",
    "PackagesResponse",
    "Point",
    "Screenshot",
    "ScreenState",
    "ScrollAmount",
    "ScrollDirection",
    "SettingsPage",
    "Transport",
    "TransportRequest",
    "TransportResponse",
    "UiFlag",
    "UiTreeElement",
    "UiTreeResponse",
    "Wakefulness",
]
