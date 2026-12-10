"""Deterministic DeepSeek table reader, not an LLM substitute.

Codex can repair candidate parsers in scratch. This baseline parser preserves
the original units, official IDs, mode and exact cited block. Node independently
validates the transposed HTML table cells before any operation is authorized.
"""
import argparse
import json
import re
from html.parser import HTMLParser
from pathlib import Path


class Tables(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows, self.row, self.cell, self.inside = [], None, None, False

    def handle_starttag(self, tag, attrs):
        if tag == "table":
            self.inside = True
        if self.inside and tag == "tr":
            self.row = []
        if self.inside and tag in {"td", "th"}:
            self.cell = {"text": "", "attrs": dict(attrs)}
        if tag == "br" and self.cell is not None:
            self.cell["text"] += " "

    def handle_data(self, data):
        if self.cell is not None:
            self.cell["text"] += data

    def handle_endtag(self, tag):
        if tag in {"td", "th"} and self.cell is not None:
            self.cell["text"] = re.sub(r"\s+", " ", self.cell["text"]).strip()
            if self.row is not None:
                self.row.append(self.cell)
            self.cell = None
        if tag == "tr" and self.row is not None:
            self.rows.append(self.row)
            self.row = None
        if tag == "table":
            self.inside = False


def extract(bundle):
    observations, unverified = [], []
    for source in bundle["snapshots"]:
        if source["source_id"] != "deepseek-pricing":
            unverified.append("Source needs its own verified parser: " + source["source_id"])
            continue
        parser = Tables()
        parser.feed(source["raw"])
        # Expand row/column spans before matching field and model columns.
        grid, spans = [], {}
        for r, row in enumerate(parser.rows):
            expanded = {}
            for (rr, cc), text in list(spans.items()):
                if rr == r:
                    expanded[cc] = text
            col = 0
            for cell in row:
                while col in expanded:
                    col += 1
                rs = int(cell["attrs"].get("rowspan", 1))
                cs = int(cell["attrs"].get("colspan", 1))
                for dr in range(rs):
                    for dc in range(cs):
                        spans[r + dr, col + dc] = cell["text"]
                        if dr == 0:
                            expanded[col + dc] = cell["text"]
                col += cs
            grid.append(expanded)
        heading = next((row for row in grid if "deepseek-flash" in " ".join(row.values())), None)
        if not heading:
            unverified.append("DeepSeek model header not parsed; inspect raw/table blocks")
            continue
        models = {c: re.sub(r"\(.*", "", value).strip() for c, value in heading.items()
                  if re.match(r"^deepseek-(flash|v4-pro)(?:\(|$)", value)}
        for row in grid:
            label = " ".join(row.get(i, "") for i in range(3)).upper()
            field = ("context_window" if "CONTEXT LENGTH" in label else
                     "max_tokens" if "MAX OUTPUT" in label else
                     "cache_read_price" if "CACHE HIT" in label else
                     "input_price" if "CACHE MISS" in label else
                     "output_price" if "OUTPUT TOKENS" in label else None)
            if not field:
                continue
            price = field.endswith("_price")
            mode = "off-peak" if "OFF-PEAK" in label else "peak" if "PEAK" in label else "standard"
            for column, model in models.items():
                text = row.get(column, "")
                match = re.search(r"\$\s*([0-9]+(?:\.[0-9]+)?)", text) if price else re.search(r"([0-9]+(?:\.[0-9]+)?)\s*([KM]?)", text)
                if not match:
                    continue
                def corresponds(block):
                    value = block["text"].upper()
                    if match.group(1) not in block["text"]:
                        return False
                    if not price:
                        return value.startswith("CONTEXT LENGTH" if field == "context_window" else "MAX OUTPUT")
                    if mode == "peak":
                        return value.startswith("PEAK")
                    label_match = {"cache_read_price": "CACHE HIT", "input_price": "CACHE MISS", "output_price": "OUTPUT TOKENS"}[field]
                    return "OFF-PEAK" in value and label_match in value and not value.startswith("MODEL")
                block = next((b for b in source["blocks"] if corresponds(b)), None)
                if not block:
                    unverified.append("No exact table row block for " + model + ":" + field)
                    continue
                unit = "USD/1M_tokens" if price else {"K": "K_tokens", "M": "M_tokens", "": "tokens"}[match.group(2)]
                data = {"model_id": model, "field": field, "raw_decimal": match.group(1), "unit": unit}
                if price:
                    data.update(currency="usd", tier_upto=None)
                observations.append({"type": "number", "source_id": source["source_id"],
                                     "locator": block["id"], "excerpt": block["text"],
                                     "dimensions": {**source["dimensions"], "mode": mode},
                                     "price_kind": "time_of_use" if price else "specification", "data": data})
    return {"schema_version": 1, "observations": observations, "discoveries": [], "unverified": unverified}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--bundle", required=True)
    ap.add_argument("--output", required=True)
    args = ap.parse_args()
    result = extract(json.loads(Path(args.bundle).read_text(encoding="utf-8")))
    Path(args.output).write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"observations": len(result["observations"])}))
