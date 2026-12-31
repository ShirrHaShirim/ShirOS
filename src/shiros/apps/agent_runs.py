"""Volatile run index. Events outlive a page, prompts and replies stay in their own stores."""

from copy import deepcopy
from datetime import UTC, datetime
from threading import Lock


def now():
    return datetime.now(UTC).isoformat()


class Runs:
    def __init__(self):
        self.lock = Lock()
        self.data = {}

    def start(self, actor, uid, profile, model=""):
        if not uid:
            return
        with self.lock:
            self.data[actor, uid] = dict(
                id=str(uid),
                profile=profile,
                title={"chat": "对话", "search": "全站检索", "shircode": "ShirCode"}.get(
                    profile, "原生会话"
                ),
                model=model,
                started=now(),
                status="running",
                children=[],
                used=None,
                finished=None,
            )
            if len(self.data) > 240:
                for key, info in self.data.items():
                    if info["finished"]:
                        self.data.pop(key)
                        break

    def event(self, actor, uid, kind, values):
        with self.lock:
            run = self.data.get((actor, uid))
            if not run:
                return
            if kind == "session" and values.get("model"):
                run["model"] = values["model"]
            if kind == "usage":
                run["used"] = values.get("used")
            if kind == "delegation":
                children = run["children"]
                old = next((row for row in children if row["id"] == values["id"]), None)
                if old is None:
                    children.append(dict(values))
                else:
                    old.update(values)
            if kind in ("done", "error"):
                run["status"] = (
                    "completed"
                    if kind == "done"
                    else "stopped"
                    if values.get("error") == "stopped"
                    else "failed"
                )
                run["finished"] = now()
                if kind == "error":
                    run["error"] = values.get("error", "unavailable")

    def finish(self, actor, uid, success=False, stopped=False):
        self.event(
            actor,
            uid,
            "done" if success else "error",
            dict(error="stopped" if stopped else "incomplete"),
        )

    def items(self, actor):
        with self.lock:
            return deepcopy(
                [row for (owner, _), row in reversed(self.data.items()) if owner == actor]
            )
