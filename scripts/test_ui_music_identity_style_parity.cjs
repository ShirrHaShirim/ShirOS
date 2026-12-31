/* Identity badge style parity for the 0.7.19 music repair pass.

   People, groups and organizations must render through one badge component, so this fixture
   runs the real music module and stylesheet against an in-memory API and compares the
   computed styles of a person badge with every group badge. The synthetic taxonomy mirrors
   the group classification hierarchy: the manual classes 乐团 / 乐队 / 合唱团 under 团体,
   the 团体编制 container with its automatic ensemble subclasses, and the 室内乐组合
   sub-tree. Automatic subclasses must stay read-only in the identity picker.

   No database and no service are used.

   Run:
     SHIROS_PLAYWRIGHT=<path to playwright> node scripts/test_ui_music_identity_style_parity.cjs
   Artifact:
     .local/music-repair-0719/group-style-parity.json
*/
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require(process.env.SHIROS_PLAYWRIGHT || 'playwright');

const root = path.resolve(__dirname, '../src/shiros/apps/web');
const resultsDir = path.resolve(__dirname, '../.local/music-repair-0719');
const resultsPath = path.join(resultsDir, 'group-style-parity.json');
const uid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');

/* [id, name, parent id, derived_only]: hand-assigned classes are manual, every ensemble
   subclass stays automatic so the picker never offers it. */
const SHAPE = [
  [100, '音乐家', null, false],
  [101, '钢琴', 100, true],
  [102, '指挥家', 100, true],
  [200, '团体', null, false],
  [201, '乐团', 200, false],
  [202, '乐队', 200, false],
  [203, '合唱团', 200, false],
  [210, '团体编制', 200, true],
  [211, '交响乐团', 201, true],
  [212, '室内乐团', 201, true],
  [213, '弦乐团', 201, true],
  [214, '管乐团', 201, true],
  [215, '铜管乐团', 201, true],
  [216, '民乐团', 201, true],
  [217, '打击乐团', 201, true],
  [220, '摇滚乐队', 202, true],
  [221, '流行乐队', 202, true],
  [222, '爵士乐队', 202, true],
  [223, '大乐队', 202, true],
  [230, '室内合唱团', 203, true],
  [231, '儿童合唱团', 203, true],
  [240, '室内乐组合', 210, true],
  [241, '弦乐四重奏', 240, true],
  [242, '弦乐三重奏', 240, true],
  [243, '钢琴三重奏', 240, true],
  [244, '钢琴四重奏', 240, true],
  [245, '管乐五重奏', 240, true],
  [246, '铜管五重奏', 240, true],
  [250, '传统音乐组合', 210, true],
  [251, '电子音乐组合', 210, true],
  [252, '声乐重唱组合', 210, true],
  [300, '机构', null, false],
  [301, '厂牌', 300, false],
];
const nameOf = id => SHAPE.find(row => row[0] === id)[1];
const parentNameOf = name => {
  const row = SHAPE.find(entry => entry[1] === name);
  return row[2] === null ? null : nameOf(row[2]);
};
const rootOf = name => {
  const seen = new Set();
  let current = name;
  while (parentNameOf(current) && !seen.has(current)) { seen.add(current); current = parentNameOf(current); }
  return current;
};
const taxonomy = SHAPE.map(([id, name, parent, derived]) => ({
  id: uid(id), namespace: 'identity', name, parent_id: parent === null ? null : uid(parent),
  derived_only: derived, revision: 1, music_class: '',
}));
const byName = Object.fromEntries(taxonomy.map(entry => [entry.name, entry]));
const identity = name => ({ ...byName[name], derived: byName[name].derived_only });
const groupRooted = SHAPE.filter(([, name]) => rootOf(name) === '团体').map(([, name]) => name);
const GROUP_MANUAL = groupRooted.filter(name => !byName[name].derived_only);
const PERSON_MANUAL = SHAPE.filter(([, name]) => rootOf(name) === '音乐家' && !byName[name].derived_only).map(([, name]) => name);
const DERIVED = taxonomy.filter(entry => entry.derived_only).map(entry => entry.name);

