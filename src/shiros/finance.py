"""Scope-bound personal accounts and an exact-decimal, auditable cash ledger."""

import calendar
import json
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID, uuid4

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, Engine, text

from shiros.adapters.database.records import lock_writes
from shiros.domain_search import DomainCandidate, search_domain
from shiros.identity import DatabasePermissions
from shiros.personal_writes import fingerprint, remember, replay

CURRENCIES = {
    "CNY": ("人民币", 2),
    "USD": ("美元", 2),
    "EUR": ("欧元", 2),
    "GBP": ("英镑", 2),
    "HKD": ("港元", 2),
    "SGD": ("新加坡元", 2),
    "JPY": ("日元", 0),
    "TWD": ("新台币", 2),
    "AUD": ("澳元", 2),
    "CAD": ("加元", 2),
    "CHF": ("瑞士法郎", 2),
    "KRW": ("韩元", 0),
}
TEMPLATES = [
    {"key": key, "name": name, "kind": kind}
    for key, name, kind in [
        ("cash", "现金", "cash"),
        ("bank", "银行账户", "bank"),
        ("debit", "储蓄卡", "debit"),
        ("visa", "Visa", "credit"),
        ("mastercard", "Mastercard", "credit"),
        ("unionpay", "银联卡", "debit"),
        ("alipay", "支付宝", "wallet"),
        ("wechat", "微信支付", "wallet"),
        ("paypal", "PayPal", "wallet"),
        ("wise", "Wise", "wallet"),
        ("other", "自定义账户", "other"),
    ]
]
CATEGORIES = {
    "income": ["工资", "奖金", "退款", "利息", "其他收入"],
    "expense": ["餐饮", "交通", "购物", "居住", "健康", "教育", "娱乐", "人情", "缴费", "其他支出"],
}
READS = {"overview", "transactions", "search"}
WRITES = {"account-save", "account-archive", "transaction-save", "transaction-delete"}


def today() -> date:
    return (datetime.now(UTC) + timedelta(hours=8)).date()


class FinanceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    id: UUID | None = None
    request_id: UUID | None = None
    revision: int = Field(default=0, ge=0)
    name: str = Field(default="", max_length=100)
    kind: str = Field(default="", max_length=20)
    provider: str = Field(default="", max_length=40)
    currency: str = Field(default="CNY", pattern=r"^[A-Z]{3}$")
    opening_balance: Decimal = Field(default=Decimal(0), max_digits=20, decimal_places=4)
    opened_on: date | None = None
    account_id: UUID | None = None
    destination_account_id: UUID | None = None
    amount: Decimal = Field(default=Decimal(0), ge=0, max_digits=20, decimal_places=4)
    expense_category: str | None = Field(default=None, max_length=80)
    category: str = Field(default="", max_length=80)
    occurred_on: date | None = None
    note: str = Field(default="", max_length=4000)
    counterparty: str = Field(default="", max_length=200)
    month: str = Field(default="", pattern=r"^(?:[0-9]{4}-(?:0[1-9]|1[0-2]))?$")
    offset: int = Field(default=0, ge=0)
    limit: int = Field(default=50, ge=1, le=100)
    query: str = Field(default="", max_length=4000)
    mode: Literal["light", "medium", "deep"] = "deep"


def serial(value: Any) -> Any:
    if isinstance(value, (UUID, Decimal, date, datetime)):
        return str(value)
    if isinstance(value, dict):
        return {k: serial(v) for k, v in value.items()}
    if isinstance(value, (tuple, list)):
        return [serial(v) for v in value]
    return value


