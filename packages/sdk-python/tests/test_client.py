"""Typed Python client for the Ghosthands script API."""

from __future__ import annotations

import json
import os
import unittest
from pathlib import Path
from typing import Callable
from unittest import mock

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from ghosthands import (  # noqa: E402
    ActionResult,
    Device,
    DevicesResponse,
    Ghosthands,
    GhosthandsError,
    Macro,
    MacroDeviceChoice,
    MacroDeviceSlot,
    MacroFillStep,
    MacroGoalStep,
    MacroStep,
    SaveMacroResponse,
    TransportRequest,
    TransportResponse,
)

DEVICE = {"serial": "SERIAL1", "state": "device", "model": "Pixel_8"}


def json_response(payload: object, status: int = 200, headers: dict[str, str] | None = None) -> TransportResponse:
    merged = {"content-type": "application/json"}
    if headers:
        merged.update(headers)
    return TransportResponse(status=status, headers=merged, body=json.dumps(payload).encode("utf-8"))


class FakeTransport:
    def __init__(self, responder: Callable[[TransportRequest], TransportResponse]) -> None:
        self.responder = responder
        self.requests: list[TransportRequest] = []

    def __call__(self, request: TransportRequest) -> TransportResponse:
        self.requests.append(request)
        return self.responder(request)


