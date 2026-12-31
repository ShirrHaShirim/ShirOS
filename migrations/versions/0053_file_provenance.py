"""Preserve file evidence provenance through folder and filename changes."""

from alembic import op

revision = "0053_file_provenance"
down_revision = "0052_files_personal_finance"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
      CREATE OR REPLACE FUNCTION shiros_file_version() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE writer uuid; strength integer; source_kind text; source_ref text;
      BEGIN
        writer:=coalesce(nullif(current_setting('shiros.file_actor',true),'')::uuid,NEW.created_by);
        SELECT CASE WHEN role IN ('owner','reviewer') THEN 3 ELSE 0 END INTO strength
          FROM local_grants WHERE actor_id=writer AND scope_id=NEW.scope_id;
        strength:=coalesce(nullif(current_setting('shiros.file_evidence_rank',true),'')::integer,strength,0);
        source_kind:=coalesce(nullif(current_setting('shiros.file_origin',true),''),'user_file');
        source_ref:=coalesce(current_setting('shiros.file_source',true),'');
        IF TG_OP='UPDATE' THEN
          IF (NEW.filename,NEW.content,NEW.folder_id,NEW.media_type)
             IS NOT DISTINCT FROM (OLD.filename,OLD.content,OLD.folder_id,OLD.media_type)
          THEN RETURN NEW; END IF;
          INSERT INTO library_file_versions
            (file_id,scope_id,revision,filename,media_type,size,sha256,content,folder_id,created_by,evidence_rank,created_at)
            SELECT OLD.id,OLD.scope_id,OLD.revision,OLD.filename,OLD.media_type,OLD.size,
                   OLD.sha256,OLD.content,OLD.folder_id,OLD.created_by,
                   coalesce((SELECT CASE WHEN g.role IN ('owner','reviewer') THEN 3 ELSE 0 END
                     FROM local_grants g WHERE g.actor_id=OLD.created_by
                     AND g.scope_id=OLD.scope_id),0),OLD.updated_at
            ON CONFLICT DO NOTHING;
          IF NEW.content=OLD.content THEN
            SELECT evidence_rank,origin,source_locator INTO strength,source_kind,source_ref
              FROM library_file_versions WHERE file_id=OLD.id AND scope_id=OLD.scope_id
              AND revision=OLD.revision;
          END IF;
          NEW.revision:=OLD.revision+1; NEW.updated_at:=now();
        END IF;
        INSERT INTO library_file_versions
          (file_id,scope_id,revision,filename,media_type,size,sha256,content,folder_id,created_by,evidence_rank,origin,source_locator)
          VALUES(NEW.id,NEW.scope_id,NEW.revision,NEW.filename,NEW.media_type,NEW.size,
                 NEW.sha256,NEW.content,NEW.folder_id,writer,strength,source_kind,source_ref)
          ON CONFLICT DO NOTHING;
        RETURN NEW;
      END $$;
    """)


def downgrade() -> None:
    # Metadata changes must never turn generated text into independent evidence.
    pass
