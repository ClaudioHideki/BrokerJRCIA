-- Private admission for inbound QR group mirrors. No change to existing selections.
-- Acquire the FK parent locks up front. The caller's transaction rolls back on 55P03.
SET LOCAL lock_timeout='1s';
LOCK TABLE chatwoot_connections,chatwoot_onboarding_operations,whatsapp_group_catalogs IN SHARE ROW EXCLUSIVE MODE NOWAIT;
CREATE TABLE whatsapp_group_ingress_policies (
 organization_id uuid NOT NULL, onboarding_id uuid NOT NULL, channel_id uuid NOT NULL,
 integration_id uuid NOT NULL, instance_id uuid NOT NULL, account_id bigint NOT NULL, inbox_id bigint NOT NULL,
 destination_revision integer NOT NULL, credential_revision integer NOT NULL,
 identity_revision bigint NOT NULL, identity_fingerprint text NOT NULL CHECK(identity_fingerprint ~ '^[0-9a-f]{64}$'),
 health_revision integer NOT NULL, approved_fingerprint text NOT NULL CHECK(approved_fingerprint ~ '^[0-9a-f]{64}$'),
 PRIMARY KEY(organization_id,onboarding_id),
 FOREIGN KEY(organization_id,onboarding_id) REFERENCES chatwoot_onboarding_operations(organization_id,id) ON DELETE CASCADE,
 FOREIGN KEY(organization_id,integration_id,channel_id) REFERENCES chatwoot_connections(organization_id,id,channel_id) ON DELETE CASCADE
);
CREATE INDEX group_ingress_connection ON whatsapp_group_ingress_policies(organization_id,integration_id,channel_id);
CREATE TABLE whatsapp_group_ingress_exclusions (
 organization_id uuid NOT NULL, channel_id uuid NOT NULL, identity_revision bigint NOT NULL,
 identity_fingerprint text NOT NULL CHECK(identity_fingerprint ~ '^[0-9a-f]{64}$'),
 group_jid text NOT NULL CHECK(length(group_jid)<=128 AND group_jid ~ '^[0-9]+(-[0-9]+)?@g[.]us$'),
 PRIMARY KEY(organization_id,channel_id,identity_revision,identity_fingerprint,group_jid),
 FOREIGN KEY(organization_id,channel_id) REFERENCES whatsapp_group_catalogs(organization_id,channel_id) ON DELETE CASCADE
);
ALTER TABLE whatsapp_group_ingress_policies OWNER TO jrc_migrator;
ALTER TABLE whatsapp_group_ingress_exclusions OWNER TO jrc_migrator;
ALTER TABLE whatsapp_group_ingress_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_group_ingress_policies FORCE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_group_ingress_exclusions ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_group_ingress_exclusions FORCE ROW LEVEL SECURITY;
CREATE POLICY group_ingress_tenant ON whatsapp_group_ingress_policies TO jrc_app
 USING(organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid)
 WITH CHECK(organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid);
CREATE POLICY group_ingress_tenant ON whatsapp_group_ingress_exclusions TO jrc_app
 USING(organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid)
 WITH CHECK(organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid);
CREATE POLICY lifecycle_migrator ON whatsapp_group_ingress_policies TO jrc_migrator USING(true) WITH CHECK(true);
CREATE POLICY lifecycle_migrator ON whatsapp_group_ingress_exclusions TO jrc_migrator USING(true) WITH CHECK(true);
CREATE TRIGGER lifecycle_group_ingress_policy_block BEFORE INSERT ON whatsapp_group_ingress_policies
 FOR EACH ROW EXECUTE FUNCTION lifecycle_reject_channel_write();
CREATE TRIGGER lifecycle_group_ingress_exclusion_block BEFORE INSERT ON whatsapp_group_ingress_exclusions
 FOR EACH ROW EXECUTE FUNCTION lifecycle_reject_channel_write();
-- Parent cascades cover channel/instance removal and onboarding cleanup.
INSERT INTO lifecycle_purge_catalogue(table_name) VALUES('whatsapp_group_ingress_policies'),('whatsapp_group_ingress_exclusions');
REVOKE ALL ON whatsapp_group_ingress_policies,whatsapp_group_ingress_exclusions FROM PUBLIC,jrc_auth;
GRANT SELECT,INSERT ON whatsapp_group_ingress_policies TO jrc_app;
GRANT SELECT,INSERT,DELETE ON whatsapp_group_ingress_exclusions TO jrc_app;
