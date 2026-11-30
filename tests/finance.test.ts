import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { csvCell } from '../src/lib/exportCells';
const db=new PGlite();const auth=(id:number)=>`00000000-0000-4000-8000-${String(id).padStart(12,'0')}`;let keyIndex=1;const key=()=>`f0000000-0000-4000-8000-${String(keyIndex++).padStart(12,'0')}`;
async function scalar(sql:string,args:unknown[]=[]):Promise<any>{const result=await db.query(sql,args);return Object.values(result.rows[0]??{})[0];}
async function user(id:number){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[auth(id)]);await db.exec('set role authenticated');}
let date:string,due:string,month:string,request:number,account:number,second:number,firstProof:number,paidAt:string,disbursementKey:string;
async function createRequest(amount='100.35',payee:number|null=null){return scalar('select charm.finance_save_request($1,null,1,$2,\'Client delivery\',$3,$4,$5)',[key(),amount,date,due,payee]);}
async function proof(id:number,kind:string,actor:number){const path=`requests/${id}/${kind}/${actor}/${key()}.pdf`;await db.query("insert into storage.objects(bucket_id,name) values('charm-finance',$1)",[path]);return scalar('select charm.finance_attach_document($1,$2,$3)',[id,kind,path]);}
beforeAll(async()=>{
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create table auth.users(id uuid primary key,email text);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;
 create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text,unique(bucket_id,name));alter table storage.objects enable row level security;
 grant usage on schema storage to authenticated;grant select,insert,update,delete on storage.objects to authenticated;`);
 for(const file of readdirSync('supabase/migrations').sort())await db.exec(readFileSync(`supabase/migrations/${file}`,'utf8'));
 const roles=['admin','salesperson','salesperson','finance_officer','finance_officer','salesperson','salesperson','admin'];
 for(let i=1;i<=roles.length;i++){await db.query('insert into auth.users values($1,$2)',[auth(i),`test${i}@invalid.test`]);await db.query("insert into charm.users(id,name,email,password,role) values($1,$2,$3,'test-only',$4)",[i,`Person ${i}`,`test${i}@invalid.test`,roles[i-1]]);await db.query('insert into charm.auth_accounts(auth_user_id,salesperson_id) values($1,$2)',[auth(i),i]);}
 date=await scalar("select ((now() at time zone 'Africa/Nairobi')::date+1)::text");due=await scalar("select ($1::date+7)::text",[date]);month=date.slice(0,7)+'-01';
},60000);
afterAll(()=>db.close());
describe.sequential('Integrated finance controls in PostgreSQL',()=>{
 it('creates one request, keeps exact money and prevents unauthorized admin/finance actions',async()=>{
  await user(2);request=await createRequest();await db.query('select charm.finance_submit_request($1)',[request]);expect(await scalar('select amount from charm.finance_requests where id=$1',[request])).toBe('100.35');
  await expect(db.query("select charm.finance_review_request($1,'approved',null,'90.20')",[request])).rejects.toThrow('forbidden');
  await user(4);await expect(db.query("select charm.finance_review_request($1,'approved',null,'90.20')",[request])).rejects.toThrow('forbidden');
  expect(await scalar('select count(*)::int from charm.finance_requests')).toBe(0);await expect(db.query('select charm.finance_detail($1)',[request])).rejects.toThrow('forbidden');
  await user(1);await expect(db.query("select charm.finance_review_request($1,'approved',null,'90.20')",[request])).rejects.toThrow('budgetMissing');
  await expect(db.query("select charm.finance_disburse($1,$2,1,'1.00','X',now(),1,true)",[key(),request])).rejects.toThrow('financeLocked');
  await expect(db.query("update charm.finance_requests set status='approved' where id=$1",[request])).rejects.toThrow();
 });
 it('finance officers configure budgets, verified recipients and confirmed opening funds',async()=>{
  await user(2);await expect(db.query("select charm.finance_configure($1,'account',$2)",[key(),JSON.stringify({name:'M-Pesa operations',method:'M-Pesa'})])).rejects.toThrow('forbidden');
  await user(5);account=await scalar("select charm.finance_configure($1,'account',$2)",[key(),JSON.stringify({name:'M-Pesa operations',method:'M-Pesa'})]);
  await expect(db.query("select charm.finance_configure($1,'opening',$2)",[key(),JSON.stringify({account_id:account,amount:'10000.00',reference:'OPEN',confirmed:false})])).rejects.toThrow('paymentConfirmationRequired');
  await db.query("select charm.finance_configure($1,'opening',$2)",[key(),JSON.stringify({account_id:account,amount:'10000.00',reference:'OPEN',confirmed:true})]);
  await db.query("select charm.finance_configure($1,'budget',$2)",[key(),JSON.stringify({category_id:1,month,amount:'1000.00'})]);
  await db.query("select charm.finance_configure($1,'payee',$2)",[key(),JSON.stringify({staff_id:2,name:'Person 2',details:'Verified test destination'})]);
  await user(1);await db.query("select charm.finance_review_request($1,'approved',null,'90.20')",[request]);
 });
 it('enforces self-approval, monthly commitments and returned requests with reasons',async()=>{
  await user(1);const own=await createRequest();await db.query('select charm.finance_submit_request($1)',[own]);await expect(db.query("select charm.finance_review_request($1,'approved',null,'100.35')",[own])).rejects.toThrow('selfApproval');
  await user(2);second=await createRequest('5.00');await db.query('select charm.finance_submit_request($1)',[second]);const big=await createRequest('999.99');await db.query('select charm.finance_submit_request($1)',[big]);
  await user(1);await expect(db.query("select charm.finance_review_request($1,'approved',null,'999.99')",[big])).rejects.toThrow('budgetExceeded');
  await expect(db.query("select charm.finance_review_request($1,'returned','',null)",[big])).rejects.toThrow('reasonRequired');await db.query("select charm.finance_review_request($1,'returned','Attach delivery plan',null)",[big]);
  await db.query("select charm.finance_review_request($1,'approved',null,'5.00')",[second]);
  await user(5);await expect(db.query("select charm.finance_configure($1,'budget',$2)",[key(),JSON.stringify({category_id:1,month,amount:'10.00'})])).rejects.toThrow('budgetExceeded');
 });
 it('routes only approved or partial requests to disbursement and keeps outstanding queues all-time and scoped',async()=>{
  await user(4);const queue=await scalar("select charm.finance_register('requests',$1,$2,'awaiting_payment',null,1)",[date,due]);expect(queue.total).toBe(2);expect(queue.rows.map((row:any)=>row.id).sort()).toEqual([request,second].sort());expect(queue.rows.every((row:any)=>['approved','part_paid'].includes(row.status))).toBe(true);
  await user(6);const own=await scalar("select charm.finance_register('requests',$1,$2,'awaiting_payment',null,1)",[date,due]);expect(own.total).toBe(0);
 });
 it('shows requests without a date range while keeping the filtered date range intact',async()=>{
  await user(4);const all=await scalar("select charm.finance_register('requests','2026-01-01','2026-01-31','',null,1)");expect(all.rows.some((row:any)=>row.id===request)).toBe(true);
  const filtered=await scalar("select charm.finance_register('requests','2026-01-01','2026-01-31','pending',null,1)");expect(filtered.rows.some((row:any)=>row.id===request)).toBe(false);
 });
 it('requires evidence and confirmation, supports partial payments and rejects conflicting retries',async()=>{
  await user(4);paidAt=await scalar('select now()::text');firstProof=await proof(request,'payment',4);disbursementKey=key();
  await expect(db.query("select charm.finance_disburse($1,$2,$3,'30.10','PART-1',$4,$5,false)",[key(),request,account,paidAt,firstProof])).rejects.toThrow('paymentConfirmationRequired');
  await expect(db.query("select charm.finance_disburse($1,$2,$3,'30.10','PART-1',$4,999,true)",[key(),request,account,paidAt])).rejects.toThrow('invalid');
  const id=await scalar("select charm.finance_disburse($1,$2,$3,'30.10','PART-1',$4,$5,true)",[disbursementKey,request,account,paidAt,firstProof]);
  expect(await scalar("select charm.finance_disburse($1,$2,$3,'30.10','PART-1',$4,$5,true)",[disbursementKey,request,account,paidAt,firstProof])).toBe(id);
  await expect(db.query("select charm.finance_disburse($1,$2,$3,'30.11','PART-1',$4,$5,true)",[disbursementKey,request,account,paidAt,firstProof])).rejects.toThrow('duplicateConflict');
  const p2=await proof(request,'payment',4);await expect(db.query("select charm.finance_disburse($1,$2,$3,'61.00','OVER',now(),$4,true)",[key(),request,account,p2])).rejects.toThrow('overpayment');
  await db.query("select charm.finance_disburse($1,$2,$3,'60.10','PART-2',now(),$4,true)",[key(),request,account,p2]);
  expect((await scalar('select charm.finance_detail($1)',[request])).request.paid).toBe('90.20');expect((await scalar('select charm.finance_detail($1)',[request])).request.status).toBe('closed');
 });
 it('keeps payment queues inside the date range and reports what is still unpaid',async()=>{
  await user(4);const waiting=await scalar("select charm.finance_register('requests',$1,$2,'awaiting_payment',null,1)",[date,due]);expect(waiting.total).toBe(1);expect(waiting.rows[0].id).toBe(second);
  const all=await scalar("select charm.finance_register('requests',$1,$2,'',null,1)",[date,due]);
  expect(all.rows.some((row:any)=>row.id===second&&row.outstanding==='5.00')).toBe(true);
  expect(all.rows.some((row:any)=>row.id===request&&row.status==='closed'&&row.outstanding==='0.00')).toBe(true);
  await user(6);expect((await scalar("select charm.finance_register('requests',$1,$2,'',null,1)",[date,due])).total).toBe(0);
 });
 it('blocks another outstanding advance and records durable, recipient-scoped notifications',async()=>{
  await user(2);const extra=await createRequest('7.00');await db.query('select charm.finance_submit_request($1)',[extra]);await user(1);await db.query("select charm.finance_review_request($1,'approved',null,'7.00')",[extra]);
  await user(4);const partProof=await proof(extra,'payment',4);await db.query("select charm.finance_disburse($1,$2,$3,'2.00','FLOAT-1',now(),$4,true)",[key(),extra,account,partProof]);
  await user(2);const follow=await createRequest('3.00');await db.query('select charm.finance_submit_request($1)',[follow]);await user(1);await db.query("select charm.finance_review_request($1,'approved',null,'3.00')",[follow]);
  await user(4);await expect(db.query("select charm.finance_disburse($1,$2,$3,'3.00','FLOAT-2',now(),null,true)",[key(),follow,account])).rejects.toThrow('advanceOutstanding');
  // Paying the remaining float closes the advance, which releases the next one.
  const finalProof=await proof(extra,'payment',4);await db.query("select charm.finance_disburse($1,$2,$3,'','FLOAT-3',now(),$4,true)",[key(),extra,account,finalProof]);
  expect(await scalar("select status from charm.finance_requests where id=$1",[extra])).toBe('closed');
  await db.query("select charm.finance_disburse($1,$2,$3,'3.00','FLOAT-4',now(),null,true)",[key(),follow,account]);
  await user(2);expect(await scalar("select count(distinct split_part(event_key,':',2))::int from charm.finance_notifications where event='financeDisbursed'")).toBe(5);
  expect(await scalar("select count(*)::int from charm.finance_notifications where event='financeDisbursed' and recipient_id=2")).toBe(5);
  expect(await scalar("select count(*)::int from charm.finance_notifications n where n.event='financeDisbursed' and n.recipient_id not in (select id from charm.users where role='admin' or id=2)")).toBe(0);
  await db.query('select charm.finance_mark_read(null)');expect(await scalar('select count(*)::int from charm.finance_notifications where read_at is null and recipient_id=2')).toBe(0);
  await user(3);expect(await scalar('select count(*)::int from charm.finance_requests')).toBe(0);await expect(db.query('select charm.finance_detail($1)',[request])).rejects.toThrow('forbidden');
 });
 it('closes a fully disbursed advance without accountability and keeps the retired receipt desk unusable',async()=>{
  await user(2);await expect(db.query("select charm.finance_submit_accountability($1,$2,'expense','80.00','Delivery expenses',null,null,null)",[key(),request])).rejects.toThrow('permission denied');
  await user(4);await expect(db.query("select charm.finance_close_request($1,'Settled')",[request])).rejects.toThrow('financeLocked');
  expect((await scalar('select charm.finance_detail($1)',[request])).request.outstanding).toBe('0.00');await expect(db.query("select charm.finance_disburse($1,$2,$3,'1.00','CLOSED',now(),$4,true)",[key(),request,account,firstProof])).rejects.toThrow('financeLocked');
  // Every payment made above is one cashbook movement, reported once for the whole company.
  const cash=await scalar("select charm.finance_register('cashbook',$1,$2,'',null,1)",[paidAt.slice(0,10),due]);
  expect(cash.rows.filter((row:any)=>/^(PART|FLOAT)-/.test(row.reference)).map((row:any)=>row.reference).sort()).toEqual(['FLOAT-1','FLOAT-3','FLOAT-4','PART-1','PART-2']);
  await db.exec('reset role');await expect(db.query("delete from charm.finance_ledger where request_id=$1",[request])).rejects.toThrow('financeImmutable');await expect(db.query('update charm.finance_disbursements set amount=1 where request_id=$1',[request])).rejects.toThrow('financeImmutable');
 });
 it('enforces exact statement matching, duplicate references and insufficient funds',async()=>{
  await user(4);const proofId=await proof(second,'payment',4);await expect(db.query("select charm.finance_disburse($1,$2,$3,'5.00','PART-1',now(),$4,true)",[key(),second,account,proofId])).rejects.toThrow();
  await expect(db.query("select charm.finance_disburse($1,$2,$3,'5.00','part-1',now(),$4,true)",[key(),second,account,proofId])).rejects.toThrow();
  await user(5);const empty=await scalar("select charm.finance_configure($1,'account',$2)",[key(),JSON.stringify({name:'Empty cash',method:'Cash'})]);await user(4);await expect(db.query("select charm.finance_disburse($1,$2,$3,'5.00','NO-FUNDS',now(),$4,true)",[key(),second,empty,proofId])).rejects.toThrow('insufficientFunds');
  const day=await scalar("select (($1::timestamptz at time zone 'Africa/Nairobi')::date)::text",[paidAt]);const line=await scalar("select charm.finance_statement($1,$2,'part-1','out','30.10',$3)",[key(),account,day]);const ledger=await scalar("select id from charm.finance_ledger where reference='PART-1'");
  // A bank line identical to a recorded movement reconciles itself on import, so it can never be matched a second time.
  expect(await scalar('select ledger_id from charm.finance_statement_lines where id=$1',[line])).toBe(ledger);
  await expect(db.query('select charm.finance_match_statement($1,$2)',[line,ledger])).rejects.toThrow('financeLocked');
  const mismatch=await scalar("select charm.finance_statement($1,$2,'DIFFERENT','out','30.10',$3)",[key(),account,day]);await expect(db.query('select charm.finance_match_statement($1,$2)',[mismatch,ledger])).rejects.toThrow('reconciliationMismatch');
  const feed=await scalar("select charm.finance_register('statements',$1,$2,'',null,1)",[day,day]);
  expect(feed.rows.filter((x:any)=>x.source==='system'&&x.reference==='PART-1').map((x:any)=>x.status)).toEqual(['reconciled']);
  expect(feed.rows.some((x:any)=>x.source==='imported'&&x.reference==='part-1')).toBe(false);
  expect(feed.rows.filter((x:any)=>x.source==='imported'&&x.reference==='DIFFERENT').length).toBe(1);
 });
 it('salespeople cannot access other requests or configure finances',async()=>{
  for(const id of [6,7]){await user(id);expect(await scalar('select count(*)::int from charm.finance_requests')).toBe(0);await expect(db.query('select charm.finance_detail($1)',[request])).rejects.toThrow('forbidden');await expect(db.query("select charm.finance_configure($1,'category','{\"name\":\"X\"}')",[key()])).rejects.toThrow('forbidden');await expect(db.query('delete from charm.finance_requests')).rejects.toThrow();}
 });
 it('supplier payouts require Admin approval and the same officer can complete payment and preserve payee snapshots',async()=>{
  await user(5);const supplier=await scalar("select charm.finance_configure($1,'payee',$2)",[key(),JSON.stringify({name:'Verified Supplier',details:'Verified supplier bank account'})]);await user(4);const id=await createRequest('40.00',supplier);await db.query('select charm.finance_submit_request($1)',[id]);await expect(db.query("select charm.finance_review_request($1,'approved',null,'40.00')",[id])).rejects.toThrow('forbidden');await user(1);await db.query("select charm.finance_review_request($1,'approved',null,'40.00')",[id]);await user(4);const doc=await proof(id,'payment',4);await db.query("select charm.finance_disburse($1,$2,$3,'40.00','SUPPLIER-1',now(),$4,true)",[key(),id,account,doc]);expect(await scalar("select status from charm.finance_requests where id=$1",[id])).toBe('closed');expect((await scalar('select charm.finance_detail($1)',[id])).payments[0].payee_snapshot.name).toBe('Verified Supplier');
 });
 it('closes fully disbursed direct company expenses without accountability while preserving their audit trail',async()=>{
  const currentMonth=await scalar("select (date_trunc('month',now() at time zone 'Africa/Nairobi'))::date::text");
  await user(5);await db.query("select charm.finance_configure($1,'budget',$2)",[key(),JSON.stringify({category_id:1,month:currentMonth,amount:'1000.00'})]);
  await user(4);const expense=await scalar("select charm.finance_record_expense($1,null,1,null,(now() at time zone 'Africa/Nairobi')::date,'Office supplies','Local shop',null,null,'M-Pesa',$2,true)",[key(),JSON.stringify([{description:'Paper',quantity:1,unit_price:'10.00',discount:'0',tax:'0'}])]);
  await user(1);await db.query("select charm.finance_review_request($1,'approved',null,'10.00')",[expense]);
  await user(4);const evidence=await proof(expense,'payment',4);await db.query("select charm.finance_disburse($1,$2,$3,'10.00','OFFICE-EXP-1',now(),$4,true)",[key(),expense,account,evidence]);
  const detail=await scalar('select charm.finance_detail($1)',[expense]);
  expect(detail.request.status).toBe('closed');expect(detail.request.paid).toBe('10.00');
  expect(await scalar("select count(*)::int from charm.finance_accountability where request_id=$1",[expense])).toBe(0);
  expect(detail.payments).toHaveLength(1);expect(detail.history.some((event:any)=>event.action==='financeDisbursed'&&event.details.status==='closed')).toBe(true);
  await expect(db.query("select charm.finance_disburse($1,$2,$3,'1.00','OFFICE-EXP-2',now(),$4,true)",[key(),expense,account,evidence])).rejects.toThrow('financeLocked');
 });
 it('integrates customer receipts once, assigns confirmed funds and waits for a real statement to reconcile',async()=>{
  await user(2);const client=await scalar("select charm.save_client($1,'Finance client','Contact',null,'Nairobi',2)",[key()]);const orderKey=key(),order=await scalar("select charm.save_order_draft($1,null,$2,null,$3,'retailer')",[orderKey,client,JSON.stringify([{product_id:1,quantity:1,unit:'bottle',unit_price:'100.00'}])]);const contract=`orders/${order}/${key()}.pdf`;await db.query("select charm.save_order_contract($1,$2,'CT-FIN','Client signatory','Terms and conditions accepted by the client for this order.','retailer')",[key(),order]);await db.query("insert into storage.objects(bucket_id,name) values('charm-private',$1)",[contract]);await db.query("select charm.add_order_document($1,$2,'contract',$3,'finance-contract.pdf','application/pdf',2048,1)",[key(),order,contract]);await db.query('select charm.submit_order_contract($1,$2,true)',[key(),order]);await db.query('select charm.submit_order_draft($1)',[order]);await user(1);await db.query('select charm.approve_order($1,true,null,true)',[order]);await user(2);const payment=await scalar("select charm.submit_payment($1,$2,'45.75','CUSTOMER-1',now(),null)",[key(),order]);const path=`payments/${payment}/${key()}.png`;await db.query("insert into storage.objects(bucket_id,name) values('charm-private',$1)",[path]);await db.query("select charm.attach_file('payments',$1,$2)",[payment,path]);
  await user(4);await db.query('select charm.finance_verify_customer_receipt($1,true,$2)',[payment,account]);await expect(db.query('select charm.finance_verify_customer_receipt($1,true,$2)',[payment,account])).rejects.toThrow('financeLocked');expect(await scalar('select count(*)::int from charm.finance_ledger where customer_payment_id=$1',[payment])).toBe(1);expect(await scalar('select account_id from charm.finance_cashbook where customer_payment_id=$1',[payment])).toBe(account);expect(await scalar('select statement_id from charm.finance_cashbook where customer_payment_id=$1',[payment])).toBeNull();expect(await scalar('select balance from charm.order_balances where id=$1',[order])).toBe('54.25');
  const exported=await scalar("select charm.finance_export('cashbook',$1,$2,'',null)",[paidAt.slice(0,10),due]);expect(exported.some((x:any)=>x.reference==='CUSTOMER-1'&&x.amount==='45.75')).toBe(true);
 });
 it('links legacy travel requests once and synchronizes financial decisions with their original IDs',async()=>{
  await user(2);const client=await scalar('select id from charm.clients order by id limit 1');const expense=await scalar("select charm.submit_record($1,'expenses',$2,$3,'25.00','Legacy delivery',null)",[key(),date,client]);const linked=await scalar('select id from charm.finance_requests where source_expense_id=$1',[expense]);expect(linked).toBeTruthy();expect(await scalar('select count(*)::int from charm.finance_requests where source_expense_id=$1',[expense])).toBe(1);
  await user(5);await db.query("select charm.finance_configure($1,'budget',$2)",[key(),JSON.stringify({category_id:7,month,amount:'100.00'})]);await user(1);await db.query("select charm.finance_review_request($1,'approved',null,'25.00')",[linked]);expect(await scalar('select status from charm.expenses where id=$1',[expense])).toBe('approved');expect((await scalar('select charm.finance_detail($1)',[linked])).request.paid).toBe('0.00');
  await user(2);const rejected=await scalar("select charm.submit_record($1,'expenses',$2,$3,'10.00','Legacy rejected',null)",[key(),date,client]);await user(1);await db.query("select charm.review_record('expenses',$1,false)",[rejected]);expect(await scalar('select status from charm.finance_requests where source_expense_id=$1',[rejected])).toBe('rejected');
 });
 it('reconciles a historical payment against its actual bank date when Finance confirms it later',async()=>{
  await db.exec('reset role');const dates=await scalar("select jsonb_build_object('fund',now()-interval '2 days','approval',now()-interval '3 days','refund',((now() at time zone 'Africa/Nairobi')::date-1)::text,'month',date_trunc('month',(now()-interval '2 days') at time zone 'Africa/Nairobi')::date::text)");
  await user(5);const budget=await scalar("select charm.finance_configure($1,'budget',$2)",[key(),JSON.stringify({category_id:1,month:dates.month,amount:'1000.00'})]);await db.query("select charm.finance_configure($1,'payee',$2)",[key(),JSON.stringify({staff_id:3,name:'Person 3',details:'Verified historical recipient'})]);
  // Existing approved historical request fixture; the following financial actions use real APIs.
  await db.exec('reset role');const old=await scalar("insert into charm.finance_requests(owner_id,kind,category_id,amount,approved_amount,purpose,required_date,accountability_due,status,approved_by,approved_at,budget_id) values(3,'staff',1,15,15,'Earlier advance',($1::timestamptz at time zone 'Africa/Nairobi')::date,$2,'approved',1,$3,$4) returning id",[dates.fund,due,dates.approval,budget]);
  await user(4);const paidProof=await proof(old,'payment',4);await db.query("select charm.finance_disburse($1,$2,$3,'15.00','OLDER-ADVANCE',$4,$5,true)",[key(),old,account,dates.fund,paidProof]);
  // A bank line carrying the same reference, amount, direction and day reconciles itself on import,
  // and the cashbook keeps the day the money actually moved rather than the review date.
  const line=await scalar("select charm.finance_statement($1,$2,'OLDER-ADVANCE','out','15.00',$3)",[key(),account,await scalar('select ($1::timestamptz at time zone $2)::date::text',[dates.fund,'Africa/Nairobi'])]);
  const ledger=await scalar("select id from charm.finance_ledger where reference='OLDER-ADVANCE'");
  expect(await scalar('select ledger_id from charm.finance_statement_lines where id=$1',[line])).toBe(ledger);
  expect(await scalar("select (occurred_at at time zone 'Africa/Nairobi')::date::text from charm.finance_cashbook where id=$1",[ledger])).toBe(await scalar('select ($1::timestamptz at time zone $2)::date::text',[dates.fund,'Africa/Nairobi']));
  expect(await scalar("select status from charm.finance_requests where id=$1",[old])).toBe('closed');
 });
 it('records one company expense and reports it once through every downstream register',async()=>{
  const today=await scalar("select ((now() at time zone 'Africa/Nairobi')::date)::text");const tomorrow=await scalar("select ((now() at time zone 'Africa/Nairobi')::date+1)::text");const current=today.slice(0,7)+'-01';
  const discs=JSON.stringify([{description:'Grinder discs',quantity:'3',unit_price:'45.00'}]);
  const discsAndRods=JSON.stringify([{description:'Grinder discs',quantity:'3',unit_price:'45.00'},{description:'Welding rods',quantity:'10',unit_price:'12.00',discount:'5.00',tax:'3.60'}]);
  await user(5);
  const department=await scalar("select charm.finance_expense_settings($1,'department',$2)",[key(),JSON.stringify({name:'Quality Assurance'})]);
  const category=await scalar("select charm.finance_expense_settings($1,'category',$2)",[key(),JSON.stringify({name:'Workshop Consumables'})]);
  await expect(db.query("select charm.finance_expense_settings($1,'branch',$2)",[key(),JSON.stringify({name:'Not a setting'})])).rejects.toThrow('invalid');
  await expect(db.query("select charm.finance_expense_settings($1,'category',$2)",[key(),JSON.stringify({id:999999,name:'Missing'})])).rejects.toThrow('notFound');
  const expense=(o:{[k:string]:any})=>scalar('select charm.finance_record_expense($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',[o.p_key??key(),o.p_id??null,o.category??category,o.department??department,o.date??today,o.purpose??'Workshop consumables',o.recipient===undefined?'Umoja Tools':o.recipient,o.payee??null,o.order??null,o.method??'Cash',o.items??discs,o.submit!==false]);
  // A draft is keyed, replayed and revised in place; the server always re-sums the lines.
  const draftKey=key();const first=await expense({p_key:draftKey});
  expect(first).toBeTruthy();
  expect(await expense({p_key:draftKey})).toBe(first);
  const draft=await expense({submit:false});
  expect(await scalar('select charm.finance_expense_register($1,$2,$3,$4,$5,null,$6,$7,1)',[today,today,'',category,department,'','Grinder'])).toMatchObject({total:0});
  expect(await expense({p_id:draft,purpose:'Workshop consumables',items:discsAndRods,method:'Bank'})).toBe(draft);
  expect(await scalar('select amount::text from charm.finance_requests where id=$1',[draft])).toBe('253.60');
  expect(await scalar("select status from charm.finance_requests where id=$1",[draft])).toBe('pending');
  const detail=await scalar('select charm.finance_expense_detail($1)',[draft]);
  expect(detail.expense_number).toMatch(/^EXP-\d{8}-\d{5}$/);expect(detail.items.map((item:any)=>item.line_total)).toEqual(['135.00','118.60']);expect(detail.kind).toBe('expense');
  await expect(expense({recipient:null})).rejects.toThrow('payeeMissing');
  await expect(expense({date:tomorrow})).rejects.toThrow('invalid');
  await expect(expense({purpose:'Bad rate',items:JSON.stringify([{description:'x',unit_price:'abc'}])})).rejects.toThrow('invalid');
  await expect(expense({purpose:'No lines',items:JSON.stringify([])})).rejects.toThrow('invalid');
  await expect(expense({purpose:'Free total',items:JSON.stringify([{description:'x',unit_price:'0'}])})).rejects.toThrow('invalidMoney');
  await expect(expense({purpose:'Wrong method',method:'Crypto'})).rejects.toThrow('invalid');
  await user(2);await expect(expense({purpose:'Salesperson'})).rejects.toThrow('forbidden');
  await expect(db.query('select charm.finance_expense_detail($1)',[draft])).rejects.toThrow('forbidden');
  // Approval, payment and cash come from the same record, and the balance is inherited rather than retyped.
  await user(5);await db.query("select charm.finance_configure($1,'budget',$2)",[key(),JSON.stringify({category_id:category,month:current,amount:'1000.00'})]);
  await user(1);await db.query("select charm.finance_review_request($1,'approved',null,'253.60')",[draft]);
  await user(4);const evidence=await proof(draft,'payment',4);
  await expect(db.query("select charm.finance_disburse($1,$2,$3,'','FLEET-0',now(),$4,true)",[key(),first,account,evidence])).rejects.toThrow('financeLocked');
  await db.query("select charm.finance_disburse($1,$2,$3,'','FLEET-1',now(),$4,true)",[key(),draft,account,evidence]);
  expect(await scalar("select status from charm.finance_requests where id=$1",[draft])).toBe('closed');
  expect(await scalar("select amount::text from charm.finance_disbursements where request_id=$1",[draft])).toBe('253.60');
  expect(await scalar("select kind from charm.finance_ledger where request_id=$1",[draft])).toBe('expense');
  expect(await scalar("select payee_snapshot->>'name' from charm.finance_disbursements where request_id=$1",[draft])).toBe('Umoja Tools');
  // One expense, one register line: the payment and the cash posting never become extra expenses.
  const register=await scalar('select charm.finance_expense_register($1,$2,$3,$4,$5,null,$6,$7,1)',[today,today,'expense',category,department,'paid','']);
  expect(register).toMatchObject({total:1});expect(register.rows[0]).toMatchObject({line_id:`R-${draft}`,amount:'253.60',paid:'253.60',outstanding:'0.00',category_name:'Workshop Consumables',department_name:'Quality Assurance',payment_status:'paid',source_type:'manual'});
  expect(await scalar('select count(*)::int from charm.finance_expense_lines where request_id=$1',[draft])).toBe(1);
  expect(await scalar('select count(*)::int from charm.finance_expense_lines where classification=$1 and request_id=$2',['advance',draft])).toBe(0);
  // A posting in the legacy operating book adopts the same identity instead of becoming a second expense.
  const entry=await scalar("select charm.finance_record_operating_entry('expense','operational','250.00',$1,'Generator servicing','GEN-1',$2,'Maintenance')",[today,account]);
  const linked=await scalar('select request_id from charm.finance_operating_entries where id=$1',[entry]);
  expect(linked).toBeTruthy();
  expect(await scalar("select jsonb_build_object('kind',kind,'status',status,'source_type',source_type,'approved_amount',approved_amount::text,'paid_count',(select count(*) from charm.finance_expense_lines where request_id=charm.finance_requests.id)) from charm.finance_requests where id=$1",[linked])).toEqual({kind:'expense',status:'paid',source_type:'operating',approved_amount:'250.00',paid_count:1});
  expect(await scalar("select count(*)::int from charm.finance_expense_lines where description='Generator servicing'")).toBe(1);
  await db.exec('reset role');await expect(db.query("insert into charm.finance_requests(owner_id,kind,category_id,amount,purpose,required_date,accountability_due,source_type,source_id) values(4,'expense',$1,'250.00','Re-keyed bill',$2::date,$2::date+7,'operating',$3)",[category,today,entry])).rejects.toThrow('finance_request_source');
  await user(4);
  const totals=await scalar('select charm.finance_expense_totals($1,$2)',[today,today]);
  expect(totals.period).toBe(await scalar("select coalesce(sum(amount),0)::text from charm.finance_expense_lines where classification='expense' and expense_on=$1::date",[today]));
  expect(totals.cashOutByKind.expense).toBe('513.60');
  expect(Object.values(totals.cashOutByKind).reduce((sum:number,value:string)=>sum+Math.round(Number(value)*100),0)).toBe(Math.round(Number(totals.cashOut)*100));
  expect(await scalar("select count(*)::int from jsonb_array_elements((select charm.finance_metadata())->'departments') where value->>'name'='Quality Assurance'")).toBe(1);
  await user(2);await expect(db.query('select charm.finance_expense_totals($1,$2)',[today,today])).rejects.toThrow('forbidden');
  await user(5);const scratch=await scalar("select charm.finance_expense_settings($1,'department',$2)",[key(),JSON.stringify({name:'Temporary Desk'})]);
  await db.query("select charm.finance_expense_settings($1,'department',$2)",[key(),JSON.stringify({id:scratch,active:false})]);
  await expect(expense({purpose:'Closed desk',department:scratch})).rejects.toThrow('invalid');
  expect(await scalar("select count(*)::int from jsonb_array_elements((select charm.finance_metadata())->'departments') where value->>'name'='Temporary Desk'")).toBe(0);
  // Retired lists stay manageable: the settings screen sees them even though the entry form only offers active ones.
  const lists=await scalar('select charm.finance_expense_lists()');
  expect(lists.categories.some((item:any)=>item.name==='Workshop Consumables'&&item.active===true)).toBe(true);
  expect(lists.departments.filter((item:any)=>item.name==='Temporary Desk').map((item:any)=>item.active)).toEqual([false]);
  await user(2);await expect(db.query('select charm.finance_expense_lists()')).rejects.toThrow('forbidden');
 });
 it('reapplies the reviewed compatibility bundle without changing completed records or exact balances',async()=>{
  await db.exec('reset role');const before=await scalar("select jsonb_agg(to_jsonb(l) order by id) from charm.finance_ledger l");
  await db.exec(readFileSync('supabase/finance-upgrade-reviewed.sql','utf8'));await db.exec(readFileSync('supabase/finance-upgrade-reviewed.sql','utf8'));
  expect(await scalar("select jsonb_agg(to_jsonb(l) order by id) from charm.finance_ledger l")).toEqual(before);expect(await scalar("select count(*)::int from charm.finance_categories where name in ('Travel','Accommodation','Meals','Marketing','Office','Suppliers','Other')")).toBe(7);expect(await scalar("select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='charm' and p.proname='finance_submit_accountability'")).toBe(1);
 });
 it('private evidence is owner-scoped, cannot be overwritten, and CSV cells cannot execute formulas',async()=>{
  await user(3);await expect(proof(request,'receipt',3)).rejects.toThrow();await user(2);await expect(proof(request,'support',2)).rejects.toThrow();expect((await db.query("update storage.objects set name='changed'")).affectedRows).toBe(0);
  expect(csvCell('=HYPERLINK("evil")')).toBe('"\'=HYPERLINK(""evil"")"');expect(csvCell('  +CMD')).toBe('"\'  +CMD"');expect(csvCell('KES 1.00')).toBe('"KES 1.00"');
 });
});
