"""
Real-data evaluation on ICDAR-2019 SROIE (scanned receipts, 626 labelled samples).

The dataset is NOT stored in this repo. Fetch the text + label folders (≈1.7 MB) with:

    git clone --depth 1 --filter=blob:none --sparse https://github.com/zzzDavid/ICDAR-2019-SROIE.git sroie
    cd sroie && git sparse-checkout set --no-cone data/box data/key

Usage:
    python -m evaluation.sroie_eval --data <path>/sroie/data --split test [--methods parser,pipeline,llm]

Protocol (decided before looking at results):
  * Fixed split by sorted file id: first 300 = dev (allowed for error analysis/tuning), rest = test
    (reported, never tuned on).
  * Input is the dataset's own OCR word boxes (task-1 ground truth), rebuilt into layout text with the
    same `words_to_layout_text` the production PDF path uses. So this measures *extraction*, not OCR.
  * Fields: company -> vendor_name, date -> invoice_date, total -> total_amount (address is not
    a field this product extracts).
  * Matching: total = numeric equality; date = same calendar day (either a parsed ISO date or the
    raw string normalised); company = case/space/punctuation-insensitive exact match.
  * Pipeline verdict: auto-approved iff consensus overall_score >= 0.85 and no field FLAGGED
    (the production rule). We report coverage (share auto-approved) and precision of auto-approvals
    (share whose three fields are all correct) — the number that matters for a verification product.
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import json
import os
import re
import sys
import time
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

os.environ.setdefault("ENVIRONMENT", "testing")
os.environ.setdefault("DATABASE_URL", "sqlite:///./_eval.db")
os.environ.setdefault("OUTBOX_RELAY_ENABLED", "false")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.invoice_parser import extract_invoice_fields, parse_amount, parse_date  # noqa: E402
from app.services.layout_text import Word, words_to_layout_text  # noqa: E402

DEV_SIZE = 300
FIELDS = ("company", "date", "total")
APPROVE_THRESHOLD = 0.85


# ── data ───────────────────────────────────────────────────────────────────────

@dataclass
class Sample:
    sid: str
    text: str
    truth: dict


def load_box(path: Path) -> list[Word]:
    words: list[Word] = []
    with open(path, encoding="utf-8", errors="replace") as f:
        for row in csv.reader(f):
            if len(row) < 9:
                continue
            try:
                xs = [float(v) for v in row[0:8:2]]
                ys = [float(v) for v in row[1:8:2]]
            except ValueError:
                continue
            text = ",".join(row[8:]).strip()
            if text:
                words.append(Word(text, min(xs), max(xs), min(ys), max(ys)))
    return words


def load_samples(data_dir: Path, split: str) -> list[Sample]:
    ids = sorted(p.stem for p in (data_dir / "key").glob("*.json"))
    ids = ids[:DEV_SIZE] if split == "dev" else ids[DEV_SIZE:] if split == "test" else ids
    out = []
    for sid in ids:
        words = load_box(data_dir / "box" / f"{sid}.csv")
        width = max((w.x1 for w in words), default=1.0) + 20
        out.append(Sample(sid, words_to_layout_text(words, width),
                          json.loads((data_dir / "key" / f"{sid}.json").read_text(encoding="utf-8"))))
    return out


# ── matching ───────────────────────────────────────────────────────────────────

def norm_text(s) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(s or "").upper())


def date_key(s) -> str | None:
    if not s:
        return None
    s = str(s).strip()
    iso = parse_date(s)
    if iso:
        return iso
    for fmt in ("%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y", "%d/%m/%y", "%d-%m-%y", "%d %b %Y", "%d %B %Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(s, fmt).date().isoformat()
        except ValueError:
            continue
    return norm_text(s) or None


def match(fieldname: str, pred, gold) -> bool:
    if pred in (None, "", "N/A"):
        return False
    if fieldname == "total":
        a, b = parse_amount(str(pred)), parse_amount(str(gold))
        return a is not None and b is not None and abs(a) == abs(b)
    if fieldname == "date":
        return date_key(pred) is not None and date_key(pred) == date_key(gold)
    return norm_text(pred) == norm_text(gold)


# ── methods ────────────────────────────────────────────────────────────────────

def predict_parser(sample: Sample) -> dict:
    f = extract_invoice_fields(sample.text)
    return {"company": f.get("vendor_name"), "date": f.get("invoice_date"), "total": f.get("total_amount")}


def predict_pipeline(sample: Sample) -> tuple[dict, bool, float]:
    from app.agents.consensus import run_agent_consensus
    from app.models.document import DocumentCategory

    res = asyncio.run(run_agent_consensus(sample.text, DocumentCategory.INVOICE))
    by = {f["field_key"]: f for f in res["fields"]}
    pred = {"company": (by.get("vendor_name") or {}).get("consensus_value"),
            "date": (by.get("invoice_date") or {}).get("consensus_value"),
            "total": (by.get("total_amount") or {}).get("consensus_value")}
    approved = res["overall_score"] >= APPROVE_THRESHOLD and all(f["validation_status"] == "VALID" for f in res["fields"])
    meta = {"score": res["overall_score"],
            "all_valid": all(f["validation_status"] == "VALID" for f in res["fields"]),
            "key_valid": all((by.get(k) or {}).get("validation_status") == "VALID"
                             for k in ("vendor_name", "invoice_date", "total_amount")),
            "min_key_conf": min(float((by.get(k) or {}).get("confidence_score") or 0)
                                for k in ("vendor_name", "invoice_date", "total_amount"))}
    return pred, approved, meta


LLM_PROMPT = """Extract fields from this receipt/invoice text. Reply with JSON only:
{{"company": <seller/issuer name exactly as printed>, "date": <document date exactly as printed>, "total": <final amount payable as a plain number>}}
Use null for anything not present. Do not guess.

