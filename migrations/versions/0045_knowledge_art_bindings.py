"""Associate existing art catalogues with governed domains; retain music bindings."""

from alembic import op

revision = "0045_knowledge_art_bindings"
down_revision = "0044_batch_compat"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""CREATE TABLE knowledge_art_bindings (
      scope_id uuid NOT NULL, domain_id uuid NOT NULL, art_type text NOT NULL,
      PRIMARY KEY(scope_id,art_type),
      FOREIGN KEY(domain_id,scope_id) REFERENCES knowledge_domains(id,scope_id),
      CHECK(art_type IN
        ('literature','film','painting','sculpture','photography','architecture','stage'))
    )""")


def downgrade() -> None:
    op.execute("DROP TABLE knowledge_art_bindings")
