// Civil dates stay ISO in native inputs and API payloads; the editable label is locale-independent.
import {dateLabel} from './expense-domain.mjs';
const controls=new WeakMap();
let sequence=0;
export function parseFinanceDate(value,referenceYear=new Date().getFullYear()){
 const raw=String(value??'').trim();if(!raw)return '';
 const match=/^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/.exec(raw)||/^(\d{2})(\d{2})(\d{2}|\d{4})$/.exec(raw);
 if(!match)return null;
 const [,day,month,yearText]=match;let year=Number(yearText);
 if(yearText.length===2){year+=Math.floor(referenceYear/100)*100;if(year-referenceYear>50)year-=100;else if(referenceYear-year>50)year+=100}
 if(year<1000||year>9999)return null;
 const iso=String(year)+'-'+month+'-'+day,parsed=new Date(iso+'T00:00:00Z');
 return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===iso?iso:null;
}
export function setFinanceDate(native,value){native.value=value??'';controls.get(native)?.sync(true)}
export function enhanceFinanceDate(native){
 if(native.type!=='date'||controls.has(native))return native;
 const label=native.parentElement;if(!label||label.tagName!=='LABEL')throw Error('Finance date requires a label');
 const caption=label.textContent.trim(),doc=native.ownerDocument,wrap=doc.createElement('div'),visible=doc.createElement('input'),picker=doc.createElement('button');
 wrap.className='finance-date-field';visible.type='text';visible.className='finance-date-text';visible.id='finance-date-text-'+(++sequence);visible.placeholder='DD/MM/AA';visible.inputMode='numeric';visible.maxLength=10;visible.autocomplete='off';visible.spellcheck=false;visible.setAttribute('aria-label',caption);
 picker.type='button';picker.className='finance-date-picker-button';picker.setAttribute('aria-label','Abrir calendário: '+caption);
 const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');for(const [k,v] of Object.entries({viewBox:'0 0 24 24',width:'20',height:'20',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'}))svg.setAttribute(k,v);
 const path=doc.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d','M7 3v4m10-4v4M3 9h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z');svg.append(path);picker.append(svg);
 label.replaceWith(wrap);label.htmlFor=visible.id;native.remove();label.append(visible);wrap.append(label,picker,native);
 native.classList.add('finance-date-native');native.setAttribute('aria-label','Calendário nativo: '+caption);native.tabIndex=-1;
 let writing=false,lastCommitted=native.value;
 const clearError=()=>{native.setCustomValidity('');visible.setCustomValidity('');visible.removeAttribute('aria-invalid')};
 const invalid=message=>{native.setCustomValidity(message);visible.setCustomValidity(message);visible.setAttribute('aria-invalid','true')};
 const attributes=()=>{visible.required=native.required;visible.readOnly=native.readOnly;visible.disabled=native.disabled;picker.disabled=native.disabled||native.readOnly};
 const sync=(committed=false)=>{clearError();visible.value=native.value?dateLabel(native.value):'';if(committed)lastCommitted=native.value;attributes()};
 const observer=new MutationObserver(attributes);observer.observe(native,{attributes:true,attributeFilter:['required','readonly','disabled','min','max']});
 const update=()=>{
  if(native.readOnly||native.disabled)return false;
  const reference=Number((native.value||lastCommitted).slice(0,4))||new Date().getFullYear(),iso=parseFinanceDate(visible.value,reference);
  if(iso===null){invalid('Informe uma data válida no formato DD/MM/AA.');return false}
  if(iso&&((native.min&&iso<native.min)||(native.max&&iso>native.max))){invalid('A data está fora do período permitido.');return false}
  clearError();
  if(native.value!==iso){native.value=iso;writing=true;try{native.dispatchEvent(new Event('input',{bubbles:true}))}finally{writing=false}}
  return true;
 };
 const commit=()=>{if(!update())return;visible.value=native.value?dateLabel(native.value):'';if(lastCommitted!==native.value){lastCommitted=native.value;native.dispatchEvent(new Event('change',{bubbles:true}))}};
 visible.addEventListener('input',update);visible.addEventListener('change',commit);visible.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();commit();if(!visible.checkValidity())visible.reportValidity()}});
 native.addEventListener('input',()=>{if(!writing)sync()});native.addEventListener('change',()=>sync(true));
 const reveal=()=>{for(let p=wrap.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;visible.focus()};
 native.addEventListener('invalid',reveal);visible.addEventListener('invalid',reveal);
 // The actual date input remains available for browser/native pickers, including mobile Safari.
 const show=()=>{if(native.disabled||native.readOnly)return;try{if(typeof native.showPicker==='function'){native.showPicker();return}}catch{/* native activation fallback */}native.focus();};
 picker.addEventListener('click',show);native.addEventListener('click',()=>{try{native.showPicker?.()}catch{/* default native picker remains available */}});
 controls.set(native,{sync});sync(true);return native;
}