TEXT:
{text}"""


def predict_llm(sample: Sample) -> dict:
    from app.services.llm import call_llm_with_fallback

    raw, _provider = asyncio.run(call_llm_with_fallback(LLM_PROMPT.format(text=sample.text[:6000]), temperature=0.0))
    m = re.search(r"\{.*\}", raw, re.S)
    try:
        d = json.loads(m.group(0)) if m else {}
    except json.JSONDecodeError:
        d = {}
    return {k: d.get(k) for k in FIELDS}


# ── report ─────────────────────────────────────────────────────────────────────

@dataclass
class Tally:
    n: int = 0
    correct: dict = field(default_factory=lambda: {k: 0 for k in FIELDS})
    all3: int = 0
    approved: int = 0
    approved_all3: int = 0
    errors: list = field(default_factory=list)

    def add(self, sample, pred, approved=None):
        self.n += 1
        ok = {k: match(k, pred.get(k), sample.truth.get(k)) for k in FIELDS}
        for k, v in ok.items():
            self.correct[k] += v
        self.all3 += all(ok.values())
        if approved is not None:
            self.approved += approved
            self.approved_all3 += approved and all(ok.values())
        for k, v in ok.items():
            if not v:
                self.errors.append({"id": sample.sid, "field": k, "gold": sample.truth.get(k), "pred": pred.get(k),
                                    "approved": approved})

    def summary(self) -> dict:
        pct = lambda a, b: round(100 * a / b, 1) if b else None  # noqa: E731
        out = {"n": self.n, **{f"{k}_acc": pct(self.correct[k], self.n) for k in FIELDS},
               "all_fields_acc": pct(self.all3, self.n)}
        if self.approved or any(e["approved"] is not None for e in self.errors) or self.n:
            out.update(coverage=pct(self.approved, self.n), precision_of_auto_approved=pct(self.approved_all3, self.approved))
        return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True, type=Path)
    ap.add_argument("--split", choices=["dev", "test", "all"], default="dev")
    ap.add_argument("--methods", default="parser,pipeline")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--out", type=Path, default=None, help="write JSON report (summary + errors) here")
    args = ap.parse_args()

    samples = load_samples(args.data, args.split)
    if args.limit:
        samples = samples[: args.limit]
    report = {"split": args.split, "n": len(samples), "methods": {}}
    for method in args.methods.split(","):
        t, t0, rows = Tally(), time.time(), []
        for s in samples:
            if method == "parser":
                t.add(s, predict_parser(s))
            elif method == "pipeline":
                pred, approved, meta = predict_pipeline(s)
                t.add(s, pred, approved)
                rows.append({"id": s.sid, **meta,
                             **{f"ok_{k}": match(k, pred.get(k), s.truth.get(k)) for k in FIELDS}})
            elif method == "llm":
                t.add(s, predict_llm(s))
        summ = t.summary()
        if method != "pipeline":
            summ.pop("coverage", None)
            summ.pop("precision_of_auto_approved", None)
        summ["seconds_per_doc"] = round((time.time() - t0) / max(len(samples), 1), 3)
        report["methods"][method] = {"summary": summ, "errors": t.errors, "per_doc": rows}
        print(method, json.dumps(summ))
    if args.out:
        args.out.write_text(json.dumps(report, indent=1, default=str), encoding="utf-8")


if __name__ == "__main__":
    main()
