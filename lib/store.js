import { randomUUID } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';

/** 交渉記録をJSONファイル1つに保存する。書き込みは順番に行う。 */
export function createStore(file) {
  let queue = Promise.resolve();
  const list = async () => {
    try {
      return JSON.parse(await readFile(file, 'utf8'));
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  };
  const update = (fn) => {
    const run = queue.then(async () => {
      const next = fn(await list());
      await writeFile(`${file}.tmp`, JSON.stringify(next, null, 2));
      await rename(`${file}.tmp`, file);
    });
    queue = run.catch(() => {});
    return run;
  };
  return {
    list,
    async add(record) {
      const saved = { id: randomUUID(), ...record };
      await update((all) => [saved, ...all]);
      return saved;
    },
    remove: (id) => update((all) => all.filter((r) => r.id !== id)),
  };
}
