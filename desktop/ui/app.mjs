import { contactFields, createDraft, fieldLimit, itemLimit, sampleFields, sections } from '/model.mjs';
import { createPreview } from './preview.mjs';

const $ = id => document.getElementById(id);
const api = window.resume;
const hints = createDraft();
let draft;
let active = 'contact';
let revision = 0;
let renderedRevision = -1;
let readyPdf;
let previewTimer;
let rendering = false;
let exporting = false;

const preview = createPreview($('preview-scroll'), $('preview-pages'), ({ page, count, zoom }) => {
  $('page-number').textContent = `${page} / ${count}`;
  $('previous-page').disabled = page <= 1;
  $('next-page').disabled = page >= count;
  $('zoom-out').disabled = zoom <= 0.75;
  $('zoom-in').disabled = zoom >= 1.5;
  $('fit-page').disabled = zoom === 1;
  $('fit-page').textContent = zoom === 1 ? '适合宽度' : `${Math.round(zoom * 100)}%`;
});

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, className, onClick, title) {
  const control = element('button', className, text);
  control.type = 'button';
  if (title) {
    control.title = title;
    control.setAttribute('aria-label', title);
  }
  control.addEventListener('click', onClick);
  return control;
}

function showNotice(text) {
  $('notice').hidden = !text;
  $('notice').textContent = text || '';
}

function syncExportButton() {
  $('export').disabled = exporting || !readyPdf || renderedRevision !== revision;
  $('export').textContent = exporting ? '正在导出…' : '导出 PDF';
}

async function saveDraft() {
  const current = revision;
  $('save-status').textContent = '正在保存…';
  $('save-status').dataset.state = 'pending';
  $('retry-save').hidden = true;
  try {
    await api.save(draft);
    if (revision === current) {
      $('save-status').textContent = '已保存到本机';
      $('save-status').dataset.state = 'saved';
    }
  } catch {
    if (revision === current) {
      $('save-status').textContent = '草稿保存失败';
      $('save-status').dataset.state = 'error';
      $('retry-save').hidden = false;
    }
  }
}

function queuePreview(delay = 520) {
  clearTimeout(previewTimer);
  $('preview-status').textContent = readyPdf ? '正在更新…' : '正在生成…';
  $('preview-status').dataset.state = 'pending';
  $('preview-error').hidden = true;
  syncExportButton();
  previewTimer = setTimeout(() => void refreshPreview(), delay);
}

async function refreshPreview() {
  if (rendering) return;
  const current = revision;
  rendering = true;
  try {
    const result = await api.preview(draft);
    if (current !== revision) return;
    if (result.error) throw new Error(result.error);
    try {
      await preview.show(result.bytes);
    } catch (error) {
      console.error('PDF preview failed', error);
      throw new Error('PDF 已生成，但预览加载失败。请重试预览。');
    }
    if (current !== revision) return;
    readyPdf = result.id;
    renderedRevision = current;
    $('preview-empty').hidden = true;
    $('preview-status').textContent = '已更新';
    $('preview-status').dataset.state = 'saved';
  } catch (error) {
    if (current !== revision) return;
    renderedRevision = -1;
    $('preview-empty').hidden = true;
    $('preview-error-text').textContent = error.message || '无法生成预览，请重试。';
    $('preview-error').hidden = false;
    $('preview-status').textContent = readyPdf ? '预览已过期' : '预览失败';
    $('preview-status').dataset.state = 'error';
  } finally {
    rendering = false;
    if (current !== revision) queuePreview(0);
    syncExportButton();
  }
}

function change() {
  revision++;
  void saveDraft();
  queuePreview();
}

function navigate(id) {
  active = id;
  renderNavigation();
  renderEditor();
  document.querySelector('.editor').scrollTop = 0;
  document.querySelector(`[data-section="${id}"]`).focus();
}

function renderNavigation() {
  const entries = [{ id: 'contact', title: '个人信息' }, ...draft.sections.filter(section => !section.hidden)];
  $('navigation').replaceChildren(...entries.map(section => {
    const control = button('', 'nav-item', () => navigate(section.id));
    control.dataset.section = section.id;
    if (section.id === active) control.setAttribute('aria-current', 'page');
    control.append(element('span', 'nav-label', section.title.trim() || sections[section.id].title));
    if (section.items) control.append(element('span', 'nav-count', String(section.items.length)));
    return control;
  }));
  const removed = draft.sections.filter(section => section.hidden);
  $('hidden-sections').hidden = !removed.length;
  $('section-restore-list').replaceChildren(...removed.map(section => {
    const name = section.title.trim() || sections[section.id].title;
    const control = button(name, 'secondary', () => {
      section.hidden = false;
      change();
      navigate(section.id);
    }, `恢复栏目 ${name}`);
    control.dataset.restoreSection = section.id;
    return control;
  }));
}

