// Minimal OOXML workbook: stored ZIP entries, typed numeric/date cells and inline strings.
const utf8=new TextEncoder();
const xml=s=>String(s??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
const decl='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg='http://schemas.openxmlformats.org/package/2006/relationships';
export const numberCell=value=>({kind:'number',value:String(value)});
export const dateCell=value=>value?{kind:'date',value}:null;
function col(n){let out='';for(n++;n;n=Math.floor((n-1)/26))out=String.fromCharCode(65+(n-1)%26)+out;return out}
function cell(v,r,c){const ref=col(c)+r;if(v==null)return '';if(v.kind==='number'){if(!/^-?[0-9]+(?:\.[0-9]+)?$/.test(v.value))throw Error('Número inválido no Excel.');const digits=v.value.replace(/[-.]/g,'').replace(/^0+/,'').replace(/0+$/,'');if(digits.length>15)throw Error('Valor excede a precisão numérica do Excel (15 dígitos).');return '<c r="'+ref+'" t="n" s="1"><v>'+v.value+'</v></c>'}if(v.kind==='date'){const ms=Date.parse(v.value+'T00:00:00Z');if(!Number.isFinite(ms))throw Error('Data inválida.');return '<c r="'+ref+'" t="n" s="2"><v>'+Math.round(ms/86400000+25569)+'</v></c>'}return '<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>'}
function sheet(rows){return decl+'<worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>'+rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((v,j)=>cell(v,i+1,j)).join('')+'</row>').join('')+'</sheetData></worksheet>'}
const styles=decl+'<styleSheet xmlns="'+ns+'"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
const crcTable=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0});
function crc(a){let c=0xffffffff;for(const b of a)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0}
function header(size,fields){const b=new Uint8Array(size),v=new DataView(b.buffer);for(const [p,n,width] of fields)width===2?v.setUint16(p,n,true):v.setUint32(p,n,true);return b}
function zip(files){let offset=0,centralSize=0;const local=[],central=[];for(const [name,text] of files){const n=utf8.encode(name),data=utf8.encode(text),c=crc(data),len=data.length;
 const l=header(30,[[0,0x04034b50,4],[4,20,2],[6,0x800,2],[12,33,2],[14,c,4],[18,len,4],[22,len,4],[26,n.length,2]]);
 const h=header(46,[[0,0x02014b50,4],[4,20,2],[6,20,2],[8,0x800,2],[14,33,2],[16,c,4],[20,len,4],[24,len,4],[28,n.length,2],[42,offset,4]]);
 local.push(l,n,data);central.push(h,n);offset+=l.length+n.length+len;centralSize+=h.length+n.length}
 const end=header(22,[[0,0x06054b50,4],[8,files.length,2],[10,files.length,2],[12,centralSize,4],[16,offset,4]]);
 const out=new Uint8Array(offset+centralSize+22);let p=0;for(const b of [...local,...central,end]){out.set(b,p);p+=b.length}return out}
export function workbook(sheets){
 const overrides=sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('');
 const types=decl+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+overrides+'</Types>';
 const root=decl+'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>';
 const wb=decl+'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets>'+sheets.map((s,i)=>'<sheet name="'+xml(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>';
 const wbRel=decl+'<Relationships xmlns="'+pkg+'">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'<Relationship Id="rId'+(sheets.length+1)+'" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>';
 return zip([['[Content_Types].xml',types],['_rels/.rels',root],['xl/workbook.xml',wb],['xl/_rels/workbook.xml.rels',wbRel],['xl/styles.xml',styles],...sheets.map((s,i)=>['xl/worksheets/sheet'+(i+1)+'.xml',sheet(s.rows)])]);
}
