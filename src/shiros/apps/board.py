"""Owner-only local group conversations, isolated by scope and signed-in actor."""

from __future__ import annotations

import sqlite3
import threading
from collections.abc import Callable
from pathlib import Path
from typing import Annotated, Any
from uuid import UUID

from fastapi import Body, FastAPI
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from sqlalchemy.exc import SQLAlchemyError

from shiros import board_runner
from shiros.board import Board, Invalid, Request, Row
from shiros.review_workflow import ReviewWorkflow

ROOT = Path(__file__).resolve().parents[3] / ".local" / "boards"
MESSAGES = {
    "denied": "只有工作台所有者可以使用发言板。",
    "invalid": "请检查发言板参数和字数限制。",
    "room": "未找到这个群聊，请刷新列表。",
    "name": "请输入群名（最多 64 字）或昵称（最多 40 字）。",
    "sensitive": "内容中可能有密钥，请去除后再试。",
    "member": "成员已离开或配置不完整，请重新选择。",
    "busy": "待处理任务已满，请稍后再试。",
    "proposal": "申请已处理或已失效，请刷新群聊。",
    "closed": "这个临时子群已经关闭，只能查看历史记录。",
    "full": "一个群最多可同时加入 16 个成员。",
    "confirm": "请先确认本轮的接收方和发送内容。",
    "changed": "群成员或设置已变化，请刷新后重新确认接收方。",
    "file": "请检查文件是否存在、格式和大小。仅文本文件可以附给模型。",
    "storage": "暂时无法读写本地发言板，请稍后重试。",
}


def mount(
    app: FastAPI, workflow: ReviewWorkflow, scope: UUID, guard: Callable[[bool], UUID]
) -> None:
    lock = threading.Lock()
    boards: dict[UUID, Board] = {}

    def instance(actor: UUID) -> Board:
        def check_owner() -> None:
            try:
                workflow.require_backup_admin(scope)
                if guard(True) != actor:
                    raise PermissionError()
            except PermissionError:
                raise board_runner.BoardError("denied") from None

        def run(
            member: Row,
            context: Row,
            stop: threading.Event,
            emit: Callable[[str], None],
            *,
            on_event: Callable[[str, str], None],
        ) -> list[Row]:
            # The account may change while the request is queued or in flight.
            check_owner()
            actions = board_runner.run(
                member,
                context,
                stop,
                emit,
                load=lambda: board_runner.load_settings(workflow.engine, scope, actor),
                on_event=on_event,
            )
            check_owner()
            return actions

        with lock:
            if actor not in boards:
                boards[actor] = Board(ROOT / scope.hex / f"{actor.hex}.sqlite3", run)
            return boards[actor]

    @app.post("/ui-api/board/{action}")
    def board(action: str, payload: Annotated[Any, Body()] = None) -> JSONResponse:
        try:
            workflow.require_backup_admin(scope)
            actor = guard(True)
            request = Request.model_validate(payload)
            result = instance(actor).handle(action, request)
            return JSONResponse(result, headers={"Cache-Control": "no-store"})
        except PermissionError:
            code, status = "denied", 403
        except ValidationError:
            code, status = "invalid", 400
        except Invalid as exc:
            code = str(exc) if str(exc) in MESSAGES else "invalid"
            status = 403 if code == "denied" else 400
        except (OSError, sqlite3.Error, SQLAlchemyError):
            code, status = "storage", 503
        return JSONResponse(
            {"error": "board." + code, "message": MESSAGES[code]}, status_code=status
        )
