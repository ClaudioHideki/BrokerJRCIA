# 0009 - Reconcile a closed physical cycle before upgrading its automation

Status: accepted for the authorized Branef correction, 2026-12-08.

An interrupted OPEN in an older published automation can block activation of a newer revision that explicitly enables resolved-handoff recovery. Rewriting the immutable older graph or treating UNKNOWN as delivered would lose the audit boundary.

An explicit recovery selection names one physical conversation and a published revision of the same automation. Its opt-in is checked without changing the active binding. Existing tenant, channel, destination, credential, observation and canonical JRC resolved-state checks remain mandatory. The default worker path remains unchanged.

A later owner transition may pass only the UNKNOWN HANDOFF whose terminal review preserves its original uncertainty and proves the same resolved physical cycle. Other UNKNOWN effects and human assignments remain fences. No outgoing message or remote handoff is retried.

Validation: reproduce a blocked upgrade, retire the canonically resolved interrupted OPEN, switch only that channel, retain UNKNOWN and prove zero provider writes. Run the persisted-receipt suite with compiled worker artifacts. Publication, deployment and physical channel acceptance are separate gates.
