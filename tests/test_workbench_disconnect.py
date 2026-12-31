"""The workbench must forward disconnects after FastAPI consumes a buffered POST body."""

import asyncio

from shiros.apps.workbench import BrowserGuard


def test_buffered_json_preserves_disconnect() -> None:
    async def check() -> None:
        messages = iter(
            [
                {"type": "http.request", "body": b'{"que', "more_body": True},
                {"type": "http.request", "body": b'ry":"x"}', "more_body": False},
                {"type": "http.disconnect"},
            ]
        )

        async def receive():
            return next(messages)

        async def send(message):
            raise AssertionError(f"request unexpectedly rejected: {message['type']}")

        async def downstream(scope, receive, send):
            assert await receive() == {
                "type": "http.request",
                "body": b'{"query":"x"}',
                "more_body": False,
            }
            assert await receive() == {"type": "http.disconnect"}

        guard = BrowserGuard(downstream, 8001, "test")
        await guard(
            {
                "type": "http",
                "method": "POST",
                "path": "/ui-api/quick-jump",
                "headers": [
                    (b"host", b"127.0.0.1:8001"),
                    (b"x-shiros-token", b"test"),
                    (b"content-type", b"application/json"),
                ],
            },
            receive,
            send,
        )

    asyncio.run(check())
