"use strict";
/* Usage:
 *   node tools/disaster-recovery/run.cjs create
 *   node tools/disaster-recovery/run.cjs verify /path/to/backup.tla.enc
 * Export TLA_BACKUP_PASSPHRASE in the process environment; never pass it in argv.
 */
const fs = require("node:fs");
const path = require("node:path");
const { snapshotStorage } = require("./storage.cjs");
const { verifyInventory } = require("./inventory.cjs");
const { verifyNotesCoverage } = require("./check-notes-coverage.cjs");
const { packPrepared, verifyArchive, extractArchive } = require("./archive.cjs");

async function main() {
  const operation = process.argv[2];
  const passphrase = process.env.TLA_BACKUP_PASSPHRASE;
  if (!passphrase || passphrase.length < 20) {
    throw new Error("TLA_BACKUP_PASSPHRASE não configurada (mínimo 20 caracteres).");
  }
  if (operation === "create") {
    const stage = process.env.TLA_BACKUP_STAGE_DIR;
    const dest = process.env.TLA_BACKUP_OUTPUT_DIR;
    if (!stage || !dest) throw new Error("Caminhos de trabalho de backup não configurados.");
    await verifyInventory(stage,{required:process.env.TLA_BACKUP_REQUIRE_INVENTORY==="true"});
    const { buckets, objects } = await snapshotStorage(stage);
    const notes=await verifyNotesCoverage(path.join(stage,"database/schema.sql"),path.join(stage,"database/data.sql"),buckets,objects,{required:process.env.TLA_BACKUP_REQUIRE_NOTES==="true"});
    console.log("NOTES_BACKUP_COVERAGE "+JSON.stringify(notes));
    const file = path.join(dest,
      "TLA-Events-" + new Date().toISOString().replace(/[:.]/g, "-") + ".tla.enc");
    const result = await packPrepared(stage, file, passphrase, {
      git_sha: process.env.GITHUB_SHA,
      project_ref: process.env.TLA_BACKUP_PROJECT_REF,
      buckets, objects,
    });
    const check = await verifyArchive(file, passphrase);
    if (check.storage_object_count !== objects.length) {
      throw new Error("Número de objetos Storage inconsistente.");
    }
    const summary = {
      report_version: 2,
      module_coverage: check.module_coverage,
      restore_status: "NOT_RESTORE_TESTED",
      created_utc: result.manifest.created_utc,
      git_sha: check.git_sha,
      files: check.file_count,
      storage_objects: check.storage_object_count,
      encrypted_bytes: result.encrypted_bytes,
      sha256: result.sha256,
      validation: check.status,
      notes_coverage: check.notes_coverage,
    };
    fs.writeFileSync(path.join(dest, "backup-report.json"),
      JSON.stringify(summary, null, 2) + "\n", { mode: 0o600 });
    console.log("BACKUP_INTEGRITY_VERIFIED " + JSON.stringify(summary));
  } else if (operation === "verify") {
    const file = process.argv[3];
    if (!file || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
      throw new Error("Indique o caminho de um backup .tla.enc.");
    }
    const result = await verifyArchive(file, passphrase);
    const checksumFile = file + ".sha256";
    if (fs.existsSync(checksumFile)) {
      const expected = fs.readFileSync(checksumFile, "utf8").trim().split(/\s+/)[0];
      if (expected !== result.encrypted_sha256) throw new Error("SHA-256 do ficheiro cifrado não corresponde.");
    }
    console.log(JSON.stringify(result, null, 2));
  } else if (operation === "extract") {
    const file = process.argv[3];
    const destination = process.argv[4];
    if (!file || !destination) {
      throw new Error("Utilize extract <arquivo.tla.enc> <novo-diretório>.");
    }
    const result = await extractArchive(file, destination, passphrase);
    console.log("STAGING_FILES_EXTRACTED " + JSON.stringify(result));
    console.log("Este comando NÃO restaura qualquer base de dados.");
  } else {
    throw new Error("Operação inválida. Utilize create ou verify.");
  }
}

main().catch(error => {
  console.error("BACKUP_ERROR: " + (error?.message || "Erro desconhecido"));
  process.exitCode = 1;
});
