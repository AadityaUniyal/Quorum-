"""Capture the README screenshots from a locally running Quorum.

Needs the backend on :8000 with an empty or throwaway database, the frontend dev server, and Python Playwright
(`pip install playwright && playwright install chromium`). A throwaway account is created on that local instance.

    python scripts/take_screenshots.py --base http://localhost:3100
"""
from __future__ import annotations

import argparse
import secrets
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SAMPLES = ROOT / "docs" / "samples"
OUT = ROOT / "docs" / "screenshots"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:3100")
    args = ap.parse_args()
    base = args.base.rstrip("/")
    OUT.mkdir(parents=True, exist_ok=True)

    email = f"screens-{secrets.token_hex(4)}@quorumlocal.dev"
    password = "Shots-" + secrets.token_urlsafe(18)

    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2, color_scheme="dark")
        page = ctx.new_page()
        page.goto(base + "/")
        api = ctx.request
        assert api.post(base + "/api/auth/register", data={"email": email, "password": password, "full_name": "Demo Reviewer", "role": "OPERATOR"}).ok
        assert api.post(base + "/api/auth/login", data={"email": email, "password": password}).ok

        ids = {}
        for pdf in sorted(SAMPLES.glob("*.pdf")):
            r = api.post(base + "/api/documents/upload", multipart={"file": {"name": pdf.name, "mimeType": "application/pdf", "buffer": pdf.read_bytes()}})
            assert r.ok, r.text()
            ids[pdf.stem] = r.json()["id"]
        # wait for the pipeline
        for _ in range(60):
            states = [api.get(f"{base}/api/documents/{i}").json()["status"] for i in ids.values()]
            if all(s not in ("INGESTED", "PROCESSING") for s in states):
                break
            time.sleep(1)

        def shot(path: str, name: str, wait: float = 2.5, select: str | None = None) -> None:
            page.goto(base + path)
            page.wait_for_load_state("networkidle")
            time.sleep(wait)
            if select:
                page.wait_for_selector(select, timeout=60000)
                page.click(select)
                time.sleep(0.8)
            page.screenshot(path=str(OUT / f"{name}.png"))
            print("saved", OUT / f"{name}.png")

        tampered = ids["harbor-lane-INV-2026-0431-tampered"]
        shot(f"/review?doc_id={tampered}", "review-tampered", select="#box-total_amount")
        shot(f"/documents/{ids['harbor-lane-INV-2026-0412']}", "document-verified")
        shot("/dashboard", "overview")

        # public landing (signed-out context)
        anon = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2, color_scheme="dark")
        lp = anon.new_page()
        lp.goto(base + "/")
        lp.wait_for_load_state("networkidle")
        time.sleep(1.5)
        lp.screenshot(path=str(OUT / "landing.png"))
        print("saved", OUT / "landing.png")
        browser.close()


if __name__ == "__main__":
    main()