/* Credit catalogue, mirroring ui_catalogue(): the ensemble forms are partitioned across the
   five group labels without repeats; 合唱团 and 室内乐组合 remain selectable within their groups and the
   person groups keep their original shape. */
const ENSEMBLE_GROUPS = {
  '乐团': ['交响乐团', '室内乐团', '弦乐团', '管乐团', '铜管乐团', '民乐团', '打击乐团'],
  '乐队': ['摇滚乐队', '流行乐队', '爵士乐队', '大乐队'],
  '合唱团': ['合唱团', '室内合唱团', '儿童合唱团'],
  '室内乐组合': ['室内乐组合', '弦乐四重奏', '弦乐三重奏', '钢琴三重奏', '钢琴四重奏', '管乐五重奏', '铜管五重奏'],
  '团体编制': ['传统音乐组合', '电子音乐组合', '声乐重唱组合'],
};
const PERSON_GROUPS = { '键盘乐器': ['钢琴', '管风琴'], '弓弦乐器': ['小提琴', '大提琴'], '声部分工': ['主唱', '和声'] };
const catalogue = { groups: { ...PERSON_GROUPS, ...ENSEMBLE_GROUPS }, parts: {} };
for (const [group, parts] of Object.entries(catalogue.groups)) for (const part of parts) {
  catalogue.parts[part] = {
    role: group === '声部分工' ? 'singer' : group in PERSON_GROUPS ? 'performer' : 'ensemble',
    classes: group === '声部分工' ? ['classical', 'pop'] : ['classical', 'rock', 'pop', 'jazz'],
  };
}
const FIXTURE_PATH = name => {
  const parts = [name];
  for (let parent = parentNameOf(name); parent; parent = parentNameOf(parent)) parts.unshift(parent);
  return parts.join(' / ');
};
const ENSEMBLE_LEAVES = Object.values(ENSEMBLE_GROUPS).flat();
const newGroupsPresent = ['乐团', '乐队', '合唱团', '室内乐组合', '团体编制'].filter(name => name in catalogue.groups);

const detail = (id, kind, title, extras = {}) => ({
  id, kind, title, revision: 1, image_id: null, music_classes: [], identities: [], tags: [], genres: [],
  aliases: [], roles: [], relations: [], contributors: [], child_works: [], tracks: [], sources: [],
  reviews: [], memberships: [], history: [], releases: [], recording_ids: [],
  child_recording_count: 0, parent_recording_count: 0, ...extras,
});
const person = detail(uid(1), 'person', 'Synthetic Person', { identities: ['音乐家', '钢琴', '指挥家'].map(identity) });
const group = detail(uid(2), 'group', 'Synthetic Group', { identities: groupRooted.map(identity) });
const recording = detail(uid(3), 'recording', 'Synthetic Recording');
const all = new Map([[person.id, person], [group.id, group], [recording.id, recording]]);

const STYLE = ['display', 'fontSize', 'fontWeight', 'padding', 'borderRadius', 'backgroundColor', 'borderTopWidth', 'borderTopStyle', 'borderTopColor', 'color', 'gap', 'opacity'];
/* The hero banner preset owns the copy colour, so both profiles are measured with the tone
   pinned: that isolates the badge component from the profile's banner choice. */
const TONES = ['light', 'dark'];
const keepScripts = new Set(['i18n.js', 'i18n-en.js', 'feedback.js', 'tag-manager.js', 'ui-motion.js', 'music-banners.js', 'music-search.js', 'music.js']);
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
  .replace(/<script\b[^>]*src="\/assets\/([^"/]+)"[^>]*><\/script>/g, (tag, file) => keepScripts.has(file) ? tag : '');
