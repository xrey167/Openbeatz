from odoo.exceptions import AccessError, ValidationError
try:
    from odoo.tests.common import SavepointCase
except ImportError:  # Odoo 19 removed SavepointCase.
    from odoo.tests.common import TransactionCase as SavepointCase


class TestOpenBeatzMarketingInventory(SavepointCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.Inventory = cls.env["openbeatz.marketing.inventory.item"]
        cls.Transition = cls.env["openbeatz.marketing.inventory.transition"]
        cls.SourceContract = cls.env["openbeatz.marketing.source.contract"]
        cls.Gate = cls.env["openbeatz.marketing.readiness.gate"]

    def _item(self, **values):
        return self.Inventory.create(
            {
                "name": "JUNE newsletter segment",
                "area": "marketing",
                "source_system": "june",
                "source_asset_type": "segment",
                **values,
            }
        )

    def test_inventory_item_requires_evidence_then_a_decision_then_acceptance(self):
        item = self._item(business_critical=True)
        self.assertEqual(item.status, "discovered")
        self.assertTrue(item.cutover_blocker)
        self.assertFalse(item.decision_ready)

        with self.assertRaises(ValidationError):
            item.action_mark_evidenced()

        item.write({"source_reference": "JUNE export: newsletter-segment-2026-09"})
        item.action_mark_evidenced()
        self.assertEqual(item.status, "evidenced")
        self.assertEqual(item.transition_count, 1)

        item.write(
            {
                "classification": "configuration",
                "target_component": "Odoo Email Marketing segment",
                "decision_rationale": "The active segment can be rebuilt with consent-aware rules.",
            }
        )
        item.action_record_decision()
        self.assertEqual(item.status, "decided")
        self.assertTrue(item.decision_ready)
        self.assertTrue(item.cutover_blocker)

        item.action_mark_migration_ready()
        item.write({"acceptance_evidence": "STG-2026-09-25: representative campaign accepted"})
        item.action_accept_migration()
        self.assertEqual(item.status, "migrated")
        self.assertFalse(item.cutover_blocker)
        self.assertEqual(item.transition_count, 4)
        self.assertEqual(len(item.transition_ids[0].configuration_hash), 64)

    def test_material_change_invalidates_completed_decision_and_keeps_audit(self):
        item = self._item(
            source_reference="JUNE segment export",
            classification="standard",
            target_component="Odoo Email Marketing",
            decision_rationale="Standard campaign segment.",
            acceptance_evidence="Campaign acceptance evidence",
        )
        item.action_mark_evidenced()
        item.action_record_decision()
        item.action_mark_migration_ready()
        item.action_accept_migration()
        original_hash = item.transition_ids[:1].configuration_hash

        item.write({"target_component": "Odoo Marketing Automation segment"})
        self.assertEqual(item.status, "evidenced")
        self.assertTrue(item.cutover_blocker)
        self.assertEqual(item.transition_ids[0].action, "material_change_invalidated_decision")
        self.assertNotEqual(item.transition_ids[0].configuration_hash, original_hash)

    def test_rejected_material_change_keeps_the_completed_decision_intact(self):
        item = self._item(
            source_reference="JUNE segment export",
            classification="standard",
            target_component="Odoo Email Marketing",
            decision_rationale="Standard campaign segment.",
            acceptance_evidence="Campaign acceptance evidence",
        )
        item.action_mark_evidenced()
        item.action_record_decision()
        item.action_mark_migration_ready()
        item.action_accept_migration()
        transition_count = item.transition_count

        with self.assertRaises(ValidationError):
            item.write({"classification": "pending"})

        item.invalidate_recordset()
        self.assertEqual(item.status, "migrated")
        self.assertEqual(item.classification, "standard")
        self.assertEqual(item.transition_count, transition_count)

    def test_not_adopted_asset_requires_a_recorded_retirement(self):
        item = self._item(
            area="whatsapp",
            source_asset_type="interactive flow",
            source_reference="JUNE WhatsApp flow onboarding",
            classification="not_adopted",
            decision_rationale="No active business-critical use was verified in the inventory.",
        )
        item.action_mark_evidenced()
        item.action_record_decision()
        self.assertTrue(item.cutover_blocker)

        item.action_retire_not_adopted()
        self.assertEqual(item.status, "retired")
        self.assertFalse(item.active)
        self.assertFalse(item.cutover_blocker)

    def test_direct_status_and_audit_mutations_are_refused(self):
        item = self._item()
        with self.assertRaises(AccessError):
            item.write({"status": "migrated"})
        with self.assertRaises(AccessError):
            item.write({"active": False})

        item.write({"source_reference": "JUNE export"})
        item.action_mark_evidenced()
        transition = item.transition_ids[0]
        with self.assertRaises(AccessError):
            transition.write({"action": "tampered"})
        with self.assertRaises(AccessError):
            transition.unlink()

    def test_controlled_actions_enforce_the_migration_state_machine(self):
        item = self._item(source_reference="JUNE export")
        with self.assertRaises(ValidationError):
            item.action_accept_migration()
        with self.assertRaises(ValidationError):
            item.action_record_decision()

        item.action_mark_evidenced()
        item.write(
            {
                "classification": "not_adopted",
                "decision_rationale": "Feature is no longer used.",
            }
        )
        item.action_record_decision()
        item.action_retire_not_adopted()
        self.assertFalse(item.active)

        item.action_reopen()
        self.assertEqual(item.status, "evidenced")
        self.assertTrue(item.active)
        with self.assertRaises(ValidationError):
            item.action_mark_evidenced()

    def test_readiness_dashboard_counts_and_opens_only_the_relevant_work(self):
        blocker = self._item(business_critical=True, source_reference="JUNE consent export")
        retired = self._item(
            name="JUNE unused WhatsApp flow",
            area="whatsapp",
            source_asset_type="interactive flow",
            source_reference="JUNE flow export",
            classification="not_adopted",
            decision_rationale="The inventory confirmed it is no longer used.",
        )
        retired.action_mark_evidenced()
        retired.action_record_decision()
        retired.action_retire_not_adopted()

        action = self.env["openbeatz.marketing.inventory.dashboard"].action_open_dashboard()
        dashboard = self.env["openbeatz.marketing.inventory.dashboard"].browse(action["res_id"])
        self.assertEqual(dashboard.total_count, 2)
        self.assertEqual(dashboard.active_count, 1)
        self.assertEqual(dashboard.cutover_blocker_count, 1)
        self.assertEqual(dashboard.critical_blocker_count, 1)
        self.assertEqual(dashboard.decision_pending_count, 1)
        self.assertFalse(dashboard.cutover_ready)
        self.assertEqual(
            dashboard.action_open_cutover_blockers()["domain"],
            [("source_system", "=", "june"), ("cutover_blocker", "=", True)],
        )
        self.assertEqual(
            dashboard.action_open_critical_blockers()["domain"],
            [
                ("source_system", "=", "june"),
                ("cutover_blocker", "=", True),
                ("business_critical", "=", True),
            ],
        )

    def test_starter_checklist_is_complete_and_idempotent(self):
        dashboard = self.env["openbeatz.marketing.inventory.dashboard"].create({})
        action = dashboard.action_seed_june_inventory()
        checkpoints = self.Inventory.search([("source_system", "=", "june"), ("inventory_key", "!=", False)])
        self.assertEqual(len(checkpoints), 10)
        self.assertEqual(action["domain"][0], ("source_system", "=", "june"))
        self.assertTrue(all(item.classification == "pending" for item in checkpoints))
        self.assertTrue(all(item.cutover_blocker for item in checkpoints))

        dashboard.action_seed_june_inventory()
        self.assertEqual(
            self.Inventory.search_count([("source_system", "=", "june"), ("inventory_key", "!=", False)]),
            10,
        )

    def test_release_gates_are_evidence_driven_and_immutable(self):
        gate = self.Gate.create(
            {
                "gate_key": "test_delivery_operations",
                "name": "Delivery operations accepted",
                "description": "Prove sending, suppression, bounces, replies, and alerts.",
            }
        )
        self.assertEqual(gate.status, "not_started")
        self.assertTrue(gate.cutover_blocker)

        with self.assertRaises(AccessError):
            gate.write({"status": "accepted"})
        with self.assertRaises(ValidationError):
            gate.action_mark_ready()

        gate.action_start()
        gate.write({"evidence_summary": "STG-2026-09-25: bounce, reply, suppression, and alert roundtrip."})
        gate.action_mark_ready()
        with self.assertRaises(ValidationError):
            gate.action_accept()

        gate.write({"acceptance_evidence": "OPS-17: Operations accepted the runbook on 2026-09-25."})
        gate.action_accept()
        self.assertEqual(gate.status, "accepted")
        self.assertFalse(gate.cutover_blocker)
        self.assertEqual(gate.transition_count, 3)
        self.assertEqual(len(gate.transition_ids[0].configuration_hash), 64)
        with self.assertRaises(AccessError):
            gate.transition_ids[0].write({"action": "tampered"})

    def test_release_gate_starter_checklist_is_complete_and_idempotent(self):
        dashboard = self.env["openbeatz.marketing.inventory.dashboard"].create({})
        with self.assertRaises(AccessError):
            self.Gate.create(
                {
                    "gate_key": "delivery_operations",
                    "name": "Forged delivery gate",
                    "description": "This must be created by the controlled checklist action.",
                }
            )

        action = dashboard.action_seed_release_gates()
        gates = self.Gate.search([])
        self.assertEqual(len(gates), 4)
        self.assertEqual(action["res_model"], "openbeatz.marketing.readiness.gate")
        self.assertTrue(all(gate.status == "not_started" for gate in gates))
        self.assertTrue(all(gate.cutover_blocker for gate in gates))

        dashboard.action_seed_release_gates()
        self.assertEqual(self.Gate.search_count([]), 4)

    def test_material_change_reopens_an_accepted_release_gate(self):
        gate = self.Gate.create(
            {
                "gate_key": "test_accepted_gate",
                "name": "Accepted test gate",
                "description": "Original accepted scope.",
            }
        )
        gate.action_start()
        gate.write(
            {
                "evidence_summary": "Original execution evidence.",
                "acceptance_evidence": "Original approval evidence.",
            }
        )
        gate.action_mark_ready()
        gate.action_accept()

        gate.write({"owner_id": self.env.user.id})
        self.assertEqual(gate.status, "in_progress")
        self.assertTrue(gate.cutover_blocker)
        self.assertEqual(gate.transition_ids[0].action, "material_change_reopened")

    def test_source_contract_requires_evidence_and_acceptance_before_a_source_gate_can_close(self):
        dashboard = self.env["openbeatz.marketing.inventory.dashboard"].create({})
        with self.assertRaises(AccessError):
            self.SourceContract.create(
                {
                    "contract_key": "ticketpay_tickets_checkin",
                    "source": "ticketpay",
                    "source_resource": "tickets",
                    "name": "Forged TicketPAY ticket contract",
                    "planned_target": "event engagement",
                }
            )

        dashboard.action_seed_release_gates()
        source_gate = self.Gate.search(
            [("gate_key", "=", "source_projection_reconciliation")], limit=1
        )
        source_gate.action_start()
        source_gate.write(
            {
                "evidence_summary": "Source replay and reconciliation evidence is prepared.",
                "acceptance_evidence": "The source boundary is ready for acceptance.",
            }
        )
        source_gate.action_mark_ready()
        with self.assertRaises(ValidationError):
            source_gate.action_accept()

        dashboard.action_seed_source_contracts()
        self.assertEqual(self.SourceContract.search_count([]), 12)
        for contract in self.SourceContract.search([]):
            contract.write(
                {
                    "schema_version": "fixture-2026-09-25",
                    "evidence_summary": "Protected schema evidence for %s." % contract.contract_key,
                    "identity_field": "id",
                    "occurred_at_field": "updated_iso",
                    "relationship_field_summary": "event_id, order_id, product_id, and visitor relationship are verified.",
                    "allowed_field_summary": "Opaque IDs, approved status, approved timestamps, and approved relationships.",
                    "prohibited_field_summary": "PII, credentials, payment instruments, free text, and raw payload are excluded.",
                    "reconciliation_evidence": "Replay, count, identity, relationship, and DLQ evidence for %s."
                    % contract.contract_key,
                }
            )
            contract.action_mark_evidenced()
            contract.action_accept()

        self.assertTrue(self.SourceContract.source_reconciliation_complete())
        source_gate.action_accept()
        self.assertEqual(source_gate.status, "accepted")

    def test_documented_not_in_scope_source_contract_stays_a_p0_blocker(self):
        contract = self.SourceContract.create(
            {
                "contract_key": "test_unavailable_source",
                "source": "get",
                "source_resource": "tickets",
                "name": "Unavailable source contract",
                "planned_target": "event engagement",
                "schema_version": "provider-doc-v1",
                "evidence_summary": "The source endpoint is unavailable for this controlled test.",
                "decision_rationale": "Documented as out of scope pending an explicit programme-scope change.",
            }
        )
        contract.action_mark_evidenced()
        contract.action_mark_not_in_scope()
        self.assertEqual(contract.status, "not_in_scope")
        self.assertTrue(contract.cutover_blocker)

    def test_accepted_source_contract_reopens_on_material_change(self):
        contract = self.SourceContract.create(
            {
                "contract_key": "test_ticket_contract",
                "source": "ticketpay",
                "source_resource": "tickets",
                "name": "Ticket contract",
                "planned_target": "source-owned ticket fact",
                "schema_version": "fixture-v1",
                "evidence_summary": "A protected, versioned schema fixture.",
                "identity_field": "id",
                "occurred_at_field": "updated_iso",
                "relationship_field_summary": "event_id, shop_order_id, product_id",
                "allowed_field_summary": "opaque ticket ID, event ID, order ID, status",
                "prohibited_field_summary": "barcode, QR, email, name, address",
                "reconciliation_evidence": "Replay and record-count test evidence.",
            }
        )
        contract.action_mark_evidenced()
        contract.action_accept()
        self.assertEqual(contract.status, "accepted")

        contract.write({"allowed_field_summary": "opaque ticket ID, event ID, order ID, status, paid"})
        self.assertEqual(contract.status, "evidenced")
        self.assertTrue(contract.cutover_blocker)
        self.assertEqual(contract.transition_ids[0].action, "material_change_invalidated")

    def test_dashboard_is_fail_closed_until_inventory_and_release_gates_are_accepted(self):
        dashboard = self.env["openbeatz.marketing.inventory.dashboard"].create({})
        self.assertFalse(dashboard.cutover_ready)
        self.assertEqual(dashboard.inventory_checkpoint_missing_count, 10)
        self.assertEqual(dashboard.release_gate_missing_count, 4)
        self.assertEqual(dashboard.source_contract_missing_count, 12)

        dashboard.action_seed_june_inventory()
        dashboard.action_seed_release_gates()
        dashboard.action_seed_source_contracts()
        dashboard.invalidate_recordset()
        self.assertFalse(dashboard.cutover_ready)
        self.assertEqual(dashboard.inventory_checkpoint_missing_count, 0)
        self.assertEqual(dashboard.release_gate_missing_count, 0)
        self.assertEqual(dashboard.release_gate_blocker_count, 4)
        self.assertEqual(dashboard.source_contract_missing_count, 0)
        self.assertEqual(dashboard.source_contract_blocker_count, 12)

        for item in self.Inventory.search([("source_system", "=", "june")]):
            item.write(
                {
                    "source_reference": "JUNE export for %s" % item.inventory_key,
                    "classification": "standard",
                    "target_component": "OpenBeatz Odoo marketing",
                    "decision_rationale": "Accepted for this cutover test.",
                    "acceptance_evidence": "STG acceptance for %s" % item.inventory_key,
                }
            )
            item.action_mark_evidenced()
            item.action_record_decision()
            item.action_mark_migration_ready()
            item.action_accept_migration()

        for contract in self.SourceContract.search([]):
            contract.write(
                {
                    "schema_version": "fixture-2026-09-25",
                    "evidence_summary": "Protected schema evidence for %s." % contract.contract_key,
                    "identity_field": "id",
                    "occurred_at_field": "updated_iso",
                    "relationship_field_summary": "event_id, order_id, product_id, and visitor relationship are verified.",
                    "allowed_field_summary": "Opaque IDs, approved status, approved timestamps, and approved relationships.",
                    "prohibited_field_summary": "PII, credentials, payment instruments, free text, and raw payload are excluded.",
                    "reconciliation_evidence": "Replay, count, identity, relationship, and DLQ evidence for %s."
                    % contract.contract_key,
                }
            )
            contract.action_mark_evidenced()
            contract.action_accept()

        for gate in self.Gate.search([]):
            gate.action_start()
            gate.write(
                {
                    "evidence_summary": "Executed and reconciled %s." % gate.gate_key,
                    "acceptance_evidence": "Accepted %s." % gate.gate_key,
                }
            )
            gate.action_mark_ready()
            gate.action_accept()

        dashboard.invalidate_recordset()
        self.assertTrue(dashboard.inventory_complete)
        self.assertTrue(dashboard.source_contracts_complete)
        self.assertTrue(dashboard.release_gates_complete)
        self.assertTrue(dashboard.cutover_ready)
