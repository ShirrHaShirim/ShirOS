"""Real scoped file writes, versioned evidence and an exact-decimal personal ledger."""

from decimal import Decimal
from pathlib import Path
from uuid import UUID, uuid4

import pytest
from sqlalchemy import Engine, text
from test_candidate_submission import actor
from test_client_music_capability import client
from test_review_workflow import setup

from shiros.file_access import FileAccess
from shiros.file_library import FileLibrary, FileRequest
from shiros.finance import FinanceRequest, FinanceService, today
from shiros.memory_bridge import music_access
from shiros.memory_gateway import MemoryGateway


@pytest.mark.integration
async def test_chat_file_write_versions_and_file_evidence(
    db_engine: Engine, tmp_path: Path
) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    chat = actor(db_engine, scope, "editor")
    gateway = MemoryGateway(db_engine, chat, scope, "chatgpt")
    request = {
        "filename": "source.csv",
        "content": "item,amount\nsource,187\n",
        "request_id": str(uuid4()),
        "origin": "user_file",
        "source_locator": "chatgpt-library:synthetic-source",
    }
    with pytest.raises(PermissionError):
        await gateway.write_file(request)
    with db_engine.begin() as c:
        owner = workflow.identity.current(c)
        c.execute(
            text(
                "INSERT INTO client_capability_grants(actor_id,scope_id,capability,granted_by) "
                "VALUES (:a,:s,'file_write',:o)"
            ),
            {"a": chat, "s": scope, "o": owner},
        )
    created = await gateway.write_file(request)
    ident = UUID(created["id"])
    assert created["revision"] == 1 and created["created"]
    assert await gateway.write_file(request) == created
    read = await gateway.read_file(ident)
    assert read["text"] == request["content"] and read["revision"] == 1
    assert read["locator"] == f"shiros://file/{ident}/v/1"
    result = await gateway.propose_memory(
        "Synthetic file-derived result",
        "Synthetic source records amount 187.",
        uuid4(),
        {"claim": "E3", "evidence_ids": [read["locator"]]},
    )
    assert result["granted_level"] == "E3"
    with db_engine.connect() as c:
        meta = c.scalar(
            text("SELECT evidence_meta FROM memory_candidates WHERE id=:id"),
            {"id": UUID(result["candidate_id"])},
        )
        assert meta["resolved_evidence"][0]["sha256"] == created["sha256"]
    changed = {
        "filename": "source.csv",
        "content": "item,amount\nsource,66\n",
        "request_id": str(uuid4()),
        "file_id": str(ident),
        "expected_revision": 1,
    }
    updated = await gateway.write_file(changed)
    assert updated["revision"] == 2 and not updated["created"]
    assert (await gateway.read_file(ident))["text"] == changed["content"]
    assert (await gateway.read_file(ident, revision=1))["text"] == request["content"]
    assert (await gateway.file_versions(ident))["total"] == 2
    with pytest.raises(ValueError, match="revision_conflict"):
        await gateway.write_file({**changed, "request_id": str(uuid4()), "content": "stale"})
    with pytest.raises(ValueError, match="request_conflict"):
        await gateway.write_file({**changed, "content": "different payload"})
    lower = await gateway.propose_memory(
        "Synthetic generated file",
        "Synthetic analysis generated without source support.",
        uuid4(),
        {"claim": "E3", "evidence_ids": [f"shiros://file/{ident}/v/2"]},
    )
    assert lower["granted_level"] != "E3"
    library = FileLibrary(db_engine, owner, scope)
    folder = library.run("folder-create", FileRequest(name="Synthetic moved analysis"))
    library.run("file-move", FileRequest(id=ident, target_folder_id=folder["id"]))
    moved = await gateway.read_file(ident)
    assert moved["revision"] == 3
    assert moved["origin"] == "model_generated" and moved["evidence"]["ev"] == "E0"
    stranger_scope = uuid4()
    with pytest.raises(PermissionError):
        FileAccess(db_engine, chat, stranger_scope).read(ident)
    with pytest.raises(ValueError, match="expected_version_required"):
        await gateway.write_file(
            {
                "filename": "source.csv",
                "content": "x",
                "request_id": str(uuid4()),
                "file_id": str(ident),
            }
        )