class FinanceService:
    def __init__(self, engine: Engine, actor: UUID, scope: UUID) -> None:
        self.engine, self.actor, self.scope = engine, actor, scope

    def _accounts(self, c: Connection) -> list[dict[str, Any]]:
        return [
            dict(row)
            for row in c.execute(
                text("""
          WITH movements AS (
            SELECT account_id,CASE WHEN kind='income' THEN amount ELSE -amount END AS delta
            FROM finance_transactions WHERE scope_id=:s AND NOT deleted
            UNION ALL SELECT destination_account_id,amount FROM finance_transactions
            WHERE scope_id=:s AND NOT deleted AND kind='transfer'
          ) SELECT a.*,a.opening_balance+coalesce(sum(m.delta),0) AS balance
          FROM finance_accounts a LEFT JOIN movements m ON m.account_id=a.id
          WHERE a.scope_id=:s GROUP BY a.id ORDER BY a.archived,a.created_at,a.id
        """),
                {"s": self.scope},
            ).mappings()
        ]

    def _account(self, c: Connection, ident: UUID | None) -> dict[str, Any]:
        row = (
            c.execute(
                text("SELECT * FROM finance_accounts WHERE id=:id AND scope_id=:s"),
                {"id": ident, "s": self.scope},
            )
            .mappings()
            .first()
        )
        if row is None:
            raise ValueError("finance.account_not_found")
        return dict(row)

    def _money(self, value: Decimal, currency: str) -> None:
        if currency not in CURRENCIES:
            raise ValueError("finance.invalid_currency")
        if not value.is_finite() or value != value.quantize(
            Decimal(1).scaleb(-CURRENCIES[currency][1])
        ):
            raise ValueError("finance.invalid_precision")

    def _ledger_filter(self, r: FinanceRequest) -> tuple[str, dict[str, Any]]:
        conditions = ["t.scope_id=:s", "NOT t.deleted"]
        params: dict[str, Any] = {
            "s": self.scope,
            "a": r.account_id,
            "offset": r.offset,
            "limit": r.limit,
        }
        if r.month:
            year, month = map(int, r.month.split("-"))
            params.update(
                start=date(year, month, 1),
                end=date(year, month, calendar.monthrange(year, month)[1]),
            )
            conditions.append("t.occurred_on BETWEEN :start AND :end")
        if r.account_id:
            conditions.append("(t.account_id=:a OR t.destination_account_id=:a)")
        return " AND ".join(conditions), params

    def _transactions(self, c: Connection, r: FinanceRequest) -> dict[str, Any]:
        where, params = self._ledger_filter(r)
        expense_groups = []
        if r.kind == "expense":
            where += " AND t.kind='expense'"
            expense_groups = [dict(row) for row in c.execute(text(
                "SELECT t.category,a.currency,count(*) AS count,sum(t.amount) AS amount "
                "FROM finance_transactions t JOIN finance_accounts a "
                "ON a.id=t.account_id AND a.scope_id=t.scope_id WHERE " + where +
                " GROUP BY t.category,a.currency ORDER BY t.category,a.currency"
            ), params).mappings()]
            if r.expense_category is not None:
                where += " AND t.category=:expense_category"
                params["expense_category"] = r.expense_category
        total = c.scalar(text("SELECT count(*) FROM finance_transactions t WHERE " + where), params)
        rows = (
            c.execute(
                text(
                    "SELECT t.*,a.name AS account_name,a.currency,d.name AS destination_name "
                    "FROM finance_transactions t JOIN finance_accounts a ON "
                    "a.id=t.account_id AND a.scope_id=t.scope_id "
                    "LEFT JOIN finance_accounts d ON d.id=t.destination_account_id "
                    "AND d.scope_id=t.scope_id "
                    "WHERE " + where + " ORDER BY t.occurred_on DESC,t.created_at DESC,t.id "
                    "LIMIT :limit OFFSET :offset"
                ),
                params,
            )
            .mappings()
            .all()
        )
        totals = (
            c.execute(
                text(
                    "SELECT a.currency,t.kind,sum(t.amount) AS amount FROM finance_transactions t "
                    "JOIN finance_accounts a ON a.id=t.account_id AND a.scope_id=t.scope_id "
                    "WHERE " + where + " AND t.kind<>'transfer' GROUP BY a.currency,t.kind"
                ),
                params,
            )
            .mappings()
            .all()
        )
        return {
            "items": [dict(row) for row in rows],
            "expense_groups": expense_groups,
            "total": total,
            "offset": r.offset,
            "limit": r.limit,
            "totals": [dict(row) for row in totals],
        }

    def _search(self, r: FinanceRequest) -> dict[str, Any]:
        if not r.query.strip():
            raise ValueError("finance.query_required")
        where, params = self._ledger_filter(r)
        if r.kind:
            if r.kind not in {"income", "expense", "transfer"}:
                raise ValueError("finance.invalid_kind")
            where += " AND t.kind=:kind"
            params["kind"] = r.kind
        if r.expense_category is not None:
            where += " AND t.kind='expense' AND t.category=:expense_category"
            params["expense_category"] = r.expense_category
        labels = {"income": "收入", "expense": "支出", "transfer": "转账"}
        label_sql = """CASE t.kind WHEN 'income' THEN '收入' WHEN 'expense'
                       THEN '支出' ELSE '转账' END"""
        metadata = "SELECT t.id,t.kind,t.category FROM finance_transactions t WHERE " + where

        def recall(term: str, limit: int) -> list[DomainCandidate]:
            sql = metadata + (
                " AND strpos(lower(concat_ws(' ',t.category,t.kind," + label_sql +
                ")),lower(:term))>0 ORDER BY t.occurred_on DESC,t.created_at DESC,t.id LIMIT :pool"
            )
            with self.engine.connect() as c:
                DatabasePermissions(c).require(self.actor, self.scope, "read")
                rows = c.execute(text(sql), {**params, "term": term, "pool": limit}).mappings()
                candidates = []
                for row in rows:
                    kind = row["kind"]
                    # Only built-in taxonomy labels are model input. Custom
                    # categories stay available for literal SQL lookups.
                    category = (
                        row["category"] if row["category"] in CATEGORIES.get(kind, ()) else ""
                    )
                    candidates.append(DomainCandidate(
                        str(row["id"]), category or labels[kind], kind + " " + labels[kind],
                        {"id": row["id"]},
                    ))
                return candidates

        page, search = search_domain(r.query, r.mode, recall, limit=r.limit, offset=r.offset)
        identifiers = [item["id"] for item in page]
        with self.engine.connect() as c:
            DatabasePermissions(c).require(self.actor, self.scope, "read")
            rows = c.execute(text(
                "SELECT t.*,a.name AS account_name,a.currency,d.name AS destination_name "
                "FROM finance_transactions t JOIN finance_accounts a "
                "ON a.id=t.account_id AND a.scope_id=t.scope_id LEFT JOIN finance_accounts d "
                "ON d.id=t.destination_account_id AND d.scope_id=t.scope_id WHERE " + where +
                " AND t.id=ANY(CAST(:ids AS uuid[]))"
            ), {**params, "ids": identifiers}).mappings()
            by_id = {row["id"]: dict(row) for row in rows}
        return dict(serial({"items": [by_id[i] for i in identifiers if i in by_id],
                            "total": search["candidate_count"], "search": search,
                            "offset": r.offset, "limit": r.limit}))

    def run(self, action: str, r: FinanceRequest) -> dict[str, Any]:
        if action not in READS | WRITES:
            raise ValueError("finance.invalid_action")
        if action == "search":
            with self.engine.connect() as c:
                DatabasePermissions(c).require(self.actor, self.scope, "read")
            return self._search(r)
        if r.model_fields_set & {"query", "mode"}:
            raise ValueError("finance.search_fields_require_search")
        with self.engine.begin() as c:
            permissions = DatabasePermissions(c)
            permissions.require(self.actor, self.scope, "read")
            if action in READS:
                result = self._transactions(c, r)
                if action == "overview":
                    accounts = self._accounts(c)
                    balances: dict[str, Decimal] = {}
                    for a in accounts:
                        if not a["archived"]:
                            balances[a["currency"]] = (
                                balances.get(a["currency"], Decimal(0)) + a["balance"]
                            )
                    result.update(
                        accounts=accounts,
                        balances=balances,
                        can_write=permissions.has(self.actor, self.scope, "finance_write"),
                        currencies=[
                            {"code": k, "name": v[0], "digits": v[1]} for k, v in CURRENCIES.items()
                        ],
                        templates=TEMPLATES,
                        categories=CATEGORIES,
                        today=today(),
                    )
                return dict(serial(result))
            permissions.require(self.actor, self.scope, "finance_write")
            if r.request_id is None:
                raise ValueError("finance.request_id_required")
            lock_writes(c, self.scope)
            digest = fingerprint([
                action, r.model_dump(mode="json", exclude={"expense_category", "query", "mode"})
            ])
            prior = replay(c, self.actor, self.scope, "finance", r.request_id, digest)
            if prior is not None:
                return prior
            ident = r.id or uuid4()
            before = None
            if action.startswith("account-"):
                if r.id:
                    before = self._account(c, r.id)
                if before and before["revision"] != r.revision:
                    raise ValueError("finance.revision_conflict")
                if action == "account-archive":
                    if before is None:
                        raise ValueError("finance.account_not_found")
                    current = next(a for a in self._accounts(c) if a["id"] == ident)
                    if current["balance"] != 0:
                        raise ValueError("finance.account_has_balance")
                    c.execute(
                        text(
                            "UPDATE finance_accounts SET "
                            "archived=true,revision=revision+1,updated_at=now() "
                            "WHERE id=:id AND scope_id=:s"
                        ),
                        {"id": ident, "s": self.scope},
                    )
                else:
                    if not r.name.strip() or r.kind not in {
                        "cash",
                        "bank",
                        "debit",
                        "credit",
                        "wallet",
                        "other",
                    }:
                        raise ValueError("finance.invalid_account")
                    self._money(r.opening_balance, r.currency)
                    opened = r.opened_on or (before["opened_on"] if before else today())
                    if opened > today():
                        raise ValueError("finance.future_date")
                    if before and (
                        r.currency != before["currency"] or opened != before["opened_on"]
                    ):
                        if c.scalar(
                            text(
                                "SELECT 1 FROM finance_transactions WHERE scope_id=:s AND "
                                "(account_id=:id OR destination_account_id=:id) LIMIT 1"
                            ),
                            {"s": self.scope, "id": ident},
                        ):
                            raise ValueError("finance.account_currency_locked")
                    params = {
                        "id": ident,
                        "s": self.scope,
                        "n": r.name.strip(),
                        "k": r.kind,
                        "p": r.provider,
                        "c": r.currency,
                        "b": r.opening_balance,
                        "d": opened,
                        "a": self.actor,
                    }
                    if before:
                        c.execute(
                            text(
                                "UPDATE finance_accounts SET "
                                "name=:n,kind=:k,provider=:p,currency=:c,"
                                "opening_balance=:b,opened_on=:d,revision=revision+1,"
                                "updated_at=now() WHERE id=:id AND scope_id=:s"
                            ),
                            params,
                        )
                    else:
                        c.execute(
                            text(
                                "INSERT INTO "
                                "finance_accounts(id,scope_id,name,kind,provider,curr"
                                "ency,opening_balance,opened_on,created_by) "
                                "VALUES (:id,:s,:n,:k,:p,:c,:b,:d,:a)"
                            ),
                            params,
                        )
                after = self._account(c, ident)
            else:
                if r.id:
                    row = (
                        c.execute(
                            text(
                                "SELECT * FROM finance_transactions WHERE id=:id AND "
                                "scope_id=:s AND NOT deleted"
                            ),
                            {"id": ident, "s": self.scope},
                        )
                        .mappings()
                        .first()
                    )
                    if row is None:
                        raise ValueError("finance.transaction_not_found")
                    before = dict(row)
                    if before["revision"] != r.revision:
                        raise ValueError("finance.revision_conflict")
                    for account_id in (before["account_id"], before["destination_account_id"]):
                        if account_id and self._account(c, account_id)["archived"]:
                            raise ValueError("finance.account_archived")
                if action == "transaction-delete":
                    if before is None:
                        raise ValueError("finance.transaction_not_found")
                    c.execute(
                        text(
                            "UPDATE finance_transactions SET "
                            "deleted=true,revision=revision+1,updated_at=now() WHERE "
                            "id=:id AND scope_id=:s"
                        ),
                        {"id": ident, "s": self.scope},
                    )
                else:
                    account = self._account(c, r.account_id)
                    if account["archived"]:
                        raise ValueError("finance.account_archived")
                    if r.kind not in {"income", "expense", "transfer"} or r.amount <= 0:
                        raise ValueError("finance.invalid_transaction")
                    self._money(r.amount, account["currency"])
                    when = r.occurred_on or today()
                    if when > today():
                        raise ValueError("finance.future_date")
                    if when < account["opened_on"]:
                        raise ValueError("finance.before_opening")
                    if r.kind == "transfer":
                        destination = self._account(c, r.destination_account_id)
                        if destination["id"] == account["id"] or destination["archived"]:
                            raise ValueError("finance.invalid_transfer")
                        if destination["currency"] != account["currency"]:
                            raise ValueError("finance.transfer_currency_mismatch")
                        if when < destination["opened_on"]:
                            raise ValueError("finance.before_opening")
                    elif r.destination_account_id is not None:
                        raise ValueError("finance.invalid_transfer")
                    params = {
                        "id": ident,
                        "s": self.scope,
                        "a": r.account_id,
                        "d": r.destination_account_id,
                        "k": r.kind,
                        "v": r.amount,
                        "c": r.category.strip(),
                        "o": when,
                        "n": r.note.strip(),
                        "p": r.counterparty.strip()
                        if "counterparty" in r.model_fields_set or before is None
                        else before["counterparty"],
                        "u": self.actor,
                    }
                    if before:
                        c.execute(
                            text(
                                "UPDATE finance_transactions SET "
                                "account_id=:a,destination_account_id=:d,kind=:k,"
                                "amount=:v,category=:c,occurred_on=:o,note=:n,counterparty=:p,revisio"
                                "n=revision+1,updated_at=now() WHERE id=:id AND "
                                "scope_id=:s"
                            ),
                            params,
                        )
                    else:
                        c.execute(
                            text(
                                "INSERT INTO "
                                "finance_transactions(id,scope_id,account_id,destinat"
                                "ion_account_id,kind,amount,category,occurred_on,note"
                                ",counterparty,created_by) "
                                "VALUES (:id,:s,:a,:d,:k,:v,:c,:o,:n,:p,:u)"
                            ),
                            params,
                        )
                after = dict(
                    c.execute(
                        text("SELECT * FROM finance_transactions WHERE id=:id AND scope_id=:s"),
                        {"id": ident, "s": self.scope},
                    )
                    .mappings()
                    .one()
                )
            c.execute(
                text(
                    "INSERT INTO "
                    "finance_audit(scope_id,actor_id,entity_id,action,detail) VALUES "
                    "(:s,:a,:id,:x,CAST(:d AS jsonb))"
                ),
                {
                    "s": self.scope,
                    "a": self.actor,
                    "id": ident,
                    "x": action,
                    "d": json.dumps(serial({"before": before, "after": after})),
                },
            )
            result = {"status": "applied", "item": serial(after)}
            return remember(c, self.actor, self.scope, "finance", r.request_id, digest, result)
