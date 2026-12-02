"""
Risk–coverage analysis for the auto-approval gate.

Picks the approval threshold on the DEV split (max coverage subject to a precision target) and reports
it, unchanged, on the TEST split. Compares two gating policies:

  * strict   – production rule: every extracted field VALID and overall score >= t
  * key-only – only the fields a receipt actually has (vendor, date, total) must be VALID, min confidence >= t

Usage:
    python -m evaluation.risk_coverage --dev dev.json --test test.json --target 0.95 --plot docs/risk_coverage.png
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

THRESHOLDS = [round(0.50 + 0.01 * i, 2) for i in range(50)]


def rows_of(report_path: Path) -> list[dict]:
    r = json.loads(report_path.read_text(encoding="utf-8"))
    return r["methods"]["pipeline"]["per_doc"]


def approve(row: dict, policy: str, t: float) -> bool:
    if policy == "strict":
        return row["all_valid"] and row["score"] >= t
    return row["key_valid"] and row["min_key_conf"] >= t


def correct(row: dict) -> bool:
    return row["ok_company"] and row["ok_date"] and row["ok_total"]


def curve(rows: list[dict], policy: str) -> list[tuple[float, float, float | None, int]]:
    out = []
    for t in THRESHOLDS:
        appr = [r for r in rows if approve(r, policy, t)]
        prec = sum(correct(r) for r in appr) / len(appr) if appr else None
        out.append((t, len(appr) / len(rows), prec, len(appr)))
    return out


def pick(c, target: float):
    ok = [x for x in c if x[2] is not None and x[2] >= target and x[3] >= 5]
    return max(ok, key=lambda x: (x[1], -x[0])) if ok else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dev", type=Path, required=True)
    ap.add_argument("--test", type=Path, required=True)
    ap.add_argument("--target", type=float, default=0.95)
    ap.add_argument("--plot", type=Path, default=None)
    ap.add_argument("--out", type=Path, default=None)
    a = ap.parse_args()
    dev, test = rows_of(a.dev), rows_of(a.test)
    result = {"precision_target": a.target}
    for policy in ("strict", "key-only"):
        chosen = pick(curve(dev, policy), a.target)
        if not chosen:
            result[policy] = {"note": "no threshold reaches the target on dev"}
            continue
        t = chosen[0]
        tc = {x[0]: x for x in curve(test, policy)}[t]
        result[policy] = {"threshold_from_dev": t,
                          "dev": {"coverage": round(100 * chosen[1], 1), "precision": round(100 * chosen[2], 1), "n": chosen[3]},
                          "test": {"coverage": round(100 * tc[1], 1),
                                   "precision": None if tc[2] is None else round(100 * tc[2], 1), "n": tc[3]}}
    print(json.dumps(result, indent=1))
    if a.out:
        a.out.write_text(json.dumps(result, indent=1), encoding="utf-8")

    if a.plot:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt

        # Scores are not discriminative enough for a meaningful curve, so compare policies at the production
        # threshold (0.85) directly: bar height = precision, label = coverage.
        t = 0.85
        bars = [("approve everything", len(test), sum(correct(r) for r in test))]
        for policy in ("strict", "key-only"):
            appr = [r for r in test if approve(r, policy, t)]
            bars.append((f"{policy} gate", len(appr), sum(correct(r) for r in appr)))
        fig, ax = plt.subplots(figsize=(6.4, 4.0), dpi=150)
        colors = ["#c05621", "#2b6cb0", "#8a8f98"]
        for i, (name, n, ok) in enumerate(bars):
            prec = 100 * ok / n if n else 0
            ax.bar(i, prec, color=colors[i], width=0.6)
            label = f"{prec:.1f}% correct\n{n} docs ({100 * n / len(test):.1f}% auto-approved)"
            ax.text(i, prec + 2, label, ha="center", fontsize=8)
        ax.axhline(100 * a.target, ls=":", lw=1, color="#2f855a")
        ax.text(2.45, 100 * a.target + 1, f"{100 * a.target:.0f}% target", fontsize=7, color="#2f855a", ha="right")
        ax.set_xticks(range(len(bars)), [b[0] for b in bars], fontsize=9)
        ax.set_ylabel("Precision: all 3 fields correct (%)")
        ax.set_ylim(0, 115)
        ax.set_title(f"SROIE held-out test (n={len(test)}): what each approval policy lets through", fontsize=10)
        ax.grid(axis="y", alpha=0.25)
        fig.tight_layout()
        a.plot.parent.mkdir(parents=True, exist_ok=True)
        fig.savefig(a.plot)
        print("plot ->", a.plot)


if __name__ == "__main__":
    main()
