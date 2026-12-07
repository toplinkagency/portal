"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=file=>fs.readFileSync(path.join(root,file),"utf8");

test("V4.9.5: mobile group grid is one column with full-width three category cards",()=>{
 const css=read("events/tla-v494-responsive.css");
 const legacy=read("events/tla-v49.css");
 assert.match(css,/@media\(max-width:900px\)/);
 assert.match(css,/grid-template-columns:minmax\(0,1fr\)/);
 assert.match(css,/grid-template-areas:"head" "times" "avail"/);
 assert.match(css,/#content \.v45-group > \.v494-category-panel/);
 assert.match(css,/grid-column:1\/-1/);
 assert.match(css,/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
 assert.match(css,/\.v45-group \.categories\{\s*width:100%/);
 assert.doesNotMatch(legacy,/grid-template-areas:"head" "time" "categories"/);
 assert.doesNotMatch(legacy,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}\s*#content \.v45-group \.v45-category/);
});
test("V4.9.5: public detail uses short local date and one legend before category grid",()=>{
 const page=read("events/index.html");
 assert.match(page,/Confira os horários e as vagas por categoria\./);
 assert.match(page,/availablePanel\.append\(legend,categories\)/);
 assert.match(page,/formatDateOnlyInZone\(round\.start_time,regionZone\)/);
 assert.match(page,/regionDate!==officialDate/);
 assert.match(page,/String\(year\)\.slice\(-2\)/);
});
test("V4.9.5: one shared native-value-based accessible long option picker",()=>{
 const js=read("events/tla-v495-select.js");
 const css=read("events/tla-v495-select.css");
 assert.doesNotThrow(()=>new vm.Script(js));
 assert.match(js,/dialog\.showModal\(\)/);
 assert.match(js,/setAttribute\("role","listbox"\)/);
 assert.match(js,/setAttribute\("role","option"\)/);
 assert.match(js,/aria-activedescendant/);
 assert.match(js,/aria-selected/);
 assert.match(js,/aria-disabled/);
 assert.match(js,/select\.dispatchEvent\(new Event\("change",\{bubbles:true\}\)\)/);
 assert.match(js,/select\.value=value/);
 assert.match(js,/GROUP_PATTERN/);
 assert.match(js,/source/);
 assert.match(js,/MutationObserver/);
 assert.match(js,/event\.preventDefault\(\)/);
 assert.match(js,/previous\.button\.setAttribute\("aria-expanded","false"\)/);
 assert.match(js,/option\.disabled/);
 assert.match(css,/min-height:44px/);
 assert.match(css,/max-height:min\(60dvh,540px\)/);
 assert.doesNotMatch(js,/navigator\.userAgent/);
});
test("V4.9.5: complex picker integrated in public and admin, others native",()=>{
 for(const page of ["events/index.html","events/admin.html"]){
   const html=read(page);
   assert.match(html,/tla-v495-select\.js/);
   assert.match(html,/tla-v495-select\.css/);
 }
 const js=read("events/tla-v495-select.js");
 assert.match(js,/const COMPLEX_IDS=new Set\(\["registration-round","v47-waitlist-group","ev-fee-select"\]\)/);
 assert.match(js,/if\(instances\.has\(select\)\|\|!groupOption\(select\)\)return/);
 assert.match(js,/if\(old&&!valid&&!select\.disabled\)/);
 assert.match(js,/A seleção anterior deixou de estar disponível/);
});
test("V4.9.5: central functional app version uses valid numeric SemVer",()=>{
 const v=JSON.parse(read("events/app-version.json"));
 assert.match(v.appVersion,/^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/);
});
