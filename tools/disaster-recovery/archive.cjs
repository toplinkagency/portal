"use strict";
/* TLA Disaster Recovery V1: self-describing, integrity-checked, encrypted bundle.
 * No server credentials leave the trusted backup runner.
 */
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { encryptFile, decryptFile, sha256 } = require("./crypto.cjs");

const REQUIRED = [
  "database/roles.sql", "database/schema.sql", "database/data.sql",
  "repository/source.tar", "repository/full-history.bundle", "storage/buckets.json",
];

function filesUnder(dir, prefix = "") {
  const result = [];
  for (const dirent of fs.readdirSync(path.join(dir, prefix), { withFileTypes: true })) {
    const rel = path.posix.join(prefix, dirent.name);
    if (dirent.isSymbolicLink()) throw new Error("Symlink não é permitido no backup.");
    if (dirent.isDirectory()) result.push(...filesUnder(dir, rel));
    else if (dirent.isFile()) result.push(rel);
    else throw new Error("Tipo de ficheiro não permitido.");
  }
  return result.sort();
}

function safeRelative(name) {
  return typeof name === "string" && name.length > 0 &&
    !path.posix.isAbsolute(name) && !name.includes("\\") &&
    name.split("/").every(part => part && part !== "." && part !== "..");
}

async function prepareManifest(stage, metadata) {
  for (const name of REQUIRED) if (!fs.statSync(path.join(stage, name), { throwIfNoEntry: false })?.isFile()) {
    throw new Error("Componente obrigatório em falta: " + name);
  }
  const files = [];
  for (const name of filesUnder(stage).filter(name => name !== "manifest.json")) {
    if (!safeRelative(name)) throw new Error("Nome inválido: " + name);
    const file = path.join(stage, name);
    files.push({ path: name, bytes: fs.statSync(file).size, sha256: await sha256(file) });
  }
  const manifest = {
    format: "TLA-EVENTS-RECOVERY",
    format_version: 1,
    created_utc: new Date().toISOString(),
    repository: "toplinkagency/portal",
    git_sha: metadata.git_sha || "unavailable",
    project_ref: metadata.project_ref || "unavailable",
    database: "Supabase CLI logical roles/schema/data dumps",
    storage_buckets: metadata.buckets || [],
    storage_objects: metadata.objects || [],
    exclusions: [
      "Segredos de ambiente e credenciais em GitHub/Supabase/Cloudflare",
      "Configurações externas de DNS, pagamentos e contas de terceiros",
      "Logs internos do fornecedor não exportados pelo Supabase CLI",
    ],
    files,
  };
  fs.writeFileSync(path.join(stage, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600 });
  return manifest;
}

