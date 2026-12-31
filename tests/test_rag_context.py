"""A generated context must carry the relevant passage through the JSON byte budget."""

from uuid import uuid4

import pytest
from sqlalchemy import Engine
from test_memory_pipeline import request as memory_request
from test_memory_pipeline import setup, write

from shiros.core.context import ContextRequest
from shiros.rag_retrieval import read

pytestmark = pytest.mark.integration


async def test_long_memory_context_includes_citable_deep_match(db_engine: Engine) -> None:
    services, actor, scope = setup(db_engine)
    term = "校准基准温度"
    body = "旧实验的设备参数已经归档。\n\n" * 110 + "## 实验结论\n" + term + "为十九摄氏度。"
    ident = await write(services, actor, memory_request(scope, body))
    memory = await services.retrieval.exact(actor, scope, ident)
    assert memory is not None
    await services.layers.process(actor, scope)
    request = ContextRequest(
        actor_id=actor, scope_ids=(scope,), task=term, model="test", token_budget=1000
    )
    bundle = await services.context.compile(request)
    item = next(i for i in bundle.items if i.memory_id == ident)
    assert item.citation and item.start is not None and item.end is not None
    assert memory.text[item.start : item.end] == item.text and term in item.text
    assert item.end > 1000 and bundle.token_count <= request.token_budget
    exact = read(db_engine, scope, item.citation, sources=("memory",), before=0, after=0)["result"]
    assert (exact["start"], exact["end"], exact["text"]) == (item.start, item.end, item.text)
    expanded = read(db_engine, scope, item.citation, sources=("memory",))
    assert term in expanded["result"]["text"]
    denied = await services.context.compile(request.model_copy(update={"actor_id": uuid4()}))
    assert not denied.items


async def test_context_prefers_current_evidence_across_summary_layers(db_engine: Engine) -> None:
    services, actor, scope = setup(db_engine)
    fact = await write(services, actor, memory_request(scope, "The prism fixture uses amber."))
    guess = await write(
        services,
        actor,
        memory_request(scope, "The prism fixture uses cobalt.", level="model_guess"),
    )
    await services.layers.process(actor, scope)
    bundle = await services.context.compile(
        ContextRequest(
            actor_id=actor,
            scope_ids=(scope,),
            task="prism fixture",
            model="test",
            token_budget=4000,
        )
    )
    assert fact in {item.memory_id for item in bundle.items}
    assert guess not in {item.memory_id for item in bundle.items}