class GhosthandsTestCase(unittest.TestCase):
    def test_lists_devices_with_token_and_agent_header(self) -> None:
        fake = FakeTransport(lambda _request: json_response({"devices": [DEVICE]}))
        client = Ghosthands(token="gh_test", agent="nightly-check", transport=fake)

        result = client.list_devices()

        self.assertIsInstance(result, DevicesResponse)
        self.assertEqual(result.devices, [Device(serial="SERIAL1", state="device", model="Pixel_8")])
        request = fake.requests[0]
        self.assertEqual(request.method, "GET")
        self.assertEqual(request.url, "http://127.0.0.1:47110/api/v1/devices")
        self.assertEqual(request.headers["Authorization"], "Bearer gh_test")
        self.assertEqual(request.headers["X-Ghosthands-Agent"], "nightly-check")
        self.assertEqual(request.headers["Accept"], "application/json")
        self.assertIsNone(request.body)

    def test_reads_token_from_environment_and_defaults_agent(self) -> None:
        fake = FakeTransport(lambda _request: json_response({"devices": []}))
        with mock.patch.dict(os.environ, {"GHOSTHANDS_TOKEN": "gh_env"}):
            client = Ghosthands(base_url="http://127.0.0.1:47111/", transport=fake)

        client.list_devices()

        request = fake.requests[0]
        self.assertEqual(request.url, "http://127.0.0.1:47111/api/v1/devices")
        self.assertEqual(request.headers["Authorization"], "Bearer gh_env")
        self.assertEqual(request.headers["X-Ghosthands-Agent"], "script")

    def test_missing_token_raises_helpful_error(self) -> None:
        with mock.patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(GhosthandsError) as caught:
                Ghosthands(transport=FakeTransport(lambda _request: json_response({})))
        self.assertEqual(caught.exception.code, "missing_token")
        self.assertIn("GHOSTHANDS_TOKEN", str(caught.exception))

    def test_returns_screenshot_bytes_and_headers(self) -> None:
        fake = FakeTransport(
            lambda _request: TransportResponse(
                status=200,
                headers={
                    "content-type": "image/jpeg",
                    "X-Screen-Width": "576",
                    "X-Screen-Height": "1280",
                    "X-Ghosthands-Warning": "The focused app blocks screenshots.",
                },
                body=b"\xff\xd8\xff\xd9",
            )
        )
        client = Ghosthands(token="gh_test", transport=fake)

        shot = client.screenshot("SERIAL1")

        self.assertEqual(shot.data, b"\xff\xd8\xff\xd9")
        self.assertEqual(shot.width, 576)
        self.assertEqual(shot.height, 1280)
        self.assertEqual(shot.warning, "The focused app blocks screenshots.")
        request = fake.requests[0]
        self.assertEqual(request.url, "http://127.0.0.1:47110/api/v1/screenshot?serial=SERIAL1")
        self.assertEqual(request.headers["Accept"], "image/jpeg")

    def test_calls_read_endpoints_with_queries(self) -> None:
        def respond(request: TransportRequest) -> TransportResponse:
            if request.url.startswith("http://127.0.0.1:47110/api/v1/ui-tree"):
                return json_response(
                    {
                        "device": DEVICE,
                        "width": 576,
                        "height": 1280,
                        "elements": [
                            {
                                "index": 1,
                                "text": "Sign in",
                                "desc": "",
                                "id": "com.example:id/login",
                                "class": "android.widget.Button",
                                "center": {"x": 288, "y": 640},
                                "flags": ["clickable"],
                            }
                        ],
                    }
                )
            if request.url.startswith("http://127.0.0.1:47110/api/v1/screen-state"):
                return json_response({"app": "com.example.app", "wakefulness": "Awake", "orientation": "portrait"})
            return json_response({"device": DEVICE, "packages": ["com.example.alpha"]})

        fake = FakeTransport(respond)
        client = Ghosthands(token="gh_test", transport=fake)

        tree = client.ui_tree("SERIAL1")
        state = client.screen_state("SERIAL1")
        packages = client.list_packages("SERIAL1", third_party_only=False)

        self.assertEqual(tree.elements[0].center.x, 288)
        self.assertEqual(tree.elements[0].class_name, "android.widget.Button")
        self.assertEqual(state.wakefulness, "Awake")
        self.assertEqual(packages.packages, ["com.example.alpha"])
        self.assertEqual(
            [request.url for request in fake.requests],
            [
                "http://127.0.0.1:47110/api/v1/ui-tree?serial=SERIAL1",
                "http://127.0.0.1:47110/api/v1/screen-state?serial=SERIAL1",
                "http://127.0.0.1:47110/api/v1/packages?serial=SERIAL1&third_party_only=false",
            ],
        )

    def test_posts_json_to_every_action_endpoint(self) -> None:
        def respond(request: TransportRequest) -> TransportResponse:
            if request.url.endswith("/tap"):
                return json_response({"device": DEVICE, "ui_tree": '1. Button "Sign in"'})
            return json_response({"device": DEVICE})

        fake = FakeTransport(respond)
        client = Ghosthands(token="gh_test", agent="cron-job", transport=fake)

        tapped = client.tap(288, 640, then_ui_tree=True)
        client.tap_element(1)
        client.long_press(288, 640, duration_ms=700)
        client.swipe(288, 600, 288, 200, duration_ms=64)
        client.scroll("down", "page", x=10, y=20)
        client.type_text("hello")
        client.clear_text()
        client.key("back")
        client.launch_app("com.example.app")
        client.open_uri("https://example.com")
        client.open_settings("WIFI_SETTINGS")

        self.assertIsInstance(tapped, ActionResult)
        self.assertEqual(tapped.ui_tree, '1. Button "Sign in"')
        self.assertEqual(
            [request.url for request in fake.requests],
            [
                "http://127.0.0.1:47110/api/v1/tap",
                "http://127.0.0.1:47110/api/v1/tap-element",
                "http://127.0.0.1:47110/api/v1/long-press",
                "http://127.0.0.1:47110/api/v1/swipe",
                "http://127.0.0.1:47110/api/v1/scroll",
                "http://127.0.0.1:47110/api/v1/type-text",
                "http://127.0.0.1:47110/api/v1/clear-text",
                "http://127.0.0.1:47110/api/v1/key",
                "http://127.0.0.1:47110/api/v1/launch-app",
                "http://127.0.0.1:47110/api/v1/open-uri",
                "http://127.0.0.1:47110/api/v1/open-settings",
            ],
        )
        for request in fake.requests:
            self.assertEqual(request.method, "POST")
            self.assertEqual(request.headers["Content-Type"], "application/json")
            self.assertEqual(request.headers["X-Ghosthands-Agent"], "cron-job")
        bodies = [json.loads(request.body.decode("utf-8")) for request in fake.requests if request.body is not None]
        self.assertEqual(bodies[0], {"x": 288, "y": 640, "then_ui_tree": True})
        self.assertEqual(bodies[6], {})
        self.assertEqual(bodies[8], {"package": "com.example.app", "then_ui_tree": False})
        self.assertEqual(bodies[10], {"page": "WIFI_SETTINGS"})

    def test_posts_phone_act_steps_in_one_call(self) -> None:
        fake = FakeTransport(
            lambda _request: json_response(
                {
                    "device": DEVICE,
                    "steps": [{"do": "click", "outcome": "done"}],
                    "notRun": 0,
                    "ui_tree": '1 "Go"',
                    "width": 576,
                    "height": 1280,
                    "elements": [],
                }
            )
        )
        client = Ghosthands(token="gh_test", transport=fake)

        result = client.phone_act([{"do": "click", "element": 1}], serial="SERIAL1", display="main")

        self.assertEqual(result["steps"], [{"do": "click", "outcome": "done"}])
        self.assertEqual(fake.requests[0].url, "http://127.0.0.1:47110/api/v1/phone-act")
        self.assertEqual(fake.requests[0].method, "POST")
        self.assertEqual(
            json.loads(fake.requests[0].body.decode("utf-8")),
            {"serial": "SERIAL1", "display": "main", "actions": [{"do": "click", "element": 1}]},
        )

    def test_calls_qa_clipboard_and_selector_tap_endpoints(self) -> None:
        def respond(request: TransportRequest) -> TransportResponse:
            if "/find-element" in request.url:
                return json_response(
                    {"device": DEVICE, "width": 576, "height": 1280, "found": False, "elements": []}
                )
            if request.url.endswith("/wait-for-element"):
                return json_response(
                    {
                        "device": DEVICE,
                        "width": 576,
                        "height": 1280,
                        "found": True,
                        "elements": [
                            {
                                "text": "Sign in",
                                "desc": "",
                                "id": "com.example:id/login",
                                "class": "android.widget.Button",
                                "bounds": {"left": 53, "top": 587, "right": 523, "bottom": 693},
                                "center": {"x": 288, "y": 640},
                                "flags": ["clickable"],
                            }
                        ],
                    }
                )
            if "/logcat" in request.url:
                return json_response({"device": DEVICE, "lines": ["one", "two"]})
            if "/clipboard" in request.url and request.method == "GET":
                return json_response({"device": DEVICE, "text": "phone text"})
            return json_response({"device": DEVICE})

        fake = FakeTransport(respond)
        client = Ghosthands(token="gh_test", transport=fake)

        client.tap_element(text="Sign in")
        found = client.find_element(serial="SERIAL1", text="Sign in", class_name="Button")
        waited = client.wait_for_element(text="Sign in", timeout_ms=500)
        client.install_apk("C:\\apps\\app.apk")
        client.clear_app_data("com.example.app")
        logs = client.logcat(serial="SERIAL1", lines=2, tag="MyTag", package="com.example.app")
        clip = client.get_clipboard("SERIAL1")
        client.set_clipboard("new text", serial="SERIAL1")

        self.assertFalse(found.found)
        self.assertTrue(waited.found)
        self.assertEqual(waited.elements[0].bounds.left, 53)
        self.assertEqual(logs.lines, ["one", "two"])
        self.assertEqual(clip.text, "phone text")
        self.assertEqual(
            [(request.method, request.url) for request in fake.requests],
            [
                ("POST", "http://127.0.0.1:47110/api/v1/tap-element"),
                (
                    "GET",
                    "http://127.0.0.1:47110/api/v1/find-element?serial=SERIAL1&text=Sign+in&class=Button",
                ),
                ("POST", "http://127.0.0.1:47110/api/v1/wait-for-element"),
                ("POST", "http://127.0.0.1:47110/api/v1/install-apk"),
                ("POST", "http://127.0.0.1:47110/api/v1/clear-app-data"),
                (
                    "GET",
                    "http://127.0.0.1:47110/api/v1/logcat?serial=SERIAL1&lines=2&tag=MyTag&package=com.example.app",
                ),
                ("GET", "http://127.0.0.1:47110/api/v1/clipboard?serial=SERIAL1"),
                ("POST", "http://127.0.0.1:47110/api/v1/clipboard"),
            ],
        )
        bodies = [json.loads(request.body.decode("utf-8")) for request in fake.requests if request.body is not None]
        self.assertEqual(bodies[0], {"text": "Sign in", "then_ui_tree": False})
        self.assertEqual(bodies[1], {"text": "Sign in", "timeout_ms": 500})
        self.assertEqual(bodies[2], {"path": "C:\\apps\\app.apk"})
        self.assertEqual(bodies[3], {"package": "com.example.app"})
        self.assertEqual(bodies[4], {"serial": "SERIAL1", "text": "new text"})

    def test_calls_notification_endpoints(self) -> None:
        notification = {
            "key": "0|com.example.chat|1|msg|100",
            "package": "com.example.chat",
            "title": "Login code",
            "text": "482913",
            "time": "2026-12-23T09:00:00.000Z",
            "ongoing": False,
        }

        def respond(request: TransportRequest) -> TransportResponse:
            if request.url.startswith("http://127.0.0.1:47110/api/v1/notifications"):
                return json_response({"device": DEVICE, "notifications": [notification]})
            if request.url.endswith("/wait-for-notification"):
                return json_response({"found": True, "notification": notification})
            return json_response({"found": False})

        fake = FakeTransport(respond)
        client = Ghosthands(token="gh_test", transport=fake)

        listed = client.list_notifications(serial="SERIAL1", package="com.example.chat", limit=5)
        waited = client.wait_for_notification(
            serial="SERIAL1", package="com.example.chat", contains="login", timeout_ms=1000
        )

        self.assertEqual(listed.notifications[0].title, "Login code")
        self.assertEqual(listed.notifications[0].text, "482913")
        self.assertTrue(waited.found)
        self.assertIsNotNone(waited.notification)
        self.assertEqual(waited.notification.key, "0|com.example.chat|1|msg|100")
        self.assertEqual(
            [(request.method, request.url) for request in fake.requests],
            [
                (
                    "GET",
                    "http://127.0.0.1:47110/api/v1/notifications?serial=SERIAL1&package=com.example.chat&limit=5",
                ),
                ("POST", "http://127.0.0.1:47110/api/v1/wait-for-notification"),
            ],
        )
        self.assertEqual(
            json.loads(fake.requests[1].body.decode("utf-8")),
            {
                "serial": "SERIAL1",
                "package": "com.example.chat",
                "contains": "login",
                "timeout_ms": 1000,
            },
        )

    def test_saves_a_scoped_helper_with_package_left_out(self) -> None:
        fake = FakeTransport(
            lambda _request: json_response(
                {"name": "Reader", "allowed": True, "scope": "web:example.com", "yolo": True}
            )
        )
        client = Ghosthands(token="gh_test", transport=fake)

        saved = client.save_helper(
            scope="web:example.com",
            name="Reader",
            about="Reads offers on the example website.",
            code="function read() { return null; }",
        )

        self.assertEqual(saved["scope"], "web:example.com")
        self.assertTrue(saved["yolo"])
        body = json.loads(fake.requests[0].body.decode("utf-8"))
        self.assertEqual(body["scope"], "web:example.com")
        self.assertNotIn("package", body)

    def test_reads_and_saves_knowledge_for_websites_and_programs_by_scope_or_ids(self) -> None:
        fake = FakeTransport(
            lambda request: json_response(
                {"scope": "web:example.com", "pages": []}
                if request.method == "GET"
                else {"page": "example.com", "id": "abc123"}
            )
        )
        client = Ghosthands(token="gh_test", transport=fake)

        client.read_knowledge(scope="web:example.com")
        client.read_knowledge(browser="browser-1")
        client.read_knowledge(app="app-1")
        client.save_knowledge(
            "lesson",
            "The menu is on the left.",
            about="app",
            browser="browser-1",
        )

        self.assertEqual(
            fake.requests[0].url,
            "http://127.0.0.1:47110/api/v1/knowledge?scope=web%3Aexample.com",
        )
        self.assertEqual(
            fake.requests[1].url,
            "http://127.0.0.1:47110/api/v1/knowledge?browser=browser-1",
        )
        self.assertEqual(
            fake.requests[2].url,
            "http://127.0.0.1:47110/api/v1/knowledge?app=app-1",
        )
        self.assertEqual(
            json.loads(fake.requests[3].body.decode("utf-8")),
            {
                "type": "lesson",
                "text": "The menu is on the left.",
                "about": "app",
                "browser": "browser-1",
            },
        )

    def test_sends_every_macro_field_for_run_save_and_update(self) -> None:
        macro: Macro = {
            "schemaVersion": 2,
            "id": "macro-1",
            "name": "Shop",
            "about": "Buys the weekly order.",
            "createdBy": "user",
            "changedBy": ["user", "claude"],
            "devices": [{"id": "shop", "kind": "browser", "scope": "web:example.com"}],
            "steps": [{"kind": "open", "what": "https://example.com"}],
        }

        def respond(request: TransportRequest) -> TransportResponse:
            if request.url.endswith("/run-macro"):
                return json_response(
                    {
                        "macroId": "macro-1",
                        "macroName": "Shop",
                        "completed": True,
                        "stepsRun": 1,
                        "totalSteps": 1,
                    }
                )
            return json_response(
                {"macro": macro, "notes": ["Your password was left out. It is a blank now."]}
            )

        fake = FakeTransport(respond)
        client = Ghosthands(token="gh_test", transport=fake)

        devices: list[MacroDeviceChoice] = [
            {"slot": "shop", "device": "saved:work"},
            {"slot": "phone", "device": "SERIAL1", "display": "main"},
        ]
        slots: list[MacroDeviceSlot] = [{"id": "shop", "kind": "browser", "scope": "web:example.com"}]
        steps: list[MacroStep] = [
            {"kind": "fill", "target": {"role": "textbox", "name": "Name"}, "text": "{{name}}"},
            {"kind": "goal", "goal": "Open settings", "doneWhen": "Settings is visible"},
        ]
        fill: MacroFillStep = {"kind": "fill", "target": {"name": "Name"}, "text": "Hi"}
        goal: MacroGoalStep = {"kind": "goal", "goal": "Done", "doneWhen": "Done"}

        client.run_macro("Shop", devices=devices, params={"name": "Luke"})
        client.run_macro(
            "Shop",
            serial="SERIAL1",
            device="SERIAL1",
            display="main",
            room="room-1",
            params={"name": "Luke"},
        )
        saved: SaveMacroResponse = client.save_macro(  # type: ignore[assignment]
            "Shop",
            about="Buys the weekly order.",
            devices=slots,
            last={"device": "browser-1", "steps": 5},
        )
        client.save_macro("Shop", steps=[*steps, fill, goal])
        updated = client.update_macro(
            "macro-1",
            about="Updated about.",
            devices=[{"id": "phone", "kind": "phone"}],
        )

        bodies = [json.loads(request.body.decode("utf-8")) for request in fake.requests if request.body is not None]
        self.assertEqual(bodies[0], {"name": "Shop", "devices": devices, "params": {"name": "Luke"}})
        self.assertEqual(
            bodies[1],
            {
                "name": "Shop",
                "serial": "SERIAL1",
                "device": "SERIAL1",
                "display": "main",
                "room": "room-1",
                "params": {"name": "Luke"},
            },
        )
        self.assertEqual(
            bodies[2],
            {
                "name": "Shop",
                "about": "Buys the weekly order.",
                "devices": slots,
                "last": {"device": "browser-1", "steps": 5},
            },
        )
        self.assertEqual(bodies[3], {"name": "Shop", "steps": [*steps, fill, goal]})
        self.assertEqual(
            bodies[4],
            {"id": "macro-1", "about": "Updated about.", "devices": [{"id": "phone", "kind": "phone"}]},
        )
        self.assertEqual(saved["notes"], ["Your password was left out. It is a blank now."])
        self.assertEqual(saved["macro"], macro)
        self.assertEqual(updated["macro"], macro)

    def test_explains_unreachable_app_and_wrong_token(self) -> None:
        def refuse(_request: TransportRequest) -> TransportResponse:
            raise ConnectionRefusedError("refused")

        offline = Ghosthands(token="gh_test", transport=FakeTransport(refuse))
        with self.assertRaises(GhosthandsError) as offline_error:
            offline.list_devices()
        self.assertEqual(offline_error.exception.code, "unreachable")
        self.assertIn("Ghosthands is not running at http://127.0.0.1:47110", str(offline_error.exception))

        fake = FakeTransport(lambda _request: json_response({"error": "The agent token is not valid."}, 401))
        client = Ghosthands(token="gh_wrong", transport=fake)
        with self.assertRaises(GhosthandsError) as unauthorized:
            client.list_devices()
        self.assertEqual(unauthorized.exception.code, "unauthorized")
        self.assertEqual(unauthorized.exception.status, 401)
        self.assertIn("rejected the token", str(unauthorized.exception))
        self.assertIn("Agents card", str(unauthorized.exception))

    def test_maps_pending_permission_pause_and_denial(self) -> None:
        cases = [
            (
                "The user hasn't answered the permission prompt in Ghosthands yet. Wait a moment, then call tap again.",
                "permission_pending",
                "permission prompt",
            ),
            ("The user paused all agents in Ghosthands. Wait until they resume.", "paused", "paused"),
            ("The user did not allow cron-job to control Pixel 8.", "denied", "denied permission"),
        ]
        for server_message, code, expected_text in cases:
            with self.subTest(code=code):
                fake = FakeTransport(lambda _request, message=server_message: json_response({"error": message}, 409))
                client = Ghosthands(token="gh_test", transport=fake)
                with self.assertRaises(GhosthandsError) as caught:
                    client.tap(10, 20)
                self.assertEqual(caught.exception.code, code)
                self.assertEqual(caught.exception.status, 409)
                self.assertIn(expected_text, str(caught.exception))

    def test_shows_server_errors_and_rejects_bad_responses(self) -> None:
        server = FakeTransport(lambda _request: json_response({"error": "No ready Android device is connected."}, 500))
        client = Ghosthands(token="gh_test", transport=server)
        with self.assertRaises(GhosthandsError) as server_error:
            client.list_devices()
        self.assertEqual(server_error.exception.code, "server_error")
        self.assertIn("No ready Android device is connected.", str(server_error.exception))

        bad = FakeTransport(lambda _request: TransportResponse(status=200, headers={}, body=b"not json"))
        client = Ghosthands(token="gh_test", transport=bad)
        with self.assertRaises(GhosthandsError) as invalid:
            client.list_devices()
        self.assertEqual(invalid.exception.code, "invalid_response")

        no_headers = FakeTransport(lambda _request: TransportResponse(status=200, headers={}, body=b"\x01"))
        client = Ghosthands(token="gh_test", transport=no_headers)
        with self.assertRaises(GhosthandsError) as missing_header:
            client.screenshot()
        self.assertEqual(missing_header.exception.code, "invalid_response")


if __name__ == "__main__":
    unittest.main()
