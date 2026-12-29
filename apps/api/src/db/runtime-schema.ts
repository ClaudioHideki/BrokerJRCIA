import {campaignRuntimeSql} from './chatwoot-campaign-runtime-schema.js';
import {initialIdentityRuntimeSql} from './chatwoot-initial-identity-runtime-schema.js';
import {conversationEffectsRuntimeSql} from './conversation-effects-runtime-schema.js';
import {consolidatedRuntimeSql} from './consolidated-runtime-schema.js';
import {inputTimeoutRuntimeSql} from './input-timeout-runtime-schema.js';
import {flowDelegationRuntimeSql,nativeFlowGuardCoverageRuntimeSql} from './flow-delegation-runtime-schema.js';
import {whatsappGroupRuntimeSql} from './whatsapp-group-runtime-schema.js';
import {nicoTakeoverRuntimeSql} from './nico-takeover-runtime-schema.js';
import {qrIdentityRuntimeSql} from './qr-identity-runtime-schema.js';
import {historyImportRuntimeSql} from './history-import-runtime-schema.js';
import {flowDomainRuntimeSql} from './flow-domain-runtime-schema.js';
import {metaOnboardingRuntimeSql} from './meta-onboarding-runtime-schema.js';
import {partnerApiRuntimeSql} from './partner-api-runtime-schema.js';
import {auditCorrectionsRuntimeSql} from './audit-corrections-runtime-schema.js';
import {integrationDiagnosticsRuntimeSql} from './integration-diagnostics-runtime-schema.js';
import {flowInspectionRuntimeSql} from './flow-inspection-runtime-schema.js';
import {centralMediaRuntimeSql} from './central-media-runtime-schema.js';
import {guidedSetupRuntimeSql} from './guided-setup-runtime-schema.js';
import {boxRoutingRuntimeSql} from './box-routing-runtime-schema.js';
import {historySyncRuntimeSql} from './history-sync-runtime-schema.js';
export const RUNTIME_SCHEMA_BASELINE = '0106_jade_identity';

type SchemaProbeQuery = (sql: string) => Promise<{ rows: Array<{ ready: boolean | null }> }>;

