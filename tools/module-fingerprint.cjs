"use strict";
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
// Hash the actual final HTML and its transitive local dependencies, never the CI run.
function moduleFingerprint(dir,page,kind){
 const base=path.resolve(dir,'..'),seen=new Map();
 function visit(file){
  file=path.resolve(file);
  if(!file.startsWith(base+path.sep)||seen.has(file)||!fs.existsSync(file)||!fs.statSync(file).isFile())return;
  const name=path.relative(base,file).split(path.sep).join('/'),ext=path.extname(file).toLowerCase();
  let bytes=fs.readFileSync(file);
  if(['.html','.js','.css','.webmanifest','.svg'].includes(ext)){
   let s=bytes.toString('utf8');
   if(ext==='.html')s=s.replace(/(<meta\s+name="tla-build-id"\s+content=")[^"]*(")/i,'$1@deployment$2').replace(/<meta\s+name="tla-module-build-id"\s+content="[^"]*"\s*>/gi,'').replace(/(\.[a-f0-9]{14}\.(?:js|css))\?v=[0-9A-Za-z.-]+/g,'$1');
   bytes=Buffer.from(s);
   seen.set(file,{name,hash:crypto.createHash('sha256').update(bytes).digest('hex')});
   // Follow local assets and manifest icons; links to other HTML modules do not couple their releases.
   for(const m of s.matchAll(/(?:^|[^A-Za-z0-9_/])((?:\.\.\/|\.\/)[A-Za-z0-9._/-]+\.(?:js|css|png|jpe?g|webp|svg|ico|webmanifest))(?=[?#"'\s),;]|$)/gi))visit(path.resolve(path.dirname(file),m[1]));
  }else seen.set(file,{name,hash:crypto.createHash('sha256').update(bytes).digest('hex')});
 }
 visit(path.join(dir,page));if(!seen.size)throw Error('Missing module page '+page);
 const data=[...seen.values()].sort((a,b)=>a.name.localeCompare(b.name));
 return kind+'-'+crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0,24);
}
module.exports={moduleFingerprint};
