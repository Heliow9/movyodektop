const { createPrivateKey, createPublicKey, generateKeyPairSync, sign } = require("node:crypto");
const fs = require("node:fs");

function openServerIdentity(filename) {
  try {
    fs.writeFileSync(filename, generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }),
      { flag: "wx", mode: 0o600 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  const privateKey = createPrivateKey(fs.readFileSync(filename));
  const key = createPublicKey(privateKey).export({ type: "spki", format: "der" }).toString("base64");
  return (nonce) => {
    if (typeof nonce !== "string" || !/^[a-f0-9]{32}$/.test(nonce)) return undefined;
    return { key, signature: sign(null, Buffer.from("movyo-lan-v1:" + nonce), privateKey).toString("base64") };
  };
}

module.exports = { openServerIdentity };
