"""Exercise the file preview in Edge with an in-memory versioned file API."""

from pathlib import Path

from playwright.sync_api import expect, sync_playwright

WEB = Path(__file__).resolve().parents[1] / "src" / "shiros" / "apps" / "web"

FIXTURE = """
() => {
  window.ShirosI18n = {language: 'en'};
  window.oldText = '# Older\\r\\n' + '😀'.repeat(66000) + ' END';
  window.docs = [oldText, '# Current\\r\\nSecond line'];
  window.nameForFile = 'Example.md';
  window.conflict = false;
  window.hold = false;
  window.lastWrite = null;
  const info = revision => ({revision, filename: window.nameForFile,
    size: new TextEncoder().encode(docs[revision - 1]).length,
    created_at:'2026-01-01', actor_label:'local'});
  async function request(path, payload) {
    let answer;
    switch(path) {
      case 'files/list': {
        const folder = window.folders.find(entry => entry.id === payload.folder_id) || null;
        const items = window.entries.filter(entry => entry.folder_id === payload.folder_id);
        answer = {folder, folders:window.folders.filter(f => f.parent_id === payload.folder_id),
          items: items.slice(payload.offset, payload.offset + payload.limit), total:items.length};
        break;
      }
      case 'files/read':
        if (window.rawFixture) return new Response(new Uint8Array(window.rawFixture));
        if (payload.id !== 'fixture') return new Response(window.entries.find(
          entry => entry.id === payload.id).content);
        return new Response(new TextEncoder().encode(docs[payload.revision - 1]));
      case 'files/versions':
        answer = {items: docs.map((_, i) => info(i + 1)).reverse(), total:docs.length};
        break;
      case 'files/read-version': {
        const values = [...docs[payload.revision - 1]];
        const end = Math.min(values.length, payload.offset + payload.limit * 1000);
        answer = {...info(payload.revision), format:'text', offset:payload.offset,
          text:values.slice(payload.offset, end).join(''), truncated:end < values.length,
          next_offset: end < values.length ? end : null};
        break;
      }
      case 'files/restore-version':
        if (payload.expected_revision !== docs.length) throw Error('Unexpected revision');
        docs.push(docs[payload.target_revision - 1]);
        answer = info(docs.length);
        break;
      case 'files/save-text':
        if (payload.id !== 'fixture') {
          const target = window.entries.find(entry => entry.id === payload.id);
          if (payload.expected_revision !== target.revision) throw Error('Unexpected revision');
          target.content = payload.content;
          target.revision++;
          answer = target;
          break;
        }
        if (conflict) throw Object.assign(Error('Conflict'), {code:'files.revision_conflict'});
        if (payload.expected_revision !== docs.length) throw Error('Unexpected revision');
        lastWrite = payload;
        if (hold) await new Promise(resolve => { window.finishSave = resolve; });
        docs.push(payload.content);
        answer = info(docs.length);
        break;
      case 'lean/verify':
        window.verified = payload.code;
        answer = {status:'verified', duration_ms:1, diagnostics:[]};
        break;
      default: throw Error('Unexpected route ' + path);
    }
    return {json: async () => answer};
  }
  window.openFile = (opts = {}) => ShirosFilePreview.open(
    {id:'fixture', folder_id:window.folderId, ...info(docs.length)}, request, opts);
}
"""


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page(viewport={"width": 360, "height": 720})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_content("<html><body></body></html>")
        page.add_script_tag(path=WEB / "file-preview.js")
        page.add_style_tag(path=WEB / "personal.css")
        page.evaluate(FIXTURE)
        page.evaluate("openFile()")

        def btn(text):
            return page.get_by_role("button", name=text, exact=True)

        area = page.get_by_role("textbox", name="File content")
        body = page.locator(".file-preview-body")
        expect(body.locator("h1")).to_have_text("Current")
        btn("View source").click()
        btn("Edit").click()
        area.fill("One\nTwo")
        page.get_by_placeholder("Change summary (optional)").fill("Draft change")
        btn("Version history").click()
        btn("View content").last.click()
        assert "END" not in body.locator("pre").text_content()
        btn("Read more").click()
        assert body.locator("pre").text_content() == page.evaluate("oldText")
        btn("Back to editor").click()
        expect(area).to_have_value("One\nTwo")
        expect(page.get_by_placeholder("Change summary (optional)")).to_have_value("Draft change")
        page.once("dialog", lambda dialog: dialog.dismiss())
        page.keyboard.press("Escape")
        expect(area).to_be_visible()
        page.evaluate("window.conflict = true")
        btn("Save revision").click()
        expect(page.get_by_role("alert")).to_contain_text("file has changed")
        expect(area).to_have_value("One\nTwo")
        page.evaluate("window.conflict = false; window.hold = true")
        btn("Save revision").click()
        expect(area).to_be_disabled()
        expect(btn("Version history")).to_be_disabled()
        expect(btn("Close")).to_be_disabled()
        page.keyboard.press("Escape")
        expect(area).to_be_visible()
        page.evaluate("window.finishSave()")
        expect(body.locator("pre")).to_have_text("One Two")
        assert page.evaluate("lastWrite.content") == "One\r\nTwo"
        assert page.evaluate("lastWrite.summary") == "Draft change"

        btn("Version history").click()
        page.once("dialog", lambda dialog: dialog.accept())
        btn("Restore").last.click()
        btn("Back to preview").click()
        expect(body.locator("h1")).to_have_text("Older")
        btn("Edit").click()
        assert area.input_value().endswith(" END")
        assert area.input_value() == page.evaluate("oldText.replaceAll('\\r\\n', '\\n')")
        btn("Close").click()

        for encoding in ("utf-16le", "utf-16be"):
            data = list(("\ufeff" + "# 标题\r\n😀").encode(encoding))
            page.evaluate("bytes => { window.rawFixture = bytes; }", data)
            page.evaluate("openFile({mode:'versions'})")
            btn("Back to preview").click()
            expect(body.locator("h1")).to_have_text("标题")
            btn("Edit").click()
            expect(area).to_have_value("# 标题\n😀")
            btn("Close").click()
        page.evaluate("window.rawFixture = null")
        page.evaluate("nameForFile = 'Sample.lean'; docs = ['example : True := by trivial']")
        page.evaluate("openFile({verifyLean:true})")
        expect(body.locator(".lean-status-banner")).to_contain_text("verified")
        assert page.evaluate("verified") == "example : True := by trivial"
        btn("Close").click()
        page.evaluate("docs = ['x'.repeat(2100000)]; ShirosI18n.language = 'zh'")
        page.evaluate("openFile()")
        expect(body).to_contain_text("最多 2 MB")
        expect(btn("编辑")).to_have_count(0)
        btn("版本历史").click()
        btn("查看内容").click()
        expect(btn("继续读取")).to_be_visible()
        btn("关闭").click()
        exercise_links_and_json(page)
        exercise_gallery_keys(page)
        assert not errors, errors
        browser.close()
        print("File preview browser checks passed.")


