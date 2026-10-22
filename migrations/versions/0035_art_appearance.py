"""Three appearance choices; retain dark selections and normalize retired palettes."""

from alembic import op

revision = "0035_art_appearance"
down_revision = "0034_music_performance"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE workspace_preferences DROP CONSTRAINT workspace_preferences_theme_check"
    )
    op.execute(
        "UPDATE workspace_preferences SET theme='white' "
        "WHERE theme IN ('ivory','forest','lapis','plum')"
    )
    op.execute(
        "ALTER TABLE workspace_preferences ALTER COLUMN theme SET DEFAULT 'white'"
    )
    op.execute(
        "ALTER TABLE workspace_preferences ADD CONSTRAINT workspace_preferences_theme_check "
        "CHECK(theme IN ('white','graphite','neumorphic'))"
    )


def downgrade() -> None:
    raise RuntimeError("Use a forward migration to preserve appearance selections.")
