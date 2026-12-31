"""Complete the rolling-client bridge for early 0043 runtime upgrades."""

from alembic import op

revision = "0044_batch_compat"
down_revision = "0043_write_batches"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Resident runtime maintenance can discover a migration before all clients
    # reload. Reconcile the bridge idempotently for those already-upgraded hosts.
    op.execute("SELECT pg_advisory_xact_lock(73194021)")
    op.execute("""CREATE OR REPLACE FUNCTION allocate_legacy_event_sequence() RETURNS trigger
        LANGUAGE plpgsql AS $$ BEGIN NEW.value=nextval('event_sequence'); RETURN NEW; END $$""")
    op.execute("""DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='legacy_event_sequence') THEN
            CREATE TRIGGER legacy_event_sequence BEFORE UPDATE ON event_clock
            FOR EACH ROW EXECUTE FUNCTION allocate_legacy_event_sequence();
        END IF;
    END $$""")
    op.execute(
        "ALTER TABLE events ALTER COLUMN batch_id SET DEFAULT "
        "COALESCE(NULLIF(current_setting('shiros.batch_id',true),''),"
        "pg_current_xact_id()::text)"
    )


def downgrade() -> None:
    # The final 0043 definition already includes the same bridge. Keep it while
    # returning to 0043; 0043's downgrade owns removal of its sequence dependency.
    pass
