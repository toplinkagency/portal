from pathlib import Path
from tempfile import TemporaryDirectory
from openpyxl import Workbook
from legacy_preview import inspect_rows
with TemporaryDirectory() as d:
 p=Path(d)/'fictional.xlsx';w=Workbook();s=w.active;s.title='DEZ'
 s.append(['Name','ID','Category','Method','Currency','Amount','Activity','State','Paid date'])
 s.append(['Demo','000123','Eventos','PIX','USD',50,'2026-12-09','Paid',None])
 s.append(['Demo','000123','Eventos','PIX','USD',50,'2026-12-09','Paid',None])
 s.append(['Other','000124','Eventos','Moedas Poppo','COINS',400000,'2026-12-10','Pending',None])
 s.append(['Invalid',123,'Eventos','PIX','USD',10,'2026-12-10','Paid',None])
 w.save(p)
 mapping={'columns':dict(zip(['beneficiary','poppo','category','method','currency','amount','activity_date','state','paid_date'],'ABCDEFGHI')),'states':{'Paid':'paid','Pending':'pending'},'rates':{'COINS':'9900'}}
 r=inspect_rows(p,mapping)
 assert len(r['rows'])==3 and len(r['errors'])==1 and r['imported_rows']==0
 assert r['unknown_paid_dates']==2 and r['rows'][0]['paid_date'] is None
 assert r['rows'][0]['poppo']=='000123' and r['possible_duplicates']==[[2,3]]
 assert r['totals']['paid_unknown_date_usd']=='100.00' and r['totals']['planned_usd']=='140.40'
 assert r['rows'][0]['source_key']==inspect_rows(p,mapping)['rows'][0]['source_key']
 print('Private legacy preview: explicit mapping, duplicates, unknown payment dates and exact totals verified.')
