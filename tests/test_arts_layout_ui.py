"""Browser checks for desktop/sidebar/phone library layouts using synthetic fixtures."""

from pathlib import Path

import pytest

playwright = pytest.importorskip("playwright.sync_api")
WEB = Path(__file__).resolve().parents[1] / "src/shiros/apps/web"


@pytest.fixture(scope="module")
def library_page():
    with playwright.sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page()
        page.set_content("""
          <main class="main-area"><header class="topbar"></header>
          <section class="content">
            <section class="view" id="art-view">
              <div class="lit-toolbar"><input type="search">
                <div class="lit-picker is-compact is-icon-only"><details open>
                  <summary>门类</summary>
                  <div class="lit-picker-panel" style="left:-35px">
                    <header class="lit-picker-heading">
                      <strong>门类</strong><button>清除</button>
                    </header>
                    <input type="search">
                  </div>
                </details></div><button class="lit-create-menu">新建作品</button>
              </div>
            </section>
            <section class="view hidden" id="music-view">
              <div class="music-library-body music-classifications-collapsed">
                <div class="music-layout">
                  <div class="music-browser-scroll">
                    <header class="music-release-hero">
                      <div class="music-cover">A</div>
                      <div class="music-release-copy">
                        <h2>A sufficiently long release title</h2>
                      </div>
                    </header>
                  </div>
                </div>
              </div>
            </section>
          </section></main>""")
        for style in (
            "app",
            "design",
            "workspace",
            "music-workspace",
            "art-appearance",
            "art-home",
            "literature",
            "unified-ui",
            "arts-polish",
        ):
            page.add_style_tag(path=WEB / f"{style}.css")
        yield page
        browser.close()


@pytest.mark.parametrize("width", [320, 390, 720, 1366])
def test_picker_and_release_fit_visible_pane(library_page, width):
    page = library_page
    page.set_viewport_size({"width": width, "height": 800})
    page.evaluate("""() => {
        document.querySelector('#art-view').classList.remove('hidden');
        document.querySelector('#music-view').classList.add('hidden');
    }""")
    assert page.locator(".lit-picker-panel").evaluate("""el => {
        const pane = el.closest('#art-view').getBoundingClientRect();
        const rect = el.getBoundingClientRect();
        return rect.width > 200 && rect.left >= pane.left && rect.right <= pane.right;
    }""")
    page.evaluate("""() => {
        document.querySelector('#art-view').classList.add('hidden');
        document.querySelector('#music-view').classList.remove('hidden');
    }""")
    assert page.locator(".music-release-copy").evaluate("""el => {
        const pane = el.closest('.music-browser-scroll');
        return el.clientWidth >= 150 && pane.scrollWidth <= pane.clientWidth + 1;
    }""")
