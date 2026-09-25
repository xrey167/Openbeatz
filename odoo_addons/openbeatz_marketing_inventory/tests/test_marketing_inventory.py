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
        self.assertEqual(dashboard.action_open_cutover_blockers()["domain"], [("cutover_blocker", "=", True)])
        self.assertEqual(
            dashboard.action_open_critical_blockers()["domain"],
            [("cutover_blocker", "=", True), ("business_critical", "=", True)],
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
