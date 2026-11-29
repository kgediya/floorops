import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';

export function createStore(file, initialState) {
  let state;
  try {
    state = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    state = initialState();
  }

  function commit(next) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(next), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
    state = next;
  }

  return {
    read: () => structuredClone(state),
    update(operation) {
      const draft = structuredClone(state);
      const result = operation(draft);
      commit(draft);
      return result;
    },
    reset: () => commit(initialState()),
  };
}
