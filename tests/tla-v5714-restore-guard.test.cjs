"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {databaseEnvironment}=require("../tools/disaster-recovery/restore.cjs");
const ref="abcdefghijklmnopqrst";
const env={TLA_RESTORE_TARGET_REF:ref,TLA_RESTORE_TARGET_URL:"https://"+ref+".supabase.co",TLA_RESTORE_APPROVAL:"I_CONFIRM_STAGING_ONLY",TLA_RESTORE_DB_URL:"postgresql://postgres."+ref+":dummy@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require"};
test("operator restore accepts only matching new target with TLS",()=>{
 assert.equal(databaseEnvironment(env).PGSSLMODE,"verify-full");
 assert.throws(()=>databaseEnvironment({...env,TLA_RESTORE_DB_URL:env.TLA_RESTORE_DB_URL.replace(ref,"zuhozwndujsnnxkrcopk")}));
 assert.throws(()=>databaseEnvironment({...env,TLA_RESTORE_TARGET_REF:"zuhozwndujsnnxkrcopk"}));
 assert.throws(()=>databaseEnvironment({...env,TLA_RESTORE_DB_URL:env.TLA_RESTORE_DB_URL.replace("5432","6543")}));
 assert.throws(()=>databaseEnvironment({...env,TLA_RESTORE_DB_URL:env.TLA_RESTORE_DB_URL.replace("sslmode=require","sslmode=disable")}));
 assert.throws(()=>databaseEnvironment({...env,TLA_RESTORE_APPROVAL:""}));
});
