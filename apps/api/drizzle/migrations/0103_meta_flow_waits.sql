CREATE TABLE meta_flow_waits (
 id uuid PRIMARY KEY,
 organization_id uuid NOT NULL,
 connection_id uuid NOT NULL,
 sender_hash text NOT NULL,
 node_id text NOT NULL,
 response_field text NOT NULL,
 deadline timestamptz NOT NULL,
 receipt_hash text,
 UNIQUE(organization_id,connection_id,receipt_hash),
 FOREIGN KEY(organization_id,connection_id) REFERENCES meta_connections(organization_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX meta_flow_pending ON meta_flow_waits(organization_id,connection_id,sender_hash) WHERE receipt_hash IS NULL;
ALTER TABLE meta_flow_waits ENABLE ROW LEVEL SECURITY;
ALTER TABLE meta_flow_waits FORCE ROW LEVEL SECURITY;
CREATE POLICY meta_flow_tenant ON meta_flow_waits TO jrc_app USING (organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid)
 WITH CHECK (organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid);
CREATE POLICY lifecycle_migrator ON meta_flow_waits TO jrc_migrator USING(true) WITH CHECK(true);
GRANT SELECT,INSERT,DELETE,UPDATE(receipt_hash) ON meta_flow_waits TO jrc_app;
INSERT INTO lifecycle_purge_catalogue(table_name) VALUES('meta_flow_waits');
