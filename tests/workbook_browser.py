"""Run against a disposable SQLite loopback Desktop only. Synthetic spreadsheet workbook."""

import argparse
import contextlib
import csv
import hashlib
import io
import json
import mimetypes
import os
import re
import secrets
import signal
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import Error as BrowserError
from playwright.sync_api import expect, sync_playwright


def button(area, name):
    return area.get_by_role("button", name=name, exact=True)


def run(browser, origin, site, out, mode, width):
    assert (
        urlsplit(origin).hostname == "127.0.0.1" and urlsplit(origin).scheme == "http"
    )
    mobile = width < 850
    spec = f"{mode}-{width}"
    dest = out / spec
    dest.mkdir(parents=True, exist_ok=True)
    contexts = []
    logs = {
        "passed": False,
        "browser": browser.version,
        "errors": [],
        "failures": [],
        "console": [],
        "checks": [],
        "external": [],
        "downloads": [],
        "viewer": [],
    }
    root = site / "assets/desktop"
    app = next(
        a
        for a in json.loads((root / "apps.json").read_bytes())["apps"]
        if a["id"] == "spreadsheet"
    )
    logs["bundle"] = app["bundleSHA256"]
    assets = {"assets/desktop/apps.json"}
    for k, v in app["files"].items():
        path = Path(app["path"]).parent / k
        assert hashlib.sha256((site / path).read_bytes()).hexdigest() == v["sha256"]
        assets.add(path.as_posix())

    files = next(
        a
        for a in json.loads((root / "apps.json").read_bytes())["apps"]
        if a["id"] == "files"
    )
    for k, v in files["files"].items():
        path = Path(files["path"]).parent / k
        assert hashlib.sha256((site / path).read_bytes()).hexdigest() == v["sha256"]
        assets.add(path.as_posix())

    def click(x):
        if mobile:
            x.tap()
        else:
            x.click()

    def shot(p, label):
        p.screenshot(
            path=dest / f"{label}.png",
            mask=[p.locator(".panel .account,.account-form,#feedback")],
        )

    def open_page():
        ctx = browser.new_context(
            viewport={"width": width, "height": 844 if mobile else 810},
            has_touch=mobile,
            is_mobile=mobile,
            service_workers="block",
            accept_downloads=True,
        )
        contexts.append(ctx)
        p = ctx.new_page()
        p.set_default_timeout(13000)

        def routed(r):
            address = urlsplit(r.request.url)
            key = address.path.lstrip("/")
            if not r.request.url.startswith(origin + "/"):
                logs["external"].append(address.hostname)
                return r.abort()
            if key in assets:
                logs["viewer"].append(key)
                return r.fulfill(
                    path=site / key,
                    headers={
                        "Cross-Origin-Opener-Policy": "same-origin",
                        "Cross-Origin-Embedder-Policy": "require-corp",
                        "X-Content-Type-Options": "nosniff",
                    },
                    content_type=mimetypes.guess_type(key)[0],
                )
            r.continue_()

        def capture(r):
            if r.status < 400:
                return
            path = urlsplit(r.url).path
            item = [r.status, path]
            if path == "/gateway/use":
                req = r.request.post_data_json
                item.extend(
                    [req.get("resource"), req.get("operation"), req.get("path")]
                )
            logs["failures"].append(item)

        ctx.route("**/*", routed)
        p.on("pageerror", lambda e: logs["errors"].append(str(e)[:130]))
        p.on("response", capture)
        p.on("download", lambda d: logs["downloads"].append(d.suggested_filename))
        p.on(
            "console",
            lambda m: (
                logs["console"].append(m.text[:130]) if m.type == "error" else None
            ),
        )
        p.add_init_script(
            "localStorage.setItem('webos:guest-weather-maps-dismissed','1')"
        )
        p.goto(origin + "/")
        p.locator(".panel .app-menu-button").first.wait_for(timeout=20000)
        adapter = p.evaluate(
            """()=>{const gl=document.createElement('canvas').getContext('webgl2');const name=gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);gl.getExtension('WEBGL_lose_context')?.loseContext();return name}"""
        )
        logs["renderer"] = adapter
        assert (
            not re.search(r"SwiftShader|llvmpipe|softpipe", adapter, re.IGNORECASE)
            if mode == "gpu"
            else "SwiftShader" in adapter
        )
        return p

    def show(p):
        click(p.locator(".panel .app-menu-button").first)
        for depth, label in enumerate(["System Tools", "Files"]):
            item = p.locator(f'.menu-pane[data-depth="{depth}"]').get_by_role(
                "menuitem", name=label, exact=True
            )
            if mobile:
                item.tap()
            else:
                item.press("Enter")
        w = p.locator(".window:has(.webos-files)")
        button(w, "Upload").wait_for(timeout=16000)
        idle(w)
        return w

    def idle(w):
        expect(w.locator(".webos-files-browser")).to_have_attribute(
            "aria-busy", "false", timeout=16000
        )

    def close(w):
        if not w.is_visible():
            click(w.page.locator('.panel .task[data-app="files"]'))
            click(w.page.locator(".task-popup button[data-window-id]").first)
        click(w.locator(':scope > .window-caption button[aria-label="Close"]'))
        w.wait_for(state="detached")

    def user():
        return "p" + secrets.token_hex(5), secrets.token_hex(13)

    def account(p, u, create=True):
        label = "Register" if create else "Sign in"
        click(p.locator(".panel .account").first)
        click(button(p, label))
        f = p.locator("form.account-form")
        f.locator("input[name=username]").fill(u[0])
        f.locator("input[name=password]").fill(u[1])
        if create:
            f.locator("input[name=confirmation]").fill(u[1])
        click(button(f, label))
        expect(p.locator(".panel .account").first).to_contain_text(u[0], timeout=16000)

    def sheet(p):
        click(p.locator(".panel .app-menu-button").first)
        for depth, label in enumerate(
            ["Office", "Spreadsheet (Jspreadsheet CE + SheetJS CE)"]
        ):
            item = p.locator(f'.menu-pane[data-depth="{depth}"]').get_by_role(
                "menuitem", name=label, exact=True
            )
            if mobile:
                item.tap()
            else:
                item.press("Enter")
        w = p.locator(".window:has(.spreadsheet-content)")
        cell(w).wait_for(timeout=16000)
        return w

    def cell(w, x=0, y=0):
        return w.locator(f'.spreadsheet-grid td[data-x="{x}"][data-y="{y}"]').first

    try:
        p = open_page()
        started = time.monotonic()
        w = sheet(p)
        bar = w.locator(".spreadsheet-cell-bar")
        status = w.locator(".app-status")
        expect(status).to_contain_text("Temporary workbook")
        expect(bar).to_be_in_viewport(ratio=1)
        if mobile:
            assert (
                bar.bounding_box()["height"] >= 44
                and cell(w).bounding_box()["height"] >= 40
            )
        shot(p, "start")

        def fill(x, y, label, value):
            click(cell(w, x, y))
            expect(bar.locator(".spreadsheet-address")).to_have_text(label)
            if mobile:
                click(bar)
            else:
                bar.press("Enter")
            edit = w.get_by_role("textbox", name="Edit " + label, exact=True)
            expect(edit).to_be_focused()
            edit.fill(value)
            edit.press("Enter")
            expect(edit).to_have_count(0)

        fill(0, 0, "A1", "20")
        fill(1, 0, "B1", "4")
        fill(2, 0, "C1", "=SUM(A1:B1)")
        expect(cell(w, 2, 0)).to_have_text("24")
        click(cell(w, 2, 0))
        expect(bar).to_contain_text("=SUM(A1:B1)")
        shot(p, "first")
        if not mobile:
            click(cell(w))
            p.keyboard.press("Shift+ArrowRight")
            expect(bar).to_be_disabled()
            expect(bar).to_contain_text("Select one cell")
            click(cell(w, 2, 0))
            expect(bar).to_be_enabled()
            logs["checks"].append(
                "Keyboard range selection cannot accidentally replace one cell"
            )
        title = w.get_by_role("textbox", name="Spreadsheet file path")
        title.fill("Orchard")
        click(button(w, "Save"))
        expect(status).to_contain_text("Saved in this tab")
        logs["firstTaskSeconds"] = round(time.monotonic() - started, 2)
        assert logs["firstTaskSeconds"] < 60
        logs["checks"].append("Guest first formula and save")
        close(w)
        fw = show(p)
        f = fw.get_by_text("Orchard.codisheet", exact=True)
        click(f)
        click(button(fw, "Open"))
        w = p.locator(".window:has(.spreadsheet-content)")
        expect(cell(w, 2, 0)).to_have_text("24")

        logs["checks"].append("Guest saved workbook reopened from Files")
        close(w)
        close(fw)
        test_user = user()
        account(p, test_user)
        fw = show(p)
        filename = "Orchard.codisheet"

        def open_workbook(fw, name):
            click(fw.get_by_text(name, exact=True))
            click(button(fw, "Open"))
            w = fw.page.locator(".window:has(.spreadsheet-content)")
            cell(w).wait_for(timeout=16000)
            return w

        w = open_workbook(fw, filename)
        expect(cell(w, 2, 0)).to_have_text("24")
        logs["checks"].append("Registration retained the guest workbook")

        def command(key, args=None):
            return p.evaluate(
                """async ([key,args])=>{
                const entry=codiDesktopCommands.list().find(x=>x.appId==='spreadsheet'&&x.id===key);
                if(!entry)throw Error('Missing spreadsheet command '+key);
                try{return await codiDesktopCommands.execute({windowId:entry.windowId,command:entry.id,args})}
                catch(error){return {refused:true}}
            }""",
                [key, args or {}],
            )

        loc = {"sheet": 0, "row": 0, "column": 0}
        signed = command("inspect")
        assert signed["path"] == "/Orchard.codisheet"
        formula = command("read-cell", dict(loc, column=2))
        assert formula["value"] == "=SUM(A1:B1)"
        assert formula["address"] == "C1" and formula["display"] == "24"
        assert formula["error"] is None and formula["revision"] == signed["revision"]
        edit_args = dict(loc, value="40", revision=signed["revision"])
        click(cell(w))
        bar = w.locator(".spreadsheet-cell-bar")
        click(bar)
        editor = w.get_by_role("textbox", name="Edit A1", exact=True)
        expect(editor).to_have_value("20")
        assert command("set-cell", edit_args) == {"refused": True}
        editor.fill("500")
        editor.press("Escape")
        expect(cell(w)).to_have_text("20")
        assert command("set-cell", edit_args) == {"refused": True}
        logs["checks"].append("Cancelled edit and refused concurrent or stale commands")
        current = command("inspect")
        submitted = command("set-cell", dict(edit_args, revision=current["revision"]))
        assert submitted["dirty"]
        expect(cell(w, 2, 0)).to_have_text("44")
        click(cell(w))
        expect(bar.locator(".spreadsheet-cell-source")).to_have_text("40")
        logs["checks"].append("Assistant and grid share edits, formula recomputes")
        status = w.locator(".app-status")
        click(button(w, "Save"))
        expect(status).to_contain_text("Saved on this device")
        click(button(w, "Export current sheet CSV"))
        expect(status).to_contain_text("CSV saved on this device", timeout=17000)
        click(button(w, "Export XLSX"))
        expect(status).to_contain_text("XLSX saved on this device", timeout=17000)
        shot(p, "exported")
        close(w)
        close(fw)
        p.context.close()
        p = open_page()
        account(p, test_user, False)
        fw = show(p)

        def read_file(name):
            click(fw.get_by_text(name, exact=True))
            with p.expect_download() as transfer:
                click(button(fw, "Download"))
            dl = transfer.value
            assert dl.suggested_filename == name
            content = dl.path().read_bytes()
            dl.delete()
            idle(fw)
            return content

        assert json.loads(read_file(filename))["sheets"][0]["data"][0][:3] == [
            "40",
            "4",
            "=SUM(A1:B1)",
        ]
        assert list(
            csv.reader(io.StringIO(read_file("Orchard.csv").decode("utf-8-sig")))
        ) == [["40", "4", "44"]]
        with zipfile.ZipFile(io.BytesIO(read_file("Orchard.xlsx"))) as workbook:
            assert b"<f>SUM(A1:B1)</f>" in workbook.read("xl/worksheets/sheet1.xml")
        logs["checks"].append("Native values, CSV and XLSX verified from a new sign-in")
        w = open_workbook(fw, filename)
        expect(cell(w, 2, 0)).to_have_text("44")
        click(cell(w, 2, 0))
        expect(w.locator(".spreadsheet-cell-bar")).to_contain_text("=SUM(A1:B1)")
        shot(p, "reopened")
        logs["checks"].append("Saved native formula and result reopened from Files")
        close(w)
        if not fw.is_visible():
            click(p.locator('.panel .task[data-app="files"]'))
            click(p.locator(".task-popup button[data-window-id]").first)
        payload = json.dumps(
            {
                "format": "codi-spreadsheet/1",
                "sheets": [
                    {"name": "Notes", "data": [["X" * 4150, "Only on sheet one"]]},
                    {"name": "Totals", "data": [["=40+4"]]},
                ],
            }
        ).encode()
        with p.expect_file_chooser() as chooser:
            click(button(fw, "Upload"))
        chooser.value.set_files(
            {
                "name": "Long.codisheet",
                "mimeType": "application/json",
                "buffer": payload,
            }
        )
        expect(fw.get_by_text("Long.codisheet", exact=True)).to_be_visible()
        w = open_workbook(fw, "Long.codisheet")
        bar = w.locator(".spreadsheet-cell-bar")
        click(cell(w))
        expect(bar).to_be_disabled()
        expect(bar).to_contain_text("Long cell")
        click(cell(w, 1))
        expect(bar).to_contain_text("Only on sheet one")
        click(w.locator(".jtabs-headers").get_by_text("Totals", exact=True))
        expect(bar).to_contain_text("=40+4")
        expect(bar).to_be_enabled()
        click(bar)
        expect(w.get_by_role("textbox", name="Edit A1", exact=True)).to_have_value(
            "=40+4"
        )
        p.keyboard.press("Escape")
        logs["checks"].append(
            "Long cells stay protected and the correct worksheet is edited"
        )
        assert len(logs["downloads"]) == 3
        assert all(
            item == [404, "/gateway/use", "my-files", "version", "WebOS Settings.json"]
            for item in logs["failures"]
        )
        assert all(
            line.startswith(
                "Failed to load resource: the server responded with a status of 404"
            )
            for line in logs["console"]
        )
        assert not logs["errors"] and not logs["external"]
        logs["passed"] = True
    finally:
        if not logs["passed"]:
            for idx, c in enumerate(contexts):
                if c.pages:
                    with contextlib.suppress(BrowserError):
                        shot(c.pages[0], f"problem{idx}")
        for c in contexts:
            c.close()
        (dest / "report.json").write_text(json.dumps(logs, indent=2))
        print(
            spec,
            logs["passed"],
            len(logs["checks"]),
            logs["failures"][-4:],
            logs["errors"][-2:],
            flush=True,
        )


