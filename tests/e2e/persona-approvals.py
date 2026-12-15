"""Offline mobile UI test, not a login/DB/Hermes test.
Run from repository root after pnpm install, pip install playwright, playwright install chromium:
    python tests/e2e/persona-approvals.py
"""
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


# Use the installed tsx toolchain. Build only the production client component,
# including its CSS module and the real admin header. Never contact a live API.
BUILD = """
const path = require('node:path');
const dirs = [process.cwd(), path.dirname(require.resolve('tsx'))];
const esbuild = require(require.resolve('esbuild', {paths:dirs}));
esbuild.buildSync({
  stdin: {loader:'tsx',resolveDir:process.cwd(),contents:`
    import {createRoot} from 'react-dom/client';
    import ApprovalDesk from './src/app/c/persona-approvals/ApprovalDesk';
    createRoot(document.getElementById('root')).render(
      <ApprovalDesk initialBatch={new URLSearchParams(location.search).get('batch')} />
    );
  `}, alias:{'@':path.resolve('src')}, jsx:'automatic',bundle:true,minify:true,
  define:{'process.env.NODE_ENV':'"production"'},outfile:path.join(process.argv[1],'fixture.js')
});
"""
HTML = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/fixture.css">
<style>body{margin:0}#root{height:100dvh;padding:12px;box-sizing:border-box;font-family:sans-serif;
background:#f8fafc}.flex{display:flex}.items-center{align-items:center}.gap-2{gap:8px}</style>
<div id="root"></div><script src="/fixture.js"></script></html>"""
URL = "http://127.0.0.1/c/persona-approvals"
API = "/api/persona-approvals"
TIME = "2026-01-01T16:00:00Z"


def exercise(browser, directory, width):
    page = browser.new_page(viewport={"width": width, "height": 720}, has_touch=True)
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    items = [dict(id=str(i), version=1, summary=f"示例候选{i}", score=97,
                  risk="仍需人工复核", suggestedLevel="generalized", sourceRef="r" * 120,
                  sourceType="note", sourceDate="2026-01-01", receivedAt=TIME,
                  decision=None, level=None, publicSummary=None, result=None)
             for i in range(1, 5)]
    batch = dict(id="demo", title="测试批次", status="ready", revision=1, createdAt=TIME,
                 updatedAt=TIME, candidateCount=4, decidedCount=0, pendingCount=4)
    writes = []

    def respond(route):
        request = route.request
        path = urlsplit(request.url).path
        if path == "/c/persona-approvals":
            return route.fulfill(content_type="text/html", body=HTML)
        if path in ["/fixture.css", "/fixture.js"]:
            return route.fulfill(path=str(Path(directory) / path[1:]))
        if path == API:
            return route.fulfill(json=dict(status=True, data=[batch]))
        if path != API + "/demo":
            return route.abort()
        if request.method == "PATCH":
            change = request.post_data_json
            writes.append(change)
            if change["revision"] != batch["revision"]:
                return route.fulfill(status=409, json={"status": False})
            if change["action"] == "decide":
                assert batch["status"] == "ready"
                item = items[int(change["candidateId"]) - 1]
                item.update(decision=change["decision"], level=change["level"],
                            publicSummary=change.get("publicSummary"), decidedAt=TIME)
                count = sum(bool(it["decision"]) for it in items)
                batch.update(decidedCount=count, pendingCount=4 - count)
            else:
                assert change["action"] == "submit" and batch["pendingCount"] == 0
                batch.update(status="submitted", submittedAt=TIME)
            batch["revision"] += 1
        route.fulfill(json=dict(status=True, data=dict(batch, items=items)))

    def button(scope, label):
        return scope.get_by_role("button", name=label, exact=True)

    def card(number):
        return page.get_by_role("article", name=f"候选 {number}", exact=True)

    def fit():
        assert page.evaluate("""() => [document.documentElement,
          ...document.querySelectorAll('[aria-busy],article,footer,fieldset')]
          .every(el => el.scrollWidth <= el.clientWidth + 1)"""), width

    page.route("**/*", respond)
    page.goto(URL)
    expect(page.get_by_text("测试批次", exact=True)).to_be_visible()
    fit()
    page.get_by_text("测试批次", exact=True).tap()
    submit = button(page, "提交本批")
    expect(submit).to_be_disabled()
    expect(page.get_by_text("批准不等于已发布", exact=False)).to_be_visible()
    fit()
    assert not writes

    for number, label in [(1, "通过"), (2, "拒绝"), (3, "暂缓"), (4, "修改后通过")]:
        row = card(number)
        button(row, label).tap()
        if number == 4:
            expect(button(row, "保存决定")).to_be_disabled()
            row.locator("select").select_option("summary")
            row.locator("textarea").fill("改写后的通用摘要")
            fit()
        button(row, "保存决定").tap()
        expect(button(row, "已保存，可回改")).to_be_visible()
        expect(page.get_by_text("决定已保存，尚未提交。")).to_be_visible()
    assert [entry["decision"] for entry in writes] == ["approve", "reject", "defer", "edit_approve"]
    assert [entry["level"] for entry in writes] == ["generalized", "none", "none", "summary"]
    assert all("publicSummary" not in entry for entry in writes[:3])
    assert writes[-1]["publicSummary"] == "改写后的通用摘要"
    assert batch["status"] == "ready"

    page.reload()
    expect(card(4).locator("textarea")).to_have_value("改写后的通用摘要")
    button(card(1), "暂缓").tap()
    expect(submit).to_be_disabled()
    batch["revision"] += 1
    button(card(1), "保存决定").tap()
    expect(page.get_by_role("alert")).to_contain_text("批次已更新")
    assert items[0]["decision"] == "approve"
    button(card(1), "放弃修改").tap()
    button(page, "刷新").tap()
    button(card(1), "拒绝").tap()
    button(card(1), "保存决定").tap()
    expect(submit).to_be_enabled()
    assert items[0]["decision"] == "reject"
    submit.tap()
    expect(page.get_by_role("dialog")).to_be_visible()
    assert batch["status"] == "ready"
    button(page, "确认提交").tap()
    expect(page.get_by_text("已提交，等待 Hermes 处理。")).to_be_visible()
    expect(page.locator("article fieldset")).to_have_count(0)
    expect(submit).to_have_count(0)
    assert writes[-1]["action"] == "submit"

    batch.update(status="completed")
    items[-1].update(result="published", publicVersion="v2", resultAt=TIME)
    button(page, "刷新").tap()
    expect(card(4)).to_contain_text("已发布")
    expect(card(4)).to_contain_text("公开版本：v2")
    fit()
    assert not errors, errors
    page.close()
    print(f"{width}px: pass")


if __name__ == "__main__":
    with TemporaryDirectory() as directory, sync_playwright() as p:
        subprocess.run(["node", "-e", BUILD, directory], check=True)
        chromium = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        for width in [320, 390, 1024]:
            exercise(chromium, directory, width)
        chromium.close()
