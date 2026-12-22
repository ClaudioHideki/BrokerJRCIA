BEGIN;
SET LOCAL lock_timeout='300ms';
LOCK TABLE public.messaging_bot_jobs,public.messaging_outbox,public.integration_jobs IN ACCESS EXCLUSIVE MODE NOWAIT;
DROP TRIGGER branef_rt1_bot ON public.messaging_bot_jobs;
DROP TRIGGER branef_rt1_send ON public.messaging_outbox;
DROP TRIGGER branef_rt1_mirror ON public.integration_jobs;
DROP FUNCTION public.branef_rt1_wake();
COMMIT;
