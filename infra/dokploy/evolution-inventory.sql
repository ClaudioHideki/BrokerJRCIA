-- Read-only aggregate. Never interpret an incomplete RLS view as zero.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '8s';
SET LOCAL lock_timeout = '1s';
SET LOCAL row_security = off;
SET LOCAL search_path = pg_catalog, public;
WITH legacy AS (
  SELECT organization_id,id FROM public.provider_accounts WHERE provider='BAILEYS'
), channels AS (
  SELECT c.organization_id,c.id FROM public.messaging_channels c
  JOIN legacy l ON (l.organization_id,l.id)=(c.organization_id,c.provider_account_id)
)
SELECT (SELECT count(*) FROM channels) AS channels,
       (SELECT count(DISTINCT organization_id) FROM channels) AS organizations,
       (SELECT count(*) FROM public.instances i JOIN legacy l
          ON (l.organization_id,l.id)=(i.organization_id,i.provider_account_id)) AS instances,
       (SELECT count(*) FROM public.messaging_outbox o
          JOIN public.messaging_messages m ON (m.organization_id,m.id)=(o.organization_id,o.message_id)
          JOIN channels c ON (c.organization_id,c.id)=(m.organization_id,m.channel_id)) AS queued,
       (SELECT count(*) FROM public.evolution_instance_bindings) AS bindings,
       (SELECT count(*) FROM public.evolution_io_leases WHERE settled_at IS NULL OR outcome IN ('UNKNOWN','DISPATCHED')) AS unresolved;
ROLLBACK;
