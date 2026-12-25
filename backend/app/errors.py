"""Every error reaches the browser as {"error": {"code", "message", "field"}}."""

import logging
from collections.abc import Sequence
from typing import Any

import httpx
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from postgrest.exceptions import APIError
from pydantic import ValidationError
from starlette.exceptions import HTTPException

logger = logging.getLogger("uvicorn.error")


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, field: str | None = None):
        super().__init__(code)
        self.status, self.code, self.message, self.field = status, code, message, field


def _reply(error: ApiError) -> JSONResponse:
    content = {"code": error.code, "message": error.message, "field": error.field}
    return JSONResponse({"error": content}, error.status)


def _known(_: Request, error: ApiError) -> JSONResponse:
    return _reply(error)


def invalid(errors: Sequence[Any]) -> ApiError:
    place = [str(part) for part in errors[0]["loc"] if part != "body"]
    return ApiError(422, "invalid", "הערך הזה לא מתאים", ".".join(place) or None)


def _bad_input(_: Request, error: RequestValidationError) -> JSONResponse:
    return _reply(invalid(error.errors()))


def _http(_: Request, error: HTTPException) -> JSONResponse:
    return _reply(ApiError(error.status_code, "not_found", "הפעולה הזו לא קיימת"))


def _bad_setup(_: Request, error: ValidationError) -> JSONResponse:
    # Stored settings or prices that do not fit the rules. Field names only, never values.
    fields = [".".join(map(str, e["loc"])) for e in error.errors()]
    logger.error("Stored data is not valid: %s %s", error.title, fields)
    return _reply(ApiError(503, "unavailable", "משהו לא תקין אצלנו. נסו שוב מאוחר יותר"))


def _database(_: Request, error: Exception) -> JSONResponse:
    # Only the code: the message can contain what the customer typed.
    logger.error("Database call failed: %s %s", type(error).__name__, getattr(error, "code", ""))
    return _reply(ApiError(503, "unavailable", "לא הצלחנו לשמור, ננסה שוב"))


def install(app: FastAPI) -> None:
    app.add_exception_handler(ApiError, _known)
    app.add_exception_handler(RequestValidationError, _bad_input)
    app.add_exception_handler(ValidationError, _bad_setup)
    app.add_exception_handler(HTTPException, _http)
    app.add_exception_handler(APIError, _database)
    app.add_exception_handler(httpx.HTTPError, _database)
