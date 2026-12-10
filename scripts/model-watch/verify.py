"""Model-only evidence filter. No dependencies; never edits catalog or policy.

This filters candidate observations; the unchanged Node validator must still
reconstruct the result against a freshly fetched, approved evidence bundle.
"""
import argparse
import json
import re
from decimal import Decimal, InvalidOperation
from pathlib import Path

PROMOTION = re.compile(r"限时|促销|活动价|首发优惠|新用户优惠|优惠券|试用|赠送|返现|limited[- ]time|promotional|promotion|coupon|introductory|free trial", re.I)
DATA_KEYS = {"model_id", "field", "currency", "tier_upto", "raw_decimal", "unit"}
OBS_KEYS = {"type", "source_id", "locator", "excerpt", "dimensions", "data"}
SPEC_FIELDS = {"context_window", "max_tokens"}
PRICE_FIELDS = {"input_price", "output_price", "cache_read_price", "cache_write_price"}


def read(path):
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("Duplicate JSON key: " + key)
            result[key] = value
        return result
    return json.loads(Path(path).read_text(encoding="utf-8-sig"), object_pairs_hook=unique,
                      parse_constant=lambda _: (_ for _ in ()).throw(ValueError("Non-finite JSON")))


def filter_candidates(candidate, bundle, policy):
    if not isinstance(candidate, dict) or candidate.get("schema_version") != 1:
        raise ValueError("Expected candidate schema_version=1")
    observations = candidate.get("observations", [])
    if not isinstance(observations, list) or len(observations) > policy["max_observations"]:
        raise ValueError("Observation budget exceeded or invalid observations")
    snapshots = {s["source_id"]: s for s in bundle["snapshots"]}
    accepted, rejected, filtered = [], [], []
    for index, original in enumerate(observations):
        try:
            if not isinstance(original, dict) or original.get("type") != "number":
                raise ValueError("Model discovery/structure is report-only; Provider writes are phase two")
            raw_data = original.get("data", {})
            if not isinstance(raw_data, dict):
                raise ValueError("Invalid fact data")
            data = {k: v for k, v in raw_data.items() if k in DATA_KEYS}
            removed = sorted(set(raw_data) - DATA_KEYS)
            extra = sorted(set(original) - OBS_KEYS - {"price_kind"})
            if removed or extra:
                filtered.append({"index": index, "data_keys": removed, "observation_keys": extra})
            field = data.get("field")
            if field not in SPEC_FIELDS | PRICE_FIELDS or field not in policy["numeric_fields"]:
                raise ValueError("Field outside existing Model/policy fields")
            source = snapshots.get(original.get("source_id"))
            if not source or field not in source["fields"]:
                raise ValueError("No freshly fetched approved write source for this field")
            blocks = {b["id"]: b["text"] for b in source["blocks"]}
            block = blocks.get(original.get("locator"), "")
            excerpt = original.get("excerpt")
            if not isinstance(excerpt, str) or len(excerpt) < 3 or excerpt not in block:
                raise ValueError("Citation must be an exact contiguous evidence substring")
            if field in PRICE_FIELDS:
                # Mixed original/promotion tables need a dedicated receipt adapter.
                # Never trust a model's self-declared price_kind over page content.
                if original.get("price_kind") not in {"list", "time_of_use"}:
                    raise ValueError("Only list/time_of_use prices are eligible")
                if PROMOTION.search(block):
                    raise ValueError("Promotional/mixed price evidence excluded; original-only proof required")
                if data.get("currency") not in {"usd", "cny"}:
                    raise ValueError("Price needs one explicit evidenced currency; no FX")
                if not data.get("unit", "").startswith(data["currency"].upper() + "/"):
                    raise ValueError("Currency/unit mismatch")
                if "tier_upto" not in data:
                    raise ValueError("Missing tier boundary")
            try:
                number = Decimal(data.get("raw_decimal", ""))
            except (InvalidOperation, TypeError):
                raise ValueError("Invalid decimal") from None
            if not number.is_finite() or number < 0:
                raise ValueError("Invalid numeric fact")
            dimensions = original.get("dimensions", {})
            if not isinstance(dimensions, dict) or set(dimensions) != {"region", "plan", "mode"}:
                raise ValueError("Invalid source dimensions")
            clean = {k: original[k] for k in OBS_KEYS if k != "data" and k in original}
            clean["data"] = data
            accepted.append(clean)
        except (ValueError, KeyError, TypeError) as error:
            # Do not retain rejected promotional values or extra-field payloads.
            rejected.append({"index": index, "reason": str(error)})
    # A specification-only observation must not introduce a writeable model
    # candidate without at least one evidenced price currency for that model.
    priced = {(o["source_id"], o["data"].get("model_id")) for o in accepted
              if o["data"]["field"] in PRICE_FIELDS}
    retained = []
    for obs in accepted:
        if obs["data"]["field"] in SPEC_FIELDS and (obs["source_id"], obs["data"].get("model_id")) not in priced:
            rejected.append({"reason": "No evidenced price currency for specification candidate",
                             "model_id": obs["data"].get("model_id")})
        else:
            retained.append(obs)
    unverified = candidate.get("unverified", [])
    if not isinstance(unverified, list) or any(not isinstance(x, str) for x in unverified):
        raise ValueError("Invalid unverified report")
    # Unstructured notes cannot smuggle promotional numbers into the report.
    unverified = [s if not PROMOTION.search(s) else "Promotional material filtered; original/list price evidence required"
                  for s in unverified]
    summary = ["Model filter: " + x["reason"] for x in rejected]
    discoveries = candidate.get("discoveries", [])
    if not isinstance(discoveries, list) or len(discoveries) > 100:
        raise ValueError("Invalid discovery report/budget")
    discovery_report = []
    for item in discoveries:
        if not isinstance(item, dict):
            raise ValueError("Discovery must be an identifier/report object")
        identifier = item.get("model_id", "")
        vendor = item.get("vendor", "")
        if not isinstance(identifier, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._/:-]{1,160}", identifier):
            raise ValueError("Invalid discovery model ID")
        if not isinstance(vendor, str) or not re.fullmatch(r"[a-z0-9-]{2,40}", vendor):
            raise ValueError("Invalid discovery vendor")
        missing = item.get("missing_fields", [])
        if not isinstance(missing, list) or any(not isinstance(field, str) for field in missing):
            raise ValueError("Invalid missing fields")
        discovery_report.append({"model_id": identifier, "vendor": vendor,
                                 "missing_fields": [field[:100] for field in missing[:30]],
                                 "status": "report_only_live_structure_disabled"})
    if discovery_report:
        summary.append("New Model candidates found; existing live_structure_enabled=false: report only")
    return {"schema_version": 1, "mode": bundle["mode"], "observations": retained,
            "unverified": [s[:1000] for s in (unverified + summary)[:100]]}, {
                "accepted": len(retained), "rejected": rejected, "filtered": filtered,
                "discovery_count": len(discovery_report), "discoveries": discovery_report,
                "currency_policy": "one_evidenced_currency_no_fx"}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", default=".")
    parser.add_argument("--candidate", required=True)
    parser.add_argument("--bundle", required=True)
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    root = Path(args.root).resolve()
    out = Path(args.out).resolve()
    if root not in out.parents:
        raise ValueError("Output must remain inside demo checkout")
    result, report = filter_candidates(read(args.candidate), read(args.bundle),
                                       read(root / ".github/catalog-watch/policy.json"))
    out.mkdir(parents=True, exist_ok=True)
    for name, value in [("observations.json", result), ("filter-report.json", report)]:
        (out / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"accepted": report["accepted"], "rejected": len(report["rejected"])}))


if __name__ == "__main__":
    main()
