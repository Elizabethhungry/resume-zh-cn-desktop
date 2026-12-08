import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createDraft, normalizeDraft } from './model.mjs';

export function createDraftStore(path) {
  const backup = `${path}.bak`;
  let lastSaved;
  let preserveOriginal = false;
  let pending = Promise.resolve();
  let latest = pending;

  async function load() {
    const read = async file => normalizeDraft(JSON.parse(await readFile(file, 'utf8')));
    try {
      const draft = await read(path);
      preserveOriginal = false;
      lastSaved = JSON.stringify(draft);
      return { draft };
    } catch (original) {
      preserveOriginal = original.code !== 'ENOENT';
      try {
        const draft = await read(backup);
        lastSaved = JSON.stringify(draft);
        return { draft, notice: '已从上一次可读的本地备份恢复草稿。' };
      } catch (previous) {
        const notice = original.code === 'ENOENT' && previous.code === 'ENOENT'
          ? undefined : '未能读取本地草稿，已载入模板示例。首次保存时会保留旧草稿的副本。';
        return { draft: createDraft(), notice };
      }
    }
  }

  async function save(draft) {
    const data = JSON.stringify(normalizeDraft(draft));
    const replace = async (target, contents) => {
      await writeFile(`${target}.tmp`, contents, { encoding: 'utf8', flush: true });
      await rename(`${target}.tmp`, target);
    };
    const write = pending.then(async () => {
      if (lastSaved === data) return;
      await mkdir(dirname(path), { recursive: true });
      if (preserveOriginal) {
        await copyFile(path, `${path}.recovery-${randomUUID()}`);
        preserveOriginal = false;
      }
      if (lastSaved !== undefined) await replace(backup, lastSaved);
      await replace(path, data);
      lastSaved = data;
    });
    latest = write;
    pending = write.catch(() => {});
    return write;
  }

  return { load, save, flush: () => latest };
}
