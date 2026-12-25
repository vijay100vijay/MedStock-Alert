#!/usr/bin/env python3
"""Verify the bundled Supabase browser SDK works with its CDN blocked and email sign-in retries after reconnect."""
import json
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from functools import partial

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
auth_requests = []
sdk_responses = []
cdn_requests = []

class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass

server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(ROOT)))
thread = threading.Thread(target=server.serve_forever, daemon=True)
thread.start()
base_url = f"http://127.0.0.1:{server.server_port}"

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        context = browser.new_context()
        context.add_init_script("""
          localStorage.setItem('medstock-privacy-accepted-version', '2026-12-24-v3');
        """)
        page = context.new_page()
        page.route("**/cdn.jsdelivr.net/**", lambda route: (cdn_requests.append(route.request.url), route.abort())[1])
        page.on("response", lambda response: sdk_responses.append(response.url) if response.url.endswith("/vendor/supabase.min.js") and response.ok else None)

        def auth_stub(route):
            auth_requests.append({"method": route.request.method, "url": route.request.url})
            headers = {
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Headers": "*",
                "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
                "Content-Type": "application/json"
            }
            if route.request.method == "OPTIONS":
                route.fulfill(status=204, headers=headers, body="")
            else:
                route.fulfill(status=400, headers=headers, body=json.dumps({
                    "code": "invalid_credentials",
                    "message": "Invalid login credentials"
                }))

        page.route("**/auth/v1/token*", auth_stub)
        page.goto(base_url + "/index.html", wait_until="domcontentloaded")
        page.wait_for_function("window.supabase && typeof window.supabase.createClient === 'function'")
        assert sdk_responses, "The local bundled Supabase SDK did not load."
        assert not cdn_requests, "The app attempted to load a CDN script."

        page.locator("#authSignInBtn").click()
        page.locator("#authEmailForm").wait_for(state="visible")
        page.locator("#authEmailForm [name=email]").fill("offline-check@example.invalid")
        page.locator("#authEmailForm [name=password]").fill("NotARealPassword123")

        context.set_offline(True)
        page.locator("#authEmailSubmit").click()
        status = page.locator("#authEmailStatus")
        status.wait_for()
        assert status.inner_text() == "No internet connection. Connect and try again.", status.inner_text()

        context.set_offline(False)
        page.locator("#authEmailSubmit").click()
        page.wait_for_function("""() => {
          const text = document.querySelector('#authEmailStatus')?.textContent || '';
          return text && text !== 'No internet connection. Connect and try again.';
        }""")
        assert auth_requests, "Retry after reconnect did not reach the Supabase auth endpoint."
        assert not cdn_requests, "The app attempted to load a CDN script."
        print("PASS Local Supabase SDK loaded with jsDelivr blocked.")
        print("PASS Offline email sign-in displayed the exact no-internet message.")
        print("PASS Retrying after reconnect reached the auth endpoint.")
        browser.close()
finally:
    server.shutdown()
    server.server_close()