@pytest.mark.integration
def test_finance_category_search_excludes_account_details_from_ranking(
    db_engine, tmp_path, monkeypatch
):
    from shiros import domain_search

    wf, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as c:
        owner = wf.identity.current(c)
    service = FinanceService(db_engine, owner, scope)
    account = service.run("account-save", FinanceRequest(
        request_id=uuid4(), name="Private account", kind="bank", opening_balance=50
    ))["item"]
    expense = service.run("transaction-save", FinanceRequest(
        request_id=uuid4(), account_id=UUID(account["id"]), amount=3, kind="expense",
        category="交通", counterparty="Private merchant", note="Private note",
    ))["item"]
    evidence = []

    def encode(texts):
        evidence.extend(texts)
        return [[1.0] for _ in texts]

    monkeypatch.setattr(domain_search, "expand_query", lambda _: "交通")
    monkeypatch.setattr(domain_search, "encode_passages", encode)
    monkeypatch.setattr(domain_search, "encode_query", lambda _: [1.0])
    monkeypatch.setattr(domain_search, "score_pairs", lambda q, texts: [1.0] * len(texts))
    result = service.run("search", FinanceRequest(query="地铁出行", mode="deep"))
    assert [i["id"] for i in result["items"]] == [expense["id"]]
    assert result["search"]["mode"] == "deep"
    assert all("Private" not in s for s in evidence) and evidence
    assert service.run(
        "search", FinanceRequest(query="交通", account_id=uuid4(), mode="light")
    )["items"] == []


@pytest.mark.integration
def test_finance_balances_currencies_transfers_edits_and_receipts(
    db_engine: Engine, tmp_path: Path
) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as c:
        owner = workflow.identity.current(c)
    service = FinanceService(db_engine, owner, scope)

    def write(action, **kwargs):
        return service.run(action, FinanceRequest(request_id=uuid4(), **kwargs))["item"]

    a = write(
        "account-save",
        name="Visa",
        kind="credit",
        provider="visa",
        currency="CNY",
        opening_balance="187",
    )
    b = write(
        "account-save",
        name="WeChat",
        kind="wallet",
        provider="wechat",
        currency="CNY",
        opening_balance="66",
    )
    usd = write("account-save", name="USD", kind="bank", currency="USD", opening_balance="10")
    request = FinanceRequest(
        request_id=uuid4(),
        account_id=UUID(a["id"]),
        kind="expense",
        amount="10.25",
        category="交通",
        counterparty="Synthetic merchant",
    )
    expense = service.run("transaction-save", request)
    assert service.run("transaction-save", request) == expense
    with pytest.raises(ValueError, match="request_conflict"):
        service.run("transaction-save", request.model_copy(update={"amount": Decimal("11")}))
    write("transaction-save", account_id=UUID(a["id"]), kind="income", amount="4.20")
    write(
        "transaction-save",
        account_id=UUID(a["id"]),
        destination_account_id=UUID(b["id"]),
        kind="transfer",
        amount="25",
    )
    overview = service.run("overview", FinanceRequest())
    assert Decimal(overview["balances"]["CNY"]) == Decimal("246.95")
    assert Decimal(overview["balances"]["USD"]) == 10
    amounts = {r["kind"]: Decimal(r["amount"]) for r in overview["totals"]}
    assert amounts == {"income": Decimal("4.20"), "expense": Decimal("10.25")}
    accounts = {r["id"]: r for r in overview["accounts"]}
    assert Decimal(accounts[a["id"]]["balance"]) == Decimal("155.95")
    assert Decimal(accounts[b["id"]]["balance"]) == 91
    assert overview["total"] == 3
    traffic = FinanceRequest(kind="expense", expense_category="交通", limit=1)
    spending = service.run("overview", traffic)
    assert spending["total"] == 1 and spending["items"][0]["id"] == expense["item"]["id"]
    group, = spending["expense_groups"]
    assert (group["currency"], group["count"], Decimal(group["amount"])) == (
        "CNY", 1, Decimal("10.25")
    )
    assert service.run("transactions", traffic.model_copy(update={"account_id": UUID(b["id"])}))["total"] == 0
    changed = write(
        "transaction-save",
        id=UUID(expense["item"]["id"]),
        revision=1,
        account_id=UUID(a["id"]),
        kind="expense",
        amount="20",
        category="交通",
    )
    assert changed["revision"] == 2
    assert changed["counterparty"] == "Synthetic merchant"
    with pytest.raises(ValueError, match="revision_conflict"):
        write("transaction-delete", id=UUID(changed["id"]), revision=1)
    write("transaction-delete", id=UUID(changed["id"]), revision=2)
    overview = service.run("overview", FinanceRequest())
    assert Decimal(overview["balances"]["CNY"]) == Decimal("257.20")
    assert overview["total"] == 2
    with pytest.raises(ValueError, match="transfer_currency_mismatch"):
        write(
            "transaction-save",
            account_id=UUID(a["id"]),
            destination_account_id=UUID(usd["id"]),
            kind="transfer",
            amount="1",
        )
    with pytest.raises(ValueError, match="account_has_balance"):
        write("account-archive", id=UUID(a["id"]), revision=1)
    with pytest.raises(ValueError, match="account_currency_locked"):
        write(
            "account-save", id=UUID(a["id"]), revision=1, name="Visa", kind="credit", currency="USD"
        )
    jpy = write("account-save", name="JPY", kind="cash", currency="JPY")
    with pytest.raises(ValueError, match="invalid_precision"):
        write("transaction-save", account_id=UUID(jpy["id"]), kind="expense", amount="1.01")
    reader = actor(db_engine, scope, "reader")
    with pytest.raises(PermissionError):
        FinanceService(db_engine, reader, scope).run(
            "account-save", FinanceRequest(name="bad", kind="bank", request_id=uuid4())
        )
    with pytest.raises(PermissionError):
        FinanceService(db_engine, reader, uuid4()).run("overview", FinanceRequest())
    assert service.run("transactions", FinanceRequest(limit=1, offset=1))["total"] == 2
    assert (
        service.run("transactions", FinanceRequest(month=today().strftime("%Y-%m")))["total"] == 2
    )
    with db_engine.connect() as c:
        assert (
            c.scalar(text("SELECT count(*) FROM finance_audit WHERE scope_id=:s"), {"s": scope})
            == 9
        )


