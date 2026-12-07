import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {
  LIMITS,GITHUB_REPO,levelForPercent,metric,missing,
  summary,isFresh,parsePublishedSize,summarizeArtifacts,capacityAlerts
} from "../supabase/functions/tla-github-capacity/metrics.mjs";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");

test("V4.16 | verified official limits and repository config are centralized",()=>{
 assert.equal(GITHUB_REPO,"toplinkagency/portal");
 assert.equal(LIMITS.repoRecommended,1e9);
 assert.equal(LIMITS.pagesPublished,1e9);
 assert.equal(LIMITS.pagesMonthlyBandwidthSoft,100e9);
 assert.equal(LIMITS.actionsArtifactsFreeAccount,500e6);
 assert.equal(LIMITS.actionsCacheIncluded,10e9);
 assert.ok(read("supabase/functions/tla-github-capacity/metrics.mjs")
   .includes("2026-12-06"));
});
test("V4.16 | all capacity thresholds and unknowns",()=>{
 for(const [p,expected] of [
  [0,"normal"],[59.99,"normal"],[60,"attention"],[79.99,"attention"],
  [80,"elevated"],[94.99,"elevated"],[95,"critical"],[102,"critical"],
  [-1,"unavailable"],[NaN,"unavailable"]]){
  assert.equal(levelForPercent(p),expected,String(p));
 }
 assert.equal(metric(null,100,"technical").percent,null);
 assert.equal(missing("unavailable").used,null);
 const m=metric(0,100,"configured");
 assert.equal(m.status,"available");
 assert.equal(m.percent,0);
 assert.equal(m.level,"normal");
});
test("V4.16 | partial and max severity exclude unavailable metrics",()=>{
 const metrics={repository:metric(90,100,"recommendation"),
  pagesSite:missing("not available",100),
  cache:metric(99,100,"configured"),
  pagesTraffic:missing("unavailable")};
 assert.deepEqual(summary(metrics,"t").level,"critical");
 assert.equal(summary(metrics,"t").monitoring,"partial");
 assert.equal(summary({repository:missing("a"),pagesSite:missing("b"),cache:missing("c")},"t").level,"unavailable");
 assert.equal(summary({repository:metric(10,100,"recommendation"),
  pagesSite:metric(10,100,"technical"),cache:metric(10,100,"configured")},"t").monitoring,"complete");
});
test("V4.16 | published byte report requires real 12-digit byte field",()=>{
 assert.equal(parsePublishedSize({publishedBytes:"000021564873"}),21564873);
 for(const v of [undefined,null,0,"123","1000000000000","-00000000001","not a number"]){
  assert.equal(parsePublishedSize({publishedBytes:v}),null,String(v));
 }
});
test("V4.16 | artifacts are source-owned counts, no misleading Free percentage",()=>{
 const result=summarizeArtifacts([
  {size_in_bytes:100,expired:false},{size_in_bytes:600,expired:true},
  {size_in_bytes:150,expired:false}],true);
 assert.equal(result.used,250);
 assert.equal(result.count,2);
 assert.equal(result.limit,null);
 assert.equal(result.percent,null);
 assert.equal(summarizeArtifacts([],false).status,"unavailable");
});
test("V4.16 | stale timestamps and alert transitions",()=>{
 const now=Date.parse("2026-12-06T12:00:00Z");
 assert.ok(isFresh("2026-12-06T11:01:00Z",now,60));
 assert.ok(!isFresh("2026-12-06T10:59:00Z",now,60));
 assert.equal(isFresh(null,now),false);
 const a=capacityAlerts({repository:metric(90,100,"recommendation"),
  pagesSite:metric(5,100,"technical"),cache:missing("not authorized")},false);
 assert.deepEqual(a,{repository:"elevated",pagesSite:"normal",cache:"unavailable",github_unavailable:"normal"});
 assert.equal(capacityAlerts({},true).github_unavailable,"attention");
});
test("V4.16 | server-only JWT and Super Admin auth; cron secret never frontend",()=>{
 const edge=read("supabase/functions/tla-github-capacity/index.ts");
 const sql=read("supabase/migrations/20261207000500_tla_v416_github_capacity.sql");
 const grants=read("supabase/migrations/20261207001000_tla_v416_service_role_grants.sql");
 assert.match(edge,/auth\.getUser\(token\)/);
 assert.match(edge,/actor\.role!=="super_admin"/);
 assert.match(edge,/actor\.account_status!=="active"/);
 assert.match(edge,/safeEqual\(key,data\?\.cron_key\)/);
 assert.match(edge,/new URL\(url\)\.origin===GITHUB_API/);
 assert.match(edge,/cron&&action!=="refresh"/);
 assert.match(edge,/lastError/);
 assert.match(sql,/ALTER TABLE public\.tla_github_capacity_state ENABLE ROW LEVEL SECURITY/);
 assert.match(sql,/ALTER TABLE public\.tla_github_capacity_control ENABLE ROW LEVEL SECURITY/);
 assert.match(sql,/cron\.schedule\('tla-github-capacity-hourly','0 \* \* \* \*'/);
 assert.match(sql,/interval '60 minutes'/);
 assert.match(grants,/TO service_role/);
 assert.doesNotMatch(grants,/TO anon\s*[;,]/i);
 const js=read("events/tla-v416-github.js");
 assert.doesNotMatch(js,/api\.github\.com|service_role|GITHUB_TOKEN|TLA_GITHUB_MONITOR_TOKEN/i);
 assert.ok(js.includes('functions.invoke("tla-github-capacity"'));
});
test("V4.16 | one Super Admin panel and ordered infrastructure sections",()=>{
 const html=read("events/admin.html");
 const design=read("events/tla-v415-admin-design.js");
 const js=read("events/tla-v416-github.js");
 assert.match(html,/id="v416-github-panel"[^>]+hidden/);
 assert.match(html,/\$\("v416-github-panel"\)\.hidden = !isSuperAdmin/);
 assert.ok(design.indexOf('id:"v410-capacity-panel"')<design.indexOf('id:"v416-github-panel"'));
 assert.ok(design.indexOf('id:"v416-github-panel"')<design.indexOf('id:"v411-recovery-panel"'));
 assert.match(design,/"github":\[/);
 assert.match(js,/lastSnapshot/);
 assert.match(js,/setInterval/);
 const n=read("events/tla-v496-notifications.js");
 assert.match(n,/tla:github-capacity-updated/);
 assert.match(n,/github_capacity/);
 assert.match(n,/mark_read/);
});
test("V4.16 | build counts actual published site files",()=>{
 const source=read("tools/build-events.cjs");
 assert.match(source,/publishedBytes\(target\)/);
 assert.match(source,/const bytes=publishedBytes\(target\)/);
 assert.match(source,/if\(publishedBytes\(target\)!==bytes\)/);
 assert.doesNotMatch(source,/SERVICE_ROLE_KEY|GITHUB_TOKEN/);
});
