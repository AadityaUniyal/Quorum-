"""Real-browser end-to-end check: what a visitor clicks, plus an accessibility audit of every screen.

    python scripts/e2e_browser.py --base http://localhost:3100

1. Opens the landing page and clicks "Try it now, no sign-up", exactly as a visitor would.
2. Waits until it lands on the review screen of the tampered invoice and the broken arithmetic is explained.
3. Visits every workspace screen as that guest.
4. Runs axe-core (WCAG 2.2 A/AA rules) on each screen, and checks phone width (375 px) for sideways scrolling.

Exits non-zero if the flow breaks, a screen errors, or axe finds a serious or critical violation.
Needs Python Playwright with Chromium, and frontend/node_modules (for axe-core).
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
AXE = ROOT / "frontend" / "node_modules" / "axe-core" / "axe.min.js"
SCREENS = ["/dashboard", "/review", "/documents", "/search", "/analytics", "/benchmarks", "/crawl", "/settings"]
BLOCKING = {"serious", "critical"}
TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]

failures: list[str] = []


def audit(page: Page, name: str) -> None:
    page.add_script_tag(path=str(AXE))
    found = page.evaluate(
        """async (tags) => (await axe.run(document, { runOnly: { type: 'tag', values: tags } })).violations
             .map(v => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length,
                          where: v.nodes.slice(0, 3).map(n => n.target.join(' ')) }))""",
        TAGS,
    )
    blocking = [v for v in found if v["impact"] in BLOCKING]
    print(f"{'PASS' if not blocking else 'FAIL'} a11y {name}: {len(blocking)} serious/critical, {len(found) - len(blocking)} minor")
    for v in found:
        print(f"     [{v['impact']}] {v['id']} x{v['nodes']}: {v['help']}  e.g. {v['where'][:2]}")
    if blocking:
        failures.append(f"a11y {name}")


def no_sideways_scroll(page: Page, name: str) -> None:
    extra = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    ok = extra <= 1
    print(f"{'PASS' if ok else 'FAIL'} phone width {name}: {'fits' if ok else f'{extra}px of sideways scroll'}")
    if not ok:
        failures.append(f"overflow {name}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:3100")
    ap.add_argument("--headed", action="store_true")
    args = ap.parse_args()
    base = args.base.rstrip("/")
    if not AXE.exists():
        sys.exit(f"axe-core not found at {AXE}; run npm ci in frontend/")

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=not args.headed)
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        page = ctx.new_page()
        errors: list[str] = []
        page.on("pageerror", lambda e: errors.append(str(e)))

        page.goto(base + "/", wait_until="networkidle")
        audit(page, "/ (landing)")

        page.get_by_role("button", name="Try it now, no sign-up").first.click()
        page.wait_for_url("**/review?doc_id=*", timeout=150_000)
        page.get_by_text("The arithmetic doesn't hold").first.wait_for(timeout=60_000)
        print("PASS one click lands on the tampered invoice, with the broken arithmetic explained")
        doc_url = page.url
        audit(page, "/review (tampered invoice)")

        for path in SCREENS:
            page.goto(base + path, wait_until="networkidle")
            page.wait_for_timeout(800)  # let queries settle
            if "signin=1" in page.url:
                failures.append(f"{path} sent the guest to sign-in")
                print(f"FAIL {path}: session lost")
                continue
            audit(page, path)

        phone = browser.new_context(viewport={"width": 375, "height": 812}, is_mobile=True, has_touch=True,
                                    storage_state=ctx.storage_state())
        m = phone.new_page()
        for path in ["/", "/dashboard", "/documents", "/analytics", "/settings"]:
            m.goto(base + path, wait_until="networkidle")
            m.wait_for_timeout(500)
            no_sideways_scroll(m, path)
        m.goto(doc_url, wait_until="networkidle")
        no_sideways_scroll(m, "/review")

        if errors:
            failures.append("uncaught page errors")
            print("FAIL uncaught errors in the page:", *errors[:5], sep="\n     ")
        browser.close()

    if failures:
        sys.exit("FAILED: " + ", ".join(failures))
    print("All browser checks passed.")


if __name__ == "__main__":
    main()
