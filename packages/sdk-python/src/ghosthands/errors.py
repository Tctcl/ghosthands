"""Errors from the Ghosthands script API."""

from __future__ import annotations

from typing import Literal

ErrorCode = Literal[
    "missing_token",
    "unreachable",
    "unauthorized",
    "forbidden",
    "bad_request",
    "not_found",
    "method_not_allowed",
    "permission_pending",
    "paused",
    "denied",
    "held_by_user",
    "needs_user",
    "conflict",
    "server_error",
    "invalid_response",
    "http_error",
]


class GhosthandsError(Exception):
    """An error from the Ghosthands script API, with a hint for what to do next."""

    def __init__(self, message: str, *, code: ErrorCode, status: int | None = None, detail: str | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.status = status
        self.detail = detail
