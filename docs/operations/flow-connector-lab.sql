-- Disposable test database only. This is not a Broker migration.
-- No access to tenant data, outbox, contact information or provider credentials.
CREATE SCHEMA flow_lab;
REVOKE ALL ON SCHEMA flow_lab FROM PUBLIC;
CREATE TABLE flow_lab.connector_receipts (
 organization_id uuid NOT NULL,
 request_key text NOT NULL CHECK(request_key ~ '^jrc-v1-[0-9a-f]{64}$'),
 operation text NOT NULL CHECK(operation ~ '^[a-z][a-z0-9_.-]{1,63}$'),
 request_hash text NOT NULL CHECK(request_hash ~ '^[0-9a-f]{64}$'),
 attempt_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','UNKNOWN','CONFIRMED')),
 reference text CHECK(reference ~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,99}$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK((status='CONFIRMED')=(reference IS NOT NULL)),
 PRIMARY KEY (organization_id,request_key)
);
ALTER TABLE flow_lab.connector_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE flow_lab.connector_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY receipt_read ON flow_lab.connector_receipts FOR SELECT TO jrc_app
 USING (organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid);
CREATE POLICY receipt_reserve ON flow_lab.connector_receipts FOR INSERT TO jrc_app
 WITH CHECK (organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid AND status='PENDING');
CREATE POLICY receipt_close ON flow_lab.connector_receipts FOR UPDATE TO jrc_app
 USING (organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid AND status='PENDING')
 WITH CHECK (organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid AND status IN ('UNKNOWN','CONFIRMED'));
REVOKE ALL ON flow_lab.connector_receipts FROM PUBLIC;
GRANT USAGE ON SCHEMA flow_lab TO jrc_app;
GRANT SELECT,INSERT (organization_id,request_key,operation,request_hash,attempt_id),UPDATE (status,reference,updated_at)
 ON flow_lab.connector_receipts TO jrc_app;
