"""Versioned agent file writes and an independent personal finance ledger."""

from alembic import op

revision = "0052_files_personal_finance"
down_revision = "0051_browse_indexes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
      ALTER TABLE client_capability_grants
        DROP CONSTRAINT client_capability_grants_capability_check;
      ALTER TABLE client_capability_grants ADD CHECK
        (capability IN ('music_write','art_write','file_write','finance_write'));
      ALTER TABLE library_files ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK(revision>0);
      CREATE TABLE library_file_versions (
        file_id uuid NOT NULL REFERENCES library_files(id) ON DELETE CASCADE,
        scope_id uuid NOT NULL, revision integer NOT NULL,
        filename text NOT NULL,media_type text NOT NULL,size bigint NOT NULL,
        sha256 text NOT NULL,content bytea NOT NULL,folder_id uuid,
        created_by uuid NOT NULL REFERENCES local_identities(id),
        evidence_rank integer NOT NULL DEFAULT 0 CHECK(evidence_rank BETWEEN 0 AND 3),
        origin text NOT NULL DEFAULT 'user_file',source_locator text NOT NULL DEFAULT '',
        created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(file_id,revision)
      );
      CREATE FUNCTION shiros_file_version() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE writer uuid; strength integer;
      BEGIN
        writer:=coalesce(nullif(current_setting('shiros.file_actor',true),'')::uuid,NEW.created_by);
        SELECT CASE WHEN role IN ('owner','reviewer') THEN 3 ELSE 0 END INTO strength
          FROM local_grants WHERE actor_id=writer AND scope_id=NEW.scope_id;
        strength:=coalesce(nullif(current_setting('shiros.file_evidence_rank',true),'')::integer,strength,0);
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
          NEW.revision:=OLD.revision+1; NEW.updated_at:=now();
        END IF;
        INSERT INTO library_file_versions
          (file_id,scope_id,revision,filename,media_type,size,sha256,content,folder_id,created_by,evidence_rank,origin,source_locator)
          VALUES(NEW.id,NEW.scope_id,NEW.revision,NEW.filename,NEW.media_type,NEW.size,
                 NEW.sha256,NEW.content,NEW.folder_id,writer,strength,
                 coalesce(nullif(current_setting('shiros.file_origin',true),''),'user_file'),
                 coalesce(current_setting('shiros.file_source',true),'')) ON CONFLICT DO NOTHING;
        RETURN NEW;
      END $$;
      CREATE TRIGGER file_version BEFORE UPDATE ON library_files
        FOR EACH ROW EXECUTE FUNCTION shiros_file_version();
      CREATE TRIGGER file_initial_version AFTER INSERT ON library_files
        FOR EACH ROW EXECUTE FUNCTION shiros_file_version();
      CREATE TRIGGER immutable_file_version BEFORE UPDATE ON library_file_versions
        FOR EACH ROW EXECUTE FUNCTION shiros_immutable_history();
      CREATE TABLE personal_write_receipts (
        actor_id uuid NOT NULL,scope_id uuid NOT NULL,domain text NOT NULL,
        request_id uuid NOT NULL,payload_hash text NOT NULL,result jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(actor_id,scope_id,domain,request_id)
      );
      CREATE TABLE finance_accounts (
        id uuid PRIMARY KEY,scope_id uuid NOT NULL,name varchar(100) NOT NULL,
        kind text NOT NULL CHECK(kind IN ('cash','bank','debit','credit','wallet','other')),
        provider varchar(40) NOT NULL DEFAULT '',currency varchar(3) NOT NULL,
        opening_balance numeric(20,4) NOT NULL DEFAULT 0,opened_on date NOT NULL,
        revision integer NOT NULL DEFAULT 1,archived boolean NOT NULL DEFAULT false,
        created_by uuid NOT NULL REFERENCES local_identities(id),
        created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(id,scope_id)
      );
      CREATE TABLE finance_transactions (
        id uuid PRIMARY KEY,scope_id uuid NOT NULL,account_id uuid NOT NULL,
        destination_account_id uuid,
        kind text NOT NULL CHECK(kind IN ('income','expense','transfer')),
        amount numeric(20,4) NOT NULL CHECK(amount>0),category varchar(80) NOT NULL DEFAULT '',
        occurred_on date NOT NULL,note text NOT NULL DEFAULT '',revision integer NOT NULL DEFAULT 1,
        deleted boolean NOT NULL DEFAULT false,
        created_by uuid NOT NULL REFERENCES local_identities(id),
        created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
        FOREIGN KEY(account_id,scope_id) REFERENCES finance_accounts(id,scope_id),
        FOREIGN KEY(destination_account_id,scope_id) REFERENCES finance_accounts(id,scope_id),
        CHECK((kind='transfer')=(destination_account_id IS NOT NULL)),
        CHECK(destination_account_id IS DISTINCT FROM account_id)
      );
      CREATE INDEX finance_transactions_browse ON finance_transactions(scope_id,occurred_on DESC,id)
        WHERE NOT deleted;
      CREATE TABLE finance_audit (
        id bigserial PRIMARY KEY,scope_id uuid NOT NULL,actor_id uuid NOT NULL,
        entity_id uuid NOT NULL,action text NOT NULL,detail jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TRIGGER immutable_finance_audit BEFORE UPDATE OR DELETE ON finance_audit
        FOR EACH ROW EXECUTE FUNCTION shiros_immutable_history();
    """)


def downgrade() -> None:
    raise RuntimeError("Personal files and financial history require forward migrations")
