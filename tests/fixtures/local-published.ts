// Only the external Pages/GitHub data source is replaced in the disposable stack.
export async function published() {
  return {
    version:"5.6.1",sha:"a".repeat(40),date:"2026-12-09T00:00:00Z",
    history:{format:1,series:{"5":"Eventos"},releases:[
      {version:"5.6.1",title:"Technical fixture",prs:[58],commits:["a".repeat(40)],note:"internal fixture",
       organizerSummary:"Pode consultar as novidades dos eventos.",publication:null},
      {version:"5.6.0",title:"Internal-only update",prs:[57]}
    ]}
  };
}
