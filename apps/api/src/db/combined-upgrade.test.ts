import { describe, expect, it } from 'vitest';
import { compareMigrationStatus, loadExpectedMigrations } from './schema-status.js';

describe('combined URA and password reset upgrade', () => {
  it('requires both patches before declaring the approved baseline current', async () => {
    const expected = await loadExpectedMigrations();
    const baseline = expected.slice(0, 41);
    expect(compareMigrationStatus(expected, baseline)).toMatchObject({
      state: 'PENDING', compatible: false,
      pending: ['0042_native_handoff_operations', '0043_user_password_reset', '0044_attendance_resume_operations', '0045_local_attendance_directory','0046_central_transport','0047_central_dispatch','0048_central_cutover','0049_qr_outbound_observations','0050_whatsapp_group_catalog','0051_whatsapp_group_events','0052_durable_private_media','0053_flow_delegation','0054_whatsapp_group_automation','0055_complete_native','0056_evolution_engine_fleet','0057_automation_ai_budget','0058_automation_conversation_media','0059_whatsapp_group_central', '0060_consolidated_runtime_integrity', '0061_automation_input_timeout', '0062_nico_takeover_operations', '0063_conversation_effect_protocol', '0064_native_flow_guard_coverage', '0065_qr_identity_pending', '0066_physical_conversation_cycles', '0067_history_import_ledger', '0068_flow_domain_commands', '0069_meta_waba_ownership', '0070_partner_events', '0071_partner_messaging_authority', '0072_chatwoot_campaign_intents', '0073_chatwoot_initial_identity', '0074_partner_media', '0075_media_custody', '0076_qr_connection_watermark', '0077_partner_delivery_replay', '0078_qr_origin_receipts', '0079_partner_persistence_receipts', '0080_integration_failure_diagnostics', '0081_automation_execution_inspection', '0082_flow_execution_capability', '0083_central_flow_media_references', '0084_native_csat_transport','0085_guided_setup','0086_automation_box_routing','0087_history_sync','0088_history_catalogue','0089_history_materialization','0090_history_source_media','0091_history_source_authority','0092_history_source_journal','0093_group_media_facts','0094_history_lifecycle_compatibility','0095_history_retention_guard','0096_chatwoot_live_claim_streak','0097_qr_dispatch_trace','0098_human_group_ingress','0099_qr_media_20_mib','0099_ligo_origin','0100_bot_description','0101_meta_inboxes','0102_meta_inbox_lifecycle','0103_meta_flow_waits','0104_login_organization_share','0105_flow_authors','0106_jade_identity'],
    });
  });

  it('rejects an independently applied reset instead of hiding the missing URA migration', async () => {
    const expected = await loadExpectedMigrations();
    const reset = expected.find(entry => entry.name === '0043_user_password_reset');
    expect(reset).toBeDefined();
    expect(compareMigrationStatus(expected, [...expected.slice(0, 41), reset!])).toMatchObject({
      state: 'DIVERGED', compatible: false,
    });
  });
});
