"""Durable, actor-scoped image upload receipts."""

from alembic import op

revision = "0047_music_image_requests"
down_revision = "0046_content_review"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""CREATE TABLE music_image_requests (
      scope_id uuid NOT NULL, actor_id uuid NOT NULL, request_id uuid NOT NULL,
      payload_hash text NOT NULL, object_id uuid NOT NULL,
      status text NOT NULL CHECK(status IN ('processing','succeeded','pending_review','failed')),
      result jsonb, error_code text, timings jsonb NOT NULL DEFAULT '{}'::jsonb,
      started_at timestamptz NOT NULL DEFAULT now(),
      finished_at timestamptz, PRIMARY KEY(scope_id,actor_id,request_id))""")


def downgrade():
    raise RuntimeError("Upload receipts must be retained; roll back code instead")
