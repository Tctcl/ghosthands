"""Typed Python client for the Ghosthands script API."""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Callable, Mapping, Protocol, Sequence, TypeVar, cast

from .errors import ErrorCode, GhosthandsError
from .types import (
    ActionResult,
    ClipboardResponse,
    CopyFileResponse,
    Device,
    DeviceOrientation,
    DevicesResponse,
    ElementBounds,
    FileEntry,
    FindElementResponse,
    FoundElement,
    KeyName,
    ListNotificationsResponse,
    ListFilesResponse,
    LogcatResponse,
    Orientation,
    PackagesResponse,
    PhoneNotification,
    Point,
    ReadFileResponse,
    Screenshot,
    ScreenState,
    ScrollAmount,
    ScrollDirection,
    SettingsPage,
    UiFlag,
    UiTreeElement,
    UiTreeResponse,
    WaitForChangeResponse,
    WaitForIdleResponse,
    WaitForNotificationResponse,
    Wakefulness,
)

DEFAULT_BASE_URL = "http://127.0.0.1:47110"

T = TypeVar("T")


@dataclass(frozen=True)
class TransportRequest:
    """One HTTP request handed to a transport."""

    method: str
    url: str
    headers: Mapping[str, str]
    body: bytes | None = None


@dataclass(frozen=True)
class TransportResponse:
    """One HTTP response returned by a transport."""

    status: int
    headers: Mapping[str, str]
    body: bytes


class Transport(Protocol):
    def __call__(self, request: TransportRequest) -> TransportResponse: ...


