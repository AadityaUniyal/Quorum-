"""End-to-end smoke test against a running Quorum, through the same URL a visitor uses.

    python scripts/smoke_live.py https://quorum-os.vercel.app            # health + landing page
    python scripts/smoke_live.py https://quorum-os.vercel.app --guest    # also run the one-click guest demo

``--guest`` does what the "Try it now" button does: it opens a guest workspace (deleted by the server after a day),
uploads the clean and the tampered sample invoice, and checks that the clean one is verified without a person and the
tampered one is sent to review. It exits non-zero on the first thing that is wrong.
"""

import argparse
import sys
import time
from pathlib import Path

import requests

SAMPLES = Path(__file__).resolve().parent.parent / "frontend" / "public" / "samples"
CLEAN = "harbor-lane-INV-2026-0412.pdf"
TAMPERED = "harbor-lane-INV-2026-0431-tampered.pdf"
COLD_START_SECONDS = 120  # free hosting sleeps when idle


def check(ok: bool, what: str) -> None:
    print(("PASS " if ok else "FAIL ") + what, flush=True)
    if not ok:
        sys.exit(1)


def wait_until_up(s: requests.Session, base: str) -> None:
    end = time.time() + COLD_START_SECONDS
    while True:
        try:
            r = s.get(f"{base}/health/live", timeout=30)
            if r.status_code == 200:
                check(r.json().get("status") == "alive", "API is up behind the site's proxy")
                return
        except requests.RequestException:
            pass
        if time.time() > end:
            check(False, f"API did not come up within {COLD_START_SECONDS}s")
        time.sleep(5)


def run_guest_demo(s: requests.Session, base: str) -> None:
    r = s.post(f"{base}/api/auth/guest", timeout=60)
    check(r.status_code == 201, f"guest workspace opens (HTTP {r.status_code})")
    h = {"Authorization": f"Bearer {r.json()['access_token']}"}
    me = s.get(f"{base}/api/auth/me", headers=h, timeout=30).json()
    check(me.get("is_guest") is True and me.get("role") != "ADMIN", "guest is a non-admin, temporary account")

    ids = {}
    for name in (CLEAN, TAMPERED):
        with open(SAMPLES / name, "rb") as f:
            r = s.post(f"{base}/api/documents/upload", headers=h,
                       files={"file": (name, f, "application/pdf")}, timeout=60)
        check(r.status_code == 201, f"upload {name} (HTTP {r.status_code})")
        ids[name] = r.json()["id"]

    final = {}
    end = time.time() + 180
    while len(final) < len(ids) and time.time() < end:
        for name, doc_id in ids.items():
            if name in final:
                continue
            d = s.get(f"{base}/api/documents/{doc_id}", headers=h, timeout=30).json()
            if d["status"] not in ("INGESTED", "PROCESSING"):
                final[name] = d
        time.sleep(2)
    check(len(final) == len(ids), "both invoices finish processing within 3 minutes")

    check(final[CLEAN]["status"] == "PROCESSED", f"clean invoice is verified ({final[CLEAN]['status']})")
    check(final[TAMPERED]["status"] == "AWAITING_REVIEW", f"tampered invoice goes to review ({final[TAMPERED]['status']})")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("base_url")
    ap.add_argument("--guest", action="store_true", help="also run the one-click guest demo end to end")
    args = ap.parse_args()
    base = args.base_url.rstrip("/")

    s = requests.Session()
    s.headers["User-Agent"] = "quorum-smoke/1.0"
    wait_until_up(s, base)

    r = s.get(base + "/", timeout=30)
    check(r.status_code == 200 and "Try it now" in r.text, "landing page serves the one-click demo")
    r = s.get(f"{base}/samples/{TAMPERED}", timeout=30)
    check(r.status_code == 200 and r.content[:5] == b"%PDF-", "sample invoices are served")

    if args.guest:
        run_guest_demo(s, base)
    print("All checks passed.")


if __name__ == "__main__":
    main()
