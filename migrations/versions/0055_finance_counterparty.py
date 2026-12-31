"""Named counterparties on personal ledger entries."""

from alembic import op

revision = "0055_finance_counterparty"
down_revision = "0054_file_origin_columns"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE finance_transactions ADD COLUMN counterparty varchar(200) NOT NULL DEFAULT ''"
    )


def downgrade() -> None:
    op.execute("ALTER TABLE finance_transactions DROP COLUMN counterparty")
