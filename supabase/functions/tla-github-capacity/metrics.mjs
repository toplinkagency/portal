/* TLA V4.16 | Pure GitHub capacity rules, shared by Edge Function and Node 24 tests.
 * Sources: docs.github.com Pages limits and GitHub Actions billing (2026-12-06).
 * Reference values are deliberately not claims about actual account billing. */
export const GITHUB_REPO="toplinkagency/portal";
export const GITHUB_OWNER="toplinkagency";
export const GITHUB_API="https://api.github.com";
export const PAGES_ORIGIN="https://toplinkagency.github.io";
export const SOURCE_URL="https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits";
export const BILLING_URL="https://docs.github.com/en/billing/concepts/product-billing/github-actions";
export const REFERENCE_VERIFIED_AT="2026-12-06";
export const LIMITS=Object.freeze({
  repoRecommended:1_000_000_000, // recommendation, not hard repo limit
  pagesPublished:1_000_000_000, // GitHub Pages actual published-site limit
  pagesMonthlyBandwidthSoft:100_000_000_000, // official soft limit; usage not surfaced
  actionsArtifactsFreeAccount:500_000_000, // GitHub Free account allowance, NOT per-repo
  actionsCacheIncluded:10_000_000_000, // included repo cache, may be reconfigured
});
export const LEVEL_RANK=Object.freeze({normal:0,attention:1,elevated:2,critical:3});
export function levelForPercent(percent){
 if(!Number.isFinite(percent)||percent<0)return "unavailable";
 return percent>=95?"critical":percent>=80?"elevated":percent>=60?"attention":"normal";
}
export function metric(used,limit,referenceType,note="",meta={}){
 if(typeof used!=="number"||!Number.isFinite(used)||used<0)
  return {status:"unavailable",used:null,limit:limit??null,percent:null,level:"unavailable",referenceType,note,...meta};
 const valid=typeof limit==="number"&&Number.isFinite(limit)&&limit>0;
 const percent=valid?used/limit*100:null;
 return {status:"available",used,limit:valid?limit:null,
  percent,level:valid?levelForPercent(percent):"unavailable",
  referenceType,note,...meta};
}
export function missing(reason,limit=null,referenceType="none"){
 return {status:"unavailable",used:null,limit,percent:null,level:"unavailable",referenceType,note:reason};
}
export function summary(metrics,checkedAt){
 const applicable=["repository","pagesSite","cache"];
 let highest="normal",total=0,unavailable=0;
 for(const key of applicable){
  const m=metrics[key];
  if(!m||m.status!=="available"||m.percent===null){unavailable++;continue;}
  total++;
  if(LEVEL_RANK[m.level]>LEVEL_RANK[highest])highest=m.level;
 }
 const all=Object.values(metrics);
 const anyAvailable=all.some(m=>m?.status==="available");
 const anyUnknown=all.some(m=>!m||m.status!=="available");
 return {
  level:total?highest:"unavailable",
  monitoring:!anyAvailable?"unavailable":unavailable||anyUnknown?"partial":"complete",
  unavailableCount:unavailable,checkedAt
 };
}
export function isFresh(iso,now=Date.now(),ttlMinutes=60){
 const when=Date.parse(iso??"");
 return Number.isFinite(when)&&now>=when&&now-when<=ttlMinutes*60_000;
}
export function parsePublishedSize(report){
 const raw=report?.publishedBytes;
 if(typeof raw!=="string"||!/^\d{12}$/.test(raw))return null;
 const n=Number(raw);
 return Number.isSafeInteger(n)&&n>=0&&n<=1e12?n:null;
}
export function summarizeArtifacts(artifacts,complete=true){
 if(!complete)return missing("Listagem incompleta; não é possível determinar o total.");
 let used=0,count=0;
 for(const a of artifacts){
  if(a?.expired||!Number.isSafeInteger(a?.size_in_bytes)||a.size_in_bytes<0)continue;
  used+=a.size_in_bytes;count++;
 }
 return {...metric(used,null,"account-aggregate","Consumo deste repositório, não faturação agregada da conta."),
   count,retentionDays:null};
}
export function capacityAlerts(metrics,failed=false){
 const result={};
 for(const [key,label] of [["repository","GitHub — Armazenamento próximo do limite"],
 ["pagesSite","GitHub Pages — Capacidade elevada"],
 ["cache","GitHub Actions — Cache próxima da capacidade configurada"]]){
  const m=metrics?.[key];
  result[key]=m?.status==="available"&&m.percent!==null?m.level:"unavailable";
 }
 result.github_unavailable=failed?"attention":"normal";
 return result;
}