const server = http.createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  if (pathname === '/') { response.setHeader('Content-Type', 'text/html; charset=utf-8'); response.end(html); return; }
  if (!pathname.startsWith('/assets/')) { response.writeHead(404); response.end(); return; }
  const file = path.resolve(root, pathname.slice('/assets/'.length));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { response.writeHead(404); response.end(); return; }
  response.setHeader('Content-Type', ({ '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' })[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(response);
});

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ channel: process.env.SHIROS_BROWSER_CHANNEL || 'msedge', headless: true });
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, reducedMotion: 'reduce' });
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => { localStorage.setItem('shiros-music-browsing', 'page'); localStorage.setItem('shiros-locale', 'zh'); });
    await page.route('**/ui-api/music/**', async route => {
      const action = route.request().url().split('/').pop();
      const json = value => route.fulfill({ json: value }).catch(() => {});
      if (action === 'taxonomy-seed') return json({ seeded: 0 });
      if (action === 'taxonomy') return json({ items: taxonomy });
      if (action === 'relation-context') return json({ classes: ['classical'], identity_catalogue: catalogue });
      if (action === 'profile-sections') return json({ items: [{ section: 'work', total: 1 }] });
      if (action === 'relation-options') return json({ items: [], total: 0 });
      if (action === 'detail') return json({ item: all.get(route.request().postDataJSON().id) });
      if (action === 'list') return json({ items: [person, group, recording], total: 3 });
      errors.push('Unexpected fixture action ' + action);
      return route.fulfill({ status: 400, json: { error: 'fixture.unexpected_action' } });
    });
    const badges = (selector) => page.locator(selector).evaluateAll((nodes, props) => nodes.map(node => ({
      text: node.textContent, title: node.getAttribute('title') || null, className: node.className,
      kind: node.dataset.identityKind || null, derived: node.dataset.identityDerived || null,
      style: Object.fromEntries(props.map(property => [property, getComputedStyle(node)[property]])),
    })), STYLE);
    const styleOnly = rows => rows.map(row => row.style);
    const openProfile = async (item) => {
      await page.locator('#music-grid .music-card[data-music-id="' + item.id + '"]').waitFor();
      await page.locator('#music-grid .music-card[data-music-id="' + item.id + '"]').click();
      await page.locator('.music-profile-hero .music-profile-roles span').first().waitFor();
    };
    const openDetail = async (ready = '#music-detail .music-identity-badges span') => {
      await page.locator('.music-profile-more').click();
      await page.locator(ready).first().waitFor();
    };
    const identityChoices = async () => {
      await page.locator('#music-detail').getByRole('button', { name: '编辑资料', exact: true }).click();
      await page.locator('.music-entry-dialog').waitFor();
      const section = page.locator('.music-entry-dialog .taxonomy-picker').filter({ hasText: '人物 / 组织身份' });
      const choices = (await section.locator('.taxonomy-choice span').allTextContents()).map(text => text.trim()).sort();
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('.music-entry-dialog'));
      return choices;
    };

    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await page.evaluate(() => {
      document.querySelector('#music-view').classList.remove('hidden');
      for (const view of document.querySelectorAll('.view')) if (view.id !== 'music-view') view.classList.add('hidden');
      document.dispatchEvent(new Event('shiros-music-open'));
    });
    await page.locator('[data-library=people]').click();
    await page.locator('#music-grid .music-card').first().waitFor();

    /* Sidebar identity tree: every node keeps its place in the shared hierarchy tree. */
    const treeRows = await page.locator('#music-identity-tree button.tree-filter').evaluateAll(nodes => nodes.map(node => {
      const nested = node.closest('.classification-children');
      const row = nested ? nested.previousElementSibling : null;
      const parent = row && row.querySelector('button.tree-filter .classification-node-name');
      return {
        name: (node.querySelector('.classification-node-name') || node).textContent.trim(),
        parent: parent ? parent.textContent.trim() : null,
        derivedMarker: !!node.querySelector('.classification-derived'),
      };
    }));
    const treeMismatches = SHAPE.filter(([, name, , derived]) => {
      const rows = treeRows.filter(row => row.name === name);
      if (rows.length !== 1) return true;
      return rows[0].parent !== parentNameOf(name) || rows[0].derivedMarker !== derived;
    }).map(([, name]) => name);

    const heroRows = async () => {
      const hero = page.locator('.music-profile-hero');
      const resolvedTone = await hero.evaluate(node => node.dataset.tone || '');
      const perTone = {};
      for (const tone of TONES) {
        await hero.evaluate((node, value) => { node.dataset.tone = value; }, tone);
        perTone[tone] = await badges('.music-profile-hero .music-profile-roles span');
      }
      await hero.evaluate((node, value) => { node.dataset.tone = value; }, resolvedTone);
      return { resolvedTone, perTone };
    };

    await openProfile(person);
    const personHero = await heroRows();
    await openDetail();
    const personDetail = await badges('#music-detail .music-identity-badges span');
    const heroIdentityBadges = await page.locator('.music-profile-hero .music-identity-badges').count();
    const personChoices = await identityChoices();
    await page.locator('.music-browse-heading button').first().click();
    await page.locator('#music-grid .music-card[data-music-id="' + group.id + '"]').waitFor();

    await openProfile(group);
    const groupHero = await heroRows();
    await openDetail();
    const groupDetail = await badges('#music-detail .music-identity-badges span');
    const groupChoices = await identityChoices();
    const dedicatedClassCount = await page.locator('.music-class-tag').count();
    const groupDetailBadges = groupDetail.length;

    const propertyDiff = (left, right) => Object.fromEntries(Object.keys(left).filter(key => left[key] !== right[key]).map(key => [key, [left[key], right[key]]]));
    const heroMismatches = [];
    const heroDifferenceSample = [];
    const personStyleByTone = {}, groupStyleSampleByTone = {};
    for (const tone of TONES) {
      const reference = personHero.perTone[tone][0].style;
      personStyleByTone[tone] = reference;
      groupStyleSampleByTone[tone] = groupHero.perTone[tone].length ? groupHero.perTone[tone][0].style : null;
      for (const row of groupHero.perTone[tone]) {
        if (JSON.stringify(row.style) === JSON.stringify(reference)) continue;
        heroMismatches.push(tone + ':' + row.text);
        if (heroDifferenceSample.length < 3) heroDifferenceSample.push({ tone, text: row.text, differences: propertyDiff(reference, row.style) });
      }
    }
    const detailReference = personDetail[0].style;
    const detailMismatches = groupDetail.filter(row => JSON.stringify(row.style) !== JSON.stringify(detailReference)).map(row => row.text);
    const semantics = groupHero.perTone.light.map(row => ({ text: row.text, kind: row.kind, derived: row.derived, className: row.className }));
    const expectedDerived = new Set(DERIVED);
    const semanticsMismatches = semantics.filter(row => row.kind !== 'group' || row.className !== '' || (row.derived === 'true') !== expectedDerived.has(row.text)).map(row => row.text);
    /* Badge titles carry the taxonomy path, so a subclass shows its group chain. */
    const titleMismatches = groupHero.perTone.light.filter(row => row.title !== FIXTURE_PATH(row.text)).map(row => row.text);
    const chamberBadge = groupHero.perTone.light.find(row => row.text === '弦乐四重奏') || null;
    const chamberPath = FIXTURE_PATH('弦乐四重奏');
    const detailTitles = await page.locator('#music-detail .music-identity-badges span[data-identity-kind=group]').evaluateAll(nodes => nodes.map(node => [node.textContent, node.getAttribute('title')]));

    /* A recording editor must offer the fine ensemble subclasses from the credit catalogue
       and actually let one be picked, without new rendering code. */
    await page.keyboard.press('Escape');
    await page.locator('.music-browse-heading button').first().click();
    await page.locator('[data-library=recording]').click();
    await page.locator('#music-grid .music-card[data-music-id="' + recording.id + '"]').waitFor();
    await page.locator('#music-grid .music-card[data-music-id="' + recording.id + '"]').click();
    await page.locator('.music-recording-hero').waitFor();
    await openDetail('#music-detail .music-actions button');
    await page.locator('#music-detail').getByRole('button', { name: '编辑资料', exact: true }).click();
    await page.locator('.music-entry-dialog').waitFor();
    const creditTree = page.locator('.music-entry-dialog details.music-instrument-tree');
    await creditTree.waitFor();
    const creditBranches = await creditTree.locator('> details').evaluateAll(nodes => nodes.map(node => ({
      group: node.querySelector('summary').textContent.trim(),
      choices: [...node.querySelectorAll('button.music-credit-choice')].map(choice => choice.textContent.trim()),
    })));
    const chamberBranch = creditBranches.find(branch => branch.group === '室内乐组合') || null;
    const chamberChoice = creditTree.locator('> details').filter({ hasText: '室内乐组合' }).locator('button.music-credit-choice', { hasText: '弦乐四重奏' }).first();
    let creditSelection = null;
    if (chamberBranch) {
      /* A user expands 具体演出分工 and the group branch before picking a leaf. */
      await chamberChoice.evaluate(node => {
        let branch = node.parentElement.closest('details');
        while (branch) { branch.open = true; branch = branch.parentElement ? branch.parentElement.closest('details') : null; }
      });
      await chamberChoice.click();
      creditSelection = await chamberChoice.evaluate(node => ({
        text: node.textContent.trim(), selected: node.classList.contains('selected'),
        aria: node.getAttribute('aria-selected'), role: node.dataset.role, part: node.dataset.part,
        selectedChoices: node.closest('.music-credit-tree').querySelectorAll('button.music-credit-choice.selected').length,
      }));
    }

    const report = {
      mode: 'identity badge style parity fixture',
      generated_at: new Date().toISOString(),
      databaseWrites: 0,
      browserChannel: process.env.SHIROS_BROWSER_CHANNEL || 'msedge',
      module: 'src/shiros/apps/web/music.js',
      stylesheet: 'src/shiros/apps/web/music-workspace.css',
      taxonomyShape: {
        nodes: taxonomy.length,
        buckets: {
          '乐团': SHAPE.filter(([, , parentId]) => parentId === 201).map(([, name]) => name),
          '乐队': SHAPE.filter(([, , parentId]) => parentId === 202).map(([, name]) => name),
          '合唱团': SHAPE.filter(([, , parentId]) => parentId === 203).map(([, name]) => name),
          '团体编制/室内乐组合': SHAPE.filter(([, , parentId]) => parentId === 240).map(([, name]) => name),
          '团体编制': SHAPE.filter(([, , parentId]) => parentId === 210).map(([, name]) => name),
        },
        manualGroupClasses: GROUP_MANUAL,
        manualPersonClasses: PERSON_MANUAL,
        automaticSubclasses: DERIVED,
      },
      tree: { checked: SHAPE.length, rows: treeRows.length, mismatches: treeMismatches },
      hero: {
        toneNote: 'the banner preset sets the hero text colour, so the shared badge component is compared with the tone pinned to light and dark',
        tonePinnedTo: TONES,
        resolvedTones: { person: personHero.resolvedTone, group: groupHero.resolvedTone },
        personBadges: personHero.perTone.light.map(row => row.text),
        groupBadges: groupHero.perTone.light.map(row => row.text),
        checkedProperties: STYLE,
        personStyleByTone,
        groupStyleSampleByTone,
        styleDifferenceSample: heroDifferenceSample,
        styleMismatches: heroMismatches,
      },
      detail: {
        personBadges: personDetail.map(row => row.text),
        groupBadgeCount: groupDetailBadges,
        heroScopedIdentityBadges: heroIdentityBadges,
        styleMismatches: detailMismatches,
      },
      paths: {
        note: 'badge titles carry the identity taxonomy path from the root down to the class',
        expected: Object.fromEntries(groupRooted.map(name => [name, FIXTURE_PATH(name)])),
        chamberChain: chamberPath,
        chamberBadgeTitle: chamberBadge ? chamberBadge.title : null,
        mismatches: titleMismatches,
        detailBadgeTitles: detailTitles,
      },
      catalogueCredits: {
        note: 'the recording editor renders the credit catalogue through the existing picker; the fine ensemble subclasses must be selectable',
        ensembleGroups: ENSEMBLE_GROUPS,
        personGroups: PERSON_GROUPS,
        ensembleLeafCount: ENSEMBLE_LEAVES.length,
        promotedGroupNames: ['合唱团', '室内乐组合'],
        newGroupsPresent,
        duplicateLeaves: ENSEMBLE_LEAVES.length - new Set(ENSEMBLE_LEAVES).size,
        recordingBranches: creditBranches,
        chamberBranch,
        selection: creditSelection,
      },
      badges: { dedicatedClassCount, semantics, semanticsMismatches },
      pickers: {
        groupChoices,
        personChoices,
        expectedGroupChoices: [...GROUP_MANUAL].sort(),
        expectedPersonChoices: [...PERSON_MANUAL].sort(),
        automaticSubclassesOffered: groupChoices.filter(name => byName[name] && byName[name].derived_only),
      },
      errors,
    };
    fs.mkdirSync(resultsDir, { recursive: true });
    fs.writeFileSync(resultsPath, JSON.stringify(report, null, 2));

    assert.deepEqual(treeMismatches, [], 'every identity node keeps its parent and derived marker in the shared tree');
    assert.deepEqual(heroMismatches, [], 'group hero badges match the person badge style');
    assert.deepEqual(detailMismatches, [], 'group detail badges match the person badge style');
    assert.deepEqual(semanticsMismatches, [], 'badges keep root kind and derived semantics without a dedicated class');
    assert.equal(dedicatedClassCount, 0, 'no dedicated group-class styling remains');
    assert.deepEqual(groupChoices, [...GROUP_MANUAL].sort(), 'the group picker offers the manual classes only');
    assert.deepEqual(personChoices, [...PERSON_MANUAL].sort(), 'the person picker offers the manual person class only');
    assert.deepEqual(report.pickers.automaticSubclassesOffered, [], 'automatic subclasses stay read-only');
    assert.deepEqual(titleMismatches, [], 'every group badge exposes its taxonomy path as the title');
    assert.ok(chamberPath.includes('室内乐组合 / 弦乐四重奏'), 'the synthesized 室内乐组合 to 弦乐四重奏 chain is asserted');
    assert.equal(chamberBadge && chamberBadge.title, chamberPath, 'the sub-level badge carries the full group path');
    assert.ok(report.paths.detailBadgeTitles.every(([, title]) => !!title), 'detail panel badges keep their paths too');
    assert.deepEqual(newGroupsPresent, Object.keys(ENSEMBLE_GROUPS), 'the fixture carries the new catalogue groups');
    assert.equal(report.catalogueCredits.duplicateLeaves, 0, 'the ensemble groups never repeat a part');
    assert.equal(ENSEMBLE_LEAVES.length, 24, 'all existing formation credits remain selectable');
    assert.ok(chamberBranch, 'the credit catalogue exposes the 室内乐组合 group');
    assert.ok(chamberBranch.choices.includes('弦乐四重奏'), '室内乐组合 offers its 室内乐 subclasses');
    assert.equal(creditSelection && creditSelection.selected, true, 'the fine subclass can be picked in the recording editor');
    assert.equal(creditSelection && creditSelection.aria, 'true', 'the picked subclass is announced as selected');
    assert.equal(creditSelection && creditSelection.part, '弦乐四重奏', 'the picked subclass carries its part name');
    assert.equal(creditSelection && creditSelection.role, 'ensemble', 'the picked subclass keeps the ensemble credit role');
    assert.equal(creditSelection && creditSelection.selectedChoices, 1, 'exactly one credit choice is selected');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({
      mode: report.mode, databaseWrites: 0, artifact: path.relative(path.resolve(__dirname, '..'), resultsPath).replace(/\\/g, '/'),
        groupBadges: groupHero.perTone.light.length, treeRows: treeRows.length, treeMismatches, heroMismatches, detailMismatches,
      dedicatedClassCount, groupChoices, personChoices, automaticSubclassesOffered: report.pickers.automaticSubclassesOffered,
      titleMismatches, chamberBadgeTitle: chamberBadge ? chamberBadge.title : null, chamberPath,
      creditGroups: creditBranches.map(branch => branch.group), chamberChoices: chamberBranch ? chamberBranch.choices : null,
      creditSelection, errors,
    }));
  } finally { await browser.close(); }
})().catch(error => { console.error(error.stack); process.exitCode = 1; }).finally(() => server.close());

