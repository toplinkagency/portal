"""Prepare isolated, read-only browser fixtures in temporary copies, never the source tree."""
import pathlib, sys
from datetime import datetime, timedelta, timezone
import json

event = {"slug":"tla-native-qa","name":"TLA · Teste de layout","description":"Catálogo isolado de validação","event_date":(datetime.now(timezone.utc)+timedelta(days=1)).date().isoformat(),"status":"open","registration_enabled":True,"open_free":5,"free_total":5,"rounds_count":1,"banner_path":None,"waitlist_enabled":False}
instrument = """<script>
(() => {
  const original=window.fetch.bind(window);
  window.fetch=(input,init)=>{
    const url=new URL(typeof input==="string"||input instanceof URL?input:input.url,location.href);
    if(url.origin===location.origin)return original(input,init);
    if(url.pathname.endsWith("/rest/v1/rpc/tla_operational_public_status"))return Promise.resolve(new Response(JSON.stringify({mode:"online"}),{headers:{"Content-Type":"application/json"}}));
    if(url.pathname.endsWith("/t-la-public-catalog"))return Promise.resolve(new Response(JSON.stringify({events:FIXTURE}),{headers:{"Content-Type":"application/json"}}));
    if(url.pathname.endsWith("/tla_v493_list_poses"))return Promise.resolve(new Response("[]",{headers:{"Content-Type":"application/json"}}));
    return Promise.reject(new Error("Blocked external QA request"));
  };
})();
</script>""".replace("FIXTURE",json.dumps([event],ensure_ascii=True))
for root in sys.argv[1:]:
    page=pathlib.Path(root)/"index.html"
    html=page.read_text(encoding="utf-8")
    assert html.count("<head>")==1
    page.write_text(html.replace("<head>","<head>"+instrument,1),encoding="utf-8")
