"""Real simultaneous PostgreSQL clients, isolated fixture. No production connection."""
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

BASE=['psql','-X','-qAt','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','5432','-U','postgres','-d','finance_test']
USER='00000000-0000-0000-0000-000000000001'
def run(sql, checked=True):
    p=subprocess.run(BASE,input=sql,text=True,capture_output=True,timeout=45)
    if checked and p.returncode:
        raise RuntimeError(p.stderr)
    return p

def auth(sid):
    return "set role authenticated;select set_config('request.jwt.claim.sub','"+USER+"',false);select set_config('request.jwt.claim.sid','"+sid+"',false);"
sid1='10000000-0000-0000-0000-000000000001'
sid2='10000000-0000-0000-0000-000000000008'
# Fixture stays in disposable DB for encrypted restore testing.
run(auth(sid1)+"""
select public.tla_finance_catalog('add','beneficiaries',null,null,jsonb_build_object('name','Concurrency Demo','poppo','0000099','categoryId',(select x->>'id' from jsonb_array_elements(public.tla_finance_catalog('read')->'categories') x where x->>'name'='Eventos'),'methodId',(select x->>'id' from jsonb_array_elements(public.tla_finance_catalog('read')->'methods') x where x->>'name'='PIX')));
select public.tla_finance_expense('create','30000000-0000-0000-0000-000000000001',null,null,jsonb_build_object('beneficiaryId',(select x->>'id' from jsonb_array_elements(public.tla_finance_catalog('read')->'beneficiaries') x where x->>'name'='Concurrency Demo'),'categoryId',(select x->>'id' from jsonb_array_elements(public.tla_finance_catalog('read')->'categories') x where x->>'name'='Eventos'),'methodId',(select x->>'id' from jsonb_array_elements(public.tla_finance_catalog('read')->'methods') x where x->>'name'='PIX'),'purpose','Parallel Demo','currency','USD','planned','50','activityDate',(now() at time zone 'America/Sao_Paulo')::date-10));
""")
eid=run("select id from tla_finance.expenses where purpose='Parallel Demo';").stdout.strip()
mid=run("select id from tla_finance.methods where name='PIX';").stdout.strip()
bid=run("select id from tla_finance.beneficiaries where name='Concurrency Demo';").stdout.strip()
run(auth(sid1)+f"select public.tla_finance_expense('evaluate',gen_random_uuid(),'{eid}',1,'{{\"workState\":\"fulfilled\"}}');select public.tla_finance_profile('save','{bid}','{mid}',null,'{{\"identifierType\":\"Email\",\"identifier\":\"concurrency@example.invalid\",\"holder\":\"Demo\"}}');")
def attempt(sid,req,barrier,version,amount):
    barrier.wait()
    return run(auth(sid)+f"begin;select public.tla_finance_expense('pay','{req}','{eid}',{version},jsonb_build_object('methodId','{mid}','currency','USD','amount','{amount}','allocated','{amount}','paidDate',(now() at time zone 'America/Sao_Paulo')::date));select pg_sleep(0.3);commit;",False)
def simultaneous(requests,version,amount):
    barrier=Barrier(2)
    with ThreadPoolExecutor(max_workers=2) as pool:
        a=pool.submit(attempt,sid1,requests[0],barrier,version,amount)
        b=pool.submit(attempt,sid2,requests[1],barrier,version,amount)
        return a.result(),b.result()
r=simultaneous(['30000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000003'],2,'30')
assert sorted(p.returncode for p in r)==[0,3],[(p.returncode,p.stderr) for p in r]
assert 'FINANCE_CONFLICT' in next(p.stderr for p in r if p.returncode)
assert run(f"select count(*)||':'||sum(allocated_amount) from tla_finance.payments where expense_id='{eid}';").stdout.strip()=='1:30.00'
r=simultaneous(['30000000-0000-0000-0000-000000000004']*2,3,'20')
assert all(p.returncode==0 for p in r),[p.stderr for p in r]
assert run(f"select count(*)||':'||sum(allocated_amount) from tla_finance.payments where expense_id='{eid}';").stdout.strip()=='2:50.00'
print('Two real connections: stale-write rejected and shared idempotency key recorded once.')
