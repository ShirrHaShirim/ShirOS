"""Stateless recognition requests under the current workbench identity."""

from collections.abc import Callable
from typing import Any
from uuid import UUID

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from sqlalchemy import Engine, text

from shiros.ai_models import load_settings
from shiros.media_recognition import Attachment, RecognitionError, options, recognize
from shiros.review_workflow import ReviewWorkflow


def mount(
    app: FastAPI, engine: Engine, workflow: ReviewWorkflow, scope: UUID, guard: Callable[[], UUID]
) -> None:
    from shiros.apps.assistant import _revision

    def handle(payload: dict[str, Any], *, extract: bool) -> JSONResponse:
        try:
            actor = guard()
            # Validate here so FastAPI never echoes attachment bodies in validation errors.
            if not extract and payload:
                raise RecognitionError("request.invalid", "识别选项无需参数。")
            item = Attachment.model_validate(payload) if extract else None
            with engine.connect() as conn:
                saved = conn.scalar(
                    text(
                        "SELECT settings FROM assistant_settings "
                        "WHERE scope_id=:scope AND actor_id=:actor"
                    ),
                    {"scope": scope, "actor": actor},
                )
            revision: str = _revision(saved)  # type: ignore[no-untyped-call]
            settings = load_settings(saved, scope, actor)  # type: ignore[no-untyped-call]
            if item is not None:
                if item.mode == "api" and item.settings_revision != revision:
                    raise RecognitionError(
                        "settings.changed", "模型配置已变更，请刷新后重新确认。", 409
                    )
                result = recognize(item, settings)
            else:
                result = {**options(settings), "settings_revision": revision}
            if guard() != actor:
                raise PermissionError()
            return JSONResponse(result)
        except PermissionError:
            return JSONResponse({"error": "permission.denied", "detail": "无读取权限。"}, 403)
        except RecognitionError as exc:
            return JSONResponse({"error": str(exc), "detail": exc.detail}, exc.status)
        except ValidationError:
            return JSONResponse({"error": "request.invalid", "detail": "附件参数无效。"}, 400)
        except Exception:
            # Parser and provider exceptions can contain personal data, keys or paths.
            return JSONResponse({"error": "recognition.failed", "detail": "识别服务异常。"}, 500)

    @app.post("/ui-api/recognition/options")
    def recognition_options(payload: dict[str, Any]) -> JSONResponse:
        return handle(payload, extract=False)

    @app.post("/ui-api/recognition/extract")
    def recognition_extract(payload: dict[str, Any]) -> JSONResponse:
        return handle(payload, extract=True)
