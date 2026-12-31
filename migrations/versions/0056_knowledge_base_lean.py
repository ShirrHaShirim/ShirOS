"""Academic & work knowledge base, file edit summaries, and Lean 4 formal verification ledger."""

from alembic import op

revision = "0056_knowledge_base_lean"
down_revision = "0055_finance_counterparty"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
      ALTER TABLE client_capability_grants
        DROP CONSTRAINT client_capability_grants_capability_check;
      ALTER TABLE client_capability_grants ADD CHECK
        (capability IN (
          'music_write','art_write','file_write','finance_write','kb_write','lean_verify'
        ));

      ALTER TABLE library_file_versions
        ADD COLUMN IF NOT EXISTS edit_summary text NOT NULL DEFAULT '';

      CREATE OR REPLACE FUNCTION shiros_file_version() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE writer uuid; strength integer; source_kind text; source_ref text; summary_note text;
      BEGIN
        writer:=coalesce(nullif(current_setting('shiros.file_actor',true),'')::uuid,NEW.created_by);
        SELECT CASE WHEN role IN ('owner','reviewer') THEN 3 ELSE 0 END INTO strength
          FROM local_grants WHERE actor_id=writer AND scope_id=NEW.scope_id;
        strength:=coalesce(nullif(current_setting('shiros.file_evidence_rank',true),'')::integer,strength,0);
        source_kind:=coalesce(nullif(current_setting('shiros.file_origin',true),''),'user_file');
        source_ref:=coalesce(current_setting('shiros.file_source',true),'');
        summary_note:=coalesce(current_setting('shiros.file_summary',true),'');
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
          (file_id,scope_id,revision,filename,media_type,size,sha256,content,folder_id,created_by,evidence_rank,origin,source_locator,edit_summary)
          VALUES(NEW.id,NEW.scope_id,NEW.revision,NEW.filename,NEW.media_type,NEW.size,
                 NEW.sha256,NEW.content,NEW.folder_id,writer,strength,source_kind,source_ref,summary_note)
          ON CONFLICT DO NOTHING;
        RETURN NEW;
      END $$;

      CREATE TABLE kb_projects (
        id uuid PRIMARY KEY,
        scope_id uuid NOT NULL,
        parent_id uuid,
        slug varchar(120) NOT NULL DEFAULT '',
        name varchar(160) NOT NULL,
        english_name varchar(160) NOT NULL DEFAULT '',
        category text NOT NULL DEFAULT 'academic'
          CHECK(category IN ('academic','work','reference')),
        status text NOT NULL DEFAULT 'active'
          CHECK(status IN ('active','paused','completed','archived')),
        description text NOT NULL DEFAULT '',
        lean_workspace varchar(120) NOT NULL DEFAULT '',
        metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        revision integer NOT NULL DEFAULT 1 CHECK(revision > 0),
        deleted boolean NOT NULL DEFAULT false,
        created_by uuid NOT NULL REFERENCES local_identities(id),
        updated_by uuid NOT NULL REFERENCES local_identities(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(id, scope_id),
        FOREIGN KEY(parent_id, scope_id) REFERENCES kb_projects(id, scope_id) ON DELETE SET NULL,
        CHECK(parent_id IS DISTINCT FROM id)
      );
      CREATE INDEX kb_projects_scope_browse
        ON kb_projects(scope_id, category, updated_at DESC) WHERE NOT deleted;

      CREATE TABLE kb_entries (
        id uuid PRIMARY KEY,
        scope_id uuid NOT NULL,
        project_id uuid,
        kind text NOT NULL CHECK(kind IN (
          'concept','definition','axiom','lemma','proposition','theorem','corollary',
          'conjecture','proof','example','counterexample','remark','problem','method',
          'paper','reading_note','work_note','design_doc','decision','idea'
        )),
        code varchar(80) NOT NULL DEFAULT '',
        title varchar(250) NOT NULL,
        english_name varchar(250) NOT NULL DEFAULT '',
        summary text NOT NULL DEFAULT '',
        body text NOT NULL DEFAULT '',
        status text NOT NULL DEFAULT 'draft'
          CHECK(status IN ('draft','working','review','verified','archived')),
        epistemic_level text NOT NULL DEFAULT 'E0'
          CHECK(epistemic_level IN ('E0','E1','E2','E3','E4','E5')),
        tags jsonb NOT NULL DEFAULT '[]'::jsonb,
        metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        lean_code text NOT NULL DEFAULT '',
        lean_file_id uuid REFERENCES library_files(id) ON DELETE SET NULL,
        lean_status text NOT NULL DEFAULT 'none'
          CHECK(lean_status IN ('none','pending','verified','sorry','failed','timeout')),
        last_lean_run_id uuid,
        revision integer NOT NULL DEFAULT 1 CHECK(revision > 0),
        deleted boolean NOT NULL DEFAULT false,
        created_by uuid NOT NULL REFERENCES local_identities(id),
        updated_by uuid NOT NULL REFERENCES local_identities(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(id, scope_id),
        FOREIGN KEY(project_id, scope_id) REFERENCES kb_projects(id, scope_id) ON DELETE SET NULL
      );
      CREATE INDEX kb_entries_scope_project
        ON kb_entries(scope_id, project_id, updated_at DESC) WHERE NOT deleted;
      CREATE INDEX kb_entries_scope_kind
        ON kb_entries(scope_id, kind, updated_at DESC) WHERE NOT deleted;
      CREATE INDEX kb_entries_scope_lean
        ON kb_entries(scope_id, lean_status) WHERE NOT deleted;

      CREATE TABLE kb_entry_revisions (
        entry_id uuid NOT NULL,
        scope_id uuid NOT NULL,
        revision integer NOT NULL CHECK(revision > 0),
        project_id uuid,
        kind text NOT NULL,
        code varchar(80) NOT NULL DEFAULT '',
        title varchar(250) NOT NULL,
        english_name varchar(250) NOT NULL DEFAULT '',
        summary text NOT NULL DEFAULT '',
        body text NOT NULL DEFAULT '',
        status text NOT NULL,
        epistemic_level text NOT NULL,
        tags jsonb NOT NULL DEFAULT '[]'::jsonb,
        metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        lean_code text NOT NULL DEFAULT '',
        lean_file_id uuid,
        change_note text NOT NULL DEFAULT '',
        actor_id uuid NOT NULL REFERENCES local_identities(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(entry_id, revision),
        FOREIGN KEY(entry_id, scope_id) REFERENCES kb_entries(id, scope_id) ON DELETE CASCADE
      );
      CREATE TRIGGER immutable_kb_entry_revisions BEFORE UPDATE OR DELETE ON kb_entry_revisions
        FOR EACH ROW EXECUTE FUNCTION shiros_immutable_history();

      CREATE TABLE kb_relations (
        id uuid PRIMARY KEY,
        scope_id uuid NOT NULL,
        source_entry_id uuid NOT NULL,
        target_entry_id uuid NOT NULL,
        relation_type text NOT NULL CHECK(relation_type IN (
          'depends_on','proves','generalizes','specializes','equivalent_to',
          'contradicts','counterexample_of','cites','discusses','supersedes','related_to'
        )),
        note text NOT NULL DEFAULT '',
        created_by uuid NOT NULL REFERENCES local_identities(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        FOREIGN KEY(source_entry_id, scope_id)
          REFERENCES kb_entries(id, scope_id) ON DELETE CASCADE,
        FOREIGN KEY(target_entry_id, scope_id)
          REFERENCES kb_entries(id, scope_id) ON DELETE CASCADE,
        CHECK(source_entry_id <> target_entry_id),
        UNIQUE(scope_id, source_entry_id, target_entry_id, relation_type)
      );
      CREATE INDEX kb_relations_source ON kb_relations(scope_id, source_entry_id);
      CREATE INDEX kb_relations_target ON kb_relations(scope_id, target_entry_id);

      CREATE TABLE kb_links (
        id uuid PRIMARY KEY,
        scope_id uuid NOT NULL,
        entry_id uuid,
        project_id uuid,
        target_kind text NOT NULL CHECK(target_kind IN ('file','memory','art','music','url')),
        target_id uuid,
        target_revision integer,
        target_locator text NOT NULL DEFAULT '',
        label varchar(250) NOT NULL DEFAULT '',
        role varchar(80) NOT NULL DEFAULT 'reference',
        created_by uuid NOT NULL REFERENCES local_identities(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        CHECK((entry_id IS NOT NULL) OR (project_id IS NOT NULL)),
        FOREIGN KEY(entry_id, scope_id) REFERENCES kb_entries(id, scope_id) ON DELETE CASCADE,
        FOREIGN KEY(project_id, scope_id) REFERENCES kb_projects(id, scope_id) ON DELETE CASCADE
      );
      CREATE INDEX kb_links_entry ON kb_links(scope_id, entry_id) WHERE entry_id IS NOT NULL;
      CREATE INDEX kb_links_project ON kb_links(scope_id, project_id) WHERE project_id IS NOT NULL;
      CREATE INDEX kb_links_target ON kb_links(scope_id, target_kind, target_id)
        WHERE target_id IS NOT NULL;

      CREATE TABLE lean_verifications (
        id uuid PRIMARY KEY,
        scope_id uuid NOT NULL,
        actor_id uuid NOT NULL REFERENCES local_identities(id),
        client varchar(80) NOT NULL DEFAULT 'local',
        kb_entry_id uuid,
        file_id uuid,
        file_revision integer,
        title varchar(250) NOT NULL DEFAULT '',
        code text NOT NULL,
        code_sha256 text NOT NULL,
        toolchain text NOT NULL DEFAULT '',
        workspace varchar(120) NOT NULL DEFAULT 'standalone',
        status text NOT NULL CHECK(status IN (
          'verified','sorry','failed','timeout','unavailable','rejected'
        )),
        exit_code integer,
        duration_ms integer NOT NULL DEFAULT 0,
        has_sorry boolean NOT NULL DEFAULT false,
        has_custom_axioms boolean NOT NULL DEFAULT false,
        diagnostics jsonb NOT NULL DEFAULT '[]'::jsonb,
        axioms jsonb NOT NULL DEFAULT '{}'::jsonb,
        theorem_names jsonb NOT NULL DEFAULT '[]'::jsonb,
        stdout text NOT NULL DEFAULT '',
        stderr text NOT NULL DEFAULT '',
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX lean_verifications_scope_recent
        ON lean_verifications(scope_id, created_at DESC, id);
      CREATE INDEX lean_verifications_entry
        ON lean_verifications(scope_id, kb_entry_id, created_at DESC)
        WHERE kb_entry_id IS NOT NULL;
      CREATE INDEX lean_verifications_file
        ON lean_verifications(scope_id, file_id, created_at DESC)
        WHERE file_id IS NOT NULL;
      CREATE TRIGGER immutable_lean_verifications BEFORE UPDATE OR DELETE ON lean_verifications
        FOR EACH ROW EXECUTE FUNCTION shiros_immutable_history();

      CREATE TABLE kb_audit (
        id bigserial PRIMARY KEY,
        scope_id uuid NOT NULL,
        actor_id uuid NOT NULL,
        entity_id uuid NOT NULL,
        action text NOT NULL,
        detail jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TRIGGER immutable_kb_audit BEFORE UPDATE OR DELETE ON kb_audit
        FOR EACH ROW EXECUTE FUNCTION shiros_immutable_history();
    """)


def downgrade() -> None:
    raise RuntimeError("Knowledge base and formal verification history require forward migrations")