@pytest.mark.integration
@pytest.mark.parametrize("capability", ["file_write", "finance_write"])
def test_personal_capabilities_are_independent_and_revocable(
    db_engine: Engine, tmp_path: Path, capability: str
) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    profile = client(db_engine, scope)
    gateway = MemoryGateway(db_engine, profile.actor, scope, "chatgpt")
    assert not gateway.status()[capability]
    music_access(db_engine, workflow.identity, profile, enabled=True, capability=capability)
    status = gateway.status()
    assert status[capability]
    other = "finance_write" if capability == "file_write" else "file_write"
    assert not status[other]
    music_access(db_engine, workflow.identity, profile, enabled=False, capability=capability)
    assert not gateway.status()[capability]


@pytest.mark.integration
def test_archived_account_history_cannot_make_hidden_nonzero_balance(
    db_engine: Engine, tmp_path: Path
) -> None:
    workflow, scope = setup(db_engine, tmp_path)
    with db_engine.connect() as c:
        owner = workflow.identity.current(c)
    service = FinanceService(db_engine, owner, scope)
    account = service.run(
        "account-save",
        FinanceRequest(
            request_id=uuid4(), name="Synthetic closed", kind="cash", opening_balance="1"
        ),
    )["item"]
    entry = service.run(
        "transaction-save",
        FinanceRequest(
            request_id=uuid4(), account_id=UUID(account["id"]), kind="expense", amount="1"
        ),
    )["item"]
    service.run(
        "account-archive", FinanceRequest(request_id=uuid4(), id=UUID(account["id"]), revision=1)
    )
    with pytest.raises(ValueError, match="account_archived"):
        service.run(
            "transaction-delete",
            FinanceRequest(request_id=uuid4(), id=UUID(entry["id"]), revision=1),
        )
