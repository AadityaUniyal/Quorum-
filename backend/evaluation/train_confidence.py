"""
Train and evaluate the learned confidence model (see app/services/confidence.py).

Protocol:
  1. DEV (300 receipts): per-field logistic regression, C chosen by 5-fold CV log-loss.
  2. Threshold on P(all three correct) chosen on DEV *out-of-fold* predictions: maximise coverage subject to
     precision >= target with at least 10 approvals. Documents with a hard failure (implausible value,
     arithmetic contradiction, critical drift) are never approved.
  3. Fit on all of DEV, freeze, write app/services/confidence_model.json.
  4. Report once on TEST (326): coverage/precision vs the rule gate, Brier score and calibration (ECE).

    python -m evaluation.train_confidence --data <sroie>/data --target 0.95
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

os.environ.setdefault("ENVIRONMENT", "testing")
os.environ.setdefault("OUTBOX_RELAY_ENABLED", "false")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np  # noqa: E402
from sklearn.linear_model import LogisticRegression  # noqa: E402
from sklearn.model_selection import StratifiedKFold, cross_val_predict  # noqa: E402

from app.services.confidence import FIELD_FEATURES, MODEL_PATH, features  # noqa: E402
from evaluation.sroie_eval import APPROVE_THRESHOLD, FIELDS, load_samples, match  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
C_GRID = [0.03, 0.1, 0.3, 1.0, 3.0, 10.0, 30.0]
FIELD_TARGET = 0.98
FIELD_MIN_ACCEPTED = 30


def run_doc(sample) -> dict:
    from app.agents.consensus import run_agent_consensus
    from app.models.document import DocumentCategory

    res = asyncio.run(run_agent_consensus(sample.text, DocumentCategory.INVOICE))
    by = {f["field_key"]: f for f in res["fields"]}
    values = {"vendor_name": (by.get("vendor_name") or {}).get("consensus_value"),
              "invoice_date": (by.get("invoice_date") or {}).get("consensus_value"),
              "total_amount": (by.get("total_amount") or {}).get("consensus_value")}
    pred = {"company": values["vendor_name"], "date": values["invoice_date"], "total": values["total_amount"]}
    hard = (any(float(f.get("critic_score") or 1) <= 0.2 for f in res["fields"] if f["field_key"] in
                ("vendor_name", "invoice_date", "total_amount"))
            or (res.get("smt_verification") or {}).get("status") == "UNSAT"
            or any(d.get("severity") == "CRITICAL" for d in res.get("drift_flags", [])))
    rule = res["overall_score"] >= APPROVE_THRESHOLD and all(f["validation_status"] == "VALID" for f in res["fields"])
    x = features(sample.text, values)
    ok = {k: match(k, pred.get(k), sample.truth.get(k)) for k in FIELDS}
    return {"id": sample.sid, "x": x, "ok": ok, "hard": hard, "rule": rule}


def matrix(rows, fld):
    names = FIELD_FEATURES[fld]
    return np.array([[r["x"][n] for n in names] for r in rows]), np.array([int(r["ok"][fld]) for r in rows])


def fit_field(rows, fld):
    X, y = matrix(rows, fld)
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=0)
    best = None
    for c in C_GRID:
        oof = cross_val_predict(LogisticRegression(C=c, max_iter=2000), X, y, cv=cv, method="predict_proba")[:, 1]
        eps = 1e-6
        ll = -np.mean(y * np.log(oof + eps) + (1 - y) * np.log(1 - oof + eps))
        if best is None or ll < best[1]:
            best = (c, ll, oof)
    final = LogisticRegression(C=best[0], max_iter=2000).fit(X, y)
    return final, best


def gate_stats(rows, p_all, t):
    appr = [r for r, p in zip(rows, p_all, strict=True) if p >= t and not r["hard"]]
    correct = sum(all(r["ok"].values()) for r in appr)
    return len(appr), correct


def choose_threshold(rows, p_all, target):
    best = None
    for t in np.round(np.arange(0.30, 0.995, 0.005), 3):
        n, c = gate_stats(rows, p_all, t)
        if n >= 10 and c / n >= target and (best is None or n > best[1]):
            best = (float(t), n, c)
    return best


def choose_field_threshold(rows, fld, p):
    """Lowest threshold whose dev out-of-fold precision >= FIELD_TARGET with enough accepted fields."""
    y = np.array([int(r["ok"][fld]) for r in rows])
    hard = np.array([r["hard"] for r in rows])
    best = None
    for t in np.round(np.arange(0.50, 0.996, 0.005), 3):
        m = (p >= t) & ~hard
        if m.sum() >= FIELD_MIN_ACCEPTED and y[m].mean() >= FIELD_TARGET and (best is None or m.sum() > best[1]):
            best = (float(t), int(m.sum()), float(y[m].mean()))
    return best


def ece(y, p, bins=10):
    y, p = np.asarray(y), np.asarray(p)
    edges = np.linspace(0, 1, bins + 1)
    err = 0.0
    for lo, hi in zip(edges[:-1], edges[1:], strict=True):
        m = (p >= lo) & (p < hi) if hi < 1 else (p >= lo) & (p <= hi)
        if m.any():
            err += m.mean() * abs(y[m].mean() - p[m].mean())
    return float(err)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", type=Path, required=True)
    ap.add_argument("--target", type=float, default=0.95)
    a = ap.parse_args()

    dev = [run_doc(s) for s in load_samples(a.data, "dev")]
    test = [run_doc(s) for s in load_samples(a.data, "test")]

    model = {"version": "sroie-dev-v1", "trained_at": datetime.now(UTC).isoformat(timespec="seconds"),
             "training": {"split": "SROIE dev (first 300 by id)", "n": len(dev)}, "fields": {}}
    oof = {}
    for fld in FIELDS:
        final, (c, ll, oof_p) = fit_field(dev, fld)
        oof[fld] = oof_p
        model["fields"][fld] = {"features": FIELD_FEATURES[fld], "coef": [round(float(w), 6) for w in final.coef_[0]],
                                "intercept": round(float(final.intercept_[0]), 6), "C": c, "cv_logloss": round(float(ll), 4)}
    for fld in FIELDS:
        ft = choose_field_threshold(dev, fld, oof[fld])
        model["fields"][fld]["accept_threshold"] = None if ft is None else ft[0]
        model["fields"][fld]["dev_oof_accept"] = None if ft is None else {
            "accepted": ft[1], "coverage": round(ft[1] / len(dev), 4), "precision": round(ft[2], 4)}
    model["field_target_precision"] = FIELD_TARGET
    p_all_dev = oof["company"] * oof["date"] * oof["total"]
    chosen = choose_threshold(dev, p_all_dev, a.target)
    if chosen is None:
        print("No threshold reaches the precision target on dev; refusing to ship a gate.")
        model["threshold"] = 1.01
    else:
        model["threshold"] = chosen[0]
    model["training"]["dev_oof_gate"] = None if chosen is None else {
        "threshold": chosen[0], "approved": chosen[1], "precision": round(chosen[2] / chosen[1], 4),
        "coverage": round(chosen[1] / len(dev), 4)}
    MODEL_PATH.write_text(json.dumps(model, indent=1), encoding="utf-8")

    # ── TEST (once) ──
    def probs(rows, fld):
        spec = model["fields"][fld]
        X, _ = matrix(rows, fld)
        z = spec["intercept"] + X @ np.array(spec["coef"])
        return 1 / (1 + np.exp(-z))

    pt = {fld: probs(test, fld) for fld in FIELDS}
    p_all_test = pt["company"] * pt["date"] * pt["total"]
    n, c = gate_stats(test, p_all_test, model["threshold"])
    rule_n = sum(r["rule"] for r in test)
    rule_c = sum(r["rule"] and all(r["ok"].values()) for r in test)
    comb = [r for r, p in zip(test, p_all_test, strict=True) if r["rule"] or (p >= model["threshold"] and not r["hard"])]
    comb_c = sum(all(r["ok"].values()) for r in comb)
    field_acc, acc_total = {}, 0
    for fld in FIELDS:
        thr = model["fields"][fld]["accept_threshold"]
        y = np.array([int(r["ok"][fld]) for r in test])
        hard = np.array([r["hard"] for r in test])
        m = (pt[fld] >= thr) & ~hard if thr is not None else np.zeros(len(test), bool)
        acc_total += int(m.sum())
        field_acc[fld] = {"threshold_from_dev": thr, "accepted": int(m.sum()), "coverage": round(float(m.mean()), 4),
                          "precision": round(float(y[m].mean()), 4) if m.any() else None}
    field_acc["human_field_checks_saved"] = round(acc_total / (3 * len(test)), 4)
    calib = {}
    for fld in FIELDS:
        y = np.array([int(r["ok"][fld]) for r in test])
        calib[fld] = {"brier": round(float(np.mean((pt[fld] - y) ** 2)), 4), "ece": round(ece(y, pt[fld]), 4),
                      "base_rate": round(float(y.mean()), 4)}
    report = {
        "precision_target": a.target, "threshold_from_dev": model["threshold"], "dev_oof": model["training"]["dev_oof_gate"],
        "test": {
            "n": len(test),
            "rule_gate": {"approved": rule_n, "coverage": round(rule_n / len(test), 4),
                          "precision": round(rule_c / rule_n, 4) if rule_n else None},
            "learned_gate": {"approved": n, "coverage": round(n / len(test), 4), "precision": round(c / n, 4) if n else None},
            "rule_or_learned": {"approved": len(comb), "coverage": round(len(comb) / len(test), 4),
                                "precision": round(comb_c / len(comb), 4) if comb else None},
            "calibration": calib,
            "field_acceptance": field_acc,
        },
    }
    out = ROOT / "docs" / "confidence_eval.json"
    out.write_text(json.dumps(report, indent=1), encoding="utf-8")
    print(json.dumps(report, indent=1))

    # risk-coverage curve on TEST for the learned score (threshold fixed from dev is marked)
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    order = np.argsort(-p_all_test)
    ok_all = np.array([all(test[i]["ok"].values()) and not test[i]["hard"] for i in order])
    k = np.arange(1, len(order) + 1)
    prec = np.cumsum(ok_all) / k
    fig, ax = plt.subplots(1, 2, figsize=(10, 4), dpi=150)
    ax[0].plot(100 * k / len(order), 100 * prec, color="#2b6cb0", lw=1.8, label="learned confidence (ranked)")
    if rule_n:
        ax[0].scatter([100 * rule_n / len(test)], [100 * rule_c / rule_n], color="#8a8f98", zorder=3, label="rule gate")
    if n:
        ax[0].scatter([100 * n / len(test)], [100 * c / n], color="#c05621", zorder=3,
                      label=f"learned gate (t={model['threshold']} from dev)")
    ax[0].axhline(100 * a.target, ls=":", color="#2f855a", lw=1)
    ax[0].set_xlabel("Coverage: auto-approved (%)")
    ax[0].set_ylabel("Precision: all 3 fields correct (%)")
    ax[0].set_ylim(0, 102)
    ax[0].grid(alpha=0.25)
    ax[0].legend(fontsize=8, loc="lower left")
    ax[0].set_title("Held-out test: risk vs coverage", fontsize=10)
    for fld, color in zip(FIELDS, ("#2b6cb0", "#2f855a", "#c05621"), strict=True):
        y = np.array([int(r["ok"][fld]) for r in test])
        bins = np.linspace(0, 1, 6)
        idx = np.clip(np.digitize(pt[fld], bins) - 1, 0, 4)
        xs = [pt[fld][idx == b].mean() for b in range(5) if (idx == b).sum() >= 5]
        ys = [y[idx == b].mean() for b in range(5) if (idx == b).sum() >= 5]
        ax[1].plot(xs, ys, marker="o", color=color, label=f"{fld} (ECE {calib[fld]['ece']:.3f})")
    ax[1].plot([0, 1], [0, 1], ls="--", color="#999", lw=1)
    ax[1].set_xlabel("Predicted probability correct")
    ax[1].set_ylabel("Observed share correct")
    ax[1].set_title("Held-out test: calibration", fontsize=10)
    ax[1].legend(fontsize=8)
    ax[1].grid(alpha=0.25)
    fig.tight_layout()
    fig.savefig(ROOT / "docs" / "confidence_curve.png")


if __name__ == "__main__":
    main()