// The app role cannot read drizzle.__drizzle_migrations. This is a structural
// readiness probe, not a migration journal/hash comparison.
const requiredObjectsSql = `SELECT
  NOT EXISTS (
    SELECT 1 FROM (VALUES
      ('jade_identity_challenges','jade_identity_tenant','claimed_at,completed_at','jade_identity_challenges_pkey',false),
      ('jade_operation_receipts','jade_receipts_tenant','status,reference,settled_at','jade_operation_receipts_pkey',false),
      ('jade_identity_results','jade_results_tenant','selected_charge_ref,confirmation_message_id','jade_identity_results_pkey',false),
      ('flow_author_grants','flow_author_tenant','policy','flow_author_grants_pkey',false),
      ('meta_inboxes','meta_inboxes_tenant','connection_id','meta_inboxes_name',false),
      ('meta_flow_waits','meta_flow_tenant','receipt_hash','meta_flow_pending',true)
    ) AS v(tbl,policy_name,writable,index_name,can_delete)
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_policy p ON p.polrelid=c.oid AND p.polname=v.policy_name
      JOIN pg_catalog.pg_index idx ON idx.indrelid=c.oid
        AND idx.indexrelid=pg_catalog.to_regclass('public.'||v.index_name)
      WHERE c.oid=pg_catalog.to_regclass('public.'||v.tbl)
        AND c.relrowsecurity AND c.relforcerowsecurity AND c.relowner='jrc_migrator'::regrole
        AND idx.indisunique AND idx.indisvalid AND idx.indisready
        AND p.polroles=ARRAY['jrc_app'::regrole::oid] AND p.polcmd='*' AND p.polpermissive
        AND pg_catalog.pg_get_expr(p.polqual,c.oid)=pg_catalog.pg_get_expr(p.polwithcheck,c.oid)
        AND regexp_replace(pg_catalog.pg_get_expr(p.polqual,c.oid),'[[:space:]()]','','g')=
          $tenant$organization_id=NULLIFcurrent_setting'app.organization_id'::text,true,''::text::uuid$tenant$
        AND (SELECT count(*) FROM pg_catalog.pg_policy pol WHERE pol.polrelid=c.oid)=2
        AND EXISTS (SELECT 1 FROM pg_catalog.pg_policy pol WHERE pol.polrelid=c.oid
          AND pol.polname='lifecycle_migrator' AND pol.polroles=ARRAY['jrc_migrator'::regrole::oid]
          AND pol.polcmd='*' AND pol.polpermissive AND pg_catalog.pg_get_expr(pol.polqual,c.oid)='true'
          AND pg_catalog.pg_get_expr(pol.polwithcheck,c.oid)='true')
        AND has_table_privilege('jrc_app',c.oid,'SELECT') AND has_table_privilege('jrc_app',c.oid,'INSERT')
        AND has_table_privilege('jrc_app',c.oid,'DELETE')=v.can_delete
        AND NOT has_table_privilege('jrc_app',c.oid,'UPDATE,TRUNCATE,REFERENCES,TRIGGER')
        AND (SELECT array_agg(a.attname::text ORDER BY a.attnum) FROM pg_catalog.pg_attribute a
          WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
          AND has_column_privilege('jrc_app',c.oid,a.attnum,'UPDATE'))=string_to_array(v.writable,',')
    )
  ) AND
  EXISTS(SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid=pg_catalog.to_regclass('public.messaging_media') AND conname='messaging_media_byte_size_check'
      AND position('20971520' in pg_catalog.pg_get_constraintdef(oid))>0)
  AND
  EXISTS(SELECT 1 FROM pg_catalog.pg_index i WHERE i.indexrelid=pg_catalog.to_regclass('public.automation_ligo_origin')
    AND i.indrelid=pg_catalog.to_regclass('public.automation_definitions') AND i.indisunique AND i.indisvalid)
  AND (SELECT count(*) FROM pg_catalog.pg_attribute WHERE attrelid=pg_catalog.to_regclass('public.automation_definitions')
    AND NOT attisdropped AND attname IN ('ligo_bot','ligo_group','ligo_revision','ligo_hash','description'))=5 AND
  NOT EXISTS(SELECT 1 FROM (VALUES ('whatsapp_group_ingress_policies'),('whatsapp_group_ingress_exclusions')) v(name)
    WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_policy p ON p.polrelid=c.oid
      WHERE c.oid=pg_catalog.to_regclass('public.'||v.name) AND c.relrowsecurity AND c.relforcerowsecurity
        AND pg_catalog.pg_get_userbyid(c.relowner)='jrc_migrator' AND p.polname='group_ingress_tenant'
        AND p.polroles=ARRAY[(SELECT oid FROM pg_catalog.pg_roles WHERE rolname='jrc_app')]))
  AND
  EXISTS(SELECT 1 FROM pg_catalog.pg_class WHERE oid=pg_catalog.to_regclass('public.qr_dispatch_evidence')
    AND relrowsecurity AND relforcerowsecurity AND pg_catalog.pg_get_userbyid(relowner)='jrc_migrator')
  AND EXISTS(SELECT 1 FROM pg_catalog.pg_index WHERE indexrelid=pg_catalog.to_regclass('public.qr_dispatch_evidence_key') AND indisunique AND indisvalid)
  AND EXISTS(SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid=pg_catalog.to_regclass('public.qr_dispatch_evidence')
    AND tgname='qr_keep_dispatch_trace' AND tgfoid=pg_catalog.to_regprocedure('public.qr_keep_dispatch_trace()') AND tgenabled IN ('O','A'))
  AND EXISTS(SELECT 1 FROM pg_catalog.pg_class WHERE oid=pg_catalog.to_regclass('public.qr_traced_dispatch_attempts') AND 'security_invoker=true'=ANY(reloptions))
  AND
  EXISTS(SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid=pg_catalog.to_regclass('public.chatwoot_connections')
    AND attname='live_claims_since_review' AND atttypid='smallint'::regtype AND attnotnull AND NOT attisdropped)
  AND
  NOT EXISTS(SELECT 1 FROM (VALUES ('public.media_private_objects'),('public.media_private_operations')) AS required(relation_name)
    WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c WHERE c.oid=pg_catalog.to_regclass(required.relation_name)
      AND c.relrowsecurity AND c.relforcerowsecurity AND pg_catalog.pg_get_userbyid(c.relowner)='jrc_migrator'
      AND EXISTS(SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid AND p.polname='media_private_tenant'
        AND p.polcmd='*' AND p.polroles=ARRAY[(SELECT oid FROM pg_catalog.pg_roles WHERE rolname='jrc_app')])
      AND EXISTS(SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid AND p.polname='media_private_lifecycle'
        AND p.polcmd='*' AND p.polroles=ARRAY[(SELECT oid FROM pg_catalog.pg_roles WHERE rolname='jrc_lifecycle')]))
    OR NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'SELECT')
    OR NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'INSERT')
    OR NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'UPDATE')
    OR pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'DELETE')
    OR NOT pg_catalog.has_table_privilege('jrc_lifecycle',pg_catalog.to_regclass(required.relation_name),'SELECT')
    OR NOT pg_catalog.has_table_privilege('jrc_lifecycle',pg_catalog.to_regclass(required.relation_name),'UPDATE')
    OR pg_catalog.has_table_privilege('jrc_lifecycle',pg_catalog.to_regclass(required.relation_name),'DELETE')
    OR pg_catalog.has_table_privilege('jrc_auth',pg_catalog.to_regclass(required.relation_name),'SELECT')
    OR pg_catalog.has_table_privilege('jrc_platform',pg_catalog.to_regclass(required.relation_name),'SELECT')
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_class c,LATERAL pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
      WHERE c.oid=pg_catalog.to_regclass(required.relation_name) AND a.grantee=0))
  AND pg_catalog.has_table_privilege('jrc_lifecycle',pg_catalog.to_regclass('public.media_private_operations'),'INSERT')
  AND NOT pg_catalog.has_table_privilege('jrc_lifecycle',pg_catalog.to_regclass('public.media_private_objects'),'INSERT')
  AND NOT EXISTS(SELECT 1 FROM (VALUES
    ('public.media_private_objects','lifecycle_private_media_objects_block','public.lifecycle_reject_channel_write()',7),
    ('public.media_private_operations','lifecycle_private_media_put_block','public.lifecycle_reject_channel_write()',7),
    ('public.media_private_objects','media_private_objects_immutable','public.media_private_immutable()',19),
    ('public.media_private_operations','media_private_operations_immutable','public.media_private_immutable()',19),
    ('public.media_private_operations','media_private_delete_guard','public.media_private_delete_authorized()',7))
      AS required(relation_name,trigger_name,function_name,trigger_type)
    WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_trigger t WHERE t.tgrelid=pg_catalog.to_regclass(required.relation_name)
      AND t.tgname=required.trigger_name AND t.tgenabled IN ('O','A') AND NOT t.tgisinternal
      AND t.tgtype=required.trigger_type AND t.tgfoid=pg_catalog.to_regprocedure(required.function_name)))
  AND NOT EXISTS(SELECT 1 FROM (VALUES ('public.media_private_worker_organizations(uuid,integer)'),
    ('public.media_private_channel_open(uuid,uuid)'),('public.media_private_delete_authorized()')) AS required(function_name)
    WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure(required.function_name)
      AND p.prosecdef AND pg_catalog.pg_get_userbyid(p.proowner)='jrc_migrator'
      AND NOT EXISTS(SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee=0)))
  AND pg_catalog.has_function_privilege('jrc_app',pg_catalog.to_regprocedure('public.media_private_worker_organizations(uuid,integer)'),'EXECUTE')
  AND pg_catalog.has_function_privilege('jrc_app',pg_catalog.to_regprocedure('public.media_private_channel_open(uuid,uuid)'),'EXECUTE')
  AND NOT EXISTS(SELECT 1 FROM (VALUES ('messaging_media_status_check','c'),('messaging_media_storage_shape','c'),
    ('messaging_media_private_object_fk','f')) AS required(constraint_name,constraint_type)
    WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint c WHERE c.conrelid=pg_catalog.to_regclass('public.messaging_media')
      AND c.conname=required.constraint_name AND c.contype::text=required.constraint_type AND c.convalidated))
  AND EXISTS(SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid=pg_catalog.to_regclass('public.messaging_media')
    AND attname='storage_backend' AND attnotnull AND attnum>0 AND NOT attisdropped)
  AND
  NOT EXISTS(SELECT 1 FROM (VALUES ('public.whatsapp_group_events'),('public.whatsapp_group_participation'),
    ('public.whatsapp_group_participants'),('public.whatsapp_group_webhook_operations')) AS required(relation_name)
    WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c WHERE c.oid=pg_catalog.to_regclass(required.relation_name)
      AND c.relrowsecurity AND c.relforcerowsecurity AND pg_catalog.pg_get_userbyid(c.relowner)='jrc_migrator'
      AND EXISTS(SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid AND p.polname='group_events_tenant' AND p.polcmd='*'))
    OR NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'SELECT')
    OR NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'INSERT')
    OR pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'DELETE')
    OR pg_catalog.has_table_privilege('jrc_auth',pg_catalog.to_regclass(required.relation_name),'SELECT')
    OR pg_catalog.has_table_privilege('jrc_platform',pg_catalog.to_regclass(required.relation_name),'SELECT')
    OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_trigger t WHERE t.tgrelid=pg_catalog.to_regclass(required.relation_name)
      AND t.tgname='lifecycle_group_events_block' AND t.tgenabled IN ('O','A') AND NOT t.tgisinternal AND t.tgtype=7
      AND t.tgfoid=pg_catalog.to_regprocedure('public.lifecycle_reject_channel_write()'))
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_class c,LATERAL pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
      WHERE c.oid=pg_catalog.to_regclass(required.relation_name) AND a.grantee=0))
  AND NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass('public.whatsapp_group_events'),'UPDATE')
  AND NOT EXISTS(SELECT 1 FROM (VALUES ('public.whatsapp_group_participation'),('public.whatsapp_group_participants'),
    ('public.whatsapp_group_webhook_operations')) AS required(relation_name)
    WHERE NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'UPDATE'))
  AND EXISTS(SELECT 1 FROM pg_catalog.pg_index WHERE indexrelid=pg_catalog.to_regclass('public.whatsapp_group_webhook_one_unresolved') AND indisunique AND indisvalid)
  AND NOT EXISTS(SELECT 1 FROM (VALUES
    ('public.whatsapp_group_webhook_operations','whatsapp_group_webhook_lease'),
    ('public.whatsapp_group_webhook_operations','whatsapp_group_webhook_confirmation'),
    ('public.whatsapp_group_webhook_operations','whatsapp_group_webhook_dispatch'),
    ('public.whatsapp_group_participation','whatsapp_group_participation_evidence')) AS required(relation_name,constraint_name)
    WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint c WHERE c.conrelid=pg_catalog.to_regclass(required.relation_name)
      AND c.conname=required.constraint_name AND c.contype='c' AND c.convalidated))
  AND
  NOT EXISTS(SELECT 1 FROM (VALUES ('public.whatsapp_group_catalogs'),('public.whatsapp_group_catalog_items')) AS required(relation_name)
    WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c WHERE c.oid=pg_catalog.to_regclass(required.relation_name)
      AND c.relrowsecurity AND c.relforcerowsecurity AND pg_catalog.pg_get_userbyid(c.relowner)='jrc_migrator'
      AND EXISTS(SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid AND p.polname='group_catalog_tenant' AND p.polcmd='*'))
    OR NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'SELECT')
    OR NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'INSERT')
    OR NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'UPDATE')
    OR pg_catalog.has_table_privilege('jrc_auth',pg_catalog.to_regclass(required.relation_name),'SELECT')
    OR pg_catalog.has_table_privilege('jrc_platform',pg_catalog.to_regclass(required.relation_name),'SELECT')
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_class c,
      LATERAL pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
      WHERE c.oid=pg_catalog.to_regclass(required.relation_name) AND a.grantee=0))
  AND NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass('public.whatsapp_group_catalogs'),'DELETE')
  AND pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass('public.whatsapp_group_catalog_items'),'DELETE')
  AND NOT EXISTS(SELECT 1 FROM (VALUES
    ('public.whatsapp_group_catalogs','whatsapp_group_catalog_snapshot'),
    ('public.whatsapp_group_catalogs','whatsapp_group_catalog_lease'),
    ('public.whatsapp_group_catalog_items','whatsapp_group_catalog_items_automation_enabled_check')) AS required(relation_name,constraint_name)
    WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint c WHERE c.conrelid=pg_catalog.to_regclass(required.relation_name)
      AND c.conname=required.constraint_name AND c.contype='c' AND c.convalidated))
  AND NOT EXISTS(SELECT 1 FROM (VALUES
    ('public.whatsapp_group_catalogs','lifecycle_whatsapp_group_catalogs_block'),
    ('public.whatsapp_group_catalog_items','lifecycle_whatsapp_group_catalog_items_block')) AS required(relation_name,trigger_name)
    WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_trigger t WHERE t.tgrelid=pg_catalog.to_regclass(required.relation_name)
      AND t.tgname=required.trigger_name AND t.tgenabled IN ('O','A') AND NOT t.tgisinternal AND t.tgtype=7
      AND t.tgfoid=pg_catalog.to_regprocedure('public.lifecycle_reject_channel_write()')))
  AND
  NOT EXISTS(SELECT 1 FROM (VALUES ('public.qr_dispatch_attempts'),('public.qr_outbound_observations')) AS required(relation_name)
    WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c WHERE c.oid=pg_catalog.to_regclass(required.relation_name)
      AND c.relrowsecurity AND c.relforcerowsecurity AND pg_catalog.pg_get_userbyid(c.relowner)='jrc_migrator'
      AND EXISTS(SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid AND p.polname='qr_tenant'))
    OR NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'SELECT')
    OR NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'INSERT')
    OR NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'UPDATE')
    OR pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'DELETE')
    OR pg_catalog.has_table_privilege('jrc_auth',pg_catalog.to_regclass(required.relation_name),'SELECT')
    OR pg_catalog.has_table_privilege('jrc_platform',pg_catalog.to_regclass(required.relation_name),'SELECT')
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_class c,
      LATERAL pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
      WHERE c.oid=pg_catalog.to_regclass(required.relation_name) AND a.grantee=0))
  AND NOT EXISTS(SELECT 1 FROM (VALUES
    ('public.qr_dispatch_attempts','qr_dispatch_confirmation'),
    ('public.qr_outbound_observations','qr_observation_disposition')) AS required(relation_name,constraint_name)
    WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint c WHERE c.conrelid=pg_catalog.to_regclass(required.relation_name)
      AND c.conname=required.constraint_name AND c.contype='c' AND c.convalidated))
  AND NOT EXISTS(SELECT 1 FROM (VALUES ('public.qr_dispatch_attempts'),('public.qr_outbound_observations')) AS required(relation_name)
    WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_attribute a WHERE a.attrelid=pg_catalog.to_regclass(required.relation_name)
      AND a.attname='revision' AND a.attnotnull AND a.atttypid=pg_catalog.to_regtype('pg_catalog.int4') AND a.attnum>0 AND NOT a.attisdropped))
  AND EXISTS(SELECT 1 FROM pg_catalog.pg_enum e JOIN pg_catalog.pg_type t ON t.oid=e.enumtypid
    WHERE t.oid=pg_catalog.to_regtype('public.messaging_message_source') AND e.enumlabel='EXTERNAL_OBSERVED')
  AND EXISTS(SELECT 1 FROM pg_catalog.pg_trigger t
    WHERE t.tgrelid=pg_catalog.to_regclass('public.qr_outbound_observations')
      AND t.tgname='lifecycle_qr_outbound_observations_block'
      AND t.tgenabled IN ('O','A') AND NOT t.tgisinternal AND t.tgtype=7
      AND t.tgfoid=pg_catalog.to_regprocedure('public.lifecycle_reject_channel_write()'))
  AND
  EXISTS(SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid=pg_catalog.to_regclass('public.chatwoot_mirror_attempts')
    AND conname='central_dispatch_identity' AND convalidated)
  AND EXISTS(SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid=pg_catalog.to_regclass('public.chatwoot_mirror_attempts')
    AND conname='central_dispatch_execution_fk' AND convalidated)
  AND EXISTS(SELECT 1 FROM pg_catalog.pg_index WHERE indexrelid=pg_catalog.to_regclass('public.central_dispatch_one_message') AND indisunique AND indisvalid)
  AND EXISTS(SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid=pg_catalog.to_regclass('public.central_runtime_events')
    AND attname='available_at' AND attnotnull AND attnum>0 AND NOT attisdropped)
  AND
  EXISTS(SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid=pg_catalog.to_regclass('public.messaging_channels')
    AND attname='transport' AND attnotnull AND attnum>0 AND NOT attisdropped)
  AND NOT EXISTS(SELECT 1 FROM (VALUES ('public.central_transport_bindings'),('public.central_runtime_events'),('public.central_cutover_operations')) AS required(relation_name)
    WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_class c WHERE c.oid=pg_catalog.to_regclass(required.relation_name)
      AND c.relrowsecurity AND c.relforcerowsecurity AND pg_catalog.pg_get_userbyid(c.relowner)='jrc_migrator'
      AND EXISTS(SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid AND p.polname='central_tenant'))
    OR NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'SELECT')
    OR NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'INSERT')
    OR NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'UPDATE')
    OR pg_catalog.has_table_privilege('jrc_auth',pg_catalog.to_regclass(required.relation_name),'SELECT')
    OR pg_catalog.has_table_privilege('jrc_platform',pg_catalog.to_regclass(required.relation_name),'SELECT')
    OR EXISTS(SELECT 1 FROM pg_catalog.pg_class c,
      LATERAL pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
      WHERE c.oid=pg_catalog.to_regclass(required.relation_name) AND a.grantee=0))
  AND NOT EXISTS(SELECT 1 FROM (VALUES
    ('public.messaging_channels','messaging_channels_organization_fk','f'),
    ('public.messaging_channels','messaging_channels_kind_fields','c'),
    ('public.central_transport_bindings','central_transport_bindings_origin_account_id_inbox_id_key','u'),
    ('public.central_runtime_events','central_runtime_events_organization_id_channel_id_event_key_key','u')
    ) AS required(relation_name,constraint_name,constraint_type)
    WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_constraint c WHERE c.conrelid=pg_catalog.to_regclass(required.relation_name)
      AND c.conname=required.constraint_name AND c.contype::text=required.constraint_type AND c.convalidated))
  AND
  NOT EXISTS (SELECT 1 FROM (VALUES ('public.users'),('public.login_sessions'),('public.refresh_tokens'),('public.chatwoot_embed_authorizations'),('public.chatwoot_embed_sessions')) AS required(relation_name)
    WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
      WHERE a.attrelid=pg_catalog.to_regclass(required.relation_name) AND a.attname='auth_version' AND a.attnotnull AND a.attnum>0 AND NOT a.attisdropped))
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid=pg_catalog.to_regprocedure('public.revoke_user_authentication(uuid,timestamptz)') AND prosecdef)
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid=pg_catalog.to_regprocedure('public.create_login_selection(uuid,text,timestamptz,integer)') AND prosecdef)
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid=pg_catalog.to_regprocedure('public.lock_user_authentication(uuid)') AND prosecdef)
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid=pg_catalog.to_regprocedure('public.current_tenant_authentication_valid(uuid,integer)') AND prosecdef)
  AND
  pg_catalog.to_regclass('public.messaging_media') IS NOT NULL
  AND NOT pg_catalog.has_any_column_privilege('jrc_app',pg_catalog.to_regclass('public.users'),'SELECT')
  AND NOT EXISTS (
    SELECT 1 FROM (VALUES ('public.local_attendance_teams'),('public.local_attendance_team_members')) AS required(relation_name)
    WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class c
      WHERE c.oid=pg_catalog.to_regclass(required.relation_name) AND c.relrowsecurity AND c.relforcerowsecurity
        AND EXISTS (SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid AND p.polname='attendance_tenant'))
  )
  AND NOT EXISTS (
    SELECT 1 FROM (VALUES ('public.local_attendance_teams'),('public.local_attendance_team_members')) AS required(relation_name)
    WHERE NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'SELECT')
       OR NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'INSERT')
       OR NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass(required.relation_name),'UPDATE')
       OR EXISTS (SELECT 1 FROM pg_catalog.pg_class c,
         LATERAL pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a
         WHERE c.oid=pg_catalog.to_regclass(required.relation_name) AND a.grantee=0)
  )
  AND pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass('public.local_attendance_team_members'),'DELETE')
  AND NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass('public.local_attendance_teams'),'DELETE')
  AND NOT EXISTS (
    SELECT 1 FROM (VALUES
      ('public.local_attendance_teams','local_attendance_teams_pkey','p'),
      ('public.local_attendance_team_members','local_attendance_team_members_pkey','p')
    ) AS required(relation_name,constraint_name,constraint_type)
    WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c
      WHERE c.conrelid=pg_catalog.to_regclass(required.relation_name) AND c.conname=required.constraint_name
        AND c.contype::text=required.constraint_type AND c.convalidated)
  )
  AND NOT EXISTS (
    SELECT 1 FROM (VALUES
      ('public.memberships',ARRAY['organization_id','user_id']::text[]),
      ('public.local_attendance_teams',ARRAY['organization_id','team_id']::text[])
    ) AS required(relation_name,source_columns)
    WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c
      WHERE c.conrelid=pg_catalog.to_regclass('public.local_attendance_team_members')
        AND c.confrelid=pg_catalog.to_regclass(required.relation_name) AND c.contype='f' AND c.convalidated
        AND (SELECT array_agg(a.attname::text ORDER BY k.ord)
          FROM unnest(c.conkey) WITH ORDINALITY k(num,ord)
          JOIN pg_catalog.pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.num)=required.source_columns
        AND (SELECT array_agg(a.attname::text ORDER BY k.ord)
          FROM unnest(c.confkey) WITH ORDINALITY k(num,ord)
          JOIN pg_catalog.pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.num)
          =CASE required.relation_name WHEN 'public.memberships' THEN ARRAY['organization_id','user_id']::text[] ELSE ARRAY['organization_id','id']::text[] END)
  )
  AND NOT EXISTS (
    SELECT 1 FROM (VALUES ('public.current_local_attendance_members()'),('public.lock_local_attendance_member(uuid)')) AS required(function_name)
    WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p
      WHERE p.oid=pg_catalog.to_regprocedure(required.function_name) AND p.prosecdef
        AND pg_catalog.pg_get_userbyid(p.proowner)='jrc_migrator'
        AND p.proconfig @> ARRAY['search_path=pg_catalog, public']::text[]
        AND pg_catalog.has_function_privilege('jrc_app',p.oid,'EXECUTE')
        AND NOT pg_catalog.has_function_privilege('jrc_auth',p.oid,'EXECUTE')
        AND NOT pg_catalog.has_function_privilege('jrc_platform',p.oid,'EXECUTE')
        AND NOT EXISTS (SELECT 1 FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a
          WHERE a.grantee=0 AND a.privilege_type='EXECUTE'))
  )
  AND NOT EXISTS (
    SELECT 1 FROM (VALUES ('local_team_id'),('local_agent_id')) AS required(column_name)
    WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
      WHERE a.attrelid=pg_catalog.to_regclass('public.attendance_sessions')
        AND a.attname=required.column_name AND a.atttypid='uuid'::regtype AND a.attnum>0 AND NOT a.attisdropped)
  )
  AND NOT EXISTS (
    SELECT 1 FROM (VALUES ('attendance_local_team_fk','f'),('attendance_local_agent_fk','f'),('attendance_local_target_scope','c')) AS required(constraint_name,constraint_type)
    WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c
      WHERE c.conrelid=pg_catalog.to_regclass('public.attendance_sessions') AND c.conname=required.constraint_name
        AND c.contype::text=required.constraint_type AND c.convalidated)
  )
  AND pg_catalog.to_regclass('public.attendance_resume_operations') IS NOT NULL
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid=pg_catalog.to_regclass('public.messaging_conversations')
    AND attname='attendance_revision' AND attnotnull AND attnum>0 AND NOT attisdropped)
  AND pg_catalog.to_regclass('public.automation_definitions') IS NOT NULL
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid=pg_catalog.to_regclass('public.automation_versions') AND attname='runtime_state_version' AND attnotnull AND attnum>0 AND NOT attisdropped)
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid=pg_catalog.to_regclass('public.automation_versions') AND conname='automation_versions_runtime_state_version_check' AND contype='c' AND convalidated)
  AND pg_catalog.to_regclass('public.automation_import_artifacts') IS NOT NULL
  AND pg_catalog.to_regclass('public.operational_heartbeats') IS NOT NULL
  AND pg_catalog.to_regclass('public.automation_legacy_migrations') IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = pg_catalog.to_regclass('public.instances')
      AND attname = 'archived_at' AND attnum > 0 AND NOT attisdropped
  )
  AND NOT EXISTS (
    SELECT 1 FROM (VALUES
      ('public.instances', 'tenant_instances_restore_admission'),
      ('public.provider_operations', 'instance_archive_operations'),
      ('public.messaging_channels', 'instance_archive_channels'),
      ('public.messaging_messages', 'instance_archive_messages'),
      ('public.messaging_messages', 'instance_archive_message_retry'),
      ('public.automation_bindings', 'instance_archive_bindings'),
      ('public.automation_executions', 'instance_archive_executions'),
      ('public.chatwoot_connections', 'instance_archive_inbox_create'),
      ('public.chatwoot_connections', 'instance_archive_inbox_resume')
    ) AS required(relation_name, trigger_name)
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_trigger t
      WHERE t.tgrelid = pg_catalog.to_regclass(required.relation_name)
        AND t.tgname = required.trigger_name
        AND t.tgenabled IN ('O', 'A')
        AND NOT t.tgisinternal
    )
  )
  AND EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = pg_catalog.to_regclass('public.automation_bindings')
      AND conname = 'automation_binding_destination' AND contype = 'f'
  )
  AND pg_catalog.to_regclass('public.economic_groups') IS NOT NULL
  AND pg_catalog.to_regclass('public.commercial_plans') IS NOT NULL
  AND pg_catalog.to_regclass('public.commercial_plan_versions') IS NOT NULL
  AND pg_catalog.to_regclass('public.organization_commercial_plans') IS NOT NULL
  AND NOT pg_catalog.has_table_privilege('jrc_platform',pg_catalog.to_regclass('public.commercial_plan_versions'),'UPDATE')
  AND NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass('public.organization_commercial_plans'),'UPDATE')
  AND pg_catalog.to_regclass('public.economic_group_organizations') IS NOT NULL
  AND pg_catalog.has_table_privilege('jrc_platform', pg_catalog.to_regclass('public.economic_groups'), 'DELETE')
  AND pg_catalog.to_regclass('public.lifecycle_deletions') IS NOT NULL
  AND pg_catalog.to_regclass('public.lifecycle_cleanup_items') IS NOT NULL
  AND pg_catalog.to_regclass('public.lifecycle_purge_catalogue') IS NOT NULL
  AND pg_catalog.to_regclass('public.group_company_removal_previews') IS NOT NULL
  AND pg_catalog.to_regclass('public.group_company_removals') IS NOT NULL
  AND pg_catalog.to_regclass('public.group_company_removal_children') IS NOT NULL
  AND NOT pg_catalog.has_table_privilege('jrc_platform',pg_catalog.to_regclass('public.group_company_removals'),'INSERT')
  AND NOT pg_catalog.has_table_privilege('jrc_app',pg_catalog.to_regclass('public.group_company_removals'),'SELECT')
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid=pg_catalog.to_regclass('public.lifecycle_deletions') AND attname='reconciliation_requested' AND attnum>0 AND NOT attisdropped)
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_proc
    WHERE oid=pg_catalog.to_regprocedure('public.lifecycle_request_reconciliation(uuid,uuid,uuid,text,text,uuid)') AND prosecdef)
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_proc
    WHERE oid=pg_catalog.to_regprocedure('public.group_removal_request(uuid,jsonb)') AND prosecdef)
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid=pg_catalog.to_regclass('public.lifecycle_deletions') AND tgname='group_removal_scrub_company' AND tgenabled IN ('O','A') AND NOT tgisinternal)
  AND pg_catalog.to_regclass('public.support_tickets') IS NOT NULL
  AND pg_catalog.to_regclass('public.support_messages') IS NOT NULL
  AND pg_catalog.to_regclass('public.attendance_owners') IS NOT NULL
  AND pg_catalog.to_regclass('public.attendance_sessions') IS NOT NULL
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid=pg_catalog.to_regclass('public.attendance_handoff_operations') AND conname='native_handoff_snapshot_required' AND convalidated)
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid=pg_catalog.to_regprocedure('public.lifecycle_pending_count_before_native_handoff(uuid,uuid,uuid)') AND prosecdef)
  AND NOT EXISTS (
    SELECT 1 FROM (VALUES ('public.chatwoot_attendance_controls'),('public.chatwoot_mirror_attempts'),('public.chatwoot_attendance_observations'),('public.attendance_handoff_operations')) AS required(relation_name)
    WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class c
      WHERE c.oid=pg_catalog.to_regclass(required.relation_name) AND c.relrowsecurity AND c.relforcerowsecurity
        AND EXISTS (SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid AND p.polname='attendance_tenant'))
  )
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid=pg_catalog.to_regclass('public.automation_events') AND attname='queue_sequence' AND attidentity='a' AND attnum>0 AND NOT attisdropped)
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_index
    WHERE indexrelid=pg_catalog.to_regclass('public.automation_pending_inputs') AND indisvalid)
  AND pg_catalog.has_sequence_privilege('jrc_app',pg_catalog.to_regclass('public.automation_events_queue_sequence_seq'),'USAGE')
  AND NOT EXISTS (
    SELECT 1 FROM (VALUES
      ('public.flow_chatwoot_bindings','operation_revision'),
      ('public.flow_chatwoot_bindings','operation_token'),
      ('public.flow_chatwoot_bindings','operation_expires_at'),
      ('public.flow_chatwoot_bindings','operation_state'),
      ('public.attendance_owners','remote_binding_id')
    ) AS required(relation_name,column_name)
    WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
      WHERE a.attrelid=pg_catalog.to_regclass(required.relation_name)
        AND a.attname=required.column_name AND a.attnum>0 AND NOT a.attisdropped)
  )
  AND NOT EXISTS (
    SELECT 1 FROM (VALUES
      ('public.flow_chatwoot_bindings','flow_binding_operation_state','c'),
      ('public.flow_chatwoot_bindings','flow_binding_operation_lease','c'),
      ('public.attendance_owners','attendance_owner_remote_binding_fk','f'),
      ('public.attendance_owners','attendance_owner_remote_binding_kind','c')
    ) AS required(relation_name,constraint_name,constraint_type)
    WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c
      WHERE c.conrelid=pg_catalog.to_regclass(required.relation_name)
        AND c.conname=required.constraint_name AND c.contype::text=required.constraint_type AND c.convalidated)
  )
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_proc
    WHERE oid=pg_catalog.to_regprocedure('public.lifecycle_pending_count_before_flow_reservation(uuid,uuid,uuid)') AND prosecdef)
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_index
    WHERE indexrelid=pg_catalog.to_regclass('public.attendance_one_live_conversation') AND indisunique AND indisvalid)
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid=pg_catalog.to_regclass('public.attendance_sessions')
      AND conname='attendance_session_conversation_fk' AND contype='f' AND convalidated)
  AND NOT EXISTS (
    SELECT 1 FROM (VALUES
      ('attendance_session_execution_version_fk','f'),
      ('attendance_session_execution_requires_version','c')
    ) AS required(constraint_name,constraint_type)
    WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c
      WHERE c.conrelid=pg_catalog.to_regclass('public.attendance_sessions')
        AND c.conname=required.constraint_name AND c.contype::text=required.constraint_type AND c.convalidated)
  )
  AND NOT EXISTS (
    SELECT 1 FROM (VALUES ('public.attendance_owners'),('public.attendance_sessions')) AS required(relation_name)
    WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class c
      WHERE c.oid=pg_catalog.to_regclass(required.relation_name) AND c.relrowsecurity AND c.relforcerowsecurity
        AND EXISTS (SELECT 1 FROM pg_catalog.pg_policy p WHERE p.polrelid=c.oid AND p.polname='attendance_tenant'))
  )
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid=pg_catalog.to_regprocedure('public.lifecycle_purge_organization(uuid,uuid)') AND prosecdef)
  AND EXISTS (SELECT 1 FROM pg_catalog.pg_proc WHERE oid=pg_catalog.to_regprocedure('public.lifecycle_purge_channel(uuid,uuid)') AND prosecdef)
  AND NOT EXISTS (
    SELECT 1 FROM (VALUES
      ('public.messaging_messages','lifecycle_messages_block'),
      ('public.messaging_inbox_events','lifecycle_inbox_block'),
      ('public.messaging_status_events','lifecycle_status_block'),
      ('public.messaging_media','lifecycle_media_block'),
      ('public.automation_executions','lifecycle_automation_block'),
      ('public.automation_bindings','lifecycle_binding_block'),
      ('public.instances','lifecycle_instance_restore_block'),
      ('public.meta_connections','lifecycle_meta_restore_block'),
      ('public.support_tickets','support_ticket_admission'),
      ('public.support_messages','support_message_admission')
      ,('public.commercial_plan_versions','commercial_version_scope')
      ,('public.organization_commercial_plans','commercial_assignment_scope')
    ) AS required(relation_name,trigger_name)
    WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t
      WHERE t.tgrelid=pg_catalog.to_regclass(required.relation_name)
        AND t.tgname=required.trigger_name AND t.tgenabled IN ('O','A') AND NOT t.tgisinternal)
  )
  AND NOT EXISTS (
    SELECT 1 FROM (VALUES
      ('public.commercial_plans'),
      ('public.commercial_plan_versions'),
      ('public.organization_commercial_plans'),
      ('public.economic_groups'),
      ('public.economic_group_organizations')
    ) AS required(relation_name)
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class c
      WHERE c.oid = pg_catalog.to_regclass(required.relation_name)
        AND c.relrowsecurity AND c.relforcerowsecurity
        AND EXISTS (
          SELECT 1 FROM pg_catalog.pg_policy p
          WHERE p.polrelid = c.oid
            AND p.polname = 'platform_boundary'
        )
    )
  )
  AND NOT EXISTS(SELECT 1 FROM (VALUES ('central_cutover_remote_claim'),('central_cutover_active_integration')) AS required(index_name)
    WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_index WHERE indexrelid=pg_catalog.to_regclass('public.'||required.index_name) AND indisunique AND indisvalid))
  AND EXISTS(SELECT 1 FROM pg_catalog.pg_constraint WHERE conrelid=pg_catalog.to_regclass('public.central_cutover_operations') AND conname='central_cutover_lease' AND convalidated)
  AND NOT EXISTS(SELECT 1 FROM (VALUES ('bot_id'),('bot_callback'),('capabilities_observed_at'),('callback_verified_at'),('callback_credential_version'),('callback_destination_revision')) AS required(column_name)
    WHERE NOT EXISTS(SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid=pg_catalog.to_regclass('public.central_transport_bindings') AND attname=required.column_name AND attnum>0 AND NOT attisdropped))
  AND EXISTS(SELECT 1 FROM pg_catalog.pg_proc WHERE oid=pg_catalog.to_regprocedure('public.lifecycle_pending_count_before_central_cutover(uuid,uuid,uuid)') AND prosecdef)
  AND EXISTS(SELECT 1 FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class c ON c.oid=i.indexrelid
    WHERE i.indexrelid=pg_catalog.to_regclass('public.messaging_conversations_contact_cycles')
      AND i.indrelid=pg_catalog.to_regclass('public.messaging_conversations') AND i.indisvalid AND i.indisready
      AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indnkeyatts=4 AND i.indnatts=4
      AND pg_catalog.pg_get_userbyid(c.relowner)='jrc_migrator'
      AND (SELECT array_agg(a.attname::text ORDER BY k.ordinality)
        FROM unnest(i.indkey) WITH ORDINALITY k(attnum,ordinality)
        JOIN pg_catalog.pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.attnum)
        =ARRAY['organization_id','channel_id','contact_id','id'])
   AND (${flowDelegationRuntimeSql}) AND (${nativeFlowGuardCoverageRuntimeSql}) AND (${whatsappGroupRuntimeSql}) AND (${consolidatedRuntimeSql}) AND (${inputTimeoutRuntimeSql}) AND (${nicoTakeoverRuntimeSql}) AND (${conversationEffectsRuntimeSql}) AND (${qrIdentityRuntimeSql}) AND (${historyImportRuntimeSql}) AND (${flowDomainRuntimeSql}) AND (${metaOnboardingRuntimeSql}) AND (${partnerApiRuntimeSql}) AND (${campaignRuntimeSql}) AND (${initialIdentityRuntimeSql}) AND (${auditCorrectionsRuntimeSql}) AND (${integrationDiagnosticsRuntimeSql}) AND (${flowInspectionRuntimeSql}) AND (${centralMediaRuntimeSql}) AND (${guidedSetupRuntimeSql}) AND (${boxRoutingRuntimeSql}) AND (${historySyncRuntimeSql})
   AND EXISTS(SELECT 1 FROM pg_catalog.pg_constraint c
    WHERE c.conrelid=pg_catalog.to_regclass('public.chatwoot_attendance_observations')
     AND c.conname='chatwoot_attendance_reply_transport_v2' AND c.contype='c' AND c.convalidated
     AND position('NATIVE_CSAT' in pg_catalog.pg_get_constraintdef(c.oid))>0) AS ready`;

export async function probeRequiredRuntimeSchema(query: SchemaProbeQuery): Promise<boolean> {
  const result = await query(requiredObjectsSql);
  if (result.rows[0]?.ready !== true) return false;
  // Catalogue tables are private to the migrator. PostgreSQL resolves function
  // calls while parsing, including calls in an unreachable CASE branch. Only
  // parse these calls after both functions' existence, owner and ACL pass above.
  try {
    const catalogue = await query('SELECT public.partner_event_catalogue_ready() AND public.campaign_catalogue_ready() AND public.audit_corrections_catalogue_ready() AND public.history_source_lifecycle_ready() AS ready');
    return catalogue.rows[0]?.ready === true;
  } catch(error) {
    // A concurrent schema change can remove a checked function between queries.
    // Missing schema is unready; permission and infrastructure errors stay errors.
    if(error!==null&&typeof error==='object'&&'code' in error&&error.code==='42883')return false;
    throw error;
  }
}
