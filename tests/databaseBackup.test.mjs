import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { sealBackup, openBackup } from "../lanSetup/database-backup.cjs";

test("a cópia é autenticada e só pode ser aberta com a chave do servidor", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "movyo-backup-test-"));
  try {
    const source = path.join(directory, "data.tar");
    const backup = path.join(directory, "data.movyobkp");
    const restored = path.join(directory, "restored.tar");
    const contents = Buffer.alloc(240000, 73);
    await writeFile(source, contents);
    await sealBackup(source, backup, "chave de teste");
    assert.notDeepEqual(await readFile(backup), contents);
    await assert.rejects(openBackup(backup, restored, "outra chave"));
    await assert.rejects(readFile(restored), { code: "ENOENT" });
    await openBackup(backup, restored, "chave de teste");
    assert.deepEqual(await readFile(restored), contents);
    await rm(restored);
    const corrupted = await readFile(backup);
    corrupted[corrupted.length - 30] ^= 1;
    await writeFile(backup, corrupted);
    await assert.rejects(openBackup(backup, restored, "chave de teste"));
    await assert.rejects(readFile(restored), { code: "ENOENT" });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
