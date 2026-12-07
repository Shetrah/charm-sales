import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readdirSync,readFileSync} from 'node:fs';
const db=new PGlite();
const admin='00000000-0000-4000-8000-000000000001',staff='00000000-0000-4000-8000-000000000002';
async function scalar(sql:string,params:unknown[]=[]):Promise<any>{const r=await db.query(sql,params);return Object.values(r.rows[0]??{})[0];}
async function asUser(id:string){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');}
beforeAll(async()=>{await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
create schema auth;create table auth.users(id uuid primary key,email text);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;
create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text,unique(bucket_id,name));alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;grant select,insert,update,delete on storage.objects to authenticated,anon;`);
for(const file of readdirSync('supabase/migrations').sort())await db.exec(readFileSync(`supabase/migrations/${file}`,'utf8'));
await db.exec(`insert into auth.users values('${admin}','admin@fixture.invalid'),('${staff}','staff@fixture.invalid');insert into charm.users(id,name,email,password,role) values(1,'Admin','admin@fixture.invalid','fixture','admin'),(2,'Staff','staff@fixture.invalid','fixture','salesperson');insert into charm.auth_accounts(auth_user_id,salesperson_id) values('${admin}',1),('${staff}',2);`);},60000);
afterAll(()=>db.close());
it('delegates production only, posts bottle conversion once and revokes access',async()=>{
 await asUser(staff);expect((await scalar('select charm.factory_access()')).write).toBe(false);await expect(db.query('select charm.factory_snapshot()')).rejects.toThrow('forbidden');
 await asUser(admin);const appointment=await scalar("select charm.factory_appoint(2,now(),now()+interval '1 hour','Factory cover')");
 const preform=await scalar("insert into charm.production_materials(code,name,category,base_unit,purchase_unit,purchase_to_base,warehouse_id,created_by) values('TEST-PF','Preform','other','unit','unit',1,(select id from charm.factory_warehouses where code='PF'),1) returning id");
 const bottle=await scalar("insert into charm.production_materials(code,name,category,base_unit,purchase_unit,purchase_to_base,warehouse_id,created_by) values('TEST-BT','Bottle','other','unit','unit',1,(select id from charm.factory_warehouses where code='BT'),1) returning id");
 await asUser(staff);expect((await scalar('select charm.factory_access()')).write).toBe(true);expect(await scalar('select charm.is_admin()')).toBe(false);
 const receipt='10000000-0000-4000-8000-000000000001';const received=await scalar("select charm.factory_receive($1,$2,100,'PURCHASE-1','LOT-1')",[receipt,preform]);expect(await scalar("select charm.factory_receive($1,$2,100,'PURCHASE-1','LOT-1')",[receipt,preform])).toBe(received);
 const plan=await scalar("select charm.factory_create_order($1,'bottle','stock',null,null,$2,$3,100,current_date,'Test conversion')",['10000000-0000-4000-8000-000000000002',preform,bottle]);
 await db.query("select charm.factory_advance($1,'approve')",[plan]);await db.query("select charm.factory_advance($1,'start')",[plan]);
 await db.query("select charm.factory_advance($1,'submit',$2,97,2,null,'One unused')",[plan,JSON.stringify({[preform]:99})]);
 await db.query("select charm.factory_advance($1,'release',null,null,null,null,'Inspection passed')",[plan]);await db.query("select charm.factory_advance($1,'receive')",[plan]);await expect(db.query("select charm.factory_advance($1,'receive')",[plan])).rejects.toThrow('invalidTransition');
 const snapshot=await scalar('select charm.factory_snapshot()');expect(Number(snapshot.materials.find((m:any)=>m.id===preform).stock)).toBe(1);expect(Number(snapshot.materials.find((m:any)=>m.id===bottle).stock)).toBe(97);
 await asUser(admin);await db.query('select charm.factory_revoke($1)',[appointment]);await asUser(staff);expect((await scalar('select charm.factory_access()')).write).toBe(false);await expect(db.query("select charm.factory_advance($1,'receive')",[plan])).rejects.toThrow('forbidden');
});
