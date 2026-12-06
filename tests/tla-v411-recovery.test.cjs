"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { packPrepared, verifyArchive, extractArchive, safeRelative } =
  require("../tools/disaster-recovery/archive.cjs");
const { sha256 } = require("../tools/disaster-recovery/crypto.cjs");

const PASS = "test-only-" + "high-entropy-long-secret-for-tla-backups";
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tla-backup-test-"));
  const stage = path.join(root, "stage");
  for (const dir of ["database", "repository", "storage/files"]) {
    fs.mkdirSync(path.join(stage, dir), { recursive: true });
  }
  for (const [file, text] of [
    ["database/roles.sql", "-- roles\n"],
    ["database/schema.sql", "create table sample(id integer);\n"],
    ["database/data.sql", "copy sample from stdin;\n1\n\\.\n"],
    ["repository/source.tar", "mock archive of GitHub repository"],
    ["repository/full-history.bundle", "mock complete Git history"],
    ["storage/buckets.json", '[{"id":"test","public":true}]\n'],
    ["storage/files/00000000.bin", "fake storage image bytes"],
  ]) fs.writeFileSync(path.join(stage, file), text);
  return { root, stage, output: path.join(root, "encrypted", "backup.tla.enc") };
}
const cleanup=f=>fs.rmSync(f.root,{recursive:true,force:true});

test("encrypted full snapshot verifies and extracts without modifying source", async () => {
  const f=fixture();
  try {
    const objectFile=path.join(f.stage,"storage/files/00000000.bin");
    const object={bucket:"test",key:"image.png",file:"storage/files/00000000.bin",
      bytes:fs.statSync(objectFile).size,sha256:await sha256(objectFile)};
    const packed=await packPrepared(f.stage,f.output,PASS,{git_sha:"abc123",
      project_ref:"staging-test",buckets:[{id:"test"}],objects:[object]});
    assert.ok(packed.encrypted_bytes>0);
    assert.ok(fs.existsSync(f.output+".sha256"));
    assert.notEqual(fs.readFileSync(f.output).includes(Buffer.from("create table sample")),true);
    const verified=await verifyArchive(f.output,PASS);
    assert.equal(verified.status,"INTEGRITY_OK_NOT_RESTORE_TESTED");
    assert.equal(verified.storage_object_count,1);
    assert.equal(verified.git_sha,"abc123");
    const dest=path.join(f.root,"restore");
    await extractArchive(f.output,dest,PASS);
    assert.match(fs.readFileSync(path.join(dest,"database/schema.sql"),"utf8"),/create table sample/);
    await assert.rejects(extractArchive(f.output,dest,PASS),/já existe/);
  } finally {cleanup(f);}
});

test("wrong password and authenticated ciphertext tampering are rejected", async () => {
  const f=fixture();
  try {
    await packPrepared(f.stage,f.output,PASS);
    await assert.rejects(verifyArchive(f.output,"another-secret-over-20-chars"),/Falha de autenticação/);
    const bytes=fs.readFileSync(f.output);
    bytes[50]^=1;
    fs.writeFileSync(f.output,bytes);
    await assert.rejects(verifyArchive(f.output,PASS),/Falha de autenticação/);
  } finally {cleanup(f);}
});

test("missing required backup component and unsafe archive paths fail closed", async () => {
  const f=fixture();
  try {
    fs.unlinkSync(path.join(f.stage,"database/data.sql"));
    await assert.rejects(packPrepared(f.stage,f.output,PASS),/obrigatório em falta/);
    for(const bad of ["../secrets","/tmp/x","a/../b","x\\y","a//b"]) {
      assert.equal(safeRelative(bad),false,bad);
    }
    assert.equal(safeRelative("storage/files/00000001.bin"),true);
  } finally {cleanup(f);}
});

test("backup codec cannot be decrypted without the secret or into an existing file", async () => {
  const f=fixture();
  try {
    await packPrepared(f.stage,f.output,PASS);
    const dest=path.join(f.root,"already");
    fs.writeFileSync(dest,"preserve");
    await assert.rejects(extractArchive(f.output,dest,PASS),/já existe/);
    assert.equal(fs.readFileSync(dest,"utf8"),"preserve");
  } finally {cleanup(f);}
});

test("storage restore refuses production and enforces staging project identity", () => {
  const { guardTarget } = require("../tools/disaster-recovery/restore-storage.cjs");
  const valid = "abcdefghijklmnopqrst";
  assert.equal(guardTarget({
    url:"https://"+valid+".supabase.co",
    ref:valid,approval:"I_CONFIRM_STAGING_ONLY",
  }),"https://"+valid+".supabase.co");
  assert.throws(()=>guardTarget({
    url:"https://zuhozwndujsnnxkrcopk.supabase.co",
    ref:"zuhozwndujsnnxkrcopk",approval:"I_CONFIRM_STAGING_ONLY",
  }),/staging/);
  assert.throws(()=>guardTarget({
    url:"https://"+valid+".supabase.co",
    ref:valid,approval:"no",
  }),/staging/);
  assert.throws(()=>guardTarget({
    url:"https://wrong-domain.example.com",
    ref:valid,approval:"I_CONFIRM_STAGING_ONLY",
  }),/URL de staging/);
});
