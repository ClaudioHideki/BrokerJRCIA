-- Use only for rollback of the two online indexes. Run outside transactions.
SET lock_timeout = '45s';
SET statement_timeout = '90s';
DROP INDEX CONCURRENTLY IF EXISTS public.broker_jobs_fence_v1;
DROP INDEX CONCURRENTLY IF EXISTS public.broker_jobs_due_v1;
RESET lock_timeout;
RESET statement_timeout;