async function packPrepared(stage, encryptedOutput, passphrase, metadata = {}) {
  const manifest = await prepareManifest(stage, metadata);
  fs.mkdirSync(path.dirname(encryptedOutput), { recursive: true, mode: 0o700 });
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "tla-pack-"));
  const compressed = path.join(temp, "backup.tar.gz");
  try {
    execFileSync("tar", ["-czf", compressed, "--", "manifest.json", ...manifest.files.map(x => x.path)],
      { cwd: stage, stdio: "pipe", timeout: 600_000 });
    await encryptFile(compressed, encryptedOutput, passphrase);
    const digest = await sha256(encryptedOutput);
    fs.writeFileSync(encryptedOutput + ".sha256", digest + "  " + path.basename(encryptedOutput) + "\n",
      { mode: 0o600 });
    return { manifest, encrypted_bytes: fs.statSync(encryptedOutput).size, sha256: digest };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

async function verifyArchive(encryptedSource, passphrase) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "tla-verify-"));
  const compressed = path.join(temp, "backup.tar.gz");
  const unpacked = path.join(temp, "contents");
  fs.mkdirSync(unpacked);
  try {
    await decryptFile(encryptedSource, compressed, passphrase);
    const listing = execFileSync("tar", ["-tzf", compressed], {
      encoding: "utf8", maxBuffer: 8 * 1024 * 1024, timeout: 600_000,
    }).trim().split("\n");
    if (listing.length === 0 || !listing.every(safeRelative)) {
      throw new Error("Arquivo contém caminhos inválidos.");
    }
    // Reject symbolic links, hard links and device nodes before extraction.
    // Hash verification alone is insufficient against malicious tar entries.
    const verbose = execFileSync("tar", ["-tvzf", compressed], {
      encoding: "utf8", maxBuffer: 8 * 1024 * 1024, timeout: 600_000,
    }).trim().split("\n");
    if (verbose.length !== listing.length || verbose.some(line => !line.startsWith("-"))) {
      throw new Error("Tipos de entrada TAR não permitidos.");
    }
    execFileSync("tar", ["-xzf", compressed, "--no-same-owner", "-C", unpacked],
      { stdio: "pipe", timeout: 600_000 });
    const parsed = JSON.parse(fs.readFileSync(path.join(unpacked, "manifest.json"), "utf8"));
    if (parsed.format !== "TLA-EVENTS-RECOVERY" || parsed.format_version !== 1 ||
        !Array.isArray(parsed.files) || parsed.files.length < REQUIRED.length) {
      throw new Error("Manifesto de backup incompatível.");
    }
    const names = new Set();
    for (const item of parsed.files) {
      if (!safeRelative(item.path) || names.has(item.path)) throw new Error("Caminho repetido ou inválido.");
      names.add(item.path);
      const full = path.join(unpacked, item.path);
      if (!fs.statSync(full, { throwIfNoEntry: false })?.isFile() ||
          fs.statSync(full).size !== item.bytes ||
          await sha256(full) !== item.sha256) {
        throw new Error("Falha de integridade: " + item.path);
      }
    }
    for (const name of REQUIRED) if (!names.has(name)) throw new Error("Componente em falta: " + name);
    const actual = filesUnder(unpacked);
    if (actual.length !== names.size + 1 ||
        actual.some(name => name !== "manifest.json" && !names.has(name))) {
      throw new Error("Ficheiros inesperados dentro do backup.");
    }
    if (Array.isArray(parsed.storage_objects)) for (const object of parsed.storage_objects) {
      if (!names.has(object.file) ||
          parsed.files.find(x => x.path === object.file)?.sha256 !== object.sha256) {
        throw new Error("Objeto Storage não corresponde ao manifesto.");
      }
    }
    const notes=await require("./check-notes-coverage.cjs").verifyNotesCoverage(path.join(unpacked,"database/schema.sql"),path.join(unpacked,"database/data.sql"),parsed.storage_buckets||[],parsed.storage_objects||[]);
    return {
      notes_coverage:notes,
      module_coverage:await require("./inventory.cjs").verifyInventory(unpacked),
      format: parsed.format,
      created_utc: parsed.created_utc,
      git_sha: parsed.git_sha,
      project_ref: parsed.project_ref,
      file_count: names.size,
      storage_object_count: parsed.storage_objects?.length || 0,
      encrypted_bytes: fs.statSync(encryptedSource).size,
      encrypted_sha256: await sha256(encryptedSource),
      status: "INTEGRITY_OK_NOT_RESTORE_TESTED",
    };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

async function extractArchive(encryptedSource, destination, passphrase) {
  // Verify ALL members before exposing an extraction directory to the operator.
  const verified = await verifyArchive(encryptedSource, passphrase);
  const target = path.resolve(destination);
  if (fs.existsSync(target)) throw new Error("Diretório de destino já existe. Use um diretório novo.");
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "tla-extract-"));
  const compressed = path.join(temp, "backup.tar.gz");
  try {
    await decryptFile(encryptedSource, compressed, passphrase);
    fs.mkdirSync(target, { recursive: false, mode: 0o700 });
    execFileSync("tar", ["-xzf", compressed, "--no-same-owner", "-C", target],
      { stdio: "pipe", timeout: 600_000 });
    return verified;
  } catch (error) {
    fs.rmSync(target, { recursive: true, force: true });
    throw error;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

module.exports = { prepareManifest, packPrepared, verifyArchive, extractArchive, safeRelative };
