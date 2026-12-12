/* Only notes endpoints bypass the browser HTTP cache. Existing auth and other modules are unchanged. */
export function createPrivateNotesFetch(base,transport=globalThis.fetch.bind(globalThis)){
 const origin=new URL(base).origin;
 return (input,init)=>{
  let u;try{u=new URL(typeof input==="string"||input instanceof URL?input:input.url,origin);}catch{return transport(input,init);}
  const privateRoute=u.origin===origin&&(/^\/rest\/v1\/rpc\/tla_notes_[a-z0-9_]+$/.test(u.pathname)||u.pathname==="/functions/v1/tla-notes-attachments");
  return transport(input,privateRoute?{...init,cache:"no-store"}:init);
 };
}
