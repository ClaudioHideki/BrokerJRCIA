DO $pilot$
DECLARE
  fn regprocedure := 'public.enqueue_chatwoot_mirror()'::regprocedure;
  body text;
  scope record;
  clause text;
  expected constant text := 'f764b9e0ab03fb2491e6341101ee1f8e01ecc2606fc9d649ffce1702284e07a5';
  undo constant boolean := false;
BEGIN
  PERFORM set_config('lock_timeout','500ms',true);
  SELECT c.organization_id,c.channel_id,c.id INTO STRICT scope
  FROM public.chatwoot_connections c JOIN public.organizations o ON o.id=c.organization_id
  JOIN public.messaging_channels m ON m.id=c.channel_id AND m.organization_id=c.organization_id
  WHERE o.name='BRANEF' AND c.inbox_id=13 AND c.status='READY' AND m.transport='BROKER_TRANSPORT';
  SELECT replace(prosrc,chr(13),'') INTO STRICT body FROM pg_proc WHERE oid=fn AND NOT prosecdef AND pg_get_userbyid(proowner)='jrc_migrator';
  clause := format($filter$ AND NOT (c.organization_id=%L AND c.channel_id=%L AND c.id=%L AND c.inbox_id=13 AND c.status='READY' AND NEW.is_historical IS FALSE AND NEW.direction='OUTGOING' AND NEW.source='AUTOMATION' AND NEW.content->>'type' IS NOT DISTINCT FROM 'TEXT' AND NEW.state IN ('ACCEPTED','SENDING'))$filter$,scope.organization_id,scope.channel_id,scope.id);
  IF undo THEN
    IF strpos(body,clause)=0 THEN RAISE EXCEPTION 'filter missing'; END IF;
    body := replace(body,clause,'');
  END IF;
  IF encode(sha256(convert_to(body,'UTF8')),'hex')<>expected THEN RAISE EXCEPTION 'unexpected trigger version'; END IF;
  IF NOT undo THEN body := replace(body,' ON CONFLICT',clause||' ON CONFLICT'); END IF;
  EXECUTE format('CREATE OR REPLACE FUNCTION public.enqueue_chatwoot_mirror() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS %L',body);
  IF (SELECT prosrc FROM pg_proc WHERE oid=fn) IS DISTINCT FROM body THEN RAISE EXCEPTION 'verification failed'; END IF;
END $pilot$;
