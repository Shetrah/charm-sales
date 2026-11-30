import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
let step = 'boot';
const short = e => { console.log('ERR at step ' + step + ': ' + String(e?.message ?? e).slice(0, 200)); process.exit(1); };
process.on('uncaughtException', short);
process.on('unhandledRejection', short);
const db = new PGlite();
const auth = i => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
let n = 0; const key = () => `a0000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const q = async (sql, args = []) => (await db.query(sql, args)).rows;
const scalar = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0] ?? {})[0];
const as = async id => { await db.exec('reset role'); await db.query("select set_config('request.jwt.claim.sub',$1,false)", [auth(id)]); await db.exec('set role authenticated'); };
const go = async (label, sql, args = []) => { step = label; return scalar(sql, args); };

await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create table auth.users(id uuid primary key,email text);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to authenticated,anon;grant execute on function auth.uid() to authenticated,anon;
 create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text,unique(bucket_id,name));alter table storage.objects enable row level security;
 grant usage on schema storage to authenticated;grant select,insert,update,delete on storage.objects to authenticated;`);
step = 'migrations';
for (const f of readdirSync('supabase/migrations').sort()) await db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8'));
step = 'seed users';
for (const [i, role] of [[1, 'admin'], [2, 'salesperson'], [3, 'finance_officer']]) {
  await db.query('insert into auth.users values($1,$2)', [auth(i), `t${i}@x.invalid`]);
  await db.query("insert into charm.users(id,name,email,password,role) values($1,$2,$3,'test-only',$4)", [i, `P${i}`, `t${i}@x.invalid`, role]);
  await db.query('insert into charm.auth_accounts(auth_user_id,salesperson_id) values($1,$2)', [auth(i), i]);
}
step = 'dates';
const today = await scalar("select ((now() at time zone 'Africa/Nairobi')::date)::text");
const day = await scalar('select ($1::date+1)::text', [today]);
const due = await scalar('select ($1::date+7)::text', [day]);

step = 'officer config'; await as(3);
const account = await go('configure account', "select charm.finance_configure($1,'account',$2)", [key(), JSON.stringify({ name: 'Recon Bank', method: 'Bank' })]);
await go('configure opening', "select charm.finance_configure($1,'opening',$2)", [key(), JSON.stringify({ account_id: account, amount: '100000.00', reference: 'OPEN', confirmed: true })]);
await go('configure budget', "select charm.finance_configure($1,'budget',$2)", [key(), JSON.stringify({ category_id: 1, month: day.slice(0, 7) + '-01', amount: '100000.00' })]);

step = 'salesperson request'; await as(2);
const request = await go('save request', "select charm.finance_save_request($1,null,1,$2,'Field advance',$3,$4,null)", [key(), '80.00', day, due]);
await go('submit request', 'select charm.finance_submit_request($1)', [request]);

step = 'admin review'; await as(1);
await go('review', "select charm.finance_review_request($1,'approved',null,'80.00')", [request]);

step = 'officer disburse'; await as(3);
const path = `requests/${request}/payment/3/${key()}.pdf`;
await db.query("insert into storage.objects(bucket_id,name) values('charm-finance',$1)", [path]);
const proof = await go('attach proof', 'select charm.finance_attach_document($1,$2,$3)', [request, 'payment', path]);
const ledger = await go('disburse', "select charm.finance_disburse($1,$2,$3,'80.00','RECON-PAY-1',now(),$4,true)", [key(), request, account, proof]);

step = 'feed 1';
const feed1 = await go('register statements', "select charm.finance_register('statements',$1,$2,'',null,1)", [today, due]);
const mine = feed1.rows.filter(r => r.reference === 'RECON-PAY-1');
console.log('A. disbursement appears in reconciliation without manual entry: ' +
  JSON.stringify(mine.map(r => ({ source: r.source, status: r.status, account: r.account_name, kind: r.kind, direction: r.direction, amount: r.amount }))));

const line = await go('statement import', "select charm.finance_statement($1,$2,'recon-pay-1','out','80.00',$3)", [key(), account, today]);
step = 'link check';
const linked = await scalar('select ledger_id from charm.finance_statement_lines where id=$1', [line]);
const cashRow = await scalar("select id from charm.finance_ledger where reference='RECON-PAY-1'");
const feed2 = await scalar("select charm.finance_register('statements',$1,$2,'',null,1)", [today, due]);
const rows2 = feed2.rows.filter(r => r.reference === 'RECON-PAY-1');
console.log('B. identical bank line self-reconciles on import: ledger_id=' + linked + ' cashbookRow=' + cashRow + ' matches=' + (String(linked) === String(cashRow)));
console.log('   feed rows for that reference: ' + JSON.stringify(rows2.map(r => ({ source: r.source, status: r.status }))));

const other = await go('second import', "select charm.finance_statement($1,$2,'BANK-CHARGE-9','out','12.00',$3)", [key(), account, today]);
step = 'feed 3';
const feed3 = await scalar("select charm.finance_register('statements',$1,$2,'',null,1)", [today, due]);
console.log('C. unrecognised bank line stays as one unmatched imported row: ' +
  JSON.stringify(feed3.rows.filter(r => r.source === 'imported').map(r => ({ id: r.id, reference: r.reference, status: r.status }))) + ' inserted=' + other);
step = 'dup check';
const dup = await q('select count(*)::int c from charm.finance_ledger where reference=$1', ['RECON-PAY-1']);
console.log('D. no duplicate ledger row created by the import: ledger rows=' + dup[0].c);
const csv = await go('export', "select charm.finance_export('statements',$1,$2,'',null)", [today, due]);
const exportRows = Array.isArray(csv) ? csv : (csv?.rows ?? []);
console.log('E. export uses the same feed: rows=' + exportRows.length +
  ' references=' + JSON.stringify(exportRows.map(r => r.reference)));
await db.close();