function field(parent, data, key, label, hint, sampled, remove) {
  const multiline = key === 'detail' || key === 'bullets';
  const fieldId = `${data.id || 'contact'}.${key}`;
  const container = element('div', multiline ? 'field wide' : 'field');
  const header = element('div', 'field-head');
  const row = element('label', 'field-label', label);
  const badge = element('span', 'sample-tag', '示例');
  badge.hidden = !sampled.has(fieldId);
  row.append(badge);
  const input = element(multiline ? 'textarea' : 'input');
  input.id = `field-${fieldId}`;
  row.htmlFor = input.id;
  if (multiline) input.rows = key === 'bullets' ? 4 : 2;
  input.value = data[key] || '';
  input.dataset.field = fieldId;
  input.maxLength = fieldLimit(key);
  input.placeholder = hint ? `例：${hint.split('\n')[0]}` : '';
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.inputMode = { email: 'email', phone: 'tel', linkedin: 'url' }[key] || 'text';
  input.addEventListener('input', () => {
    data[key] = input.value;
    badge.hidden = !sampleFields(draft).some(match => match.id === fieldId);
    change();
  });
  header.append(row, button('移除', 'field-remove', remove, `移除 ${label}`));
  container.append(header, input);
  parent.append(container);
}

function renderFields(parent, data, definitions, examples, sampled, removed) {
  const group = data.id || 'contact';
  const redraw = selector => {
    change();
    renderEditor();
    document.querySelector(selector)?.focus();
  };
  for (const [key, label] of Object.entries(definitions)) {
    if (removed.includes(key)) continue;
    field(parent, data, key, label, examples[key], sampled, () => {
      removed.push(key);
      redraw(`[data-restore-group="${group}"] summary`);
    });
  }
  if (!removed.length) return;
  const restore = element('details', 'restore-options restore-fields');
  restore.dataset.restoreGroup = group;
  const list = element('div', 'restore-list');
  for (const key of Object.keys(definitions).filter(key => removed.includes(key))) {
    const control = button(definitions[key], 'secondary', () => {
      removed.splice(removed.indexOf(key), 1);
      redraw(`[data-field="${group}.${key}"]`);
    }, `恢复 ${definitions[key]}`);
    control.dataset.restoreField = `${group}.${key}`;
    list.append(control);
  }
  restore.append(element('summary', '', '恢复已移除字段'), list);
  parent.append(restore);
}

function orderButtons(parent, list, index, label, afterMove, source = list) {
  for (const [direction, icon, verb] of [[-1, '↑', '上移'], [1, '↓', '下移']]) {
    const name = verb + label;
    const target = index + direction;
    const control = button(icon, 'icon-button', () => {
      const from = source.indexOf(list[index]);
      const to = source.indexOf(list[target]);
      [source[to], source[from]] = [source[from], source[to]];
      change();
      const replacement = afterMove();
      (replacement.querySelector(`button[aria-label="${name}"]:enabled`) ||
        replacement.querySelector('button:enabled'))?.focus();
    }, name);
    control.disabled = target < 0 || target >= list.length;
    parent.append(control);
  }
}

async function ask(dialog) {
  dialog.returnValue = 'cancel';
  dialog.showModal();
  await new Promise(done => dialog.addEventListener('close', done, { once: true }));
  return dialog.returnValue === 'confirm';
}

