-- Granting publication never grants channel cutover, credentials or runtime controls.
SET LOCAL lock_timeout='1s';
CREATE TABLE flow_author_grants (
 organization_id uuid NOT NULL,
 user_id uuid NOT NULL,
 policy jsonb NOT NULL CHECK (jsonb_typeof(policy)='object'
   AND policy ?& ARRAY['permission','revision']
   AND policy->>'permission' IN ('READ','EDIT','PUBLISH')
   AND jsonb_typeof(policy->'revision')='number'
   AND policy->>'revision' ~ '^[1-9][0-9]{0,8}$'),
 PRIMARY KEY (organization_id,user_id),
 FOREIGN KEY (organization_id,user_id) REFERENCES memberships(organization_id,user_id) ON DELETE CASCADE
);
ALTER TABLE flow_author_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE flow_author_grants FORCE ROW LEVEL SECURITY;
CREATE POLICY flow_author_tenant ON flow_author_grants TO jrc_app
 USING (organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid)
 WITH CHECK (organization_id=NULLIF(current_setting('app.organization_id',true),'')::uuid);
CREATE POLICY lifecycle_migrator ON flow_author_grants TO jrc_migrator USING(true) WITH CHECK(true);
REVOKE ALL ON flow_author_grants FROM PUBLIC,jrc_auth,jrc_platform,jrc_app;
GRANT SELECT,INSERT,UPDATE(policy) ON flow_author_grants TO jrc_app;
INSERT INTO lifecycle_purge_catalogue(table_name) VALUES ('flow_author_grants');
--> statement-breakpoint
-- Never resurrect an operator's grants after demotion or membership suspension.
CREATE FUNCTION clear_flow_author_grant() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 UPDATE public.flow_author_grants SET policy=jsonb_build_object('permission','READ','revision',(policy->>'revision')::integer+1)
 WHERE organization_id=OLD.organization_id AND user_id=OLD.user_id AND policy->>'permission'<>'READ';
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION clear_flow_author_grant() FROM PUBLIC;
CREATE TRIGGER clear_flow_author_grant AFTER UPDATE OF role,status ON memberships
 FOR EACH ROW WHEN (OLD.role IS DISTINCT FROM NEW.role OR OLD.status IS DISTINCT FROM NEW.status)
 EXECUTE FUNCTION clear_flow_author_grant();
