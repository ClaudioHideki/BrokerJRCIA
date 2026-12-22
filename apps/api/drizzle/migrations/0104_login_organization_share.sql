-- Extend concurrency only for the organization row. Preserve suspension checks.
-- Preserve the exact installed function, grants, owner, user and membership locks.
SET LOCAL lock_timeout='1s';
--> statement-breakpoint
DO $candidate$
DECLARE
  fn regprocedure := 'public.consume_login_selection(text,uuid,timestamptz,uuid,uuid,text,timestamptz)'::regprocedure;
  original text := pg_catalog.pg_get_functiondef(fn);
  previous constant text := 'FOR UPDATE OF memberships, organizations, users;';
  proposed constant text := 'FOR UPDATE OF memberships, users FOR SHARE OF organizations;';
BEGIN
  IF current_user <> 'jrc_migrator' OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc WHERE oid=fn AND proowner=current_user::regrole AND prosecdef
  ) THEN RAISE EXCEPTION 'LOGIN_FUNCTION_OWNER_MISMATCH'; END IF;
  IF strpos(original,proposed)>0 AND strpos(original,previous)=0 THEN RETURN; END IF;
  IF (length(original)-length(replace(original,previous,''))) <> length(previous)
    OR strpos(original,proposed)>0 THEN RAISE EXCEPTION 'LOGIN_FUNCTION_DEFINITION_MISMATCH'; END IF;
  EXECUTE replace(original,previous,proposed);
END
$candidate$;
