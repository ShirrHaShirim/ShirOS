"""Independent library privacy modes and protected art review candidates."""

from alembic import op

revision = "0046_content_review"
down_revision = "0045_knowledge_art_bindings"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_constraint("candidate_states_reason_code_check", "candidate_states", type_="check")
    op.create_check_constraint(
        "candidate_states_reason_code_check",
        "candidate_states",
        "reason_code IN ('manual_stage','manual_edit','manual_approve','manual_reject',"
        "'source_revoked','model_proposal','auto_approve_ordinary_v1',"
        "'requires_sensitive_review','requires_uncertain_review',"
        "'library_review_off','local_ai_ordinary_v2')",
    )

    op.execute("""CREATE TABLE content_review_settings (
      scope_id uuid NOT NULL, library text NOT NULL CHECK(library IN ('art','memory')),
      mode text NOT NULL CHECK(mode IN ('off','manual','local_ai')),
      revision integer NOT NULL CHECK(revision>0),
      actor_id uuid NOT NULL REFERENCES local_identities(id),
      PRIMARY KEY(scope_id,library))""")
    op.execute("""CREATE TABLE art_review_candidates (
      id uuid PRIMARY KEY, scope_id uuid NOT NULL,
      actor_id uuid NOT NULL REFERENCES local_identities(id),
      route text NOT NULL, action text NOT NULL, domain text NOT NULL,
      object_id uuid, title text NOT NULL, payload jsonb NOT NULL, before_state jsonb NOT NULL,
      delta jsonb NOT NULL, reasons jsonb NOT NULL, reviewer jsonb NOT NULL,
      input_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(scope_id,actor_id,input_hash))""")
    op.execute("""CREATE TABLE art_review_states (
      id uuid PRIMARY KEY, candidate_id uuid NOT NULL REFERENCES art_review_candidates(id),
      revision integer NOT NULL CHECK(revision>0), status text NOT NULL
        CHECK(status IN ('pending','approved','rejected')),
      actor_id uuid NOT NULL REFERENCES local_identities(id), result jsonb,
      created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(candidate_id,revision))""")
    op.execute("""CREATE TABLE content_review_setting_history (
      id uuid PRIMARY KEY, scope_id uuid NOT NULL, library text NOT NULL,
      mode text NOT NULL, revision integer NOT NULL, actor_id uuid NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now())""")
    op.execute("""CREATE TABLE content_review_decisions (
      id uuid PRIMARY KEY, scope_id uuid NOT NULL, subject_id uuid NOT NULL,
      library text NOT NULL, decision jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now())""")
    for table in (
        "art_review_candidates",
        "art_review_states",
        "content_review_setting_history",
        "content_review_decisions",
    ):
        op.execute(f"""CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON {table}
          FOR EACH ROW EXECUTE FUNCTION shiros_immutable_history()""")


def downgrade() -> None:
    raise RuntimeError(
        "Review histories require a forward migration; roll back code with tables retained."
    )
