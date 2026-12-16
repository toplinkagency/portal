"use strict";
/* Supabase Storage snapshot. Invoked only inside a trusted GitHub Actions runner.
 * Do not import this from browser code: it requires the privileged service key.
 */
const fs = require("node:fs");
const path = require("node:path");
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const { sha256 } = require("./crypto.cjs");

const URL_BASE = (process.env.TLA_BACKUP_SUPABASE_URL || "").replace(/\/$/, "");
const SECRET = process.env.TLA_BACKUP_SERVICE_ROLE_KEY || "";

function init() {
  const url = new URL(URL_BASE);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".supabase.co")) {
    throw new Error("TLA_BACKUP_SUPABASE_URL deve ser um endpoint Supabase HTTPS.");
  }
  if (SECRET.length < 20) throw new Error("Credencial de backup Supabase não configurada.");
}

async function request(uri, options = {}) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    let response;
    try {
      response = await fetch(URL_BASE + uri, {
        ...options,
        headers: {
          apikey: SECRET,
          Authorization: "Bearer " + SECRET,
          ...(options.body ? { "content-type": "application/json" } : {}),
        },
        signal: AbortSignal.timeout(90_000),
      });
      if (response.ok) return response;
      if (response.status < 500 && response.status !== 429) {
        throw new Error("Storage HTTP " + response.status + " durante pedido de backup.");
      }
    } catch (error) {
      if (attempt === 4) throw error;
    }
    if (attempt === 4) throw new Error("Storage indisponível após 4 tentativas.");
    await new Promise(resolve => setTimeout(resolve, 750 * attempt));
  }
  throw new Error("Erro de rede desconhecido.");
}

async function listFiles(bucket) {
  const queue = [""];
  const found = [];
  const visited = new Set();
  while (queue.length) {
    const folder = queue.shift();
    if (visited.has(folder)) continue;
    visited.add(folder);
    for (let offset = 0;; offset += 1000) {
      const prefix = folder ? folder + "/" : "";
      const result = await request("/storage/v1/object/list/" + encodeURIComponent(bucket), {
        method: "POST",
        body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: "name", order: "asc" } }),
      });
      const items = await result.json();
      if (!Array.isArray(items)) throw new Error("Resposta inválida ao listar Storage.");
      for (const item of items) {
        if (typeof item.name !== "string" || !item.name || item.name === "." || item.name === "..") {
          throw new Error("Nome inválido devolvido pelo Storage.");
        }
        const fullName = prefix + item.name;
        if (item.id && item.metadata) {
          found.push({ bucket, key: fullName, size: Number(item.metadata.size) });
        } else if (!item.id) {
          queue.push(fullName);
        } else {
          throw new Error("Metadados de objeto em falta: " + fullName);
        }
      }
      if (items.length < 1000) break;
    }
  }
  return found;
}

async function snapshotStorage(root) {
  init();
  const response = await request("/storage/v1/bucket", { method: "GET" });
  const result = await response.json();
  const buckets = Array.isArray(result) ? result : result.data;
  if (!Array.isArray(buckets)) throw new Error("Não foi possível enumerar buckets.");
  const output = path.join(root, "storage", "files");
  fs.mkdirSync(output, { recursive: true, mode: 0o700 });
  const objects = [];
  for (const bucket of buckets) {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(bucket.id)) {
      throw new Error("ID de bucket inválido.");
    }
    const items = await listFiles(bucket.id);
    for (const item of items) {
      const destination = "storage/files/" + String(objects.length).padStart(8, "0") + ".bin";
      const full = path.join(root, destination);
      const encodedKey = item.key.split("/").map(encodeURIComponent).join("/");
      const res = await request("/storage/v1/object/" + encodeURIComponent(item.bucket) + "/" + encodedKey);
      if (!res.body) throw new Error("Resposta vazia ao descarregar objeto.");
      await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(full, { flags: "wx", mode: 0o600 }));
      const size = fs.statSync(full).size;
      if (Number.isFinite(item.size) && item.size >= 0 && item.size !== size) {
        throw new Error("Objeto descarregado com tamanho diferente: " + item.bucket);
      }
      objects.push({ bucket: item.bucket, key: item.key, file: destination, bytes: size, content_type: (res.headers.get("content-type")||"application/octet-stream").split(";")[0], sha256: await sha256(full) });
    }
  }
  const bucketMetadata = buckets.map(({ id, name, public: publicBucket, file_size_limit, allowed_mime_types }) =>
    ({ id, name, public: publicBucket, file_size_limit, allowed_mime_types }));
  fs.writeFileSync(path.join(root, "storage", "buckets.json"),
    JSON.stringify(bucketMetadata, null, 2) + "\n", { mode: 0o600 });
  return { buckets: bucketMetadata, objects };
}

module.exports = { snapshotStorage };
