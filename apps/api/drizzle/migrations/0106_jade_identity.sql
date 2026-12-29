-- One challenge per live wait. Keep only keyed digests of the contact and ERP reference.
SET LOCAL lock_timeout='1s';
CREATE TABLE jade_identity_challenges (
  organization_id uuid NOT NULL,
  channel_id uuid NOT NULL,
  conversation_id uuid NOT NULL,
  cycle_id uuid NOT NULL,
  execution_id uuid NOT NULL,
  wait_id uuid NOT NULL,
  purpose text NOT NULL CHECK(purpose IN ('SUPPORT','BILLING')),
  token_hash text NOT NULL CHECK(token_hash ~ '^[A-Za-z0-9_-]{43}$'),
  sender_hash text NOT NULL CHECK(sender_hash ~ '^[A-Za-z0-9_-]{43}$'),
  customer_hash text NOT NULL CHECK(customer_hash ~ '^[A-Za-z0-9_-]{43}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  claimed_at timestamptz,
  completed_at timestamptz,
  PRIMARY KEY(organization_id,token_hash),
  UNIQUE(organization_id,execution_id,wait_id),
  FOREIGN KEY(organization_id,channel_id,conversation_id)
    REFERENCES messaging_conversations(organization_id,channel_id,id) ON DELETE CASCADE,
  CHECK(expires_at>created_at AND expires_at<=created_at+interval '11 minutes'),
  CHECK(claimed_at IS NULL OR claimed_at<expires_at),
  CHECK(completed_at IS NULL OR (claimed_at IS NOT NULL AND completed_at>=claimed_at AND completed_at<expires_at))
);
CREATE INDEX jade_identity_expiry ON jade_identity_challenges(organization_id,expires_at);
ALTER TABLE jade_identity_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE jade_identity_challenges FORCE ROW LEVEL SECURITY;
CREATE POLICY jade_identity_tenant ON jade_identity_challenges TO jrc_app
  USING (organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid)
  WITH CHECK (organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid);
CREATE POLICY lifecycle_migrator ON jade_identity_challenges TO jrc_migrator USING(true) WITH CHECK(true);
REVOKE ALL ON jade_identity_challenges FROM PUBLIC,jrc_auth,jrc_platform,jrc_app;
GRANT SELECT,INSERT,UPDATE(claimed_at,completed_at) ON jade_identity_challenges TO jrc_app;
INSERT INTO lifecycle_purge_catalogue(table_name) VALUES('jade_identity_challenges');
--> statement-breakpoint
-- Never repeat an uncertain business effect, even if a second confirmation is issued.
CREATE TABLE jade_operation_receipts (
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  confirmation_id uuid NOT NULL,
  operation text NOT NULL CHECK(operation IN ('BTV_SECOND_COPY','KSYS_CREATE_TICKET')),
  business_hash text NOT NULL CHECK(business_hash ~ '^[a-f0-9]{64}$'),
  request_hash text NOT NULL CHECK(request_hash ~ '^[a-f0-9]{64}$'),
  attempt_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','CONFIRMED','UNKNOWN')),
  reference text CHECK(reference ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  settled_at timestamptz,
  PRIMARY KEY(organization_id,confirmation_id),
  UNIQUE(organization_id,business_hash),
  CHECK((status='CONFIRMED')=(reference IS NOT NULL)),
  CHECK((status='PENDING')=(settled_at IS NULL))
);
ALTER TABLE jade_operation_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE jade_operation_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY jade_receipts_tenant ON jade_operation_receipts TO jrc_app
  USING (organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid)
  WITH CHECK (organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid);
CREATE POLICY lifecycle_migrator ON jade_operation_receipts TO jrc_migrator USING(true) WITH CHECK(true);
REVOKE ALL ON jade_operation_receipts FROM PUBLIC,jrc_auth,jrc_platform,jrc_app;
GRANT SELECT,INSERT,UPDATE(status,reference,settled_at) ON jade_operation_receipts TO jrc_app;
INSERT INTO lifecycle_purge_catalogue(table_name) VALUES('jade_operation_receipts');
--> statement-breakpoint
-- A worker may confirm one message for this exact wait. No CPF, CNPJ, bearer token or phone is retained.
CREATE TABLE jade_identity_results (
  organization_id uuid NOT NULL,
  channel_id uuid NOT NULL,
  conversation_id uuid NOT NULL,
  cycle_id uuid NOT NULL,
  execution_id uuid NOT NULL,
  wait_id uuid NOT NULL,
  purpose text NOT NULL CHECK(purpose IN ('SUPPORT','BILLING')),
  customer_ref text NOT NULL CHECK(customer_ref ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$'),
  expires_at timestamptz NOT NULL,
  selected_charge_ref text CHECK(selected_charge_ref ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$'),
  confirmation_message_id uuid,
  PRIMARY KEY(organization_id,execution_id,wait_id,purpose),
  UNIQUE(organization_id,confirmation_message_id),
  FOREIGN KEY(organization_id,execution_id,wait_id)
    REFERENCES jade_identity_challenges(organization_id,execution_id,wait_id) ON DELETE CASCADE,
  FOREIGN KEY(organization_id,channel_id,conversation_id)
    REFERENCES messaging_conversations(organization_id,channel_id,id) ON DELETE CASCADE
);
CREATE INDEX jade_identity_results_expiry ON jade_identity_results(organization_id,expires_at);
ALTER TABLE jade_identity_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE jade_identity_results FORCE ROW LEVEL SECURITY;
CREATE POLICY jade_results_tenant ON jade_identity_results TO jrc_app
  USING (organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid)
  WITH CHECK (organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid);
CREATE POLICY lifecycle_migrator ON jade_identity_results TO jrc_migrator USING(true) WITH CHECK(true);
REVOKE ALL ON jade_identity_results FROM PUBLIC,jrc_auth,jrc_platform,jrc_app;
GRANT SELECT,INSERT,UPDATE(confirmation_message_id,selected_charge_ref) ON jade_identity_results TO jrc_app;
INSERT INTO lifecycle_purge_catalogue(table_name) VALUES('jade_identity_results');
