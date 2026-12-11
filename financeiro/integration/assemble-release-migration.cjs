// Compose the twelve reviewed drafts without intermediate commits. Output only to a local file.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {order}=require('./release-manifest.cjs');
function assemble(){
 const chunks=order.map(file=>{const s=fs.readFileSync(path.join(__dirname,file),'utf8');const starts=[...s.matchAll(/^begin;\s*$/gmi)],ends=[...s.matchAll(/^commit;\s*$/gmi)];if(starts.length!==1||ends.length!==1||ends[0].index<starts[0].index||s.slice(ends[0].index+ends[0][0].length).trim())throw Error('Unexpected transaction boundary: '+file);return '-- Source: '+file+' SHA256 '+crypto.createHash('sha256').update(s).digest('hex')+'\n'+s.slice(starts[0].index+starts[0][0].length,ends[0].index).trim()});
 return "begin;\nset local lock_timeout='5s';\nset local statement_timeout='90s';\n"+chunks.join('\n\n')+'\ncommit;\n'
}
module.exports={assemble};
if(require.main===module){if(!process.argv[2])throw Error('Output path required');fs.writeFileSync(process.argv[2],assemble(),{flag:'wx',mode:0o600});console.log('Finance migration composed from reviewed drafts.')}