@contextlib.contextmanager
def development(args):
    # Only run the parent's development SQLite server with throwaway account state.
    env = {
        key: os.environ[key]
        for key in (
            "PATH",
            "HOME",
            "PYTHONPATH",
            "ROOT",
            "R",
            "TMPDIR",
            "UV_OFFLINE",
            "GIT_OPTIONAL_LOCKS",
        )
        if key in os.environ
    }
    with tempfile.TemporaryDirectory() as local:
        state = Path(local) / "account-state"
        process = subprocess.Popen(
            [
                args.python,
                "-B",
                args.server,
                "--private-root",
                state,
                "--public-root",
                args.viewer.resolve(),
                "--port",
                "0",
            ],
            stdout=subprocess.PIPE,
            text=True,
            env=env,
            start_new_session=True,
        )
        try:
            info = json.loads(process.stdout.readline())
            if info.get("scope") != "development-only" or not re.fullmatch(
                r"http://127\.0\.0\.1:[0-9]+", info["origin"]
            ):
                raise ValueError("Expected the loopback development server.")
            yield info["origin"]
        finally:
            if process.poll() is None:
                os.killpg(process.pid, signal.SIGTERM)
            process.wait(timeout=15)
    assert not state.exists()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--viewer", type=Path, required=True, help="WebOS Desktop development viewer"
    )
    parser.add_argument(
        "--server", type=Path, required=True, help="WebOS scripts/run_development.py"
    )
    parser.add_argument(
        "--python",
        default=sys.executable,
        help="Python or wrapper with WebOS backend dependencies",
    )
    parser.add_argument(
        "--overlay",
        type=Path,
        help="Optional viewer with updated apps.json and built Spreadsheet and Files packages",
    )
    parser.add_argument(
        "--output",
        type=Path,
        required=True,
        help="Private directory for reports and masked screenshots",
    )
    parser.add_argument("--renderer", choices=["gpu", "software"], required=True)
    parser.add_argument("--widths", type=int, nargs="+", default=[390, 1366])
    args = parser.parse_args()
    os.umask(0o077)
    if not __debug__:
        raise RuntimeError("Run with Python assertions enabled.")
    flags = (
        ["--enable-gpu", "--ignore-gpu-blocklist", "--use-gl=angle", "--use-angle=gl"]
        if args.renderer == "gpu"
        else [
            "--use-gl=angle",
            "--use-angle=swiftshader",
            "--enable-unsafe-swiftshader",
        ]
    )
    with development(args) as origin, sync_playwright() as pw:
        browser = pw.chromium.launch(
            channel="chromium",
            headless=True,
            args=flags
            + ["--disable-background-networking", "--disable-component-update"],
        )
        try:
            for width in args.widths:
                run(
                    browser,
                    origin,
                    args.overlay or args.viewer,
                    args.output,
                    args.renderer,
                    width,
                )
        finally:
            browser.close()
