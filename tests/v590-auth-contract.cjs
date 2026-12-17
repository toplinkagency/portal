"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"..");
const source=fs.readFileSync(path.join(root,"supabase/operations/v590-maintenance-candidate.sql"),"utf8");
const boundary="-- Statement-level gate covers direct SQL, RLS-authorized mutations and SECURITY DEFINER RPC writes.";
assert.equal(source.split(boundary).length,2,"Candidate split point must be unique");
const core=source.split(boundary)[0];
assert.ok(core.startsWith("-- V5.9.0 candidate:")&&core.includes("begin;"));
assert.ok(core.includes("create function public.tla_operational_module_status("));
assert.ok(core.includes("create or replace function public.tla_session_pre_request()"));
assert.doesNotMatch(core,/create trigger|cron\.alter_job/i);
// This stack intentionally excludes unrelated Events/Financeiro tables. Its
// Notes-only restore test also cannot restore a foreign-schema trigger.
// Run the original control functions here and the complete trigger inventory
// in the dedicated PostgreSQL candidate workflow. Never target remote SQL.
const local="postgresql://postgres:postgres@127.0.0.1:54322/postgres";
execFileSync("psql",[local,"-X","-v","ON_ERROR_STOP=1"],{input:core+"\ncommit;\nnotify pgrst, 'reload schema';\n",stdio:["pipe","inherit","inherit"]});
console.log("Installed exact candidate operational RPCs in disposable Auth/Storage stack.");
