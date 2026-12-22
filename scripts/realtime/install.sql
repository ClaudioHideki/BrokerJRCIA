-- No routing data, phone or content in the notification. PostgreSQL emits after commit.
BEGIN;
SET LOCAL lock_timeout='300ms';
SET LOCAL statement_timeout='3s';
CREATE FUNCTION public.branef_rt1_wake() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 PERFORM pg_notify('broker_branef_rt1',TG_ARGV[0]);
 RETURN NEW;
END $$;
DO $$
DECLARE
 s record;
BEGIN
 SELECT c.organization_id,c.id INTO STRICT s FROM public.chatwoot_connections c
 JOIN public.organizations o ON c.organization_id=o.id
 WHERE o.name='BRANEF' AND o.status='ACTIVE' AND c.status='READY' AND c.inbox_id=13;
 LOCK TABLE public.messaging_bot_jobs,public.messaging_outbox,public.integration_jobs IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 EXECUTE format('CREATE TRIGGER branef_rt1_bot AFTER INSERT ON public.messaging_bot_jobs FOR EACH ROW WHEN (NEW.organization_id=%L AND NEW.status=''PENDING'') EXECUTE FUNCTION public.branef_rt1_wake(''delivery'')',s.organization_id);
 EXECUTE format('CREATE TRIGGER branef_rt1_send AFTER INSERT ON public.messaging_outbox FOR EACH ROW WHEN (NEW.organization_id=%L) EXECUTE FUNCTION public.branef_rt1_wake(''delivery'')',s.organization_id);
 EXECUTE format('CREATE TRIGGER branef_rt1_mirror AFTER INSERT ON public.integration_jobs FOR EACH ROW WHEN (NEW.organization_id=%L AND NEW.integration_id=%L AND NEW.status=''PENDING'' AND NEW.payload->>''historical'' IS DISTINCT FROM ''true'' AND NEW.payload->>''historySyncVersion'' IS DISTINCT FROM ''2'') EXECUTE FUNCTION public.branef_rt1_wake(''mirror'')',s.organization_id,s.id);
END $$;
COMMIT;