def exercise_links_and_json(page):
    original = r'{"id":987654321098765432109876543210,"key":"\u0041","key":"\/[]{}","n":1.00e+99}'
    markdown = (
        "# Index\n[Data](../docs/data%20set.json)\n\n"
        "[Absent](../src/example.py) [Duplicate](../docs/same.md) "
        "[Script](javascript:alert(1)) ![External](https://test.invalid/asset.png) "
        "\x60[Inline code](example.py)\x60 <img src=x onerror=alert(1)>"
    )
    page.evaluate(
        """([markdown, original]) => {
          ShirosI18n.language = 'en'; docs = [markdown]; nameForFile = 'index.md';
          window.folderId = 'notes';
          window.folders = [{id:'notes',name:'notes',parent_id:null},
                            {id:'docs',name:'docs',parent_id:null}];
          window.entries = Array.from({length:101}, (_, i) => (
            {id:String(i),filename:i + '.md',folder_id:'docs',size:1,revision:1}));
          entries.push({id:'json',filename:'data set.json',folder_id:'docs',
                      size:original.length,revision:1,content:original});
          for (const id of ['a','b']) entries.push({id,filename:'same.md',folder_id:'docs'});
        }""",
        [markdown, original],
    )
    requests = []
    page.on("request", lambda request: requests.append(request.url))
    page.evaluate("openFile()")

    def button(label):
        return page.get_by_role("button", name=label, exact=True)

    source = page.locator(".file-preview-dialog").first
    expect(source.locator("img")).to_have_count(0)
    expect(source.locator("code")).to_have_text("[Inline code](example.py)")
    button("Script").click()
    expect(source.get_by_role("alert")).to_contain_text("relative file-library path")
    button("Absent").click()
    expect(source.get_by_role("alert")).to_contain_text("Path not found")
    button("Duplicate").click()
    expect(source.get_by_role("alert")).to_contain_text("Multiple files")
    button("Data").click()
    child = page.locator(".file-preview-dialog").last
    pretty = child.locator("pre").text_content()
    assert (
        original != pretty and pretty.splitlines()[1] == '  "id": 987654321098765432109876543210,'
    )
    assert r'"key": "\u0041"' in pretty and r'"key": "\/[]{}"' in pretty and "1.00e+99" in pretty
    button("View original").click()
    assert child.locator("pre").text_content() == original
    button("Format view").click()
    child.get_by_role("button", name="Edit", exact=True).click()
    expect(child.locator("textarea")).to_have_value(original)
    expect(button("Save revision")).to_be_disabled()
    edited = original.replace("1.00e+99", "1.10e+99")
    child.locator("textarea").fill(edited)
    button("Save revision").click()
    assert page.evaluate("entries.find(entry => entry.id === 'json').content") == edited
    assert page.evaluate("docs[0]") == markdown
    button("Back to document").click()
    expect(source.locator("h1")).to_have_text("Index")
    expect(button("Data")).to_be_focused()
    button("Close").click()
    assert not requests, requests
    page.evaluate(
        "hold = false; nameForFile = 'mixed.json'; docs = ['{\\r\\n\"a\":1,\\n\"b\":2\\r}']"
    )
    page.evaluate("openFile()")
    button("Edit").click()
    page.locator("textarea").fill('{\n"a":11,\n"b":2\n}')
    button("Save revision").click()
    assert page.evaluate("docs.at(-1)") == '{\r\n"a":11,\n"b":2\r}'
    button("Close").click()
    page.evaluate("docs = ['bad-json']; nameForFile = 'bad.json'")
    page.evaluate("openFile()")
    expect(page.get_by_role("alert")).to_contain_text("Invalid JSON")
    expect(page.locator(".file-preview-body pre")).to_have_text("bad-json")
    button("Close").click()
    page.evaluate("docs = ['v1', 'v2']; nameForFile = 'image.png'")
    page.evaluate("openFile({mode:'versions', onRestored: file => window.restored = file})")
    page.once("dialog", lambda dialog: dialog.accept())
    button("Restore").click()
    assert page.evaluate("restored.id === 'fixture' && restored.revision === 3")
    assert page.evaluate("restored.filename === 'image.png' && restored.size === 2")
    button("Close").click()


