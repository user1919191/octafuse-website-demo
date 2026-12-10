import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("model_parse", Path(__file__).with_name("parse.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class TableParsing(unittest.TestCase):
    def test_shared_model_columns_and_rowspan_modes(self):
        raw = """<table><tr><td colspan='3'>MODEL</td><td>deepseek-flash(1)</td><td>deepseek-v4-pro</td></tr>
        <tr><td colspan='3'>CONTEXT LENGTH</td><td colspan='2'>1M</td></tr>
        <tr><td rowspan='2'>PRICING</td><td rowspan='2'>1M INPUT TOKENS (CACHE MISS)</td><td>OFF-PEAK</td><td>$0.15</td><td>$0.66</td></tr>
        <tr><td>PEAK</td><td>$0.3</td><td>$1.32</td></tr></table>"""
        blocks = [{"id": "block-0", "text": "CONTEXT LENGTH | 1M |"},
                  {"id": "block-1", "text": "(CACHE MISS) | OFF-PEAK | $0.15 | $0.66 |"},
                  {"id": "block-2", "text": "PEAK | $0.3 | $1.32 |"}]
        source = {"source_id": "deepseek-pricing", "raw": raw, "blocks": blocks,
                  "dimensions": {"region": "global", "plan": "standard", "mode": "standard"}}
        result = module.extract({"snapshots": [source]})
        self.assertEqual(len(result["observations"]), 6)
        self.assertEqual(result["unverified"], [])
        rows = result["observations"]
        flash_off = next(o for o in rows if o["data"]["model_id"] == "deepseek-flash" and o["dimensions"]["mode"] == "off-peak")
        pro_peak = next(o for o in rows if o["data"]["model_id"] == "deepseek-v4-pro" and o["dimensions"]["mode"] == "peak")
        self.assertEqual(flash_off["data"]["raw_decimal"], "0.15")
        self.assertEqual(pro_peak["data"]["raw_decimal"], "1.32")
        self.assertEqual(flash_off["locator"], "block-1")

    def test_unknown_source_is_report_only(self):
        result = module.extract({"snapshots": [{"source_id": "other-price"}]})
        self.assertEqual(result["observations"], [])
        self.assertTrue(result["unverified"])


if __name__ == "__main__":
    unittest.main()
