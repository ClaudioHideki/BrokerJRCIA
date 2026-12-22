SET lock_timeout = '45s';
SET statement_timeout = '90s';
SET max_parallel_maintenance_workers = 0;
CREATE INDEX CONCURRENTLY IF NOT EXISTS broker_jobs_due_v1 ON public.integration_jobs (organization_id,integration_id,available_at,created_at,id) WHERE status IN ('PENDING','HISTORY_PENDING') AND payload->>'historySyncVersion' IS DISTINCT FROM '2';
CREATE INDEX CONCURRENTLY IF NOT EXISTS broker_jobs_fence_v1 ON public.integration_jobs (organization_id,status,integration_id,message_id) WHERE status IN ('UNKNOWN','RUNNING');
RESET statement_timeout;
RESET lock_timeout;
RESET max_parallel_maintenance_workers;
