"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {select,revisions}=require("../tools/native-install-scope.cjs");
test("Native collection follows only the incremental changes; release evidence remains an independent gate",()=>{
 assert.deepEqual(select(["docs/changelog.json","events/tla-guide-windows-edge-menu.webp"]),[]);
 assert.deepEqual(select(["tests/capture-install-android.py"]),["android"]);
 assert.deepEqual(select(["tests/native-install-ios/UITests/InstallGuide.swift"]),["ios"]);
 for(const name of ["events/admin.webmanifest","events/site.webmanifest",".github/workflows/tla-install-captures.yml","tests/native-install-evidence.py","tools/native-install-scope.cjs"])assert.equal(select([name]).length,3);
 assert.equal(revisions({action:"opened"}),null);
 assert.equal(revisions({action:"synchronize",before:"--help",pull_request:{head:{sha:"a".repeat(40)}}}),null);
 assert.deepEqual(revisions({action:"synchronize",before:"b".repeat(40),pull_request:{head:{sha:"a".repeat(40)}}}),["b".repeat(40),"a".repeat(40)]);
});
