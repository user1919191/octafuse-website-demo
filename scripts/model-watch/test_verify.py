import copy
import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("model_verify", Path(__file__).with_name("verify.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class EvidenceRules(unittest.TestCase):
    def setUp(self):
        self.policy = {"max_observations": 30, "numeric_fields": ["input_price", "cache_write_price", "context_window"]}
        self.bundle = {"mode": "live", "snapshots": [{"source_id": "price", "fields": self.policy["numeric_fields"],
            "blocks": [{"id": "block-0", "text": "model-a list input $1.25 / 1M tokens"}]}]}
        self.fact = {"type": "number", "source_id": "price", "locator": "block-0",
            "excerpt": "model-a list input $1.25", "price_kind": "list",
            "dimensions": {"region": "global", "plan": "standard", "mode": "standard"},
            "data": {"model_id": "model-a", "field": "input_price", "raw_decimal": "1.25",
                     "unit": "USD/1M_tokens", "currency": "usd", "tier_upto": None}}

    def check(self, facts):
        return module.filter_candidates({"schema_version": 1, "observations": facts, "unverified": []}, self.bundle, self.policy)

    def test_one_currency_and_extra_fields(self):
        self.fact["data"]["search_price"] = 999
        self.fact["new_top_level"] = {"not": "catalog"}
        result, report = self.check([self.fact])
        self.assertEqual(len(result["observations"]), 1)
        self.assertNotIn("search_price", result["observations"][0]["data"])
        self.assertNotIn("new_top_level", result["observations"][0])
        self.assertEqual(len(report["filtered"]), 1)

    def test_cny_only(self):
        self.fact["data"].update(currency="cny", unit="CNY/1M_tokens")
        self.bundle["snapshots"][0]["blocks"][0]["text"] = "model-a list input CNY1.25 / 1M tokens"
        self.fact["excerpt"] = "model-a list input CNY1.25"
        self.assertEqual(len(self.check([self.fact])[0]["observations"]), 1)

    def test_promotion_excluded_even_when_agent_calls_it_list(self):
        self.bundle["snapshots"][0]["blocks"][0]["text"] += " limited-time discount 0.10"
        result, report = self.check([self.fact])
        self.assertEqual(result["observations"], [])
        self.assertNotIn("0.10", str(report))

    def test_null_missing_not_zero(self):
        self.fact["data"].update(field="cache_write_price", raw_decimal=None)
        self.assertEqual(self.check([self.fact])[0]["observations"], [])

    def test_currency_mismatch_blocked(self):
        self.fact["data"]["currency"] = "cny"
        self.assertEqual(self.check([self.fact])[0]["observations"], [])

    def test_no_price_specs_not_writeable(self):
        self.fact["data"].update(field="context_window", raw_decimal="1000", unit="tokens")
        result, report = self.check([self.fact])
        self.assertEqual(result["observations"], [])
        self.assertTrue(any("No evidenced price" in x["reason"] for x in report["rejected"]))

    def test_provider_and_new_model_report_only(self):
        for kind in ["new_provider", "new_model"]:
            fact = copy.deepcopy(self.fact)
            fact["type"] = kind
            self.assertEqual(self.check([fact])[0]["observations"], [])

    def test_forged_citation_rejected(self):
        self.fact["excerpt"] = "fake ... model-a 1.25"
        self.assertEqual(self.check([self.fact])[0]["observations"], [])


if __name__ == "__main__":
    unittest.main()
