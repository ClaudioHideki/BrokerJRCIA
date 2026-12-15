CREATE TABLE meta_inboxes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
 name varchar(100) NOT NULL CHECK (name=btrim(name) AND name<>''),
 connection_id uuid,
 UNIQUE (organization_id, connection_id),
 FOREIGN KEY (organization_id,connection_id) REFERENCES meta_connections(organization_id,id) ON DELETE SET NULL (connection_id)
);
CREATE UNIQUE INDEX meta_inboxes_name ON meta_inboxes(organization_id,lower(name));
ALTER TABLE meta_inboxes ENABLE ROW LEVEL SECURITY;
ALTER TABLE meta_inboxes FORCE ROW LEVEL SECURITY;
CREATE POLICY meta_inboxes_tenant ON meta_inboxes TO jrc_app
 USING (organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid)
 WITH CHECK (organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid);
GRANT SELECT, INSERT, UPDATE(connection_id) ON meta_inboxes TO jrc_app;
