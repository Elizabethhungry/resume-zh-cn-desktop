import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createDraft, normalizeDraft, sampleFields } from '../desktop/model.mjs';
import { createDraftStore } from '../desktop/store.mjs';
import { renderTex } from '../desktop/tex.mjs';

test('the first draft contains all original sections and tracks individual sample fields', () => {
  const draft = createDraft();
  assert.deepEqual(draft.sections.map(section => section.title), [
    '教育背景', '实习/项目经历', 'IT 技能', '获奖情况', '其他',
  ]);
  assert.ok(sampleFields(draft).some(field => field.id === 'contact.name'));
  const [first] = draft.sections[0].items;
  first.title = '我的学校';
  assert.ok(!sampleFields(draft).some(field => field.id === `${first.id}.title`));
  assert.ok(sampleFields(draft).some(field => field.id === `${first.id}.date`));
  draft.sections[0].items.shift();
  assert.ok(!sampleFields(draft).some(field => field.id.startsWith(`${first.id}.`)));
  assert.throws(() => normalizeDraft({ ...draft, version: 2 }), /版本/);
});

test('LaTeX output preserves the section order, skips empty sections and treats input as text', () => {
  const draft = createDraft();
  draft.contact.name = '张三 & Co_#1 {100%} \\hello $~^';
  draft.contact.linkedin = 'https://example.org/%20?a=x%20y&x=1#fragment^^';
  draft.sections[0].title = '学习经历';
  draft.sections[1].items = [];
  draft.sections.reverse();
  const tex = renderTex(normalizeDraft(draft));
  assert.ok(tex.includes(String.raw`\name{张三 \& Co\_\#1 \{100\%\} \textbackslash{}hello \$\textasciitilde{}\textasciicircum{}}`));
  assert.ok(tex.includes(String.raw`example.org/\%20?a=x\%20y\&x=1\#fragment\%5E\%5E`));
  assert.ok(tex.indexOf('获奖情况') < tex.indexOf('学习经历'));
  assert.ok(!tex.includes('实习/项目经历'));
});

test('removed sections and fields are skipped in the PDF and sample reminder, with their values preserved', () => {
  const draft = createDraft();
  const education = draft.sections.find(section => section.id === 'education');
  const awards = draft.sections.find(section => section.id === 'awards');
  const school = education.items[0];
  draft.hiddenContactFields = ['linkedin'];
  awards.hidden = true;
  school.hiddenFields = ['role'];

  const saved = normalizeDraft(JSON.parse(JSON.stringify(draft)));
  const tex = renderTex(saved);
  for (const omitted of [draft.contact.linkedin, awards.title, awards.items[0].title, school.role]) {
    assert.ok(!tex.includes(omitted), omitted);
  }
  assert.ok(tex.includes(school.title));
  assert.ok(tex.includes(draft.contact.email));
  assert.ok(!sampleFields(saved).some(field => field.id === 'contact.linkedin' ||
    field.id.startsWith('awards-') || field.id === `${school.id}.role`));

  const restoredAwards = saved.sections.find(section => section.id === 'awards');
  restoredAwards.hidden = false;
  saved.hiddenContactFields = [];
  saved.sections[0].items[0].hiddenFields = [];
  const restored = renderTex(saved);
  assert.ok(restored.includes(draft.contact.linkedin));
  assert.ok(restored.includes(awards.title));
  assert.ok(restored.includes(school.role));
});

test('legacy drafts default to visible fields and a fully removed resume can still produce a blank page', () => {
  const legacy = createDraft();
  delete legacy.hiddenContactFields;
  for (const section of legacy.sections) {
    delete section.hidden;
    for (const item of section.items) delete item.hiddenFields;
  }
  const draft = normalizeDraft(legacy);
  assert.deepEqual(draft.hiddenContactFields, []);
  assert.ok(draft.sections.every(section => !section.hidden));
  draft.hiddenContactFields = ['name', 'email', 'phone', 'linkedin'];
  for (const section of draft.sections) section.hidden = true;
  assert.deepEqual(sampleFields(draft), []);
  assert.match(renderTex(draft), /\\null/);
  assert.doesNotMatch(renderTex(draft), /\\name\{|\\section\{|\\basicInfo\{/);
});

test('saving a new draft preserves an unreadable or newer original', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'resume-recovery-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'draft.json');
  const original = JSON.stringify({ ...createDraft(), version: 2 });
  await writeFile(path, original);
  const store = createDraftStore(path);
  const { draft, notice } = await store.load();
  assert.ok(notice);
  assert.equal(await readFile(path, 'utf8'), original);
  await store.save(draft);
  const preserved = (await readdir(dir)).find(name => name.startsWith('draft.json.recovery-'));
  assert.equal(await readFile(join(dir, preserved), 'utf8'), original);
  assert.equal(JSON.parse(await readFile(path, 'utf8')).version, 1);
});

test('draft saves are ordered and the last complete draft is restored', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'resume-draft-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const draftFile = join(dir, 'draft.json');
  const store = createDraftStore(draftFile);
  const { draft } = await store.load();
  draft.contact.name = '第一份';
  const firstSave = store.save(draft);
  draft.contact.name = '最后一次编辑';
  await Promise.all([firstSave, store.save(draft)]);
  assert.equal((await createDraftStore(draftFile).load()).draft.contact.name, '最后一次编辑');
  await writeFile(draftFile, '{bad json');
  const recovery = await createDraftStore(draftFile).load();
  assert.equal(recovery.draft.contact.name, '第一份');
  assert.ok(recovery.notice);
  assert.equal(await readFile(draftFile, 'utf8'), '{bad json');
});

test('a failed save is still visible to the window close handler and can be retried', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'resume-retry-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const parent = join(dir, 'blocked');
  await writeFile(parent, 'This path is a file, not a directory.');
  const store = createDraftStore(join(parent, 'draft.json'));
  const draft = createDraft();
  await assert.rejects(store.save(draft));
  await assert.rejects(store.flush());
  await rm(parent);
  await store.save(draft);
  await store.flush();
});
