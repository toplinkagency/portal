// Content identification, not an antivirus scanner. Never execute/decompress user files.
const utf8=new TextDecoder("utf-8",{fatal:true});
const ascii=(b,o,n)=>String.fromCharCode(...b.subarray(o,o+n));
const starts=(b,a)=>a.every((x,i)=>b[i]===x);
function office(b,mime){
 // Read central directory only; reject ZIP64, encryption, multi-disk, path traversal and macros.
 if(b.length<22||!starts(b,[80,75,3,4]))return false;
 const view=new DataView(b.buffer,b.byteOffset,b.byteLength);
 let e=-1;for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(view.getUint32(i,true)===0x06054b50&&i+22+view.getUint16(i+20,true)===b.length){e=i;break;}
 if(e<0||view.getUint16(e+4,true)||view.getUint16(e+6,true))return false;
 const count=view.getUint16(e+10,true),size=view.getUint32(e+12,true),offset=view.getUint32(e+16,true);
 if(!count||count>4000||view.getUint16(e+8,true)!==count||offset+size!==e)return false;
 let at=offset,total=0;const names=new Set();
 for(let i=0;i<count;i++){
  if(at+46>e||view.getUint32(at,true)!==0x02014b50)return false;
  const flags=view.getUint16(at+8,true),method=view.getUint16(at+10,true),compressed=view.getUint32(at+20,true),uncompressed=view.getUint32(at+24,true),len=view.getUint16(at+28,true),extra=view.getUint16(at+30,true),comment=view.getUint16(at+32,true),local=view.getUint32(at+42,true);
  if(flags&1||![0,8].includes(method)||compressed===0xffffffff||uncompressed===0xffffffff||at+46+len+extra+comment>e||!len||local+30>offset||view.getUint32(local,true)!==0x04034b50)return false;
  const n=utf8.decode(b.subarray(at+46,at+46+len));
  const localLen=view.getUint16(local+26,true),localExtra=view.getUint16(local+28,true);
  if(local+30+localLen+localExtra+compressed>offset||utf8.decode(b.subarray(local+30,local+30+localLen))!==n||n.startsWith("/")||n.includes("\\")||n.split("/").includes("..")||/[\x00-\x1f]/.test(n)||names.has(n)||/vbaProject|activeX|embeddings\//i.test(n))return false;
  names.add(n);total+=uncompressed;if(total>150*1024*1024)return false;
  at+=46+len+extra+comment;
 }
 if(at!==e||!names.has("[Content_Types].xml")||!names.has("_rels/.rels"))return false;
 const expected=mime.includes("wordprocessingml")?"word/document.xml":mime.includes("spreadsheetml")?"xl/workbook.xml":"ppt/presentation.xml";
 return names.has(expected);
}
export function identifyFile(b,mime){
 try{
  if(!(b instanceof Uint8Array)||!b.length)return false;
  if(mime==="image/png")return b.length>=33&&starts(b,[137,80,78,71,13,10,26,10])&&ascii(b,12,4)==="IHDR"&&ascii(b,b.length-8,4)==="IEND";
  if(mime==="image/jpeg")return b.length>=4&&starts(b,[255,216,255])&&b[b.length-2]===255&&b[b.length-1]===217;
  if(mime==="image/gif")return b.length>=14&&["GIF87a","GIF89a"].includes(ascii(b,0,6))&&b.at(-1)===59;
  if(mime==="image/webp")return b.length>=20&&ascii(b,0,4)==="RIFF"&&ascii(b,8,4)==="WEBP"&&new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(4,true)+8===b.length;
  if(mime==="application/pdf")return b.length>=10&&ascii(b,0,5)==="%PDF-"&&ascii(b,Math.max(0,b.length-1024),Math.min(1024,b.length)).includes("%%EOF");
  if(mime==="text/plain"||mime==="text/csv"){const s=utf8.decode(b);return !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s)&&!/^[\s\uFEFF]*(?:<!doctype\s+html|<html\b|<script\b|<svg\b|<\?xml)/i.test(s);}
  if(mime.startsWith("application/vnd.openxmlformats-officedocument."))return office(b,mime);
  return false;
 }catch{return false;}
}
