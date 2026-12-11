"use strict";
/* TLA Disaster Recovery V1. Encrypted local archive; never log secrets.
 * Wire format: magic (8) | salt (16) | IV (12) | AES-256-GCM ciphertext | tag (16).
 */
const fs = require("node:fs");
const crypto = require("node:crypto");
const { pipeline } = require("node:stream/promises");

const MAGIC = Buffer.from("TLABKP01", "ascii");
const HEADER_BYTES = 36;
const TAG_BYTES = 16;
const KDF_PARAMS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function derive(passphrase, salt) {
  if (typeof passphrase !== "string" || passphrase.length < 20) {
    throw new Error("A palavra-passe de backup deve ter pelo menos 20 caracteres.");
  }
  return crypto.scryptSync(passphrase, salt, 32, KDF_PARAMS);
}

async function encryptFile(source, destination, passphrase) {
  if (source === destination) throw new Error("Origem e destino devem ser diferentes.");
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = derive(passphrase, salt);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const header = Buffer.concat([MAGIC, salt, iv]);
  fs.writeFileSync(destination, header, { flag: "wx", mode: 0o600 });
  try {
    await pipeline(
      fs.createReadStream(source),
      cipher,
      fs.createWriteStream(destination, { flags: "a", mode: 0o600 }),
    );
    fs.appendFileSync(destination, cipher.getAuthTag());
  } catch (error) {
    fs.rmSync(destination, { force: true });
    throw error;
  } finally {
    key.fill(0);
  }
  return destination;
}

async function decryptFile(source, destination, passphrase) {
  if (source === destination) throw new Error("Origem e destino devem ser diferentes.");
  const size = fs.statSync(source).size;
  if (size <= HEADER_BYTES + TAG_BYTES) throw new Error("Arquivo incompleto.");
  const handle = fs.openSync(source, "r");
  let header;
  let tag;
  try {
    header = Buffer.alloc(HEADER_BYTES);
    tag = Buffer.alloc(TAG_BYTES);
    if (fs.readSync(handle, header, 0, HEADER_BYTES, 0) !== HEADER_BYTES ||
        fs.readSync(handle, tag, 0, TAG_BYTES, size - TAG_BYTES) !== TAG_BYTES) {
      throw new Error("Arquivo truncado.");
    }
  } finally {
    fs.closeSync(handle);
  }
  if (!crypto.timingSafeEqual(header.subarray(0, 8), MAGIC)) {
    throw new Error("Formato ou versão de backup inválidos.");
  }
  const salt = header.subarray(8, 24);
  const iv = header.subarray(24, 36);
  const key = derive(passphrase, salt);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  // Reserve the destination before entering the cleanup scope. Never delete an existing file.
  try { fs.writeFileSync(destination, Buffer.alloc(0), { flag: "wx", mode: 0o600 }); }
  catch (error) { key.fill(0); throw error; }
  try {
    await pipeline(
      fs.createReadStream(source, { start: HEADER_BYTES, end: size - TAG_BYTES - 1 }),
      decipher,
      fs.createWriteStream(destination, { flags: "w", mode: 0o600 }),
    );
  } catch {
    fs.rmSync(destination, { force: true });
    throw new Error("Falha de autenticação: arquivo alterado ou palavra-passe incorreta.");
  } finally {
    key.fill(0);
  }
  return destination;
}

async function sha256(file) {
  const hasher = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hasher.update(chunk);
  return hasher.digest("hex");
}

module.exports = { encryptFile, decryptFile, sha256, MAGIC };
