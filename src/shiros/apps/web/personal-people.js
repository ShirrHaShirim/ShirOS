(() => {
  'use strict';
  const {message: ui, text, register, attribute} = window.ShirosI18n;
  register({
    '全部关系': 'All relationships', '未分类': 'Uncategorized', '家人': 'Family', '朋友': 'Friends',
    '同事': 'Colleagues', '合作者': 'Collaborators', '其他': 'Other', '关系分类': 'Relationship',
    '姓名或称呼': 'Name or nickname', '别名': 'Other names', '相识日期': 'Date we met',
    '人物简介': 'About', '偏好与共同话题': 'Preferences and shared interests',
    '往来时间线': 'Interactions', '添加往来': 'Add interaction', '编辑档案': 'Edit profile',
    '人物资料': 'Profile', '记录详情': 'Record details', '选择一份人物档案': 'Choose a profile',
    '从左边选择人物，或新建一份档案。': 'Select someone from the list or create a profile.',
    '按称呼、别名或往来内容搜索…': 'Search names, aliases, or interactions…',
    '还没有人物档案': 'No profiles yet', '这个分类还没有人物档案': 'No profiles in this category',
    '还没有往来记录': 'No interactions yet', '往来 {0} 条': '{0} interactions',
    '日期': 'Date', '类型': 'Type', '见面': 'Meeting', '沟通': 'Conversation', '约定': 'Agreement',
    '共同经历': 'Shared experience', '标题': 'Title', '发生的事': 'What happened',
    '参考来源': 'Reference', '个人复盘': 'Reflection', '移除此条': 'Remove this entry',
    '请为每条往来填写日期、标题和经过。': 'Enter a date, title, and account of what happened for each entry.',
    '称呼中不能包含竖线或斜杠。': 'Names cannot contain pipes or slashes.',
    '原始记录': 'Original notes', '加载人物档案…': 'Loading profile…',
    '人物档案已保存': 'Profile saved', '重新加载档案': 'Reload profile',
    '往来记录': 'Interaction', '别名：{0}': 'Other names: {0}', '参考来源：{0}': 'Reference: {0}',
  });

  const marker = '【人物档案 v1】';
  const relations = ['未分类', '家人', '朋友', '同事', '合作者', '其他'];
  const familyTitles = new Set(['父亲', '母亲', '爸爸', '妈妈', '爸', '妈', '爷爷', '奶奶', '外公', '外婆', '祖父', '祖母', '外祖父', '外祖母']);
  const kinds = ['见面', '沟通', '约定', '共同经历', '其他'];
  const emptyProfile = () => ({relation: relations[0], aliases: '', met: '', intro: '', interests: '', events: []});
  const stripTopic = value => String(value).replace(/^【主题】[^\n]*\n\n/, '');
  const profileName = title => /^.+?[｜|](.+)[｜|]人物档案$/.exec(title)?.[1]?.trim() || title;
  const fieldValue = (line, label) => line?.startsWith(`【${label}】`) ? line.slice(label.length + 2) : null;

  function header(value) {
    const source = stripTopic(value);
    const [version, grouping, aliases] = source.split('\n', 3);
    const relation = fieldValue(grouping, '关系');
    if (version !== marker || !relations.includes(relation) || fieldValue(aliases, '别名') === null) return null;
    return {relation, aliases: fieldValue(aliases, '别名')};
  }

  function parse(value) {
    const summary = header(value);
    if (!summary) return null;
    const lines = stripTopic(value).split('\n');
    let index = 3;
    const skip = () => { while (lines[index] === '') index++; };
    const field = label => {
      const result = fieldValue(lines[index++], label);
      if (result === null) throw new Error('Invalid profile field');
      return result;
    };
    const block = (level, title) => {
      skip();
      if (lines[index++] !== `${level} ${title}`) throw new Error('Invalid profile section');
      const result = [];
      while (lines[index] === '>' || lines[index]?.startsWith('> ')) result.push(lines[index++].slice(2));
      skip();
      return result.join('\n');
    };
    try {
      const met = field('相识日期');
      const intro = block('##', '人物简介');
      const interests = block('##', '偏好与共同话题');
      if (lines[index++] !== '## 往来时间线') return null;
      const events = [];
      skip();
      while (index < lines.length) {
        const date = /^### (\d{4}-\d\d-\d\d)$/.exec(lines[index++])?.[1];
        const kind = field('类型'), title = field('标题');
        if (!date || !kinds.includes(kind) || !title) return null;
        events.push({date, kind, title, notes: block('####', '发生的事'),
          source: block('####', '参考来源'), reflection: block('####', '个人复盘')});
      }
      return {...summary, met, intro, interests, events};
    } catch (_) { return null; }
  }

  function serialize(profile) {
    const block = (level, title, value) => {
      const content = value.trim();
      const quoted = content ? content.split('\n').map(line => line ? `> ${line}` : '>') : [];
      return [`${level} ${title}`, ...quoted, ''];
    };
    const result = [marker, `【关系】${profile.relation}`, `【别名】${profile.aliases.trim()}`, `【相识日期】${profile.met}`, '',
      ...block('##', '人物简介', profile.intro), ...block('##', '偏好与共同话题', profile.interests), '## 往来时间线', ''];
    for (const event of profile.events) {
      result.push(`### ${event.date}`, `【类型】${event.kind}`, `【标题】${event.title.trim()}`, '',
        ...block('####', '发生的事', event.notes), ...block('####', '参考来源', event.source),
        ...block('####', '个人复盘', event.reflection));
    }
    return result.join('\n').trimEnd();
  }

  function el(tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value != null) text(node, value);
    return node;
  }
  function button(label, run, style = 'secondary-button') {
    const node = el('button', style, ui(label));
    node.type = 'button';
    node.onclick = run;
    return node;
  }
  function chip(value) { return el('span', 'people-chip', ui(value)); }
  function avatar(name) {
    const node = el('span', 'people-avatar', Array.from(name.trim()).slice(0, 2).join('') || '·');
    node.setAttribute('aria-hidden', 'true');
    return node;
  }

  function card({title, body, id, selected, open}) {
    const name = profileName(title);
    const info = header(body);
    const row = el('button', `list-item people-card${selected ? ' selected' : ''}`);
    row.type = 'button';
    row.dataset.memoryId = id;
    row.setAttribute('aria-pressed', String(selected));
    const copy = el('span', 'people-card-copy');
    copy.append(el('span', 'item-title', name));
    const snippet = info ? (info.aliases || body.split('## 人物简介\n> ')[1]?.split('\n')[0]) : stripTopic(body);
    if (snippet?.trim()) copy.append(el('span', 'item-snippet', snippet.trim()));
    row.append(avatar(name), copy, chip(info?.relation || relations[0]));
    row.onclick = open;
    return row;
  }

  function render({title, profile, legacy = false, edit}) {
    const name = profileName(title);
    const section = el('section', 'people-profile');
    const top = el('header', 'people-hero'), identity = el('div', 'people-identity');
    const badges = el('div', 'people-badges');
    badges.append(chip(profile.relation), el('span', '', ui('往来 {0} 条', profile.events.length)));
    identity.append(el('h2', '', name), badges);
    if (profile.aliases) identity.append(el('p', 'people-aliases', ui('别名：{0}', profile.aliases)));
    const actions = el('div', 'memory-body-actions people-actions');
    actions.append(button('编辑档案', () => edit(false)));
    top.append(avatar(name), identity, actions);
    section.append(top);
    const fields = el('div', 'people-overview');
    for (const [label, value] of [[legacy ? '原始记录' : '人物简介', profile.intro],
      ['偏好与共同话题', profile.interests], ['相识日期', profile.met]]) {
      if (!value) continue;
      const entry = el('section', 'people-overview-card');
      entry.append(el('h3', '', ui(label)), el('p', 'people-text', value));
      fields.append(entry);
    }
    if (fields.childElementCount) section.append(fields);
    const timeline = el('section', 'people-timeline');
    const timelineHeader = el('header', 'people-section-heading');
    timelineHeader.append(el('h3', '', ui('往来时间线')), button('添加往来', () => edit(true)));
    timeline.append(timelineHeader);
    if (!profile.events.length) timeline.append(el('p', 'people-empty', ui('还没有往来记录')));
    else {
      const list = el('ol', 'people-events');
      for (const event of [...profile.events].sort((first, second) => second.date.localeCompare(first.date))) {
        const item = el('li', 'people-event'), heading = el('div', 'people-event-heading');
        const when = el('time', '', event.date);
        when.dateTime = event.date;
        heading.append(when, chip(event.kind));
        item.append(heading, el('h4', '', event.title), el('p', 'people-text', event.notes));
        if (event.source) item.append(el('p', 'people-reference people-text', ui('参考来源：{0}', event.source)));
        if (event.reflection) {
          const reflection = el('aside', 'people-reflection');
          reflection.append(el('strong', '', ui('个人复盘')), el('p', 'people-text', event.reflection));
          item.append(reflection);
        }
        list.append(item);
      }
      timeline.append(list);
    }
    section.append(timeline);
    return section;
  }

  function field(parent, label, initial, {type = 'text', choices, max, required = false} = {}) {
    const wrap = el('label', 'finance-field'), control = el(choices ? 'select' : type === 'textarea' ? 'textarea' : 'input');
    if (choices) for (const choice of choices) {
      const option = el('option', '', ui(choice)); option.value = choice; control.append(option);
    } else if (type === 'textarea') control.rows = 3;
    else control.type = type;
    if (type === 'date') control.max = '9999-12-31';
    if (max) control.maxLength = Math.max(max, initial.length);
    control.value = initial;
    control.required = required;
    wrap.append(el('span', '', ui(label)), control);
    parent.append(wrap);
    return control;
  }

  function editor({name = '', profile = emptyProfile(), save, cancel, failure, events = true, suggestRelation = false}) {
    const form = el('form', 'people-form');
    const overview = el('div', 'people-form-grid');
    const personName = field(overview, '姓名或称呼', name, {max: 180, required: true});
    const relation = field(overview, '关系分类', profile.relation, {choices: relations});
    if (suggestRelation) {
      let manual = false;
      relation.addEventListener('change', () => { manual = true; });
      personName.addEventListener('input', () => {
        if (!manual) relation.value = familyTitles.has(personName.value.trim()) ? '家人' : '未分类';
      });
    }
    const aliases = field(overview, '别名', profile.aliases, {max: 130});
    const met = field(overview, '相识日期', profile.met, {type: 'date'});
    form.append(overview);
    const intro = field(form, '人物简介', profile.intro, {type: 'textarea', max: 30000});
    const interests = field(form, '偏好与共同话题', profile.interests, {type: 'textarea', max: 12000});
    const records = el('div', 'people-form-records'), recordNodes = new Map();
    let addButton;
    function appendEvent(entry, focus = false) {
      const item = el('fieldset', 'people-form-event'), heading = el('legend', '', ui('往来记录'));
      const short = el('div', 'people-form-grid');
      const date = field(short, '日期', entry.date, {type: 'date', required: true});
      const kind = field(short, '类型', entry.kind, {choices: kinds});
      item.append(heading, short);
      const title = field(item, '标题', entry.title, {max: 160, required: true});
      const notes = field(item, '发生的事', entry.notes, {type: 'textarea', max: 12000, required: true});
      const source = field(item, '参考来源', entry.source, {type: 'textarea', max: 4000});
      const reflection = field(item, '个人复盘', entry.reflection, {type: 'textarea', max: 12000});
      item.append(button('移除此条', () => {
        const neighbor = item.nextElementSibling || item.previousElementSibling;
        recordNodes.delete(item);
        item.remove();
        (recordNodes.get(neighbor)?.title || addButton)?.focus();
      }, 'text-button'));
      recordNodes.set(item, {date, kind, title, notes, source, reflection});
      records.append(item);
      if (focus) date.focus();
    }
    function addEvent() {
      const now = new Date();
      const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(value => String(value).padStart(2, '0')).join('-');
      appendEvent({date, kind: kinds[0], title: '', notes: '', source: '', reflection: ''}, true);
    }
    if (events) {
      const head = el('header', 'people-section-heading');
      addButton = button('添加往来', addEvent);
      head.append(el('h3', '', ui('往来时间线')), addButton);
      form.append(head, records);
      profile.events.forEach(entry => appendEvent(entry));
    }
    const status = el('p', 'finance-form-error');
    status.setAttribute('role', 'alert');
    const footer = el('footer', 'finance-dialog-footer');
    const submit = button('保存', null, 'primary-button');
    submit.type = 'submit';
    footer.append(button('取消', cancel), submit);
    form.append(status, footer);
    const invalid = (control, message) => {
      text(status, ui(message));
      control.setAttribute('aria-invalid', 'true');
      control.addEventListener('input', () => {
        control.removeAttribute('aria-invalid');
        text(status, '');
      }, {once: true});
      control.focus();
    };
    form.onsubmit = async event => {
      event.preventDefault();
      const subject = personName.value.trim();
      if (!subject || /[｜|/\\]/.test(subject.normalize('NFKC'))) {
        return invalid(personName, '称呼中不能包含竖线或斜杠。');
      }
      const entries = Array.from(recordNodes.values(), controls => Object.fromEntries(
        Object.entries(controls).map(([key, node]) => [key, node.value.trim()])));
      for (const {date, title, notes} of recordNodes.values()) {
        const missing = [date, title, notes].find(field => !field.value.trim());
        if (missing) return invalid(missing, '请为每条往来填写日期、标题和经过。');
      }
      const payload = serialize({relation: relation.value, aliases: aliases.value, met: met.value,
        intro: intro.value, interests: interests.value, events: entries});
      const controls = [...form.elements].filter(node => !node.disabled);
      controls.forEach(node => { node.disabled = true; });
      text(status, '');
      try { await save(subject, payload); }
      catch (error) { text(status, failure(error)); }
      finally { controls.forEach(node => { node.disabled = false; }); }
    };
    return {form, addEvent, focus: () => personName.focus()};
  }

  window.ShirosPeople = {relations, header, parse, profileName, stripTopic, emptyProfile, card, render, editor};
})();