def _urllib_transport(timeout: float) -> Transport:
    def send(request: TransportRequest) -> TransportResponse:
        req = urllib.request.Request(
            request.url,
            data=request.body,
            headers=dict(request.headers),
            method=request.method,
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as response:
                headers = {key.lower(): value for key, value in response.headers.items()}
                return TransportResponse(status=response.status, headers=headers, body=response.read())
        except urllib.error.HTTPError as error:
            try:
                body = error.read()
            finally:
                error.close()
            headers = {key.lower(): value for key, value in error.headers.items()} if error.headers is not None else {}
            return TransportResponse(status=error.code, headers=headers, body=body)
        except urllib.error.URLError as error:
            raise ConnectionError(str(error.reason)) from error

    return send


def _detail_suffix(detail: str) -> str:
    return "" if detail == "" else f" ({detail})"


def _detail_from_body(body: bytes) -> str:
    text = body.decode("utf-8", errors="replace").strip()
    if text == "":
        return ""
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError:
        return text
    if isinstance(parsed, dict):
        error = parsed.get("error")
        if isinstance(error, str):
            return error
    return text


def _error_for_status(status: int, detail: str) -> GhosthandsError:
    suffix = _detail_suffix(detail)
    lower = detail.lower()
    if status == 400:
        return GhosthandsError(
            f"Ghosthands rejected the request: {detail or 'bad input'}.",
            code="bad_request",
            status=status,
            detail=detail,
        )
    if status == 401:
        return GhosthandsError(
            f"Ghosthands rejected the token. Copy the token from the Agents card, or set GHOSTHANDS_TOKEN.{suffix}",
            code="unauthorized",
            status=status,
            detail=detail,
        )
    if status == 403:
        return GhosthandsError(
            "Ghosthands refused the request. Use the local address on 127.0.0.1 or localhost and send no "
            f"Origin header.{suffix}",
            code="forbidden",
            status=status,
            detail=detail,
        )
    if status == 404:
        return GhosthandsError(
            f"Ghosthands does not have that endpoint.{suffix}",
            code="not_found",
            status=status,
            detail=detail,
        )
    if status == 405:
        return GhosthandsError(
            f"Ghosthands does not allow that method.{suffix}",
            code="method_not_allowed",
            status=status,
            detail=detail,
        )
    if status == 409:
        if "held by user" in lower:
            return GhosthandsError(
                f"The user is using this device. Wait a moment, then try again.{suffix}",
                code="held_by_user",
                status=status,
                detail=detail,
            )
        if "needs_user" in lower or "needs a click" in lower:
            return GhosthandsError(
                "This action needs a click from the user in Ghosthands. Ask the user to approve it, then try again."
                f"{suffix}",
                code="needs_user",
                status=status,
                detail=detail,
            )
        if "paused" in lower:
            return GhosthandsError(
                f"Ghosthands is paused. Resume agents in the app or press Ctrl+Alt+P, then try again.{suffix}",
                code="paused",
                status=status,
                detail=detail,
            )
        if "permission prompt" in lower or "hasn't answered" in lower or "not answered" in lower:
            return GhosthandsError(
                "Ghosthands is waiting for someone to answer the permission prompt in the app. "
                f"Answer it, then try again.{suffix}",
                code="permission_pending",
                status=status,
                detail=detail,
            )
        if "did not allow" in lower or "denied" in lower:
            return GhosthandsError(
                f"The user denied permission for this script in Ghosthands.{suffix}",
                code="denied",
                status=status,
                detail=detail,
            )
        return GhosthandsError(
            f"Ghosthands refused the call.{suffix}",
            code="conflict",
            status=status,
            detail=detail,
        )
    if status == 500:
        return GhosthandsError(
            f"Ghosthands could not complete the call: {detail or 'server error'}.",
            code="server_error",
            status=status,
            detail=detail,
        )
    return GhosthandsError(
        f"Ghosthands returned HTTP {status}.{suffix}",
        code="http_error",
        status=status,
        detail=detail,
    )


def _as_object(value: object) -> dict[str, object]:
    if not isinstance(value, dict):
        raise TypeError("expected a JSON object")
    return cast(dict[str, object], value)


def _as_str(value: object, what: str) -> str:
    if not isinstance(value, str):
        raise TypeError(f"{what} is not a string")
    return value


def _as_int(value: object, what: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise TypeError(f"{what} is not an integer")
    return value


def _as_float(value: object, what: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise TypeError(f"{what} is not a number")
    return float(value)


def _as_bool(value: object, what: str) -> bool:
    if not isinstance(value, bool):
        raise TypeError(f"{what} is not a boolean")
    return value


def _required_str(data: Mapping[str, object], key: str) -> str:
    if key not in data:
        raise KeyError(key)
    return _as_str(data[key], key)


def _optional_str(data: Mapping[str, object], key: str) -> str | None:
    value = data.get(key)
    return None if value is None else _as_str(value, key)


def _optional_bool(data: Mapping[str, object], key: str) -> bool | None:
    value = data.get(key)
    return None if value is None else _as_bool(value, key)


def _as_list(value: object, what: str) -> list[object]:
    if not isinstance(value, list):
        raise TypeError(f"{what} is not a list")
    return cast(list[object], value)


def _parse_device(value: object) -> Device:
    data = _as_object(value)
    return Device(
        serial=_required_str(data, "serial"),
        state=_required_str(data, "state"),
        model=_optional_str(data, "model"),
        product=_optional_str(data, "product"),
        device=_optional_str(data, "device"),
        transport_id=_optional_str(data, "transportId"),
    )


def _parse_devices_response(value: object) -> DevicesResponse:
    data = _as_object(value)
    devices = [_parse_device(item) for item in _as_list(data.get("devices"), "devices")]
    return DevicesResponse(devices=devices)


def _parse_point(value: object) -> Point:
    data = _as_object(value)
    return Point(x=_as_int(data.get("x"), "x"), y=_as_int(data.get("y"), "y"))


def _parse_ui_tree_element(value: object) -> UiTreeElement:
    data = _as_object(value)
    flags = [cast(UiFlag, _as_str(flag, "flag")) for flag in _as_list(data.get("flags"), "flags")]
    return UiTreeElement(
        index=_as_int(data.get("index"), "index"),
        text=_required_str(data, "text"),
        desc=_required_str(data, "desc"),
        id=_required_str(data, "id"),
        class_name=_required_str(data, "class"),
        center=_parse_point(data.get("center")),
        flags=flags,
    )


def _parse_ui_tree_response(value: object) -> UiTreeResponse:
    data = _as_object(value)
    elements = [_parse_ui_tree_element(item) for item in _as_list(data.get("elements"), "elements")]
    return UiTreeResponse(
        device=_parse_device(data.get("device")),
        width=_as_int(data.get("width"), "width"),
        height=_as_int(data.get("height"), "height"),
        elements=elements,
    )


def _parse_screen_state(value: object) -> ScreenState:
    data = _as_object(value)
    wakefulness = _optional_str(data, "wakefulness")
    orientation = _optional_str(data, "orientation")
    return ScreenState(
        app=_optional_str(data, "app"),
        activity=_optional_str(data, "activity"),
        keyboard_shown=_optional_bool(data, "keyboardShown"),
        wakefulness=cast(Wakefulness | None, wakefulness),
        locked=_optional_bool(data, "locked"),
        orientation=cast(Orientation | None, orientation),
        secure=_optional_bool(data, "secure"),
    )


def _parse_packages_response(value: object) -> PackagesResponse:
    data = _as_object(value)
    packages = [_as_str(item, "package") for item in _as_list(data.get("packages"), "packages")]
    return PackagesResponse(device=_parse_device(data.get("device")), packages=packages)


def _parse_action_result(value: object) -> ActionResult:
    data = _as_object(value)
    return ActionResult(device=_parse_device(data.get("device")), ui_tree=_optional_str(data, "ui_tree"))


def _parse_element_bounds(value: object) -> ElementBounds:
    data = _as_object(value)
    return ElementBounds(
        left=_as_int(data.get("left"), "left"),
        top=_as_int(data.get("top"), "top"),
        right=_as_int(data.get("right"), "right"),
        bottom=_as_int(data.get("bottom"), "bottom"),
    )


def _parse_found_element(value: object) -> FoundElement:
    data = _as_object(value)
    flags = [cast(UiFlag, _as_str(flag, "flag")) for flag in _as_list(data.get("flags"), "flags")]
    return FoundElement(
        text=_required_str(data, "text"),
        desc=_required_str(data, "desc"),
        id=_required_str(data, "id"),
        class_name=_required_str(data, "class"),
        bounds=_parse_element_bounds(data.get("bounds")),
        center=_parse_point(data.get("center")),
        flags=flags,
    )


def _parse_find_element_response(value: object) -> FindElementResponse:
    data = _as_object(value)
    elements = [_parse_found_element(item) for item in _as_list(data.get("elements"), "elements")]
    return FindElementResponse(
        device=_parse_device(data.get("device")),
        width=_as_int(data.get("width"), "width"),
        height=_as_int(data.get("height"), "height"),
        found=_as_bool(data.get("found"), "found"),
        elements=elements,
    )


def _parse_wait_for_change_response(value: object) -> WaitForChangeResponse:
    data = _as_object(value)
    return WaitForChangeResponse(
        changed=_as_bool(data.get("changed"), "changed"),
        elapsed_ms=_as_int(data.get("elapsed_ms"), "elapsed_ms"),
        difference=_as_float(data.get("difference"), "difference"),
    )


def _parse_wait_for_idle_response(value: object) -> WaitForIdleResponse:
    data = _as_object(value)
    return WaitForIdleResponse(
        idle=_as_bool(data.get("idle"), "idle"),
        elapsed_ms=_as_int(data.get("elapsed_ms"), "elapsed_ms"),
        difference=_as_float(data.get("difference"), "difference"),
    )


def _parse_logcat_response(value: object) -> LogcatResponse:
    data = _as_object(value)
    lines = [_as_str(item, "line") for item in _as_list(data.get("lines"), "lines")]
    return LogcatResponse(device=_parse_device(data.get("device")), lines=lines)


def _parse_object(value: object) -> dict[str, object]:
    return _as_object(value)


def _parse_object_list(value: object) -> list[dict[str, object]]:
    return [_as_object(item) for item in _as_list(value, "items")]


def _parse_clipboard_response(value: object) -> ClipboardResponse:
    data = _as_object(value)
    return ClipboardResponse(device=_parse_device(data.get("device")), text=_required_str(data, "text"))


def _parse_phone_notification(value: object) -> PhoneNotification:
    data = _as_object(value)
    return PhoneNotification(
        key=_required_str(data, "key"),
        package=_required_str(data, "package"),
        title=_required_str(data, "title"),
        text=_required_str(data, "text"),
        time=_required_str(data, "time"),
        ongoing=_as_bool(data.get("ongoing"), "ongoing"),
    )


def _parse_list_notifications_response(value: object) -> ListNotificationsResponse:
    data = _as_object(value)
    notifications = [
        _parse_phone_notification(item) for item in _as_list(data.get("notifications"), "notifications")
    ]
    return ListNotificationsResponse(device=_parse_device(data.get("device")), notifications=notifications)


def _parse_wait_for_notification_response(value: object) -> WaitForNotificationResponse:
    data = _as_object(value)
    raw = data.get("notification")
    notification = None if raw is None else _parse_phone_notification(raw)
    return WaitForNotificationResponse(found=_as_bool(data.get("found"), "found"), notification=notification)


def _parse_optional_int(data: Mapping[str, object], key: str) -> int | None:
    value = data.get(key)
    return None if value is None else _as_int(value, key)


def _parse_file_entry(value: object) -> FileEntry:
    data = _as_object(value)
    return FileEntry(
        name=_required_str(data, "name"),
        path=_required_str(data, "path"),
        kind=_required_str(data, "kind"),
        size=_parse_optional_int(data, "size"),
        modified=_optional_str(data, "modified"),
    )


def _parse_list_files_response(value: object) -> ListFilesResponse:
    data = _as_object(value)
    entries = [_parse_file_entry(item) for item in _as_list(data.get("entries"), "entries")]
    return ListFilesResponse(
        device=_parse_device(data.get("device")),
        path=_required_str(data, "path"),
        entries=entries,
        truncated=_as_bool(data.get("truncated"), "truncated"),
    )


def _parse_read_file_response(value: object) -> ReadFileResponse:
    data = _as_object(value)
    return ReadFileResponse(
        device=_parse_device(data.get("device")),
        path=_required_str(data, "path"),
        kind=_required_str(data, "kind"),
        text=_optional_str(data, "text"),
        mime_type=_optional_str(data, "mimeType"),
        data=_optional_str(data, "data"),
        size=_parse_optional_int(data, "size"),
    )


def _parse_copy_file_response(value: object) -> CopyFileResponse:
    data = _as_object(value)
    return CopyFileResponse(
        device=_parse_device(data.get("device")),
        path=_required_str(data, "path"),
        name=_required_str(data, "name"),
        size=_as_int(data.get("size"), "size"),
    )


def _compact(fields: Mapping[str, object | None]) -> dict[str, object]:
    return {key: value for key, value in fields.items() if value is not None}


class Ghosthands:
    """Typed client for the Ghosthands script API.

    Pass the token from the Agents card as ``token`` or set ``GHOSTHANDS_TOKEN``.
    The caller name goes in ``X-Ghosthands-Agent`` via ``agent``.
    """

    def __init__(
        self,
        *,
        token: str | None = None,
        agent: str = "script",
        base_url: str = DEFAULT_BASE_URL,
        timeout: float = 60.0,
        transport: Transport | None = None,
    ) -> None:
        raw_token = token if token is not None else os.environ.get("GHOSTHANDS_TOKEN")
        cleaned = raw_token.strip() if raw_token is not None else ""
        if cleaned == "":
            raise GhosthandsError(
                "No token. Pass token or set GHOSTHANDS_TOKEN to the token from the Agents card in Ghosthands.",
                code="missing_token",
            )
        self._token = cleaned
        self._agent = agent.strip() or "script"
        self._base_url = base_url.rstrip("/")
        self._transport: Transport = transport if transport is not None else _urllib_transport(timeout)

    def list_devices(self) -> DevicesResponse:
        response = self._request("GET", "/api/v1/devices")
        return self._parse(response, _parse_devices_response)

    def screenshot(self, serial: str | None = None, *, area: Sequence[float] | None = None) -> Screenshot:
        """The screen, or only a box of it: left, top, width, height as fractions."""
        query = {"serial": serial, "area": None if area is None else ",".join(str(part) for part in area)}
        response = self._request("GET", "/api/v1/screenshot", query=query, accept="image/jpeg")
        width = self._int_header(response, "x-screen-width")
        height = self._int_header(response, "x-screen-height")
        return Screenshot(
            data=response.body,
            width=width,
            height=height,
            warning=response.headers.get("x-ghosthands-warning"),
        )

    def ui_tree(self, serial: str | None = None) -> UiTreeResponse:
        response = self._request("GET", "/api/v1/ui-tree", query={"serial": serial})
        return self._parse(response, _parse_ui_tree_response)

    def screen_state(self, serial: str | None = None) -> ScreenState:
        response = self._request("GET", "/api/v1/screen-state", query={"serial": serial})
        return self._parse(response, _parse_screen_state)

    def list_packages(self, serial: str | None = None, *, third_party_only: bool = True) -> PackagesResponse:
        response = self._request(
            "GET",
            "/api/v1/packages",
            query={"serial": serial, "third_party_only": third_party_only},
        )
        return self._parse(response, _parse_packages_response)

    def tap(
        self,
        x: int,
        y: int,
        *,
        serial: str | None = None,
        then_ui_tree: bool = False,
    ) -> ActionResult:
        return self._action(
            "/api/v1/tap",
            _compact({"serial": serial, "x": x, "y": y, "then_ui_tree": then_ui_tree}),
        )

    def tap_element(
        self,
        index: int | None = None,
        *,
        serial: str | None = None,
        then_ui_tree: bool = False,
        text: str | None = None,
        resource_id: str | None = None,
        content_description: str | None = None,
        class_name: str | None = None,
    ) -> ActionResult:
        return self._action(
            "/api/v1/tap-element",
            _compact(
                {
                    "serial": serial,
                    "index": index,
                    "text": text,
                    "resource_id": resource_id,
                    "content_description": content_description,
                    "class": class_name,
                    "then_ui_tree": then_ui_tree,
                }
            ),
        )

    def find_element(
        self,
        *,
        serial: str | None = None,
        display: str | None = None,
        room: str | None = None,
        text: str | None = None,
        resource_id: str | None = None,
        content_description: str | None = None,
        class_name: str | None = None,
    ) -> FindElementResponse:
        response = self._request(
            "GET",
            "/api/v1/find-element",
            query={
                "serial": serial,
                "display": display,
                "room": room,
                "text": text,
                "resource_id": resource_id,
                "content_description": content_description,
                "class": class_name,
            },
        )
        return self._parse(response, _parse_find_element_response)

    def wait_for_element(
        self,
        *,
        serial: str | None = None,
        display: str | None = None,
        room: str | None = None,
        text: str | None = None,
        resource_id: str | None = None,
        content_description: str | None = None,
        class_name: str | None = None,
        timeout_ms: int = 5000,
    ) -> FindElementResponse:
        response = self._request(
            "POST",
            "/api/v1/wait-for-element",
            body=_compact(
                {
                    "serial": serial,
                    "display": display,
                    "room": room,
                    "text": text,
                    "resource_id": resource_id,
                    "content_description": content_description,
                    "class": class_name,
                    "timeout_ms": timeout_ms,
                }
            ),
        )
        return self._parse(response, _parse_find_element_response)

    def wait_for_change(
        self,
        *,
        serial: str | None = None,
        display: str | None = None,
        room: str | None = None,
        timeout_ms: int = 15000,
    ) -> WaitForChangeResponse:
        response = self._request(
            "POST",
            "/api/v1/wait-for-change",
            body=_compact(
                {
                    "serial": serial,
                    "display": display,
                    "room": room,
                    "timeout_ms": timeout_ms,
                }
            ),
        )
        return self._parse(response, _parse_wait_for_change_response)

    def wait_for_idle(
        self,
        *,
        serial: str | None = None,
        display: str | None = None,
        room: str | None = None,
        quiet_ms: int = 800,
        timeout_ms: int = 15000,
    ) -> WaitForIdleResponse:
        response = self._request(
            "POST",
            "/api/v1/wait-for-idle",
            body=_compact(
                {
                    "serial": serial,
                    "display": display,
                    "room": room,
                    "quiet_ms": quiet_ms,
                    "timeout_ms": timeout_ms,
                }
            ),
        )
        return self._parse(response, _parse_wait_for_idle_response)

    def ask_user(
        self,
        *,
        question: str | None = None,
        choices: list[str] | None = None,
        allow_text: bool | None = None,
        secret: bool | None = None,
        serial: str | None = None,
        timeout_s: int | None = None,
        question_id: str | None = None,
    ) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/ask-user",
            body=_compact(
                {
                    "question": question,
                    "choices": choices,
                    "allow_text": allow_text,
                    "secret": secret,
                    "serial": serial,
                    "timeout_s": timeout_s,
                    "question_id": question_id,
                }
            ),
        )
        return self._parse(response, _parse_object)

    def install_apk(self, path: str, *, serial: str | None = None) -> ActionResult:
        return self._action("/api/v1/install-apk", _compact({"serial": serial, "path": path}))

    def clear_app_data(self, package: str, *, serial: str | None = None) -> ActionResult:
        return self._action("/api/v1/clear-app-data", _compact({"serial": serial, "package": package}))

    def logcat(
        self,
        *,
        serial: str | None = None,
        display: str | None = None,
        room: str | None = None,
        lines: int | None = None,
        tag: str | None = None,
        package: str | None = None,
    ) -> LogcatResponse:
        response = self._request(
            "GET",
            "/api/v1/logcat",
            query={
                "serial": serial,
                "display": display,
                "room": room,
                "lines": lines,
                "tag": tag,
                "package": package,
            },
        )
        return self._parse(response, _parse_logcat_response)

    def get_clipboard(self, serial: str | None = None) -> ClipboardResponse:
        response = self._request("GET", "/api/v1/clipboard", query={"serial": serial})
        return self._parse(response, _parse_clipboard_response)

    def set_clipboard(self, text: str, *, serial: str | None = None) -> ActionResult:
        return self._action("/api/v1/clipboard", _compact({"serial": serial, "text": text}))

    def list_notifications(
        self,
        *,
        serial: str | None = None,
        package: str | None = None,
        limit: int | None = None,
    ) -> ListNotificationsResponse:
        response = self._request(
            "GET",
            "/api/v1/notifications",
            query={"serial": serial, "package": package, "limit": limit},
        )
        return self._parse(response, _parse_list_notifications_response)

    def wait_for_notification(
        self,
        *,
        serial: str | None = None,
        package: str | None = None,
        contains: str | None = None,
        timeout_ms: int | None = None,
    ) -> WaitForNotificationResponse:
        response = self._request(
            "POST",
            "/api/v1/wait-for-notification",
            body=_compact(
                {
                    "serial": serial,
                    "package": package,
                    "contains": contains,
                    "timeout_ms": timeout_ms,
                }
            ),
        )
        return self._parse(response, _parse_wait_for_notification_response)

    def list_files(self, *, serial: str | None = None, path: str | None = None) -> ListFilesResponse:
        response = self._request("GET", "/api/v1/files", query={"serial": serial, "path": path})
        return self._parse(response, _parse_list_files_response)

    def read_file(self, path: str, *, serial: str | None = None) -> ReadFileResponse:
        response = self._request("GET", "/api/v1/read-file", query={"serial": serial, "path": path})
        return self._parse(response, _parse_read_file_response)

    def copy_file_to_pc(self, path: str, *, serial: str | None = None) -> CopyFileResponse:
        response = self._request(
            "POST",
            "/api/v1/copy-file-to-pc",
            body=_compact({"serial": serial, "path": path}),
        )
        return self._parse(response, _parse_copy_file_response)

    def copy_file_to_phone(
        self,
        *,
        file: str | None = None,
        text: str | None = None,
        name: str | None = None,
        path: str | None = None,
        overwrite: bool | None = None,
        serial: str | None = None,
    ) -> CopyFileResponse:
        response = self._request(
            "POST",
            "/api/v1/copy-file-to-phone",
            body=_compact(
                {
                    "serial": serial,
                    "file": file,
                    "text": text,
                    "name": name,
                    "path": path,
                    "overwrite": overwrite,
                }
            ),
        )
        return self._parse(response, _parse_copy_file_response)

    def phone_act(
        self,
        actions: Sequence[Mapping[str, object]],
        *,
        serial: str | None = None,
        device: str | None = None,
        display: str | None = None,
        room: str | None = None,
    ) -> dict[str, object]:
        """Does 1 to 20 phone steps in one call, through the same checks as macro steps."""
        response = self._request(
            "POST",
            "/api/v1/phone-act",
            body=_compact(
                {
                    "serial": serial,
                    "device": device,
                    "display": display,
                    "room": room,
                    "actions": [dict(action) for action in actions],
                }
            ),
        )
        return self._parse(response, _parse_object)

    def long_press(
        self,
        x: int,
        y: int,
        *,
        serial: str | None = None,
        duration_ms: int = 600,
    ) -> ActionResult:
        return self._action(
            "/api/v1/long-press",
            _compact({"serial": serial, "x": x, "y": y, "duration_ms": duration_ms}),
        )

    def swipe(
        self,
        x1: int,
        y1: int,
        x2: int,
        y2: int,
        *,
        serial: str | None = None,
        duration_ms: int = 300,
        then_ui_tree: bool = False,
    ) -> ActionResult:
        return self._action(
            "/api/v1/swipe",
            _compact(
                {
                    "serial": serial,
                    "x1": x1,
                    "y1": y1,
                    "x2": x2,
                    "y2": y2,
                    "duration_ms": duration_ms,
                    "then_ui_tree": then_ui_tree,
                }
            ),
        )

    def scroll(
        self,
        direction: ScrollDirection,
        amount: ScrollAmount,
        *,
        serial: str | None = None,
        x: int | None = None,
        y: int | None = None,
        then_ui_tree: bool = False,
    ) -> ActionResult:
        return self._action(
            "/api/v1/scroll",
            _compact(
                {
                    "serial": serial,
                    "direction": direction,
                    "amount": amount,
                    "x": x,
                    "y": y,
                    "then_ui_tree": then_ui_tree,
                }
            ),
        )

    def type_text(
        self,
        text: str,
        *,
        serial: str | None = None,
        then_ui_tree: bool = False,
    ) -> ActionResult:
        return self._action(
            "/api/v1/type-text",
            _compact({"serial": serial, "text": text, "then_ui_tree": then_ui_tree}),
        )

    def clear_text(self, *, serial: str | None = None) -> ActionResult:
        return self._action("/api/v1/clear-text", _compact({"serial": serial}))

    def key(
        self,
        key: KeyName,
        *,
        serial: str | None = None,
        then_ui_tree: bool = False,
    ) -> ActionResult:
        return self._action(
            "/api/v1/key",
            _compact({"serial": serial, "key": key, "then_ui_tree": then_ui_tree}),
        )

    def launch_app(
        self,
        package: str,
        *,
        serial: str | None = None,
        then_ui_tree: bool = False,
    ) -> ActionResult:
        return self._action(
            "/api/v1/launch-app",
            _compact({"serial": serial, "package": package, "then_ui_tree": then_ui_tree}),
        )

    def open_uri(self, uri: str, *, serial: str | None = None) -> ActionResult:
        return self._action("/api/v1/open-uri", _compact({"serial": serial, "uri": uri}))

    def open_settings(self, page: SettingsPage, *, serial: str | None = None) -> ActionResult:
        return self._action("/api/v1/open-settings", _compact({"serial": serial, "page": page}))

    def device_health(self, *, serial: str | None = None) -> dict[str, object]:
        response = self._request("GET", "/api/v1/health", query={"serial": serial})
        return self._parse(response, _parse_object)

    def set_nickname(self, nickname: str) -> dict[str, object]:
        response = self._request("POST", "/api/v1/nickname", body={"nickname": nickname})
        return self._parse(response, _parse_object)

    def set_cursor(
        self, *, color: str | None = None, hat: str | None = None, face: str | None = None
    ) -> dict[str, object]:
        """Styles this connection's cursor. Leave out what should stay."""
        response = self._request("POST", "/api/v1/cursor", body=_compact({"color": color, "hat": hat, "face": face}))
        return self._parse(response, _parse_object)

    def open_room(
        self,
        package: str | None = None,
        *,
        serial: str | None = None,
        app: str | None = None,
        width: int | None = None,
        height: int | None = None,
        dpi: int | None = None,
    ) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/open-room",
            body=_compact(
                {
                    "serial": serial,
                    "package": package,
                    "app": app,
                    "width": width,
                    "height": height,
                    "dpi": dpi,
                }
            ),
        )
        return self._parse(response, _parse_object)

    def list_rooms(self) -> dict[str, object]:
        response = self._request("GET", "/api/v1/rooms")
        return self._parse(response, _parse_object)

    def close_room(self, *, room: str | None = None, display: str | None = None) -> dict[str, object]:
        response = self._request("POST", "/api/v1/close-room", body=_compact({"room": room, "display": display}))
        return self._parse(response, _parse_object)

    def camera_status(self, *, serial: str | None = None) -> dict[str, object]:
        response = self._request("GET", "/api/v1/camera-status", query={"serial": serial})
        return self._parse(response, _parse_object)

    def camera_lenses(self, *, serial: str | None = None) -> dict[str, object]:
        """Lists the phone camera's lenses with their ranges."""
        response = self._request("GET", "/api/v1/camera/lenses", query={"serial": serial})
        return self._parse(response, _parse_object)

    def set_camera(self, *, serial: str | None = None, device: str | None = None, **settings: object) -> dict[str, object]:
        """Changes manual camera settings on the running camera."""
        response = self._request(
            "POST",
            "/api/v1/camera/change",
            body=_compact({"serial": serial, "device": device, **settings}),
        )
        return self._parse(response, _parse_object)

    def take_photo(
        self,
        *,
        serial: str | None = None,
        device: str | None = None,
        format: str | None = None,
        count: int | None = None,
        bracket: Sequence[float] | None = None,
        flash: bool | None = None,
        quality: int | None = None,
        size: int | None = None,
    ) -> dict[str, object]:
        """Takes full size photos and returns their paths, values and a preview."""
        response = self._request(
            "POST",
            "/api/v1/camera/photo",
            body=_compact(
                {
                    "serial": serial,
                    "device": device,
                    "format": format,
                    "count": count,
                    "bracket": list(bracket) if bracket is not None else None,
                    "flash": flash,
                    "quality": quality,
                    "size": size,
                }
            ),
        )
        return self._parse(response, _parse_object)

    def record_camera(
        self,
        *,
        serial: str | None = None,
        device: str | None = None,
        action: str,
    ) -> dict[str, object]:
        """Starts or stops recording the running camera."""
        response = self._request(
            "POST",
            "/api/v1/camera/record",
            body=_compact({"serial": serial, "device": device, "action": action}),
        )
        return self._parse(response, _parse_object)

    def start_camera(
        self,
        *,
        serial: str | None = None,
        camera: str | None = None,
        audio_only: bool | None = None,
        audio_source: str | None = None,
        width: int | None = None,
        height: int | None = None,
        fps: int | None = None,
        sample_rate: int | None = None,
        channels: int | None = None,
        buffer_ms: int | None = None,
    ) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/start-camera",
            body=_compact(
                {
                    "serial": serial,
                    "camera": camera,
                    "audio_only": audio_only,
                    "audio_source": audio_source,
                    "width": width,
                    "height": height,
                    "fps": fps,
                    "sample_rate": sample_rate,
                    "channels": channels,
                    "buffer_ms": buffer_ms,
                }
            ),
        )
        return self._parse(response, _parse_object)

    def camera_picture(self, *, serial: str | None = None, camera: str | None = None) -> Screenshot:
        """One JPEG from a camera that is running."""
        response = self._request(
            "GET", "/api/v1/camera-picture", query={"serial": serial, "camera": camera}, accept="image/jpeg"
        )
        return Screenshot(
            data=response.body,
            width=self._int_header(response, "x-screen-width"),
            height=self._int_header(response, "x-screen-height"),
        )

    def listen(
        self, *, serial: str | None = None, source: str | None = None, seconds: float | None = None
    ) -> bytes:
        """A WAV file with a few seconds of the phone's microphone or sound."""
        response = self._request(
            "POST",
            "/api/v1/listen",
            body=_compact({"serial": serial, "source": source, "seconds": seconds}),
            accept="audio/wav",
        )
        return response.body

    def transcribe(
        self,
        *,
        serial: str | None = None,
        source: str | None = None,
        seconds: float | None = None,
        language: str | None = None,
    ) -> dict[str, object]:
        """The words in a few seconds of the phone's microphone or sound, written down on this PC."""
        body = _compact({"serial": serial, "source": source, "seconds": seconds, "language": language})
        response = self._request("POST", "/api/v1/transcribe", body=body)
        return self._parse(response, _parse_object)

    def read_text(
        self, *, area: Sequence[float] | None = None, serial: str | None = None, display: str | None = None
    ) -> dict[str, object]:
        """All text in the picture of the screen, or in a box: left, top, width, height as fractions."""
        body = _compact({"area": None if area is None else list(area), "serial": serial, "display": display})
        response = self._request("POST", "/api/v1/read-text", body=body)
        return self._parse(response, _parse_object)

    def list_game_profiles(self) -> dict[str, object]:
        response = self._request("GET", "/api/v1/game-profiles")
        return self._parse(response, _parse_object)

    def go_to(
        self, destination: str, *, package: str | None = None, serial: str | None = None
    ) -> dict[str, object]:
        """Walks to a screen an agent has been to before. package opens that app first."""
        body = _compact({"destination": destination, "package": package, "serial": serial})
        response = self._request("POST", "/api/v1/go-to", body=body)
        return self._parse(response, _parse_object)

    def achieve(
        self,
        goal: str,
        done_when: Mapping[str, object],
        *,
        package: str | None = None,
        values: Mapping[str, str] | None = None,
        serial: str | None = None,
    ) -> dict[str, object]:
        """Reaches a goal by replaying a remembered way, or starts learning one by doing the steps."""
        body = _compact(
            {
                "goal": goal,
                "package": package,
                "done_when": dict(done_when),
                "values": None if values is None else dict(values),
                "serial": serial,
            }
        )
        response = self._request("POST", "/api/v1/achieve", body=body)
        return self._parse(response, _parse_object)

    def list_adapters(self, *, package: str | None = None, guide: bool = False) -> dict[str, object]:
        """The apps Ghosthands can read by itself. guide also explains how to write an adapter."""
        query = _compact({"package": package, "guide": "true" if guide else None})
        response = self._request("GET", "/api/v1/adapters", query=query)
        return self._parse(response, _parse_object)

    def save_adapter(self, adapter: Mapping[str, object]) -> dict[str, object]:
        response = self._request("POST", "/api/v1/save-adapter", body={"adapter": dict(adapter)})
        return self._parse(response, _parse_object)

    def save_helper(
        self,
        *,
        name: str,
        about: str,
        code: str,
        package: str | None = None,
        scope: str | None = None,
        pictures: Sequence[Mapping[str, object]] | None = None,
        serial: str | None = None,
    ) -> dict[str, object]:
        """Save a helper for one scope: an app, website or desktop program. Give package or scope. It only runs after the user allowed exactly this code (or YOLO allows helpers for that agent)."""
        body = _compact(
            {
                "package": package,
                "scope": scope,
                "name": name,
                "about": about,
                "code": code,
                "pictures": None if pictures is None else [dict(picture) for picture in pictures],
                "serial": serial,
            }
        )
        response = self._request("POST", "/api/v1/save-helper", body=body)
        return self._parse(response, _parse_object)

    def read_knowledge(
        self,
        *,
        package: str | None = None,
        scope: str | None = None,
        browser: str | None = None,
        app: str | None = None,
        search: str | None = None,
        serial: str | None = None,
    ) -> dict[str, object]:
        """What is known about the app, website or program in front, a package, a scope or a browser or app id, or everything that fits a search."""
        query = _compact(
            {"package": package, "scope": scope, "browser": browser, "app": app, "search": search, "serial": serial}
        )
        response = self._request("GET", "/api/v1/knowledge", query=query)
        return self._parse(response, _parse_object)

    def save_knowledge(
        self,
        type: str,
        text: str,
        *,
        about: str = "app",
        name: str | None = None,
        package: str | None = None,
        scope: str | None = None,
        browser: str | None = None,
        app: str | None = None,
        source: str | None = None,
        replaces: str | None = None,
        serial: str | None = None,
    ) -> dict[str, object]:
        """Saves one note, lesson or piece of research. Research needs its source."""
        body = _compact(
            {
                "type": type,
                "text": text,
                "about": about,
                "name": name,
                "package": package,
                "scope": scope,
                "browser": browser,
                "app": app,
                "source": source,
                "replaces": replaces,
                "serial": serial,
            }
        )
        response = self._request("POST", "/api/v1/save-knowledge", body=body)
        return self._parse(response, _parse_object)

    def teach_adapter(
        self,
        package: str,
        set: str,
        area: Sequence[float],
        *,
        text: str | None = None,
        label: str | None = None,
        ink: str | None = None,
        replace: bool | None = None,
        serial: str | None = None,
        display: str | None = None,
    ) -> dict[str, object]:
        """Learns the text or the picture in a box: left, top, width, height as fractions."""
        response = self._request(
            "POST",
            "/api/v1/teach-adapter",
            body=_compact(
                {
                    "package": package,
                    "set": set,
                    "area": list(area),
                    "text": text,
                    "label": label,
                    "ink": ink,
                    "replace": replace,
                    "serial": serial,
                    "display": display,
                }
            ),
        )
        return self._parse(response, _parse_object)

    def read_state(
        self, *, serial: str | None = None, display: str | None = None, seconds: float | None = None
    ) -> dict[str, object]:
        """What the app in front shows right now, read by its adapter."""
        query = _compact({"serial": serial, "display": display, "seconds": seconds})
        response = self._request("GET", "/api/v1/state", query=query)
        return self._parse(response, _parse_object)

    def wait_state(
        self,
        condition: str,
        *,
        timeout_ms: int | None = None,
        serial: str | None = None,
        display: str | None = None,
    ) -> dict[str, object]:
        """Waits until a condition such as "elixir >= 7" is true."""
        body = _compact({"condition": condition, "timeout_ms": timeout_ms, "serial": serial, "display": display})
        response = self._request("POST", "/api/v1/wait-state", body=body)
        return self._parse(response, _parse_object)

    def do_actions(
        self,
        moves: Sequence[Mapping[str, object]],
        *,
        timeout_ms: int | None = None,
        serial: str | None = None,
        display: str | None = None,
    ) -> dict[str, object]:
        """Does an adapter's named actions, each as soon as its condition is true."""
        body = _compact(
            {
                "moves": [dict(move) for move in moves],
                "timeout_ms": timeout_ms,
                "serial": serial,
                "display": display,
            }
        )
        response = self._request("POST", "/api/v1/do-actions", body=body)
        return self._parse(response, _parse_object)

    def set_rules(
        self,
        on: bool,
        *,
        rules: Sequence[Mapping[str, object]] | None = None,
        seconds: int | None = None,
        serial: str | None = None,
        display: str | None = None,
    ) -> dict[str, object]:
        body = _compact(
            {
                "on": on,
                "rules": None if rules is None else [dict(rule) for rule in rules],
                "seconds": seconds,
                "serial": serial,
                "display": display,
            }
        )
        response = self._request("POST", "/api/v1/set-rules", body=body)
        return self._parse(response, _parse_object)

    def rules_replay(
        self,
        *,
        package: str | None = None,
        rules: Sequence[Mapping[str, object]] | None = None,
        moment: int | None = None,
        serial: str | None = None,
        display: str | None = None,
    ) -> dict[str, object]:
        body = _compact(
            {
                "package": package,
                "rules": None if rules is None else [dict(rule) for rule in rules],
                "moment": moment,
                "serial": serial,
                "display": display,
            }
        )
        response = self._request("POST", "/api/v1/rules-replay", body=body)
        return self._parse(response, _parse_object)

    def play_game(
        self,
        moves: Sequence[Mapping[str, object]],
        *,
        serial: str | None = None,
        display: str | None = None,
        package: str | None = None,
    ) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/play-game",
            body=_compact(
                {
                    "moves": [dict(move) for move in moves],
                    "serial": serial,
                    "display": display,
                    "package": package,
                }
            ),
        )
        return self._parse(response, _parse_object)

    def stop_camera(self, *, serial: str | None = None) -> dict[str, object]:
        response = self._request("POST", "/api/v1/stop-camera", body=_compact({"serial": serial}))
        return self._parse(response, _parse_object)

    def audio_setup_plan(self) -> dict[str, object]:
        response = self._request("GET", "/api/v1/audio/setup-plan")
        return self._parse(response, _parse_object)

    def audio_status(self, *, serial: str | None = None) -> dict[str, object]:
        response = self._request("GET", "/api/v1/audio/status", query={"serial": serial})
        return self._parse(response, _parse_object)

    def audio_route(self, *, serial: str | None = None) -> dict[str, object]:
        response = self._request("GET", "/api/v1/audio/route", query={"serial": serial})
        return self._parse(response, _parse_object)

    def start_phone_mic(self, *, serial: str | None = None) -> dict[str, object]:
        response = self._request("POST", "/api/v1/audio/phone-mic/start", body=_compact({"serial": serial}))
        return self._parse(response, _parse_object)

    def stop_phone_mic(self, *, serial: str | None = None) -> dict[str, object]:
        response = self._request("POST", "/api/v1/audio/phone-mic/stop", body=_compact({"serial": serial}))
        return self._parse(response, _parse_object)

    def start_phone_speaker(self, *, serial: str | None = None) -> dict[str, object]:
        response = self._request("POST", "/api/v1/audio/phone-speaker/start", body=_compact({"serial": serial}))
        return self._parse(response, _parse_object)

    def stop_phone_speaker(self, *, serial: str | None = None) -> dict[str, object]:
        response = self._request("POST", "/api/v1/audio/phone-speaker/stop", body=_compact({"serial": serial}))
        return self._parse(response, _parse_object)

    def list_macros(self) -> dict[str, object]:
        response = self._request("GET", "/api/v1/macros")
        return self._parse(response, _parse_object)

    def run_macro(
        self,
        name: str,
        *,
        serial: str | None = None,
        device: str | None = None,
        display: str | None = None,
        room: str | None = None,
        devices: Sequence[Mapping[str, object]] | None = None,
        params: Mapping[str, str] | None = None,
    ) -> dict[str, object]:
        """Runs a saved macro. devices gives one {slot, device} choice for every slot; a browser can be new or saved:<name>."""
        response = self._request(
            "POST",
            "/api/v1/run-macro",
            body=_compact(
                {
                    "name": name,
                    "serial": serial,
                    "device": device,
                    "display": display,
                    "room": room,
                    "devices": None if devices is None else [dict(choice) for choice in devices],
                    "params": dict(params) if params is not None else None,
                }
            ),
        )
        return self._parse(response, _parse_object)

    def save_macro(
        self,
        name: str,
        steps: Sequence[object] | None = None,
        *,
        about: str | None = None,
        devices: Sequence[Mapping[str, object]] | None = None,
        last: Mapping[str, object] | None = None,
    ) -> dict[str, object]:
        """Saves a macro from steps, or from last: {device} for what was just done there."""
        response = self._request(
            "POST",
            "/api/v1/save-macro",
            body=_compact(
                {
                    "name": name,
                    "about": about,
                    "devices": None if devices is None else [dict(device) for device in devices],
                    "steps": None if steps is None else list(steps),
                    "last": None if last is None else dict(last),
                }
            ),
        )
        return self._parse(response, _parse_object)

    def update_macro(
        self,
        id: str,
        *,
        name: str | None = None,
        about: str | None = None,
        devices: Sequence[Mapping[str, object]] | None = None,
        steps: Sequence[object] | None = None,
    ) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/update-macro",
            body=_compact(
                {
                    "id": id,
                    "name": name,
                    "about": about,
                    "devices": None if devices is None else [dict(device) for device in devices],
                    "steps": None if steps is None else list(steps),
                }
            ),
        )
        return self._parse(response, _parse_object)

    def delete_macro(self, id: str) -> dict[str, object]:
        response = self._request("POST", "/api/v1/delete-macro", body={"id": id})
        return self._parse(response, _parse_object)

    def export_macro(self, *, name: str | None = None, id: str | None = None) -> dict[str, object]:
        response = self._request("GET", "/api/v1/export-macro", query={"name": name, "id": id})
        return self._parse(response, _parse_object)

    def import_macro(self, macro: Mapping[str, object]) -> dict[str, object]:
        response = self._request("POST", "/api/v1/import-macro", body=dict(macro))
        return self._parse(response, _parse_object)

    def start_screen(
        self,
        serial: str,
        *,
        display: str | None = None,
        keep_screen_off: bool | None = None,
    ) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/start-screen",
            body=_compact({"serial": serial, "display": display, "keep_screen_off": keep_screen_off}),
        )
        return self._parse(response, _parse_object)

    def list_displays(self, *, serial: str | None = None) -> dict[str, object]:
        response = self._request("GET", "/api/v1/displays", query={"serial": serial})
        return self._parse(response, _parse_object)

    def start_virtual_display(
        self,
        *,
        serial: str | None = None,
        device: str | None = None,
        width: int | None = None,
        height: int | None = None,
        dpi: int | None = None,
        package: str | None = None,
        app: str | None = None,
        keep_screen_off: bool | None = None,
    ) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/virtual-displays",
            body=_compact(
                {
                    "serial": serial,
                    "device": device,
                    "width": width,
                    "height": height,
                    "dpi": dpi,
                    "package": package,
                    "app": app,
                    "keep_screen_off": keep_screen_off,
                }
            ),
        )
        return self._parse(response, _parse_object)

    def unlock(self, *, serial: str | None = None, device: str | None = None) -> dict[str, object]:
        response = self._request("POST", "/api/v1/unlock", body=_compact({"serial": serial, "device": device}))
        return self._parse(response, _parse_object)

    def stop_screen(self, serial: str, *, display: str | None = None) -> dict[str, object]:
        response = self._request("POST", "/api/v1/stop-screen", body=_compact({"serial": serial, "display": display}))
        return self._parse(response, _parse_object)

    def set_screen_quality(self, serial: str, quality: str, *, display: str | None = None) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/screen-quality",
            body=_compact({"serial": serial, "display": display, "quality": quality}),
        )
        return self._parse(response, _parse_object)

    def set_orientation(
        self,
        orientation: DeviceOrientation,
        *,
        serial: str | None = None,
        device: str | None = None,
    ) -> dict[str, object]:
        body = _compact({"serial": serial, "device": device, "orientation": orientation})
        response = self._request("POST", "/api/v1/orientation", body=body)
        return self._parse(response, _parse_object)

    def broadcast_input(self, targets: list[Mapping[str, object]], input: Mapping[str, object]) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/broadcast-input",
            body={"targets": [dict(target) for target in targets], "input": dict(input)},
        )
        return self._parse(response, _parse_object)

    def list_named_tokens(self) -> dict[str, object]:
        response = self._request("GET", "/api/v1/named-tokens")
        return self._parse(response, _parse_object)

    def create_named_token(self, name: str) -> dict[str, object]:
        response = self._request("POST", "/api/v1/named-tokens", body={"name": name})
        return self._parse(response, _parse_object)

    def revoke_named_token(self, id: str) -> dict[str, object]:
        response = self._request("POST", "/api/v1/named-tokens/revoke", body={"id": id})
        return self._parse(response, _parse_object)

    def regenerate_token(self) -> dict[str, object]:
        response = self._request("POST", "/api/v1/token/regenerate", body={})
        return self._parse(response, _parse_object)

    def get_token(self) -> dict[str, object]:
        response = self._request("GET", "/api/v1/token")
        return self._parse(response, _parse_object)

    def revoke_permission(self, id: str) -> dict[str, object]:
        response = self._request("POST", "/api/v1/permissions/revoke", body={"id": id})
        return self._parse(response, _parse_object)

    def wifi_pair(self, host: str, pairing_port: int, code: str, connect_port: int) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/rescue/wifi-pair",
            body={"host": host, "pairingPort": pairing_port, "code": code, "connectPort": connect_port},
        )
        return self._parse(response, _parse_object)

    def wifi_connect(self, host: str, port: int) -> dict[str, object]:
        response = self._request("POST", "/api/v1/rescue/wifi-connect", body={"host": host, "port": port})
        return self._parse(response, _parse_object)

    def fastboot_identify(self, *, serial: str | None = None) -> dict[str, object]:
        response = self._request("POST", "/api/v1/rescue/fastboot-identify", body=_compact({"serial": serial}))
        return self._parse(response, _parse_object)

    def fastboot_reboot(self, serial: str) -> dict[str, object]:
        response = self._request("POST", "/api/v1/rescue/fastboot-reboot", body={"serial": serial})
        return self._parse(response, _parse_object)

    def emulator_info(self, *, product: str | None = None) -> dict[str, object]:
        response = self._request("GET", "/api/v1/rescue/emulator-info", query={"product": product})
        return self._parse(response, _parse_object)

    def emulator_create(self, *, product: str | None = None) -> dict[str, object]:
        response = self._request("POST", "/api/v1/rescue/emulator-create", body=_compact({"product": product}))
        return self._parse(response, _parse_object)

    def rescue_list_folders(self, serial: str) -> dict[str, object]:
        response = self._request("GET", "/api/v1/rescue/folders", query={"serial": serial})
        return self._parse(response, _parse_object)

    def rescue_choose_folder(self) -> dict[str, object]:
        response = self._request("POST", "/api/v1/rescue/choose-folder", body={})
        return self._parse(response, _parse_object)

    def rescue_pull_folder(self, serial: str, folder: str) -> dict[str, object]:
        response = self._request("POST", "/api/v1/rescue/pull-folder", body={"serial": serial, "folder": folder})
        return self._parse(response, _parse_object)

    def speech_info(self) -> dict[str, object]:
        response = self._request("GET", "/api/v1/rescue/speech-info")
        return self._parse(response, _parse_object)

    def speak(self, text: str) -> dict[str, object]:
        response = self._request("POST", "/api/v1/rescue/speak", body={"text": text})
        return self._parse(response, _parse_object)

    def rehearsal_record(self, name: str, steps: list[object]) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/rescue/rehearsal/record",
            body={"name": name, "steps": steps},
        )
        return self._parse(response, _parse_object)

    def rehearsal_run(
        self,
        name: str,
        *,
        serial: str | None = None,
        display: str | None = None,
        room: str | None = None,
        params: Mapping[str, str] | None = None,
    ) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/rescue/rehearsal/run",
            body=_compact(
                {
                    "name": name,
                    "serial": serial,
                    "display": display,
                    "room": room,
                    "params": dict(params) if params is not None else None,
                }
            ),
        )
        return self._parse(response, _parse_object)

    def rehearsal_export(self, *, name: str | None = None, id: str | None = None) -> dict[str, object]:
        response = self._request("GET", "/api/v1/rescue/rehearsal/export", query={"name": name, "id": id})
        return self._parse(response, _parse_object)

    def rescue_progress(self) -> dict[str, object]:
        response = self._request("GET", "/api/v1/rescue/progress")
        return self._parse(response, _parse_object)

    def connect_adb_info(self) -> dict[str, object]:
        response = self._request("GET", "/api/v1/connect/adb-info")
        return self._parse(response, _parse_object)

    def connect_usb_devices(self) -> dict[str, object]:
        response = self._request("GET", "/api/v1/connect/usb-devices")
        return self._parse(response, _parse_object)

    def connect_mdns_services(self) -> dict[str, object]:
        response = self._request("GET", "/api/v1/connect/mdns-services")
        return self._parse(response, _parse_object)

    def connect_qr_pair(self, name: str, password: str) -> dict[str, object]:
        response = self._request("POST", "/api/v1/connect/qr-pair", body={"name": name, "password": password})
        return self._parse(response, _parse_object)

    def connect_switch_wifi(self, serial: str) -> dict[str, object]:
        response = self._request("POST", "/api/v1/connect/switch-wifi", body={"serial": serial})
        return self._parse(response, _parse_object)

    def connect_manual(self, address: str) -> dict[str, object]:
        response = self._request("POST", "/api/v1/connect/manual", body={"address": address})
        return self._parse(response, _parse_object)

    def list_wifi_devices(self) -> list[dict[str, object]]:
        response = self._request("GET", "/api/v1/wifi-devices")
        return self._parse(response, _parse_object_list)

    def set_wifi_device_enabled(self, address: str, enabled: bool) -> list[dict[str, object]]:
        response = self._request(
            "POST",
            "/api/v1/wifi-devices/enabled",
            body={"address": address, "enabled": enabled},
        )
        return self._parse(response, _parse_object_list)

    def forget_wifi_device(self, address: str) -> list[dict[str, object]]:
        response = self._request("POST", "/api/v1/wifi-devices/forget", body={"address": address})
        return self._parse(response, _parse_object_list)

    def switch_probe(self, ip: str) -> dict[str, object]:
        response = self._request("GET", "/api/v1/switch/probe", query={"ip": ip})
        return self._parse(response, _parse_object)

    def switch_screenshot(self, ip: str) -> TransportResponse:
        return self._request("GET", "/api/v1/switch/screenshot", query={"ip": ip}, accept="image/jpeg")

    def switch_input(self, ip: str, kind: str, **fields: object) -> dict[str, object]:
        response = self._request("POST", "/api/v1/switch/input", body=_compact({"ip": ip, "kind": kind, **fields}))
        return self._parse(response, _parse_object)

    def switch_release_check(self, ip: str | None = None) -> dict[str, object]:
        response = self._request("GET", "/api/v1/switch/releases", query={"ip": ip})
        return self._parse(response, _parse_object)

    def switch_choose_folder(self) -> dict[str, object]:
        response = self._request("POST", "/api/v1/switch/choose-folder", body={})
        return self._parse(response, _parse_object)

    def switch_sd_install(self, project: str) -> dict[str, object]:
        response = self._request("POST", "/api/v1/switch/sd-install", body={"project": project})
        return self._parse(response, _parse_object)

    def switch_list_files(self, ip: str, path: str) -> dict[str, object]:
        response = self._request("GET", "/api/v1/switch/files", query={"ip": ip, "path": path})
        return self._parse(response, _parse_object)

    def switch_copy_from_switch(self, ip: str, remote_path: str, local_path: str) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/switch/copy-from",
            body={"ip": ip, "remote_path": remote_path, "local_path": local_path},
        )
        return self._parse(response, _parse_object)

    def switch_copy_to_switch(self, ip: str, local_path: str, remote_path: str) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/switch/copy-to",
            body={"ip": ip, "local_path": local_path, "remote_path": remote_path},
        )
        return self._parse(response, _parse_object)

    def switch_backup_saves(
        self,
        ip: str,
        *,
        remote_folder: str | None = None,
        local_folder: str | None = None,
    ) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/switch/backup-saves",
            body=_compact({"ip": ip, "remote_folder": remote_folder, "local_folder": local_folder}),
        )
        return self._parse(response, _parse_object)

    def switch_restore_saves(
        self,
        ip: str,
        *,
        local_folder: str | None = None,
        remote_folder: str | None = None,
    ) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/switch/restore-saves",
            body=_compact({"ip": ip, "local_folder": local_folder, "remote_folder": remote_folder}),
        )
        return self._parse(response, _parse_object)

    def switch_install_homebrew(self, ip: str, local_path: str) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/switch/install-homebrew",
            body={"ip": ip, "local_path": local_path},
        )
        return self._parse(response, _parse_object)

    def switch_pull_album(self, ip: str, *, local_folder: str | None = None) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/switch/pull-album",
            body=_compact({"ip": ip, "local_folder": local_folder}),
        )
        return self._parse(response, _parse_object)

    def switch_choose_install_files(self) -> dict[str, object]:
        response = self._request("POST", "/api/v1/switch/choose-install-files", body={})
        return self._parse(response, _parse_object)

    def switch_network_install(self, ip: str, *, local_paths: list[str] | None = None) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/switch/network-install",
            body=_compact({"ip": ip, "local_paths": local_paths}),
        )
        return self._parse(response, _parse_object)

    def switch_hbmenu_fix(self, *, ip: str | None = None) -> dict[str, object]:
        response = self._request("POST", "/api/v1/switch/hbmenu-fix", body=_compact({"ip": ip}))
        return self._parse(response, _parse_object)

    def switch_open_hbmenu(self, ip: str) -> dict[str, object]:
        response = self._request("POST", "/api/v1/switch/open-hbmenu", body={"ip": ip})
        return self._parse(response, _parse_object)

    def doctor_list(
        self,
        kind: str,
        *,
        serial: str | None = None,
        ip: str | None = None,
    ) -> dict[str, object]:
        response = self._request(
            "GET",
            "/api/v1/doctor",
            query={"kind": kind, "serial": serial, "ip": ip},
        )
        return self._parse(response, _parse_object)

    def doctor_check(
        self,
        kind: str,
        check_id: str,
        *,
        serial: str | None = None,
        ip: str | None = None,
    ) -> dict[str, object]:
        response = self._request(
            "GET",
            "/api/v1/doctor/check",
            query={"kind": kind, "check_id": check_id, "serial": serial, "ip": ip},
        )
        return self._parse(response, _parse_object)

    def doctor_fix(
        self,
        kind: str,
        fix_id: str,
        *,
        serial: str | None = None,
        ip: str | None = None,
    ) -> dict[str, object]:
        response = self._request(
            "POST",
            "/api/v1/doctor/fix",
            body=_compact({"kind": kind, "fix_id": fix_id, "serial": serial, "ip": ip}),
        )
        return self._parse(response, _parse_object)

    def _action(self, path: str, body: dict[str, object]) -> ActionResult:
        response = self._request("POST", path, body=body)
        return self._parse(response, _parse_action_result)

    def _request(
        self,
        method: str,
        path: str,
        *,
        query: Mapping[str, object | None] | None = None,
        body: object | None = None,
        accept: str = "application/json",
    ) -> TransportResponse:
        url = f"{self._base_url}{path}"
        if query is not None:
            pairs: list[tuple[str, str]] = []
            for key, value in query.items():
                if value is None:
                    continue
                if isinstance(value, bool):
                    pairs.append((key, "true" if value else "false"))
                else:
                    pairs.append((key, str(value)))
            if pairs:
                url = f"{url}?{urllib.parse.urlencode(pairs)}"
        headers: dict[str, str] = {
            "Authorization": f"Bearer {self._token}",
            "X-Ghosthands-Agent": self._agent,
            "Accept": accept,
        }
        payload: bytes | None = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            payload = json.dumps(body, ensure_ascii=False).encode("utf-8")
        request = TransportRequest(method=method, url=url, headers=headers, body=payload)
        try:
            response = self._transport(request)
        except GhosthandsError:
            raise
        except OSError as error:
            raise GhosthandsError(
                f"Ghosthands is not running at {self._base_url}. Start Ghosthands, then try again.",
                code="unreachable",
            ) from error
        normalized = TransportResponse(
            status=response.status,
            headers={key.lower(): value for key, value in response.headers.items()},
            body=response.body,
        )
        if not 200 <= normalized.status < 300:
            detail = _detail_from_body(normalized.body)
            raise _error_for_status(normalized.status, detail)
        return normalized

    def _parse(self, response: TransportResponse, parser: Callable[[object], T]) -> T:
        try:
            payload: object = json.loads(response.body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            raise GhosthandsError(
                "Ghosthands returned a response that is not JSON. Check that base_url points to the Ghosthands app.",
                code="invalid_response",
                status=response.status,
            ) from error
        try:
            return parser(payload)
        except (KeyError, TypeError, ValueError) as error:
            raise GhosthandsError(
                "Ghosthands returned an unexpected response.",
                code="invalid_response",
                status=response.status,
            ) from error

    def _int_header(self, response: TransportResponse, name: str) -> int:
        raw = response.headers.get(name)
        if raw is not None:
            try:
                return int(raw)
            except ValueError:
                pass
        raise GhosthandsError(
            f"Ghosthands returned a screenshot without a valid {name} header.",
            code="invalid_response",
            status=response.status,
        )
