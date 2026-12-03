import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { cents, lineTotal } from '../src/lib/money';
import { translations } from '../src/i18n';
const db=new PGlite();
const admin='00000000-0000-4000-8000-000000000001', a='00000000-0000-4000-8000-000000000002', b='00000000-0000-4000-8000-000000000003';
let keyCount=10;const key=()=>`10000000-0000-4000-8000-${String(keyCount++).padStart(12,'0')}`;
const localParts=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Nairobi',weekday:'short',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date());const localHour=Number(localParts.find(part=>part.type==='hour')?.value??0);const localWeekday=localParts.find(part=>part.type==='weekday')?.value??'';const inScheduledHours=localWeekday!=='Sun'&&localHour>=8&&(localWeekday==='Sat'?localHour<13:localHour<17);
async function scalar(sql:string,params:unknown[]=[]):Promise<any>{const r=await db.query(sql,params);return Object.values(r.rows[0]??{})[0];}
async function asUser(id:string){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);if(id===a||id===b){await db.query("insert into charm.workdays(salesperson_id,date,started_at) select u.id,(now() at time zone 'Africa/Nairobi')::date,now() from charm.users u where u.id=$1 and u.active and u.role='salesperson' on conflict(salesperson_id,date) do update set started_at=now(),ended_at=null,tracking_active=false,tracking_stopped_at=null,tracking_consent_at=null",[id===a?2:3]);}await db.exec('set role authenticated');}
async function createOrder(client:number,items:unknown[],requestKey=key()){const encoded=JSON.stringify(items);const id=await scalar('select charm.save_order_draft($1,null,$2,null,$3,\'retailer\')',[requestKey,client,encoded]);await db.query("select charm.save_order_contract($1,$2,$3,'Client signatory','Terms and conditions accepted by the client for this order.','retailer')",[key(),id,'CT-'+id]);const path=`orders/${id}/${key()}.pdf`;await db.query("insert into storage.objects(bucket_id,name) values('charm-private',$1)",[path]);await db.query("select charm.add_order_document($1,$2,'contract',$3,'signed-contract.pdf','application/pdf',2048,1)",[key(),id,path]);await db.query('select charm.submit_order_contract($1,$2,true)',[key(),id]);await db.query('select charm.submit_order_draft($1)',[id]);return id;}
beforeAll(async()=>{
 await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
 create schema auth; create table auth.users(id uuid primary key,email text);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated,anon; grant execute on function auth.uid() to authenticated,anon;
 create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text,unique(bucket_id,name));alter table storage.objects enable row level security;
 grant usage on schema storage to authenticated,anon;grant select,insert,update,delete on storage.objects to authenticated,anon;`);
 for(const file of readdirSync('supabase/migrations').sort())await db.exec(readFileSync(`supabase/migrations/${file}`,'utf8'));
 await db.exec(`insert into auth.users values('${admin}','admin@test.invalid'),('${a}','a@test.invalid'),('${b}','b@test.invalid');
 insert into charm.users(id,name,email,password,role) values(1,'Admin','admin@test.invalid','legacy','admin'),(2,'A','a@test.invalid','legacy','salesperson'),(3,'B','b@test.invalid','legacy','salesperson');
 insert into charm.auth_accounts(auth_user_id,salesperson_id) values('${admin}',1),('${a}',2),('${b}',3);
 insert into charm.clients(id,salesperson_id,name,contact,location) values(1,2,'A client','A contact','Nairobi'),(2,3,'B client','B contact','Mombasa');
 insert into charm.workdays(salesperson_id,date,started_at) select id,(now() at time zone 'Africa/Nairobi')::date,now() from charm.users where role='salesperson';`);
},60000);
afterAll(()=>db.close());
describe.sequential('Supabase PostgreSQL migration and permissions',()=>{
 let order:number,payment:number;
 it('preserves 48 variants, null quotation prices and source discrepancies',async()=>{
  expect(await scalar('select count(*)::int from charm.products')).toBe(48);
  expect(await scalar('select count(*)::int from charm.products where unit_price is not null')).toBe(0);
  expect(await scalar('select count(*)::int from charm.products where needs_review')).toBe(7);
  expect(await scalar("select count(*)::int from charm.products where 'duplicate_barcode'=any(pricing_flags)")).toBe(2);
  expect(await scalar("select count(*)::int from charm.products where 'ambiguous_fragrance'=any(pricing_flags)")).toBe(3);
  expect(await scalar("select count(*)::int from charm.products where 'capacity_typo'=any(pricing_flags)")).toBe(1);
  expect(await scalar("select count(*)::int from charm.products where 'verify_barcode'=any(pricing_flags)")).toBe(1);
  expect(await scalar('select capacity from charm.products where id=24')).toBe('751ml');
  expect(await scalar('select barcode from charm.products where id=18')).toBe(await scalar('select barcode from charm.products where id=20'));
  await db.exec("update charm.products set unit_price=15.50 where id=1");
  await db.exec(readFileSync('supabase/migrations/202610120002_catalogue.sql','utf8'));
  expect(await scalar('select unit_price from charm.products where id=1')).toBe('15.50');
 });
 it('enforces row ownership, hides passwords and forbids direct writes',async()=>{
  await asUser(a);expect(await scalar('select count(*)::int from charm.clients')).toBe(1);
  expect(await scalar('select name from charm.clients')).toBe('A client');
  await expect(db.query('select password from charm.users')).rejects.toThrow();
  await expect(db.query("update charm.users set role='admin' where id=2")).rejects.toThrow();
  await expect(db.query("insert into charm.orders(submission_key,client_id,salesperson_id,total,status) values($1,1,2,100,'confirmed')",[key()])).rejects.toThrow();
  await expect(db.query('select charm.set_price(1,\'12.00\')')).rejects.toThrow('forbidden');
  await expect(db.query("select charm.save_client($1,'Intrusion','X',null,'Nairobi',3)",[key()])).rejects.toThrow('forbidden');
 });
 it('lets each staff member update only their own profile through the audited RPC',async()=>{
  await asUser(a);
  await db.query("select charm.update_own_profile('Sales A Updated','0712345678','Nairobi')");
  expect(await scalar('select name from charm.users where id=2')).toBe('Sales A Updated');
  expect(await scalar('select phone from charm.users where id=2')).toBe('0712345678');
  await expect(db.query("update charm.users set name='No direct write' where id=2")).rejects.toThrow();
  await asUser(admin);expect(await scalar("select count(*)::int from charm.audit_logs where action='ownProfileUpdated' and entity_id=2")).toBe(1);
 });
 it('creates exact multi-line orders and protects concurrent retry payload identity',async()=>{
  await asUser(a);
  const k=key(),items=JSON.stringify([{product_id:1,quantity:2,unit:'bottle',unit_price:'12.35'},{product_id:2,quantity:3,unit:'carton',unit_price:'8.20'}]);
  order=await createOrder(1,JSON.parse(items),k);
  expect(await scalar('select total from charm.orders where id=$1',[order])).toBe('49.30');
  expect(await scalar('select charm.save_order_draft($1,null,1,null,$2,\'retailer\')',[k,items])).toBe(order);
  await expect(db.query("select charm.save_order_draft($1,null,2,null,$2,'retailer')",[key(),items])).rejects.toThrow('forbidden');
  await expect(db.query("select charm.save_order_draft($1,null,1,null,null,'retailer')",[key()])).rejects.toThrow();
  await expect(db.query("select charm.save_order_draft($1,null,1,null,'{}','retailer')",[key()])).rejects.toThrow('invalid');
  await expect(db.query("select charm.save_order_draft($1,null,1,null,'[]','retailer')",[key()])).rejects.toThrow('invalid');
  await asUser(b);await expect(db.query("select charm.save_order_draft($1,null,1,null,$2,'retailer')",[k,items])).rejects.toThrow('duplicateConflict');
 });
 it('refuses contract submission until the contract is complete, confirmed and documented',async()=>{
  await asUser(a);
  const bare=await scalar("select charm.save_order_draft($1,null,1,null,$2,'retailer')",[key(),JSON.stringify([{product_id:1,quantity:1,unit:'bottle',unit_price:'1.00'}])]);
  await expect(db.query('select charm.submit_order_contract($1,$2,true)',[key(),bare])).rejects.toThrow('contractIncomplete');
  await db.query("select charm.save_order_contract($1,$2,'CT-BARE','Client signatory','Terms and conditions accepted by the client.','retailer')",[key(),bare]);
  await expect(db.query('select charm.submit_order_contract($1,$2,false)',[key(),bare])).rejects.toThrow('contractConfirmationRequired');
  await expect(db.query('select charm.submit_order_contract($1,$2,true)',[key(),bare])).rejects.toThrow('contractDocumentRequired');
  const path=`orders/${bare}/${key()}.png`;
  await db.query("insert into storage.objects(bucket_id,name) values('charm-private',$1)",[path]);
  await db.query("select charm.add_order_document($1,$2,'contract',$3,'front-page.png','image/png',1024,1)",[key(),bare,path]);
  await db.query('select charm.submit_order_contract($1,$2,true)',[key(),bare]);
  expect(await scalar('select contract_status from charm.orders where id=$1',[bare])).toBe('submitted');
  await db.query('select charm.submit_order_draft($1)',[bare]);
  expect(await scalar('select status from charm.orders where id=$1',[bare])).toBe('pending');
  await asUser(admin);
  await db.query("select charm.approve_order($1,false,'Contract scan unreadable',false)",[bare]);
  expect(await scalar('select contract_status from charm.orders where id=$1',[bare])).toBe('rejected');
  await asUser(a);
  await db.query('select charm.amend_order_contract($1,$2)',[bare,'Replace the unreadable contract scan']);
  expect(await scalar('select contract_status from charm.orders where id=$1',[bare])).toBe('amendment_required');
  const replacement=`orders/${bare}/${key()}.pdf`;
  await db.query("insert into storage.objects(bucket_id,name) values('charm-private',$1)",[replacement]);
  await db.query("select charm.add_order_document($1,$2,'contract',$3,'readable-contract.pdf','application/pdf',4096,2)",[key(),bare,replacement]);
  await db.query('select charm.submit_order_contract($1,$2,true)',[key(),bare]);
  expect(await scalar('select contract_version from charm.orders where id=$1',[bare])).toBe(2);
  await expect(db.query("select charm.save_order_draft($1,$2,1,null,$3,'retailer')",[key(),bare,JSON.stringify([{product_id:1,quantity:1,unit:'bottle',unit_price:'1.00'}])])).rejects.toThrow('contractLocked');
  expect(await scalar("select status from charm.order_contract_versions where order_id=$1 and version=1",[bare])).toBe('rejected');
  expect(await scalar('select count(*)::int from charm.order_contract_versions where order_id=$1',[bare])).toBe(2);
 });
 it('requires admin approval, counts pending as zero and records approvals atomically',async()=>{
  await asUser(a);const month=new Date().toISOString().slice(0,7)+'-01';
  expect((await scalar('select charm.monthly_summary($1)',[month])).monthly_sales).toBe('0.00');
  await expect(db.query('select charm.approve_order($1,true)',[order])).rejects.toThrow('forbidden');
  await asUser(admin);await db.query('select charm.approve_order($1,true,null,true)',[order]);
  await expect(db.query('select charm.approve_order($1,true,null,true)',[order])).rejects.toThrow('alreadyReviewed');
  expect(await scalar("select count(*)::int from charm.audit_logs where entity='orders' and action='confirmed'")).toBe(1);
 });
 it('pending payments leave balances unchanged and verified partial payments never increase sales',async()=>{
  await asUser(a);const k=key();const received=new Date().toISOString();
  payment=await scalar('select charm.submit_payment($1,$2,\'10.00\',\'REF-1\',$3,null)',[k,order,received]);
  expect(await scalar('select charm.submit_payment($1,$2,\'10.00\',\'REF-1\',$3,null)',[k,order,received])).toBe(payment);
  expect(await scalar('select balance from charm.order_balances where id=$1',[order])).toBe('49.30');
  await asUser(admin);await db.query('select charm.review_payment($1,true)',[payment]);
  expect(await scalar('select balance from charm.order_balances where id=$1',[order])).toBe('39.30');
  expect(await scalar('select total from charm.orders where id=$1',[order])).toBe('49.30');
  await expect(db.query('select charm.review_payment($1,true)',[payment])).rejects.toThrow('alreadyReviewed');
  await asUser(a);const p2=await scalar('select charm.submit_payment($1,$2,\'40.00\',\'REF-2\',now(),null)',[key(),order]);
  await asUser(admin);await expect(db.query('select charm.review_payment($1,true)',[p2])).rejects.toThrow('overpayment');
  expect(await scalar('select balance from charm.order_balances where id=$1',[order])).toBe('39.30');
 });
 it('blocks approval of own orders, payments and expense requests',async()=>{
  await asUser(admin);const own=await createOrder(1,[{product_id:1,quantity:1,unit:'bottle',unit_price:'5.00'}]);
  await expect(db.query('select charm.approve_order($1,true)',[own])).rejects.toThrow('selfApproval');
  const p=await scalar('select charm.submit_payment($1,$2,\'1.00\',\'own\',now(),null)',[key(),order]);
  await expect(db.query('select charm.review_payment($1,true)',[p])).rejects.toThrow('selfApproval');
  const expense=await scalar("select charm.submit_record($1,'expenses',(now() at time zone 'Africa/Nairobi')::date+1,1,'10.00','Client visit',null)",[key()]);
  await expect(db.query("select charm.review_record('expenses',$1,true)",[expense])).rejects.toThrow('selfApproval');
 });
 it('uses Nairobi confirmation boundaries and retains sales history after client assignment',async()=>{
  await db.exec('reset role');await db.query("update charm.orders set confirmed_at='2026-10-31 20:59:59+00' where id=$1",[order]);
  await asUser(admin);expect((await scalar("select charm.monthly_summary('2026-10-01')")).monthly_sales).toBe('49.30');
  expect((await scalar("select charm.monthly_summary('2026-11-01')")).monthly_sales).toBe('0.00');
  await db.exec('reset role');await db.query("update charm.orders set confirmed_at='2026-10-31 21:00:00+00' where id=$1",[order]);
  await asUser(admin);expect((await scalar("select charm.monthly_summary('2026-11-01')")).monthly_sales).toBe('49.30');
  await db.query('select charm.assign_client(1,3)');expect(await scalar('select salesperson_id from charm.orders where id=$1',[order])).toBe(2);
  await db.query('select charm.assign_client(1,2)');
 });
 it('enforces private uploads and immutable verified payment evidence',async()=>{
  await asUser(a);const path=`payments/${payment}/${key()}.png`;
  await expect(db.query("insert into storage.objects(bucket_id,name) values('charm-private',$1)",[path])).rejects.toThrow();
  const visit=await scalar("select charm.start_visit($1,1,true,-1.2,36.8,10,'captured',null)",[key()]);
  await db.query("select charm.submit_visit_report($1,$2,'Discussed account','no-sale','Client asked for callback','Seasonal stock order','Call to confirm range',(now() at time zone 'Africa/Nairobi')::date+1,2)",[key(),visit]);
  const photo=`visits/${visit}/${key()}.png`;
  await db.query("insert into storage.objects(bucket_id,name) values('charm-private',$1)",[photo]);
  await db.query("select charm.attach_file('visits',$1,$2)",[visit,photo]);
  expect(await scalar("select count(*)::int from storage.objects where name=$1",[photo])).toBe(1);
  await asUser(b);expect(await scalar('select count(*)::int from storage.objects')).toBe(0);
  await expect(db.query("insert into storage.objects(bucket_id,name) values('charm-private',$1)",[photo+'x'])).rejects.toThrow();
  await db.exec('reset role;set role anon');expect(await scalar('select count(*)::int from storage.objects')).toBe(0);
 });
 it.skipIf(!inScheduledHours)('rejects invalid GPS, supports delayed idempotent batches and blocks other routes',async()=>{
  await asUser(a);const w=await scalar('select charm.start_workday()');
  await db.query("select charm.employee_location_consent(true,'test-policy')");await db.query('select charm.employee_location_sharing(true)');
  await expect(db.query('select charm.location_batch($1,null)',[w])).rejects.toThrow('invalid');
  expect(await scalar('select charm.start_workday()')).toBe(w);
  const visit=await scalar("select charm.start_visit($1,1,true,-1.2,36.8,8,'captured',null)",[key()]);
  const points=JSON.stringify([{submission_key:key(),latitude:-1.2,longitude:36.8,accuracy_m:8,recorded_at:new Date().toISOString()}]);
  expect(await scalar('select charm.location_batch($1,$2)',[w,points])).toBe(1);
  expect(await scalar('select charm.location_batch($1,$2)',[w,points])).toBe(1);
  expect(await scalar('select count(*)::int from charm.location_points')).toBe(1);
  await db.query("select charm.submit_visit_report($1,$2,'Discussed','follow-up','Positive','Bulk opportunity','Call client',(now() at time zone 'Africa/Nairobi')::date+1,2)",[key(),visit]);
  await db.query('select charm.end_workday($1)',[w]);
  await expect(db.query('select charm.location_batch($1,$2)',[w,JSON.stringify([{submission_key:key(),latitude:999,longitude:1,accuracy_m:8,recorded_at:new Date().toISOString()}])])).rejects.toThrow('locationConsentRequired');
  await asUser(b);expect(await scalar('select salesperson_id from charm.workdays')).toBe(3);await expect(db.query('select charm.location_batch($1,$2)',[w,points])).rejects.toThrow('forbidden');
 });
 it('blocks inactive accounts and unmapped authenticated users',async()=>{
  await db.exec('reset role;update charm.users set active=false where id=2');await asUser(a);
  expect(await scalar('select count(*)::int from charm.clients')).toBe(0);await expect(db.query('select charm.start_workday()')).rejects.toThrow('unauthorized');
  await asUser('00000000-0000-4000-8000-000000000099');expect(await scalar('select charm.actor()')).toBe(null);
  await expect(db.query("select charm.link_staff($1,$2,'a@test.invalid','A','admin')",[admin,a])).rejects.toThrow();
 });
 it('links legacy accounts only through the service role and preserves their ID and role',async()=>{
  await db.exec('reset role;update charm.users set active=true where id=2');
  const linkedName=await scalar('select name from charm.users where id=2');
  await db.exec('set role service_role');
  expect(await scalar("select charm.link_staff($1,$2,'a@test.invalid','Renamed','admin')",[admin,a])).toBe(2);
  await asUser(a);expect(await scalar('select role from charm.users')).toBe('salesperson');
  expect(await scalar('select name from charm.users')).toBe(linkedName);
  await db.exec('reset role;set role service_role');
  await expect(db.query("select charm.link_staff($1,$2,'admin@test.invalid','Admin','salesperson')",[admin,admin])).rejects.toThrow('forbidden');
 });
 it('edits staff securely without changing historical attribution and exposes exact admin profile metrics',async()=>{
  await asUser(a);await expect(db.query("select charm.update_staff(2,'Changed','0712345678','Nairobi','admin',true)")).rejects.toThrow('forbidden');
  await expect(db.query("select charm.staff_profile(2,'2026-11-01')")).rejects.toThrow('forbidden');
  await asUser(admin);
  await expect(db.query("select charm.update_staff(1,'Admin',null,null,'salesperson',true)")).rejects.toThrow('selfRoleChange');
  await expect(db.query("select charm.update_staff(1,'Admin',null,null,'admin',false)")).rejects.toThrow('selfRoleChange');
  await db.query("select charm.update_staff(2,'Updated salesperson','0712345678','Nairobi','salesperson',true)");
  const profile=await scalar("select charm.staff_profile(2,'2026-11-01')");
  expect(profile.person.id).toBe(2);expect(profile.person.name).toBe('Updated salesperson');expect(profile.person.phone).toBe('0712345678');
  expect(profile.person).not.toHaveProperty('password');expect(profile.person).not.toHaveProperty('remember_token');
  expect(profile.monthly_sales).toBe('49.30');expect(profile.lifetime_sales).toBe('49.30');expect(profile.outstanding).toBe('39.30');
  expect(profile.trend).toHaveLength(6);expect(profile.trend[5].sales).toBe('49.30');
  expect(await scalar('select salesperson_id from charm.orders where id=$1',[order])).toBe(2);
 });
 it('captures client coordinates only for the owner or administrator',async()=>{
  await asUser(b);await expect(db.query('select charm.set_client_location(1,-1.2,36.8,12)')).rejects.toThrow('forbidden');
  await asUser(a);await db.query('select charm.set_client_location(1,-1.2,36.8,12)');
  expect(await scalar('select latitude from charm.clients where id=1')).toBe('-1.2000000');
  await expect(db.query('select charm.set_client_location(1,999,36.8,12)')).rejects.toThrow('invalidLocation');
 });
 it('only admins can manage staff and nobody can deactivate or delete their own account',async()=>{
  await asUser(a);await expect(db.query("select charm.manage_staff(3,'delete')")).rejects.toThrow('forbidden');
  await asUser(admin);await expect(db.query("select charm.manage_staff(1,'delete')")).rejects.toThrow('cannotManageSelf');
  await expect(db.query("select charm.manage_staff(1,'deactivate')")).rejects.toThrow('cannotManageSelf');
  await expect(db.query("select charm.manage_staff(2,'anything')")).rejects.toThrow('invalid');
 });
 it('requires consent, records GPS exceptions, enforces one active visit and requires a unique complete report to close',async()=>{
  await asUser(a);
  await expect(db.query("select charm.start_visit($1,1,false,null,null,null,'failed','GPS denied')",[key()])).rejects.toThrow('consentRequired');
  const startKey=key();const failed=await scalar("select charm.start_visit($1,1,true,null,null,null,'failed','Browser location permission denied')",[startKey]);
  expect(await scalar("select charm.start_visit($1,1,true,null,null,null,'failed','Browser location permission denied')",[startKey])).toBe(failed);
  expect(await scalar('select gps_status from charm.visits where id=$1',[failed])).toBe('failed');
  expect(await scalar("select count(*)::int from charm.visit_exceptions where visit_id=$1 and kind='gps_failure'",[failed])).toBe(1);
  await expect(db.query("select charm.start_visit($1,1,true,-1.2,36.8,8,'captured',null)",[key()])).rejects.toThrow('activeVisitExists');
  await expect(db.query("select charm.submit_visit_report($1,$2,'','no-sale','Feedback','Opportunity','Call',(now() at time zone 'Africa/Nairobi')::date+1,2)",[key(),failed])).rejects.toThrow('reportIncomplete');
  await asUser(b);expect(await scalar('select count(*)::int from charm.visits')).toBe(0);expect(await scalar('select count(*)::int from charm.visit_exceptions')).toBe(0);expect(await scalar("select charm.visit_report_summary((now() at time zone 'Africa/Nairobi')::date,(now() at time zone 'Africa/Nairobi')::date,null,null,null,'daily')")).toEqual([]);await expect(db.query("select charm.visit_report_summary((now() at time zone 'Africa/Nairobi')::date,(now() at time zone 'Africa/Nairobi')::date,2,null,null,'daily')")).rejects.toThrow('forbidden');await expect(db.query("select charm.submit_visit_report($1,$2,'Discussed','no-sale','Feedback','Opportunity','Call',(now() at time zone 'Africa/Nairobi')::date+1,3)",[key(),failed])).rejects.toThrow('forbidden');await expect(db.query("select charm.override_visit_gps($1,-1.2,36.8,8,'not allowed')",[failed])).rejects.toThrow('forbidden');
  await asUser(a);const reportKey=key();
  await db.query("select charm.submit_visit_report($1,$2,'Discussed pricing','follow-up','Positive feedback','Bulk order','Send quotation',(now() at time zone 'Africa/Nairobi')::date+1,2)",[reportKey,failed]);
  expect(await scalar('select check_out_at is not null from charm.visits where id=$1',[failed])).toBe(true);
  await db.query("select charm.submit_visit_report($1,$2,'Discussed pricing','follow-up','Positive feedback','Bulk order','Send quotation',(now() at time zone 'Africa/Nairobi')::date+1,2)",[reportKey,failed]);
  await expect(db.query("select charm.submit_visit_report($1,$2,'Discussed pricing','follow-up','Positive feedback','Bulk order','Send quotation',(now() at time zone 'Africa/Nairobi')::date+1,2)",[key(),failed])).rejects.toThrow('visitAlreadyClosed');
  await expect(db.query('select charm.checkout_visit($1)',[failed])).rejects.toThrow();
  const network=await scalar("select charm.start_visit($1,1,true,null,null,null,'network_failed','Mobile data unavailable')",[key()]);
  expect(await scalar("select kind from charm.visit_exceptions where visit_id=$1",[network])).toBe('network_failure');
  await asUser(admin);await db.query("select charm.override_visit_gps($1,-1.2,36.8,8,'Field supervisor verified location')",[network]);expect(await scalar("select gps_status from charm.visits where id=$1",[network])).toBe('override');expect(await scalar("select count(*)::int from charm.audit_logs where entity='visits' and entity_id=$1 and action='gpsOverride'",[network])).toBe(1);
  await asUser(a);
  await db.query("select charm.submit_visit_report($1,$2,'Discussed','follow-up','Positive','Bulk opportunity','Call client',(now() at time zone 'Africa/Nairobi')::date+1,2)",[key(),network]);
  await asUser(admin);await expect(db.query('select charm.override_visit_gps($1,-1.2,36.8,8,\'audit\')',[failed])).rejects.toThrow('notFound');
  const daily=await scalar("select charm.visit_report_summary((now() at time zone 'Africa/Nairobi')::date,(now() at time zone 'Africa/Nairobi')::date,null,null,null,'daily')");
  expect(daily[0].completed).toBe(4);expect(daily[0].pending_reports).toBe(0);expect(daily[0].outcomes['follow-up']).toBe(3);
 });
 it('builds traceable management reports with freshness, versions and narrative fallback',async()=>{
  await asUser(a);
  const visit=await scalar("select charm.start_visit($1,1,true,-1.2,36.8,9,'captured',null)",[key()]);
  await db.query("select charm.submit_visit_report($1,$2,'Discussed quarterly supply','follow-up','Wants a larger pack','Bulk order opportunity','Send revised quotation',(now() at time zone 'Africa/Nairobi')::date+2,2)",[key(),visit]);
  await expect(db.query("select charm.refresh_management_report('daily',(now() at time zone 'Africa/Nairobi')::date,null,null)")).rejects.toThrow('forbidden');
  await asUser(admin);
  const first=await scalar("select charm.refresh_management_report('daily',(now() at time zone 'Africa/Nairobi')::date,null,null)");
  expect(first.cached).toBe(false);expect(first.report.version).toBe(1);expect(first.report.ai_status).toBe('pending');
  expect(first.report.snapshot.totals.visits).toBeGreaterThan(0);
  expect(first.report.snapshot.salespeople[0].outcomes['follow-up']).toBeGreaterThan(0);
  const second=await scalar("select charm.refresh_management_report('daily',(now() at time zone 'Africa/Nairobi')::date,null,null)");
  expect(second.cached).toBe(true);expect(second.report.version).toBe(1);
  const narrative={executiveSummary:'Factual summary',salespersonActivity:'Activity',customerIntelligence:'Customers',commercialOutcomes:'Orders',followUpPlan:'Plan',managementInsights:'Insights'};
  await expect(db.query("select charm.store_report_narrative($1,'{}'::jsonb,'test','template',null)",[first.report.id])).rejects.toThrow('invalid');
  await db.query("select charm.store_report_narrative($1,$2::jsonb,'deterministic','template','AI provider not configured')",[first.report.id,JSON.stringify(narrative)]);
  expect(await scalar('select ai_status from charm.management_reports where id=$1',[first.report.id])).toBe('template');
  await asUser(a);
  const fresh=await scalar("select charm.start_visit($1,1,true,-1.2,36.8,7,'captured',null)",[key()]);
  await db.query("select charm.submit_visit_report($1,$2,'Second customer discussion','order','Approved trial order','Repeat order likely','Deliver next week',(now() at time zone 'Africa/Nairobi')::date+3,2)",[key(),fresh]);
  await asUser(admin);
  expect(await scalar('select is_stale from charm.management_reports where id=$1',[first.report.id])).toBe(true);
  const third=await scalar("select charm.refresh_management_report('daily',(now() at time zone 'Africa/Nairobi')::date,null,null)");
  expect(third.cached).toBe(false);expect(third.report.version).toBe(2);expect(third.report.ai_status).toBe('pending');
  expect(await scalar('select is_stale from charm.management_reports where id=$1',[first.report.id])).toBe(false);
  expect(await scalar('select count(*)::int from charm.management_report_versions where report_id=$1',[first.report.id])).toBe(1);
  const weekly=await scalar("select charm.build_sales_report('weekly',(now() at time zone 'Africa/Nairobi')::date,null,null)");
  expect(weekly.periodStart).toBeTruthy();expect(weekly.periodEnd).toBeTruthy();expect(weekly.previous.totals).toBeTruthy();
 });
 it('deactivates and reactivates staff without changing ownership or financial history',async()=>{
  await asUser(admin);await db.query("select charm.manage_staff(2,'deactivate')");
  expect(await scalar('select active from charm.team_directory where id=2')).toBe(false);
  expect((await scalar("select charm.staff_profile(2,'2026-11-01')")).lifetime_sales).toBe('49.30');
  await asUser(a);expect(await scalar('select charm.actor()')).toBe(null);await expect(db.query('select charm.start_workday()')).rejects.toThrow('unauthorized');
  await asUser(admin);await db.query("select charm.manage_staff(2,'reactivate')");await asUser(a);expect(await scalar('select charm.actor()')).toBe(2);
 });
 it('deletes staff from the directory while retaining every historical record and blocking reactivation',async()=>{
  await asUser(admin);await db.query("select charm.manage_staff(2,'delete')");await db.query("select charm.manage_staff(2,'delete')");
  expect(await scalar('select count(*)::int from charm.team_directory where id=2')).toBe(0);
  expect(await scalar('select count(*)::int from charm.users where id=2')).toBe(1);
  expect(await scalar('select salesperson_id from charm.clients where id=1')).toBe(2);
  expect(await scalar('select salesperson_id from charm.orders where id=$1',[order])).toBe(2);
  const profile=await scalar("select charm.staff_profile(2,'2026-11-01')");expect(profile.lifetime_sales).toBe('49.30');expect(profile.outstanding).toBe('39.30');
  expect(await scalar("select count(*)::int from charm.audit_logs where action='staffDeleted' and entity_id=2")).toBe(1);
  await expect(db.query("select charm.manage_staff(2,'reactivate')")).rejects.toThrow('staffDeleted');
  await expect(db.query("select charm.update_staff(2,'Resurrect',null,null,'salesperson',true)")).rejects.toThrow('staffDeleted');
  await asUser(a);expect(await scalar('select charm.actor()')).toBe(null);expect(await scalar('select count(*)::int from charm.orders')).toBe(0);
 });
 it('enforces Nairobi work schedules, holiday exclusions, consent ownership and admin-only location views',async()=>{
  expect(await scalar("select charm.workforce_scheduled_day('2026-12-03'::date)")).toBe(true); // Thursday
  expect(await scalar("select charm.workforce_scheduled_day('2026-12-05'::date)")).toBe(true); // Saturday
  expect(await scalar("select charm.workforce_scheduled_day('2026-12-06'::date)")).toBe(false); // Sunday
  expect(await scalar("select to_char(charm.workforce_scheduled_end('2026-12-03'::date) at time zone 'UTC','HH24:MI')")).toBe('14:00');
  expect(await scalar("select to_char(charm.workforce_scheduled_end('2026-12-05'::date) at time zone 'UTC','HH24:MI')")).toBe('10:00');
  await asUser(admin);await db.query("select charm.workforce_calendar_save('2026-12-04','public_holiday','Test public holiday')");
  expect(await scalar("select charm.workforce_scheduled_day('2026-12-04'::date)")).toBe(false);
  await asUser(b);await db.query("select charm.employee_location_consent(true,'test-policy')");
  expect(await scalar("select charm.employee_workday_status() ->> 'location_consent'")).toBe('true');
  await db.query("select charm.employee_location_consent(false,'test-policy')");
  expect(await scalar("select charm.employee_workday_status() ->> 'location_consent'")).toBe('false');
  await expect(db.query('select charm.admin_live_sales_locations()')).rejects.toThrow('forbidden');
  await expect(db.query('select * from charm.employee_location_settings')).rejects.toThrow();
  await asUser(admin);expect(Array.isArray(await scalar('select charm.admin_live_sales_locations()'))).toBe(true);
 });
});
describe('frontend financial and localization contracts',()=>{
 it('uses exact cents without multiplying carton size',()=>{expect(cents('12.35')).toBe(1235n);expect(lineTotal('12.35',2)).toBe('24.70');expect(lineTotal('8.20',3)).toBe('24.60');expect(()=>cents('1.001')).toThrow();});
 it('provides English and Simplified Chinese for every defined interface key',()=>{for(const [key,value] of Object.entries(translations)){expect(value[0],key).toBeTruthy();expect(value[1],key).toBeTruthy();}});
});
