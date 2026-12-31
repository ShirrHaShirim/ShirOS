"""E0-E5 evidence policy, stability/supersession state and operational logs."""

from alembic import op

revision = "0049_evidence_and_ops_logs"
down_revision = "0048_music_taxonomy_concepts"
branch_labels = None
depends_on = None

LEVELS = (
    "'fact','explicit_statement','derived_fact','pattern',"
    "'inference','hypothesis','model_guess'"
)
STABILITIES = "'permanent','long','phase','transient'"
CATEGORIES = (
    "'batch_report','import_report','continuation_report',"
    "'maintenance_report','technical_report'"
)


def upgrade() -> None:
    op.execute(f"""
        ALTER TABLE memories
            ADD COLUMN IF NOT EXISTS stability text NOT NULL DEFAULT 'long'
                CHECK (stability IN ({STABILITIES})),
            ADD COLUMN IF NOT EXISTS superseded_by uuid,
            ADD COLUMN IF NOT EXISTS disputed boolean NOT NULL DEFAULT false;

        ALTER TABLE memory_candidates
            ADD COLUMN IF NOT EXISTS stability text NOT NULL DEFAULT 'long'
                CHECK (stability IN ({STABILITIES})),
            ADD COLUMN IF NOT EXISTS supersedes_memory_id uuid,
            ADD COLUMN IF NOT EXISTS evidence_meta jsonb NOT NULL DEFAULT '{{}}'::jsonb
                CHECK (jsonb_typeof(evidence_meta) = 'object');

        ALTER TABLE knowledge_versions
            DROP CONSTRAINT IF EXISTS knowledge_versions_evidence_level_check;
        ALTER TABLE knowledge_versions
            ADD CONSTRAINT knowledge_versions_evidence_level_check
                CHECK (evidence_level IN ('model_guess', 'inference'));

        CREATE TABLE IF NOT EXISTS memory_evidence_state (
            scope_id uuid NOT NULL,
            memory_id uuid NOT NULL,
            fact_level text NOT NULL CHECK (fact_level IN ({LEVELS})),
            verified boolean NOT NULL DEFAULT false,
            confidence double precision NOT NULL CHECK (confidence BETWEEN 0 AND 1),
            stability text NOT NULL DEFAULT 'long' CHECK (stability IN ({STABILITIES})),
            superseded_by uuid,
            disputed boolean NOT NULL DEFAULT false,
            evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb
                CHECK (jsonb_typeof(evidence_refs) = 'array'),
            updated_by uuid NOT NULL REFERENCES local_identities(id),
            updated_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (scope_id, memory_id)
        );

        CREATE TABLE IF NOT EXISTS memory_evidence_events (
            id bigserial PRIMARY KEY,
            scope_id uuid NOT NULL,
            memory_id uuid NOT NULL,
            fact_level text NOT NULL CHECK (fact_level IN ({LEVELS})),
            verified boolean NOT NULL DEFAULT false,
            confidence double precision NOT NULL CHECK (confidence BETWEEN 0 AND 1),
            stability text NOT NULL DEFAULT 'long' CHECK (stability IN ({STABILITIES})),
            superseded_by uuid,
            disputed boolean NOT NULL DEFAULT false,
            evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb
                CHECK (jsonb_typeof(evidence_refs) = 'array'),
            reason text NOT NULL DEFAULT '',
            actor_id uuid NOT NULL REFERENCES local_identities(id),
            created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS memory_evidence_events_lookup
            ON memory_evidence_events(scope_id, memory_id, id DESC);

        CREATE TABLE IF NOT EXISTS operational_logs (
            id uuid PRIMARY KEY,
            scope_id uuid NOT NULL,
            memory_id uuid NOT NULL,
            revision_id uuid NOT NULL REFERENCES memories(id),
            source_id uuid NOT NULL REFERENCES sources(id),
            domain text NOT NULL,
            category text NOT NULL CHECK (category IN ({CATEGORIES})),
            title text NOT NULL,
            text text NOT NULL,
            source_records jsonb NOT NULL DEFAULT '[]'::jsonb
                CHECK (jsonb_typeof(source_records) = 'array'),
            evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb
                CHECK (jsonb_typeof(evidence_refs) = 'array'),
            fact_level text NOT NULL CHECK (fact_level IN ({LEVELS})),
            verified boolean NOT NULL DEFAULT false,
            confidence double precision NOT NULL CHECK (confidence BETWEEN 0 AND 1),
            stability text NOT NULL DEFAULT 'permanent'
                CHECK (stability IN ({STABILITIES})),
            observed_at timestamptz NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now(),
            created_by uuid NOT NULL REFERENCES local_identities(id),
            UNIQUE (scope_id, memory_id)
        );
        CREATE INDEX IF NOT EXISTS operational_logs_browse
            ON operational_logs(scope_id, category, observed_at DESC, id);

        CREATE TABLE IF NOT EXISTS operational_log_events (
            id bigserial PRIMARY KEY,
            log_id uuid NOT NULL REFERENCES operational_logs(id),
            scope_id uuid NOT NULL,
            action text NOT NULL CHECK (action IN ('archive_from_memory', 'restore', 'create')),
            restored boolean NOT NULL DEFAULT false,
            actor_id uuid NOT NULL REFERENCES local_identities(id),
            created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS operational_log_events_lookup
            ON operational_log_events(log_id, id DESC);
    """)
    op.execute("""
        DROP TRIGGER IF EXISTS immutable_memory_evidence_events ON memory_evidence_events;
        CREATE TRIGGER immutable_memory_evidence_events
            BEFORE UPDATE OR DELETE ON memory_evidence_events
            FOR EACH ROW EXECUTE FUNCTION shiros_immutable_history();

        DROP TRIGGER IF EXISTS immutable_operational_log_events ON operational_log_events;
        CREATE TRIGGER immutable_operational_log_events
            BEFORE UPDATE OR DELETE ON operational_log_events
            FOR EACH ROW EXECUTE FUNCTION shiros_immutable_history();
    """)
    from shiros.operational_logs import migrate_existing_operational_reports

    migrate_existing_operational_reports(op.get_bind())


def downgrade() -> None:
    raise RuntimeError(
        "Evidence audit events and operational logs require a forward migration; "
        "restore a verified backup instead."
    )
