"""Headless Chromium test for static Pages UI. Uses synthetic IDs in the browser fixture."""
import csv
import io
import json
import hashlib
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
P = {"Kp_C_per_pct": 1, "tau1_s": 60, "tau2_s": 17.5, "tau3_s": 5.5, "theta_s": 12, "noise_seed": 123, "role": "student"}
TRAP = {**P, "Kp_C_per_pct": .2, "tau1_s": 30, "tau2_s": 0, "tau3_s": 0, "theta_s": 5}
ID = "99999999"
FIELDS = ("Kp_C_per_pct", "tau1_s", "tau2_s", "tau3_s", "theta_s", "noise_seed")
KEY = hashlib.pbkdf2_hmac("sha256", ID.encode(), b"ProcessControl2026:lookup:v1", 120000, 16).hex()
fixture = {KEY: [[P[k] for k in FIELDS], [TRAP[k] for k in FIELDS]]}
actual = json.loads((ROOT / "ProcessControl/process-db.json").read_text())
assert len(actual) == 48 and all(len(v) == 2 and all(len(a) == 6 for a in v) for v in actual.values())
with tempfile.TemporaryDirectory() as tmp:
    tmp = Path(tmp)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    origin = f"http://127.0.0.1:{port}"
    server = subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "--directory", str(ROOT / "ProcessControl")])
    try:
        for _ in range(100):
            try:
                urllib.request.urlopen(origin, timeout=1).close()
                break
            except OSError:
                time.sleep(.1)
        else:
            raise RuntimeError("Server did not start")
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            page = browser.new_page(viewport={"width": 1440, "height": 1000}, accept_downloads=True)
            errors = []
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.route("**/process-db.json", lambda route: route.fulfill(json=fixture))
            page.goto(origin)
            assert page.locator("#accessCode, #demo, #dv, #dvPlot, #vDV, #schedule, #queue, #stepKey").count() == 0
            assert page.locator("header").inner_text().strip() == "Process Control Project 2026"
            assert "서버 없이" not in page.locator(".login").inner_text()
            expect(page).to_have_title("Process Control Project 2026")
            page.locator("#sid").fill("99999998")
            page.locator("#load").click()
            expect(page.locator("#notice")).to_contain_text("등록된 학번이 아닙니다")
            page.locator("#sid").fill(ID)
            page.locator("#load").click()
            expect(page.locator("#lab")).to_be_visible()
            expect(page.locator("#notice")).to_contain_text("학번별 실험 공정")
            expect(page.locator("#vMV")).to_have_text("0.00")
            expect(page.locator("#manual")).to_have_value("0")
            expect(page.locator("#manual")).to_be_enabled()
            expect(page.locator("#sp")).to_be_disabled()
            expect(page.locator("#sp")).to_have_css("opacity", "0.6")
            expect(page.locator("#td")).to_be_disabled()
            expect(page.locator("#td")).to_have_css("opacity", "0.6")
            page.locator("#speed").select_option("50")
            page.locator("#start").click()
            page.wait_for_function("parseInt(document.querySelector('#clock').textContent) >= 5")
            page.locator("#manual").fill("60")
            page.locator("#apply").click()
            expect(page.locator("#clock")).to_contain_text("RUNNING")
            page.wait_for_function("parseInt(document.querySelector('#clock').textContent) >= 20")
            page.locator("#pause").click()
            expect(page.locator("#clock")).to_contain_text("PAUSED")
            paused = page.locator("#clock").inner_text()
            page.wait_for_timeout(350)
            assert paused == page.locator("#clock").inner_text()
            page.locator("#start").click()
            page.wait_for_function("parseInt(document.querySelector('#clock').textContent) >= 40")
            with page.expect_download() as dl:
                page.locator("#stop").click()
            assert dl.value.suggested_filename.startswith("ProcessControl_")
            manual_csv = tmp / "manual.csv"
            dl.value.save_as(manual_csv)
            manual_rows = list(csv.DictReader(io.StringIO(manual_csv.read_text(encoding="utf-8-sig"))))
            assert manual_rows[0]["MV_pct"] == "0" and manual_rows[-1]["MV_pct"] == "60"
            assert all("DV" not in k for k in manual_rows[0])
            assert all(abs(float(row["PV_C"])-60) < 0.3 for row in manual_rows if float(row["MV_pct"]) == 0)
            expect(page.locator("#history")).to_contain_text("CSV")
            page.once("dialog", lambda dialog: dialog.accept())
            page.locator("#reset").click()
            expect(page.locator("#clock")).to_have_text("0 s · READY")
            expect(page.locator("#vPV")).to_have_text("60.00")
            expect(page.locator("#vMV")).to_have_text("0.00")
            expect(page.locator("#manual")).to_have_value("0")
            page.locator("#sid").fill(ID)
            page.locator("#load").click()
            expect(page.locator("#notice")).to_contain_text("학번별 실험 공정")
            page.locator("#mode").select_option("Auto")
            expect(page.locator("#manual")).to_be_disabled()
            expect(page.locator("#manual")).to_have_css("opacity", "0.6")
            expect(page.locator("#sp")).to_be_enabled()
            page.locator("#apply").click()
            page.locator("#type").select_option("P")
            expect(page.locator("#ti")).to_be_disabled()
            expect(page.locator("#td")).to_be_disabled()
            page.locator("#type").select_option("PID")
            expect(page.locator("#ti")).to_be_enabled()
            expect(page.locator("#td")).to_be_enabled()
            page.locator("#type").select_option("PI")
            page.locator("#kc").fill("1.0")
            page.locator("#ti").fill("60")
            page.locator("#tune").click()
            page.locator("#speed").select_option("50")
            page.locator("#start").click()
            page.wait_for_function("parseInt(document.querySelector('#clock').textContent) >= 5")
            page.locator("#sp").fill("65")
            page.locator("#apply").click()
            page.wait_for_function("parseInt(document.querySelector('#clock').textContent) >= 30")
            expect(page.locator("#vSP")).to_have_text("65.00")
            with page.expect_download() as dl:
                page.locator("#stop").click()
            data = tmp / "output.csv"
            dl.value.save_as(data)
            text = data.read_text(encoding="utf-8-sig")
            rows = list(csv.DictReader(io.StringIO(text)))
            assert rows[-1]["Student_ID"] == ID and "# HMAC-SHA256" not in text
            assert rows[-1]["Dataset"] == "PROJECT" and rows[-1]["SP_C"] == "65"
            assert [int(row["time_s"]) for row in rows] == list(range(len(rows)))
            page.screenshot(path=str(ROOT / "processcontrol-desktop.png"), full_page=True)
            mobile = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True)
            mobile.route("**/process-db.json", lambda route: route.fulfill(json=fixture))
            mobile.goto(origin)
            mobile.locator("#sid").fill(ID)
            mobile.locator("#load").click()
            expect(mobile.locator("#lab")).to_be_visible()
            assert mobile.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "mobile horizontal overflow"
            mobile.screenshot(path=str(ROOT / "processcontrol-mobile.png"), full_page=True)
            # Declared UA test only, not verified provider traffic.
            agent = browser.new_page(user_agent="QA ChatGPT-User")
            agent.route("**/process-db.json", lambda route: route.fulfill(json=fixture))
            agent.goto(origin)
            agent.locator("#sid").fill(ID)
            agent.locator("#load").click()
            expect(agent.locator("#notice")).to_contain_text("연습 전용")
            assert not errors, errors
            browser.close()
        print("PASS: Chromium title, invalid ID, zero initial MV, gray disabled inputs, removed controls, manual MV step, pause/resume, CSV, reset, registered ID, PI direct SP step, local project CSV, mobile layout and declared agent route")
    finally:
        server.terminate()
        server.wait(timeout=10)
