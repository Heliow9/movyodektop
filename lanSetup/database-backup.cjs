const { createCipheriv, createDecipheriv, createHmac, randomBytes } = require("node:crypto");
const { createReadStream, createWriteStream } = require("node:fs");
const { appendFile, open, readFile, rm } = require("node:fs/promises");
const { pipeline } = require("node:stream/promises");

const magic = Buffer.from("MOVYO-DB-1\0");
const headerSize = magic.length + 12;
const tagSize = 16;
const keyFor = (secret) => createHmac("sha256", secret).update("movyo-database-backup-v1").digest();

async function withNewFile(destination, write) {
  const file = await open(destination, "wx", 0o600);
  try {
    await file.close();
    await write();
  } catch (error) {
    await rm(destination, { force: true });
    throw error;
  }
}

async function sealBackup(source, destination, secret) {
  const iv = randomBytes(12);
  const header = Buffer.concat([magic, iv]);
  const cipher = createCipheriv("aes-256-gcm", keyFor(secret), iv);
  cipher.setAAD(header);
  await withNewFile(destination, async () => {
    await appendFile(destination, header);
    await pipeline(createReadStream(source), cipher, createWriteStream(destination, { flags: "a" }));
    await appendFile(destination, cipher.getAuthTag());
  });
}

async function openBackup(source, destination, secret) {
  const file = await open(source, "r");
  try {
    const { size } = await file.stat();
    const tagOffset = size - tagSize;
    if (tagOffset <= headerSize) throw new Error("Cópia incompleta.");
    const header = Buffer.alloc(headerSize);
    const tag = Buffer.alloc(tagSize);
    if ((await file.read(header, 0, headerSize, 0)).bytesRead !== headerSize ||
        !header.subarray(0, magic.length).equals(magic) ||
        (await file.read(tag, 0, tagSize, tagOffset)).bytesRead !== tagSize) {
      throw new Error("Formato de backup inválido.");
    }
    const decipher = createDecipheriv("aes-256-gcm", keyFor(secret), header.subarray(magic.length));
    decipher.setAAD(header);
    decipher.setAuthTag(tag);
    await withNewFile(destination, () => pipeline(
      file.createReadStream({ start: headerSize, end: tagOffset - 1, autoClose: false }),
      decipher,
      createWriteStream(destination, { flags: "a" }),
    ));
  } finally {
    await file.close();
  }
}

module.exports = { sealBackup, openBackup };

if (require.main === module) {
  async function main() {
    const [action, configPath, source, destination] = process.argv.slice(2);
    const config = JSON.parse((await readFile(configPath, "utf8")).replace(/^\uFEFF/, ""));
    if (!config.dbPassword || !["seal", "open"].includes(action)) throw new Error("Backup indisponível.");
    await (action === "seal" ? sealBackup : openBackup)(source, destination, config.dbPassword);
  }
  main().catch(() => { process.exitCode = 1; });
}