function renderEditor() {
  const fields = $('fields');
  const actions = $('section-actions');
  fields.replaceChildren();
  actions.replaceChildren();
  const sampled = new Set(sampleFields(draft).map(item => item.id));
  if (active === 'contact') {
    $('editor-title').textContent = '个人信息';
    $('section-hint').textContent = '这些信息显示在简历页首。标有「示例」的字段可以直接替换。';
    const group = element('div', 'fields-grid contact-grid');
    renderFields(group, draft.contact, contactFields, hints.contact, sampled, draft.hiddenContactFields);
    if (draft.hiddenContactFields.length < Object.keys(contactFields).length) {
      actions.append(button('移除全部', 'secondary', () => {
        draft.hiddenContactFields = Object.keys(contactFields);
        change();
        renderEditor();
        $('fields').querySelector('summary')?.focus();
      }, '移除全部个人信息'));
    }
    fields.append(group);
    return;
  }

  const shown = draft.sections.filter(section => !section.hidden);
  const index = shown.findIndex(section => section.id === active);
  const section = shown[index];
  const definition = sections[section.id];
  const templateItem = hints.sections.find(value => value.id === section.id).items[0];
  $('editor-title').textContent = section.title.trim() || definition.title;
  $('section-hint').textContent = '修改栏目名称，或用箭头调整它在简历中的位置。';
  orderButtons(actions, shown, index, '栏目', () => {
    renderNavigation();
    renderEditor();
    return actions;
  }, draft.sections);
  actions.append(button('移除栏目', 'secondary', () => {
    section.hidden = true;
    change();
    navigate((shown[index + 1] || shown[index - 1])?.id || 'contact');
  }));

  const titleRow = element('label', 'field section-title-field');
  const title = element('input');
  title.dataset.field = 'section.title';
  title.maxLength = fieldLimit('title');
  title.value = section.title;
  title.placeholder = definition.title;
  title.addEventListener('input', () => {
    section.title = title.value;
    const heading = title.value.trim() || definition.title;
    $('editor-title').textContent = heading;
    document.querySelector(`[data-section="${active}"] .nav-label`).textContent = heading;
    change();
  });
  titleRow.append(element('span', 'field-label', '栏目名称'), title);
  fields.append(titleRow);

  for (const [position, item] of section.items.entries()) {
    const card = element('section', 'item-card');
    const header = element('header', 'item-header');
    const controls = element('div', 'button-row');
    card.dataset.item = item.id;
    header.append(element('h2', '', `${definition.itemName} ${position + 1}`));
    orderButtons(controls, section.items, position, '条目', () => {
      renderEditor();
      return fields.querySelector(`[data-item="${item.id}"]`);
    });
    controls.append(button('移除', 'text-button', async () => {
      if (!await ask($('remove-dialog'))) return;
      section.items.splice(position, 1);
      change();
      renderNavigation();
      renderEditor();
      $('add-item').focus();
    }, '移除条目'));
    header.append(controls);
    const group = element('div', 'fields-grid');
    renderFields(group, item, definition.fields, templateItem, sampled, item.hiddenFields);
    card.append(header, group);
    fields.append(card);
  }

  if (!section.items.length) fields.append(element('p', 'empty-section', '此栏目还没有条目，PDF 将省略此栏目。'));
  const add = button(`＋ 添加${definition.itemName}`, 'secondary add-item', () => {
    const item = { id: crypto.randomUUID(), hiddenFields: [] };
    section.items.push(item);
    change();
    renderNavigation();
    renderEditor();
    fields.querySelector(`[data-item="${item.id}"] input, [data-item="${item.id}"] textarea`)?.focus();
  });
  add.id = 'add-item';
  add.disabled = section.items.length >= itemLimit;
  fields.append(add);
}

async function confirmSamples(remaining) {
  const groups = Map.groupBy(remaining, field => field.group);
  $('samples-list').replaceChildren(...[...groups].map(([group, fields]) => {
    const item = element('li', 'sample-group');
    item.append(element('strong', '', group), element('span', '', fields.map(field => field.label).join('、')));
    return item;
  }));
  return ask($('samples-dialog'));
}

$('export').addEventListener('click', async () => {
  if (!readyPdf || renderedRevision !== revision || exporting) return;
  exporting = true;
  syncExportButton();
  try {
    const remaining = sampleFields(draft);
    if (remaining.length && !await confirmSamples(remaining)) return;
    const result = await api.exportPdf(readyPdf, draft);
    if (result.saved) showNotice('已导出 PDF。');
    if (result.error) showNotice(result.error);
  } catch {
    showNotice('无法导出 PDF，请重试。');
  } finally {
    exporting = false;
    syncExportButton();
  }
});

function previewControl(id, callback) {
  $(id).addEventListener('click', () => void callback().catch(() => showNotice('无法显示这一页，请重试预览。')));
}

$('retry').addEventListener('click', () => queuePreview(0));
$('retry-save').addEventListener('click', () => void saveDraft());
previewControl('previous-page', () => preview.move(-1));
previewControl('next-page', () => preview.move(1));
previewControl('zoom-out', () => preview.zoom(-0.25));
previewControl('zoom-in', () => preview.zoom(0.25));
previewControl('fit-page', () => preview.zoom(0));

try {
  const loaded = await api.load();
  draft = loaded.draft;
  showNotice(loaded.notice);
  renderNavigation();
  renderEditor();
  if (loaded.notice) $('save-status').textContent = '草稿已打开';
  else void saveDraft();
  queuePreview(0);
} catch {
  $('save-status').textContent = '草稿未打开';
  $('preview-status').textContent = '预览不可用';
  $('preview-empty').hidden = true;
  showNotice('无法打开简历草稿，请重新启动应用。');
}

