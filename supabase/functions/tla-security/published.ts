const site = "https://toplinkagency.github.io";
const repo="toplinkagency/portal";
type Release={version:string,organizerSummary?:string,publication?:{date:string}|null};
type Publication={version:string,sha:string,date:string|null,history:{format:number,releases:Release[]}};
let cached:{until:number,value:Publication}|undefined;

async function json(url:string) {
  const result=await fetch(url,{headers:{"User-Agent":"TLA-version-history"},signal:AbortSignal.timeout(7000),redirect:"error"});
  if(!result.ok)throw new Error("Fonte indisponível");
  return result.json();
}
export async function published():Promise<Publication>{
  if(cached && cached.until>Date.now())return cached.value;
  const manifest=await json(site+"/portal/events/version.json");
  if(!/^[a-f0-9]{40}$/.test(manifest.gitSha)||typeof manifest.appVersion!=="string")throw new Error("Manifesto inválido");
  const history=await json("https://raw.githubusercontent.com/"+repo+"/"+manifest.gitSha+"/docs/changelog.json");
  if(history.format!==1||!Array.isArray(history.releases)||!history.releases.some((r:{version:string})=>r.version===manifest.appVersion))throw new Error("Histórico incompatível");
  const runId=String(manifest.buildId).split("-")[1];
  let date:string|null=null;
  if(/^\d+$/.test(runId)){
    try{
      const jobs=await json("https://api.github.com/repos/"+repo+"/actions/runs/"+runId+"/jobs");
      const deploy=jobs.jobs.find((j:{name:string,head_sha:string,conclusion:string})=>j.name==="deploy" && j.head_sha===manifest.gitSha && j.conclusion==="success");
      if(deploy)date=deploy.completed_at;
    }catch{ /* Pages still identifies the published revision. Date remains unconfirmed. */ }
  }
  const value={version:manifest.appVersion,sha:manifest.gitSha,date,history};
  cached={until:Date.now()+60000,value};return value;
}
