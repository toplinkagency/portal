"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict");
for(const file of ["supabase/operations/v590-maintenance-candidate.sql","tests/fixtures/v590-maintenance.sql","tests/v590-maintenance.test.sql"]){
 const sql=fs.readFileSync(file,"utf8");
 assert.doesNotMatch(sql,/^\s*(?:do\s+\$\s+begin|end\s+\$;)\s*$/im,file+" contains a malformed dollar delimiter");
 const tags=sql.match(/\$(?:[a-zA-Z_][a-zA-Z0-9_]*)?\$/g)||[];
 let open=null;
 for(const tag of tags){if(open===null)open=tag;else if(tag===open)open=null;}
 assert.equal(open,null,file+" contains an unclosed dollar-quoted block");
}
console.log("Maintenance SQL delimiter preflight passed");
