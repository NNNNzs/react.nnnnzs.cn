"""Mobile smoke test against a disposable local Next app, not production.

Set PERSONA_TEST_ORIGIN and PERSONA_TEST_BROWSER_FIXTURE and first run
tests/integration/persona-approval-mcp.ts to create a synthetic session and batch.
"""
import json
import os
from pathlib import Path
from urllib.parse import urlencode, urlsplit

from playwright.sync_api import expect, sync_playwright


if __name__ == "__main__":
    origin = os.environ["PERSONA_TEST_ORIGIN"]
    assert urlsplit(origin).hostname == "127.0.0.1"
    fixture_path = Path(os.environ["PERSONA_TEST_BROWSER_FIXTURE"])
    fixture = json.loads(fixture_path.read_text())
    fixture_path.unlink()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True)
        context.add_cookies([{"name": "blog-token", "value": fixture["session"], "url": origin}])
        page = context.new_page()
        page.set_default_timeout(12000)
        response = page.goto(origin + "/c/persona-approvals?" + urlencode({"batch": fixture["batch"]}))
        assert response and response.status == 200
        expect(page.get_by_text("手机验收批次", exact=True).first).to_be_visible()
        page.get_by_role("button", name="打开菜单", exact=True).tap()
        expect(page.get_by_role("menuitem", name="数字人审批")).to_be_visible()
        page.keyboard.press("Escape")
        # 直接进入批次，无需从列表手动选择。
        for num, decision in enumerate(["通过", "拒绝", "暂缓", "修改后通过"], 1):
            card = page.get_by_role("article", name=f"候选 {num}")
            card.get_by_role("button", name=decision, exact=True).tap()
            if decision == "修改后通过":
                card.get_by_role("textbox").fill("改写后的通用摘要")
            with page.expect_response(lambda res: (
                "/api/persona-approvals/" in res.url and res.request.method == "PATCH"
            )) as saved:
                card.get_by_role("button", name="保存决定", exact=True).tap()
            assert saved.value.status == 200
            expect(card.get_by_role("button", name="已保存，可回改")).to_be_visible()

        page.get_by_role("button", name="提交本批", exact=True).tap()
        page.get_by_role("dialog").get_by_role("button", name="确认提交", exact=True).tap()
        expect(page.get_by_text("已提交，等待 Hermes 处理。")).to_be_visible()
        expect(page.locator("article fieldset")).to_have_count(0)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        browser.close()
        print("390px: login session, direct link, four decisions, save and submit passed")