def exercise_gallery_keys(page):
    page.add_script_tag(path=WEB / "i18n.js")
    page.add_script_tag(path=WEB / "file-gallery.js")
    page.evaluate("""async () => {
      ShirosI18n.setLocale('en');
      const blob = await new Promise(resolve => document.createElement('canvas').toBlob(resolve));
      const siblings = ['one', 'two', 'three'].map(id => ({id, filename: id+'.png', revision: 1}));
      let fail = true;
      const read = async () => {
        if (fail) { fail = false; throw Error('File temporarily unavailable'); }
        return new Response(blob);
      };
      await ShirosFilePreview.open(siblings[0], read, {siblings});
    }""")
    gallery = page.get_by_role("dialog", name="Image preview")
    gallery.get_by_role("button", name="Retry").click()
    expect(gallery.locator("img")).to_be_visible()
    # Retry disappears after activation. The first key still belongs to the open gallery.
    page.keyboard.press("ArrowRight")
    expect(gallery.locator("h2")).to_have_text("two.png")
    gallery.get_by_role("button", name="Next image").click()
    expect(gallery.get_by_role("button", name="Next image")).to_be_disabled()
    page.keyboard.press("ArrowLeft")
    expect(gallery.locator("h2")).to_have_text("two.png")
    page.keyboard.press("Escape")
    expect(gallery).to_have_count(0)


if __name__ == "__main__":
    main()
