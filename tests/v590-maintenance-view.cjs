"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "../events");
const read = file => fs.readFileSync(path.join(root,file),"utf8");
const source = read("admin.html");
const first = source.indexOf('<details id="v590-maintenance"');
const last = source.indexOf('<details id="v410-capacity-panel"',first);
assert.ok(first >= 0 && last > first);
const panel = source.slice(first,last);
const dialog = source.match(/<dialog id="security-dialog"[\s\S]*?<\/dialog>/)[0];
const styles = [...source.matchAll(/<style[^>]*>[\s\S]*?<\/style>|<link rel="stylesheet" href="\.\/([\w.-]+\.css)[^"]*">/g)]
  .map(([tag,file]) => file ? "<style>"+read(file)+"</style>" : tag).join("\n");

// Use the real cascade and security dialog, without loading the production bootstrap.
module.exports = async function mount(page) {
  const url = "http://127.0.0.1:8765/operational-fixture";
  await page.route("**/*",route => route.request().url() === url ?
    route.fulfill({contentType:"text/html; charset=utf-8",body:
      '<!doctype html><html lang="pt-PT"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
      styles+'</head><body class="admin-page tla-backdrop"><main><div id="admin-panel" data-v5-view="management">'+
      '<span id="admin-role">Super Administrador</span>'+panel+'</div></main>'+dialog+
      '<details id="security-sessions" hidden><div class="security-content"></div></details></body></html>'}) : route.abort());
  await page.goto(url);
  assert.equal(await page.evaluate(()=>document.characterSet),"UTF-8");
  for (const file of ["tla-v415-admin-design.js","tla-security.js","tla-v590-maintenance.js"]) {
    await page.addScriptTag({path:path.join(root,file)});
  }
};
