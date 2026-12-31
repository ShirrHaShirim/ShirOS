"""Distinguish vocabulary concepts from navigation and preserve their evidence."""

from alembic import op

revision = "0048_music_taxonomy_concepts"
down_revision = "0047_music_image_requests"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("ALTER TABLE music_taxonomy ADD COLUMN concept jsonb NOT NULL DEFAULT '{}'::jsonb")
    op.execute("ALTER TABLE music_taxonomy ADD CONSTRAINT music_taxonomy_concept_object "
               "CHECK (jsonb_typeof(concept)='object')")


def downgrade():
    raise RuntimeError("Concept definitions and source evidence must be retained")
