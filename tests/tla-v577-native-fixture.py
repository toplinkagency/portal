"""Native browser UI fixture: actual workspace modules, synthetic owner-local RPC data.
No credentials, live database, third-party network, or production notes.
"""
from pathlib import Path
import sys
import re

target = Path(sys.argv[1]).resolve()
if not (target / "tla-notes-workspace.js").is_file():
    raise SystemExit("Native Notes candidate source missing")
admin_html = (target / "admin.html").read_text(encoding="utf-8")
admin_styles = "\n".join(match.group(1) if match.group(1) is not None else (target / match.group(2)).read_text(encoding="utf-8") for match in re.finditer(r'<style[^>]*>([\s\S]*?)</style>|<link\b[^>]*href="\./([^"?]+\.css)(?:\?[^"]*)?"[^>]*>', admin_html, re.I))
assert "margin: 20px 0" in admin_styles, "Production ADMIN styles required"
(target / "notes-native-qa.html").write_text(r'''<!doctype html>
<html lang="pt-PT"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Native Notes QA</title><style>''' + admin_styles + r'''</style>
</head><body class="admin-page"><main><h1>Validação de notas</h1><button id="notes-open" type="button" disabled>Abrir notas QA</button><p id="notes-fixture-status" role="status">A carregar módulos das notas</p></main>
<script type="module">
import {createNotesWorkspace} from "./tla-notes-workspace.js";
const id="a1234567-0000-4000-8000-000000000057";
const clone=value=>JSON.parse(JSON.stringify(value));
let note={id,title:"Nota privada QA",content:{type:"doc",content:[{type:"paragraph",content:[{type:"text",text:"Conteúdo de teste nativo"}]}]},revision:1,notebook_id:null,created_at:"2026-12-11T12:00:00Z",updated_at:"2026-12-11T12:00:00Z",pinned:false,favorite:false,archived_at:null,deleted_at:null};
const client={rpc:async(name,args={})=>{
 let data;
 switch(name){
 case "tla_notes_preferences":data={view_mode:"list",sort_mode:"updated",timezone:null};break;
 case "tla_notes_organization":data={notebooks:[],tags:[]};break;
 case "tla_notes_search":data=(args.p_view==="archive"?note.archived_at&&!note.deleted_at:args.p_view==="trash"?note.deleted_at:!note.archived_at&&!note.deleted_at)?[{...note,preview:"Conteúdo de teste nativo",tags:[]}]:[];break;
 case "tla_notes_state":if(args.p_expected!==note.revision){data={status:"conflict",revision:note.revision};break;}note={...note,revision:note.revision+1,archived_at:args.p_action==="archive"?new Date().toISOString():args.p_action==="unarchive"?null:note.archived_at,deleted_at:args.p_action==="trash"?new Date().toISOString():args.p_action==="restore"?null:note.deleted_at};data={status:"saved",document:note};break;
 case "tla_notes_read":if(args.p_id!==id)throw Error("Unknown fixture note");data=note;break;
 case "tla_notes_save":if(args.p_expected!==note.revision){data={status:"conflict",revision:note.revision};break;}note={...note,title:args.p_title,content:args.p_content,revision:note.revision+1};data={status:"saved",revision:note.revision,updated_at:note.updated_at};break;
 case "tla_notes_reminders":data={items:[],unread:0};break;
 case "tla_notes_my_capacity":data={used_bytes:0,max_bytes:104857600,file_max_bytes:15728640};break;
 case "tla_notes_attachments":data={items:[],used_bytes:0,max_bytes:104857600,file_max_bytes:15728640};break;
 default:throw Error("Unexpected native fixture RPC: "+name);
 }
 return {data:clone(data),error:null};
}};
let workspace=null;
const launch=document.getElementById("notes-open"),fixtureStatus=document.getElementById("notes-fixture-status");
function reportFailure(error){fixtureStatus.textContent="Falha QA: "+String(error?.message||error);console.error(error);}
window.addEventListener("error",event=>reportFailure(event.error||event.message));
window.addEventListener("unhandledrejection",event=>reportFailure(event.reason));
launch.addEventListener("click",async()=>{
 if(workspace)return;launch.disabled=true;
 try{
  fixtureStatus.textContent="A abrir workspace";
  workspace=createNotesWorkspace(client,()=>{workspace=null;launch.disabled=false;fixtureStatus.textContent="Módulos prontos";});
  await workspace.open();
  const dialog=document.getElementById("tla-notes-workspace");
  if(!dialog?.open||!dialog.querySelector(".notes-item"))throw Error("Workspace opened without the synthetic note");
  fixtureStatus.textContent="Workspace pronto";
 }catch(error){reportFailure(error);workspace?.destroy();workspace=null;launch.disabled=false;reportFailure(error);}
});
window.__notesNativeReady=true;
fixtureStatus.textContent="Módulos prontos";
launch.disabled=false;
</script></body></html>''', encoding="utf-8")

# Only the disposable iOS candidate catalog gets this navigation route. It is below
# the initial viewport, so existing before/after catalog captures remain comparable.
if "--ios-catalog-link" in sys.argv[2:]:
    page = target / "index.html"
    html = page.read_text(encoding="utf-8")
    assert html.count("</body>") == 1, "Expected catalog body"
    link = '<div style="margin-top:100vh;padding:24px;text-align:center"><a href="./notes-native-qa.html" style="display:inline-block;padding:16px;background:#fff;color:#111">Abrir workspace de notas QA</a></div>'
    page.write_text(html.replace("</body>", link + "</body>", 1), encoding="utf-8")
