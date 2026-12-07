"""Headless Chromium integration test against a temporary private lab server.
All student IDs and process parameters here are synthetic QA fixtures.
"""
import csv
import io
import json
import os
import socket
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
P = {"Kp_C_per_pct": 1, "tau1_s": 60, "tau2_s": 17.5, "tau3_s": 5.5, "theta_s": 12, "noise_seed": 123, "role": "student"}
TRAP = {**P, "Kp_C_per_pct": .2, "tau1_s": 30, "tau2_s": 0, "tau3_s": 0, "theta_s": 5}
ID = "99999999"
KEY = "test-only-not-a-production-key-0123456789"
with tempfile.TemporaryDirectory() as tmp:
    tmp = Path(tmp)
    (tmp / "db.json").write_text(json.dumps({"students": {ID: P}, "traps": {ID: TRAP}}))
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    origin = f"http://127.0.0.1:{port}"
    env = {**os.environ, "PORT": str(port), "PC_DB": str(tmp / "db.json"), "PC_LOG": str(tmp / "audit.jsonl"), "PC_SIGNING_KEY": KEY, "PC_ORIGIN": origin, "PC_EDGE_KEY": "test-edge-only"}
    server = subprocess.Popen(["node", str(ROOT / "ProcessControl/server.mjs")], env=env)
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
            page.goto(origin)
            expect(page).to_have_title("Process Control Project 2026")
            page.locator("#sid").fill("99999998")
            page.locator("#load").click()
            expect(page.locator("#notice")).to_contain_text("등록된 학번이 아닙니다")
            page.locator("#demo").click()
            expect(page.locator("#lab")).to_be_visible()
            expect(page.locator("#notice")).to_contain_text("연습 전용")
            page.locator("#speed").select_option("50")
            page.locator("#manual").fill("60")
            page.locator("#apply").click()
            page.locator("#start").click()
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
            assert dl.value.suggested_filename.startswith("PRACTICE_")
            expect(page.locator("#history")).to_contain_text("CSV")
            page.once("dialog", lambda dialog: dialog.accept())
            page.locator("#reset").click()
            expect(page.locator("#clock")).to_have_text("0 s · READY")
            expect(page.locator("#vPV")).to_have_text("60.00")
            page.locator("#sid").fill(ID)
            page.locator("#load").click()
            expect(page.locator("#notice")).to_contain_text("학번별 실험 공정")
            page.locator("#mode").select_option("Auto")
            page.locator("#apply").click()
            page.locator("#type").select_option("PI")
            page.locator("#kc").fill("1.0")
            page.locator("#ti").fill("60")
            page.locator("#tune").click()
            page.locator("#stepKey").select_option("sp")
            page.locator("#at").fill("5")
            page.locator("#stepValue").fill("65")
            page.locator("#schedule").click()
            expect(page.locator("#queue")).to_contain_text("5 s")
            page.locator("#speed").select_option("50")
            page.locator("#start").click()
            page.wait_for_function("parseInt(document.querySelector('#clock').textContent) >= 30")
            expect(page.locator("#vSP")).to_have_text("65.00")
            with page.expect_download() as dl:
                page.locator("#stop").click()
            data = tmp / "output.csv"
            dl.value.save_as(data)
            subprocess.run(["node", str(ROOT / "ProcessControl/verify.mjs"), ID, str(data)], env=env, check=True)
            text = data.read_text(encoding="utf-8-sig")
            rows = list(csv.DictReader(io.StringIO(text.split("# HMAC-SHA256,")[0])))
            assert rows[-1]["Dataset"] == "PROJECT" and rows[-1]["SP_C"] == "65"
            assert [int(row["time_s"]) for row in rows] == list(range(len(rows)))
            page.screenshot(path=str(ROOT / "processcontrol-desktop.png"), full_page=True)
            mobile = browser.new_page(viewport={"width": 390, "height": 844}, is_mobile=True)
            mobile.goto(origin)
            mobile.locator("#demo").click()
            expect(mobile.locator("#lab")).to_be_visible()
            assert mobile.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "mobile horizontal overflow"
            mobile.screenshot(path=str(ROOT / "processcontrol-mobile.png"), full_page=True)
            # A verified edge assertion is simulated with a QA-only secret, not real provider traffic.
            agent = browser.new_page(extra_http_headers={"x-pc-agent": "openai", "x-pc-edge-key": "test-edge-only"})
            agent.goto(origin)
            agent.locator("#sid").fill(ID)
            agent.locator("#load").click()
            expect(agent.locator("#notice")).to_contain_text("연습 전용")
            assert not errors, errors
            browser.close()
        print("PASS: Chromium title, invalid ID, demo controls, pause/resume, CSV, reset, registered ID, PI scheduled SP, signed project CSV, mobile layout and simulated trusted agent route")
    finally:
        server.terminate()
        server.wait(timeout=10)
