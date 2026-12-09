"use strict";
const fs=require("node:fs"),path=require("node:path");
const source=fs.readFileSync(path.resolve(__dirname,"../../events/admin.html"),"utf8");
const header=source.match(/<div class="admin-header-shell">[\s\S]*?<\/header>\s*<\/div>/)[0];
module.exports=function headerFixture(base){
 return header.replace('class="admin-menu" hidden','class="admin-menu"')
   .replace('id="admin-email"></strong>','id="admin-email">Conta de teste</strong>')
   .replace('id="admin-role"></small>','id="admin-role">Super Administrador</small>')
   .replace('href="./tla-logo.png"','href="'+base+'/tla-logo.png"');
};
