"""Local, private, read-only legacy preview. Explicit column/state mapping; no database access."""
from __future__ import annotations
import argparse, hashlib, json, os, re
from collections import Counter
from datetime import date, datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP, localcontext
from pathlib import Path
from openpyxl import load_workbook
from openpyxl.utils.cell import column_index_from_string
from legacy_inspect import inspect_workbook

FIELDS={'beneficiary','poppo','category','method','currency','amount','activity_date','state','paid_date','rate','purpose'}
REQUIRED={'beneficiary','category','method','currency','amount','activity_date','state'}
STATES={'pending','paid','no_payment'}
CURRENCIES={'USD','BRL','EUR','COINS'}
def amount(v, separator):
    if v is None or v=='':
        return None
    if isinstance(v,bool):
        raise ValueError('invalid amount')
    raw=str(v).strip()
    if separator==',':
        raw=raw.replace(',','.')
    if not re.fullmatch(r'[0-9]{1,22}(?:\.[0-9]{1,6})?',raw):
        raise ValueError('invalid amount')
    return Decimal(raw)
def day(v,fmt):
    if v is None or v=='':
        return None
    if isinstance(v,datetime):
        return v.date().isoformat()
    if isinstance(v,date):
        return v.isoformat()
    return datetime.strptime(str(v).strip(),fmt).date().isoformat()
def clean(v):
    return str(v).strip() if v is not None else ''
def inspect_rows(path:Path,mapping:dict)->dict:
    sheet=mapping.get('sheet','DEZ')
    inspect_workbook(path,sheet)
    cols=mapping.get('columns',{})
    if not isinstance(cols,dict) or not REQUIRED<=set(cols) or not set(cols)<=FIELDS:
        raise ValueError('invalid mapping columns')
    indexes={k:column_index_from_string(v.upper()) for k,v in cols.items()}
    if any(v>100 for v in indexes.values()) or len(set(indexes.values()))!=len(indexes):
        raise ValueError('invalid or duplicate column mapping')
    first=mapping.get('first_row',2)
    if type(first) is not int or first<1 or first>20000:
        raise ValueError('invalid first row')
    state_map=mapping.get('states',{})
    if not state_map or not set(state_map.values())<=STATES:
        raise ValueError('explicit state mapping required')
    fmt=mapping.get('date_format','%Y-%m-%d')
    if fmt not in {'%Y-%m-%d','%d/%m/%Y'}:
        raise ValueError('invalid date format')
    sep=mapping.get('decimal_separator','.')
    if sep not in {'.',','}:
        raise ValueError('invalid decimal separator')
    digest=hashlib.sha256(path.read_bytes()).hexdigest()
    rows=[];errors=[];seen={};duplicates=[];totals=Counter();unknown=0
    book=load_workbook(path,read_only=True,data_only=False,keep_links=False)
    try:
        ws=book[sheet]
        for no,cells in enumerate(ws.iter_rows(min_row=first,max_row=ws.max_row or 20000,max_col=max(indexes.values())),first):
            selected={k:cells[i-1] for k,i in indexes.items()}
            if all(c.value is None for c in selected.values()):continue
            try:
                if any(c.data_type=='f' for c in selected.values()):raise ValueError('formula_requires_review')
                val={k:c.value for k,c in selected.items()}
                name=clean(val['beneficiary']);cat=clean(val['category']);method=clean(val['method']);cur=clean(val['currency']).upper()
                if not name or not cat or not method or cur not in CURRENCIES:raise ValueError('missing_identity_or_currency')
                poppo=val.get('poppo')
                if poppo is not None and (not isinstance(poppo,str) or not re.fullmatch(r'[0-9]{1,30}',poppo.strip())):raise ValueError('poppo_id_requires_text')
                status=state_map.get(clean(val['state']))
                if status is None:raise ValueError('unmapped_state')
                activity=day(val['activity_date'],fmt);paid=day(val.get('paid_date'),fmt)
                if activity is None:raise ValueError('activity_date_required')
                if status!='paid' and paid is not None:raise ValueError('inconsistent_paid_date')
                if paid is not None and paid<activity:raise ValueError('paid_before_activity')
                a=amount(val['amount'],sep)
                r=amount(val.get('rate') if val.get('rate') not in (None,'') else mapping.get('rates',{}).get(cur),sep)
                if cur=='USD':r=Decimal(1) if r is None else r
                if r is None or r<=0 or (cur=='USD' and r!=1):raise ValueError('missing_or_invalid_rate')
                if a is None and status=='paid':raise ValueError('paid_without_amount')
                if a is not None and (a.as_tuple().exponent<-2 or (cur=='COINS' and a!=a.to_integral_value())):raise ValueError('invalid_amount_precision')
                if status=='paid' and a<=0:raise ValueError('nonpositive_paid')
                with localcontext() as ctx:
                    ctx.prec=70
                    usd=None if a is None else (a/r).quantize(Decimal('0.000000000000000001'),rounding=ROUND_HALF_UP)
                row={'source_row':no,'source_key':hashlib.sha256(f'{digest}:{sheet}:{no}'.encode()).hexdigest(),'beneficiary':name,'poppo':clean(poppo),'category':cat,'method':method,'currency':cur,'amount':None if a is None else str(a),'rate':str(r),'usd':None if usd is None else str(usd),'activity_date':activity,'state':status,'paid_date':paid,'paid_date_unknown':status=='paid' and paid is None,'purpose':clean(val.get('purpose'))}
                match=tuple(str(row[k]).casefold() for k in ('beneficiary','poppo','category','method','currency','amount','activity_date','purpose'))
                if match in seen:duplicates.append([seen[match],no])
                else:seen[match]=no
                rows.append(row)
                if row['paid_date_unknown']:unknown+=1
                if usd is not None:
                    with localcontext() as ctx:
                        ctx.prec=70
                        totals['planned_usd']+=usd
                        if status=='paid':totals['paid_usd']+=usd
                        if row['paid_date_unknown']:totals['paid_unknown_date_usd']+=usd
                        if status=='pending':totals['pending_usd']+=usd
            except (ValueError,TypeError,InvalidOperation,OverflowError) as e:
                # Never echo cell contents, even if a parser exception contains them.
                errors.append({'row':no,'code':'row_requires_review'})
    finally:book.close()
    with localcontext() as ctx:
        ctx.prec=70
        sums={k:str(totals[k].quantize(Decimal('.01'),rounding=ROUND_HALF_UP)) for k in ('planned_usd','paid_usd','paid_unknown_date_usd','pending_usd')}
    return {'status':'review_required','source_sha256':digest,'sheet':sheet,'rows':rows,'errors':errors,'possible_duplicates':duplicates,'unknown_paid_dates':unknown,'totals':sums,'imported_rows':0}
def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('workbook',type=Path);p.add_argument('mapping',type=Path);p.add_argument('output',type=Path)
    args=p.parse_args()
    # User explicitly chooses local output; never overwrite or print private rows.
    result=inspect_rows(args.workbook,json.loads(args.mapping.read_text(encoding='utf8')))
    fd=os.open(args.output,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    with os.fdopen(fd,'w',encoding='utf8') as f:json.dump(result,f,ensure_ascii=False,indent=2)
    print(f"Preview: {len(result['rows'])} rows; {len(result['errors'])} require review. Imported: 0.")
if __name__=='__main__':main()
