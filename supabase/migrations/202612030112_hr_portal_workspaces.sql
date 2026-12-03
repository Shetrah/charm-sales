-- HR-owned people operations workspace. Employee identities and salary data
-- remain separate from login account creation in Admin User Management.
begin;

create or replace function charm.hr_operator() returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((select u.role='hr' and u.active from charm.users u where u.id=charm.actor()),false)
$$;
revoke all on function charm.hr_operator() from public,anon;
grant execute on function charm.hr_operator() to authenticated;

create table charm.hr_attendance_entries(
 id bigserial primary key,
 employee_id bigint not null references charm.payroll_employees(id),
 work_date date not null,
 status text not null check(status in ('present','partial','absent','leave','remote')),
 clock_in time,
 clock_out time,
 notes text not null default '',
 recorded_by bigint not null references charm.users(id),
 updated_at timestamptz not null default now(),
 unique(employee_id,work_date),
 check(clock_out is null or clock_in is null or clock_out>=clock_in)
);
create index hr_attendance_date_idx on charm.hr_attendance_entries(work_date desc,employee_id);

create table charm.hr_performance_reviews(
 id bigserial primary key,
 employee_id bigint not null references charm.payroll_employees(id),
 period date not null check(extract(day from period)=1),
 score numeric(5,2) check(score between 0 and 100),
 strengths text not null default '',
 improvements text not null default '',
 goals text not null default '',
 status text not null default 'draft' check(status in ('draft','submitted')),
 recorded_by bigint not null references charm.users(id),
 updated_at timestamptz not null default now(),
 unique(employee_id,period)
);

create table charm.hr_people_records(
 id bigserial primary key,
 employee_id bigint not null references charm.payroll_employees(id),
 record_type text not null check(record_type in ('reward','disciplinary')),
 event_date date not null,
 category text not null check(length(trim(category)) between 1 and 100),
 description text not null check(length(trim(description)) between 1 and 2000),
 action_taken text not null default '' check(length(action_taken)<=2000),
 recorded_by bigint not null references charm.users(id),
 created_at timestamptz not null default now()
);
create index hr_people_records_employee_idx on charm.hr_people_records(employee_id,event_date desc);

create table charm.hr_employment_contracts(
 id bigserial primary key,
 employee_id bigint not null references charm.payroll_employees(id),
 title text not null check(length(trim(title)) between 1 and 150),
 contract_type text not null check(contract_type in ('permanent','fixed_term','part_time','probation','internship')),
 starts_on date not null,
 ends_on date,
 status text not null default 'active' check(status in ('active','expired','terminated')),
 storage_path text,
 created_by bigint not null references charm.users(id),
 updated_at timestamptz not null default now(),
 check(ends_on is null or ends_on>=starts_on),
 check(storage_path is null or storage_path ~ ('^hr-contracts/'||id::text||'/[0-9a-f-]+[.]pdf$'))
);
create index hr_contracts_employee_idx on charm.hr_employment_contracts(employee_id,starts_on desc);

do $$ declare tab text; begin
 foreach tab in array array['hr_attendance_entries','hr_performance_reviews','hr_people_records','hr_employment_contracts'] loop
  execute format('alter table charm.%I enable row level security',tab);
  execute format('revoke all on charm.%I from public,anon,authenticated',tab);
  execute format('grant select on charm.%I to authenticated',tab);
  execute format('create policy %I on charm.%I for select to authenticated using(charm.hr_operator())',tab||'_hr_read',tab);
 end loop;
end $$;
drop policy if exists payroll_employees_hr_read on charm.payroll_employees;
create policy payroll_employees_hr_read on charm.payroll_employees for select to authenticated using(charm.hr_operator());
drop policy if exists payroll_slips_hr_read on charm.payroll_slips;
create policy payroll_slips_hr_read on charm.payroll_slips for select to authenticated using(charm.hr_operator());
drop policy if exists finance_accounts_hr_read on charm.finance_accounts;
create policy finance_accounts_hr_read on charm.finance_accounts for select to authenticated using(charm.hr_operator());
drop policy if exists finance_categories_hr_read on charm.finance_categories;
create policy finance_categories_hr_read on charm.finance_categories for select to authenticated using(charm.hr_operator());
drop policy if exists finance_payees_hr_read on charm.finance_payees;
create policy finance_payees_hr_read on charm.finance_payees for select to authenticated using(charm.hr_operator());
grant usage,select on sequence charm.hr_attendance_entries_id_seq,charm.hr_performance_reviews_id_seq,
 charm.hr_people_records_id_seq,charm.hr_employment_contracts_id_seq to authenticated;

create or replace function charm.hr_attendance_list(p_from date,p_to date,p_employee bigint default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not charm.hr_operator() then raise exception 'forbidden';end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>367 then raise exception 'invalid';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'employee_id',a.employee_id,'employee_name',e.full_name,
  'staff_code',e.employee_number,'attendance_on',a.work_date,'status',a.status,'clock_in',a.clock_in,'clock_out',a.clock_out,
  'hours',case when a.clock_in is not null and a.clock_out is not null then round(extract(epoch from(a.clock_out-a.clock_in))/3600,2) end,
  'notes',a.notes,'recorded_by',u.name) order by a.work_date desc,lower(e.full_name))
  from charm.hr_attendance_entries a join charm.payroll_employees e on e.id=a.employee_id
  join charm.users u on u.id=a.recorded_by where a.work_date between p_from and p_to and (p_employee is null or a.employee_id=p_employee)),'[]'::jsonb);
end$$;

create function charm.hr_attendance_save(p_key uuid,p_employee bigint,p_date date,p_status text,p_clock_in time,p_clock_out time,p_notes text)
returns bigint language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();old bigint;id bigint;
begin
 if not charm.hr_operator() then raise exception 'forbidden';end if;
 if p_employee is null or p_date is null or p_status is null or p_status not in ('present','partial','absent','leave','remote')
  or coalesce(length(p_notes),0)>1000 or (p_clock_out is not null and p_clock_in is not null and p_clock_out<p_clock_in)
  or not exists(select 1 from charm.payroll_employees where id=p_employee) then raise exception 'invalid';end if;
 old:=charm.claim(p_key,'hr_attendance_save',jsonb_build_array(p_employee,p_date,p_status,p_clock_in,p_clock_out,p_notes));if old is not null then return old;end if;
 insert into charm.hr_attendance_entries(employee_id,work_date,status,clock_in,clock_out,notes,recorded_by,updated_at)
 values(p_employee,p_date,p_status,p_clock_in,p_clock_out,coalesce(p_notes,''),a,now())
 on conflict(employee_id,work_date) do update set status=excluded.status,clock_in=excluded.clock_in,clock_out=excluded.clock_out,
 notes=excluded.notes,recorded_by=a,updated_at=now() returning charm.hr_attendance_entries.id into id;
 perform charm.audit('hrAttendanceRecorded','hr_attendance_entries',id,jsonb_build_object('employee_id',p_employee,'date',p_date,'status',p_status));
 return charm.finish(p_key,id);
end$$;

create function charm.hr_performance_list(p_from date,p_to date,p_employee bigint default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not charm.hr_operator() then raise exception 'forbidden';end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>367 then raise exception 'invalid';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'employee_id',r.employee_id,'employee_name',e.full_name,'staff_code',e.employee_number,
  'period',r.period,'score',r.score,'strengths',r.strengths,'improvements',r.improvements,'goals',r.goals,'status',r.status) order by r.period desc,lower(e.full_name))
  from charm.hr_performance_reviews r join charm.payroll_employees e on e.id=r.employee_id
  where r.period between date_trunc('month',p_from)::date and date_trunc('month',p_to)::date and (p_employee is null or r.employee_id=p_employee)),'[]'::jsonb);
end$$;

create function charm.hr_performance_save(p_key uuid,p_id bigint,p_employee bigint,p_period date,p_score numeric,p_strengths text,p_improvements text,p_goals text,p_status text)
returns bigint language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();old bigint;id bigint;
begin
 if not charm.hr_operator() then raise exception 'forbidden';end if;
 if p_employee is null or p_period is null or extract(day from p_period)<>1 or (p_score is not null and p_score not between 0 and 100)
  or p_status is null or p_status not in ('draft','submitted') or coalesce(length(p_strengths),0)>2000 or coalesce(length(p_improvements),0)>2000
  or coalesce(length(p_goals),0)>2000 or not exists(select 1 from charm.payroll_employees where id=p_employee) then raise exception 'invalid';end if;
 old:=charm.claim(p_key,'hr_performance_save',jsonb_build_array(p_id,p_employee,p_period,p_score,p_strengths,p_improvements,p_goals,p_status));if old is not null then return old;end if;
 if p_id is null then
  insert into charm.hr_performance_reviews(employee_id,period,score,strengths,improvements,goals,status,recorded_by)
  values(p_employee,p_period,p_score,coalesce(p_strengths,''),coalesce(p_improvements,''),coalesce(p_goals,''),p_status,a) returning charm.hr_performance_reviews.id into id;
 else
  update charm.hr_performance_reviews set employee_id=p_employee,period=p_period,score=p_score,strengths=coalesce(p_strengths,''),
   improvements=coalesce(p_improvements,''),goals=coalesce(p_goals,''),status=p_status,recorded_by=a,updated_at=now()
   where charm.hr_performance_reviews.id=p_id returning charm.hr_performance_reviews.id into id;
  if id is null then raise exception 'notFound';end if;
 end if;
 perform charm.audit('hrPerformanceReviewSaved','hr_performance_reviews',id,jsonb_build_object('employee_id',p_employee,'period',p_period,'status',p_status));
 return charm.finish(p_key,id);
exception when unique_violation then raise exception 'hrReviewAlreadyExists';
end$$;

create function charm.hr_people_records_list(p_from date,p_to date,p_employee bigint default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not charm.hr_operator() then raise exception 'forbidden';end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>367 then raise exception 'invalid';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'employee_id',r.employee_id,'employee_name',e.full_name,'staff_code',e.employee_number,
  'record_type',r.record_type,'event_date',r.event_date,'category',r.category,'description',r.description,'action_taken',r.action_taken,'recorded_by',u.name)
  order by r.event_date desc,lower(e.full_name)) from charm.hr_people_records r join charm.payroll_employees e on e.id=r.employee_id
  join charm.users u on u.id=r.recorded_by where r.event_date between p_from and p_to and (p_employee is null or r.employee_id=p_employee)),'[]'::jsonb);
end$$;

create function charm.hr_people_record_save(p_key uuid,p_id bigint,p_employee bigint,p_type text,p_date date,p_category text,p_description text,p_action text)
returns bigint language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();old bigint;id bigint;
begin
 if not charm.hr_operator() then raise exception 'forbidden';end if;
 if p_employee is null or p_type is null or p_type not in ('reward','disciplinary') or p_date is null or coalesce(length(trim(p_category)),0) not between 1 and 100
  or coalesce(length(trim(p_description)),0) not between 1 and 2000 or coalesce(length(p_action),0)>2000
  or not exists(select 1 from charm.payroll_employees where id=p_employee) then raise exception 'invalid';end if;
 old:=charm.claim(p_key,'hr_people_record_save',jsonb_build_array(p_id,p_employee,p_type,p_date,p_category,p_description,p_action));if old is not null then return old;end if;
 if p_id is null then
  insert into charm.hr_people_records(employee_id,record_type,event_date,category,description,action_taken,recorded_by)
  values(p_employee,p_type,p_date,trim(p_category),trim(p_description),coalesce(p_action,''),a) returning charm.hr_people_records.id into id;
 else
  update charm.hr_people_records set employee_id=p_employee,record_type=p_type,event_date=p_date,category=trim(p_category),
   description=trim(p_description),action_taken=coalesce(p_action,''),recorded_by=a where charm.hr_people_records.id=p_id
   returning charm.hr_people_records.id into id;
  if id is null then raise exception 'notFound';end if;
 end if;
 perform charm.audit('hrPeopleRecordSaved','hr_people_records',id,jsonb_build_object('employee_id',p_employee,'record_type',p_type));
 return charm.finish(p_key,id);
end$$;

create function charm.hr_contract_list() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not charm.hr_operator() then raise exception 'forbidden';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'employee_id',c.employee_id,'employee_name',e.full_name,'staff_code',e.employee_number,
  'title',c.title,'contract_type',c.contract_type,'starts_on',c.starts_on,'ends_on',c.ends_on,'status',c.status,'storage_path',c.storage_path)
  order by c.starts_on desc,lower(e.full_name)) from charm.hr_employment_contracts c join charm.payroll_employees e on e.id=c.employee_id),'[]'::jsonb);
end$$;

create function charm.hr_contract_save(p_id bigint,p_data jsonb) returns bigint language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();id bigint;employee bigint:=(p_data->>'employee_id')::bigint;starts date:=(p_data->>'starts_on')::date;ends date:=nullif(p_data->>'ends_on','')::date;
 title_value text:=trim(coalesce(p_data->>'title',''));type_value text:=p_data->>'contract_type';status_value text:=coalesce(p_data->>'status','active');
begin
 if not charm.hr_operator() then raise exception 'forbidden';end if;
 if employee is null or starts is null or length(title_value) not between 1 and 150 or type_value is null or type_value not in ('permanent','fixed_term','part_time','probation','internship')
  or status_value not in ('active','expired','terminated') or (ends is not null and ends<starts)
  or not exists(select 1 from charm.payroll_employees where id=employee) then raise exception 'invalid';end if;
 if p_id is null then
  insert into charm.hr_employment_contracts(employee_id,title,contract_type,starts_on,ends_on,status,created_by)
  values(employee,title_value,type_value,starts,ends,status_value,a) returning charm.hr_employment_contracts.id into id;
 else
  update charm.hr_employment_contracts set employee_id=employee,title=title_value,contract_type=type_value,starts_on=starts,ends_on=ends,status=status_value,updated_at=now()
  where charm.hr_employment_contracts.id=p_id returning charm.hr_employment_contracts.id into id;
  if id is null then raise exception 'notFound';end if;
 end if;
 perform charm.audit('hrEmploymentContractSaved','hr_employment_contracts',id,jsonb_build_object('employee_id',employee,'contract_type',type_value));
 return id;
end$$;

create function charm.hr_contract_attach(p_id bigint,p_path text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not charm.hr_operator() or p_path !~ ('^hr-contracts/'||p_id::text||'/[0-9a-f-]+[.]pdf$')
  or not exists(select 1 from storage.objects where bucket_id='charm-private' and name=p_path) then raise exception 'forbidden';end if;
 update charm.hr_employment_contracts set storage_path=p_path,updated_at=now() where id=p_id;
 if not found then raise exception 'notFound';end if;
end$$;

-- The HR portal uploads signed contract PDFs to the existing private bucket.
 update storage.buckets set file_size_limit=10485760,
 allowed_mime_types=array['image/jpeg','image/png','image/webp','application/pdf'] where id='charm-private';
create policy hr_contract_files_delete on storage.objects for delete to authenticated
 using(bucket_id='charm-private' and charm.hr_operator() and name ~ '^hr-contracts/[0-9]+/[0-9a-f-]+[.]pdf$');
create policy hr_contract_files_read on storage.objects for select to authenticated
 using(bucket_id='charm-private' and charm.hr_operator() and name ~ '^hr-contracts/[0-9]+/[0-9a-f-]+[.]pdf$');
create policy hr_contract_files_insert on storage.objects for insert to authenticated
 with check(bucket_id='charm-private' and charm.hr_operator() and name ~ '^hr-contracts/[0-9]+/[0-9a-f-]+[.]pdf$');

create or replace function charm.finance_metadata() returns jsonb language plpgsql stable security definer set search_path='' as $$begin
 perform charm.require_actor();return jsonb_build_object(
 'categories',(select coalesce(jsonb_agg(to_jsonb(c) order by name),'[]') from charm.finance_categories c where active),
 'departments',(select coalesce(jsonb_agg(to_jsonb(c) order by name),'[]') from charm.finance_departments c where active),
 'accounts',(select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('balance',(select coalesce(sum(case when direction='in' then amount else -amount end),0)::text from charm.finance_cashbook where account_id=c.id)) order by name),'[]') from charm.finance_accounts c where active and (charm.finance_reader() or charm.hr_operator())),
 'refund_accounts',(select coalesce(jsonb_agg(to_jsonb(c) order by name),'[]') from charm.finance_accounts c where active),
 'payees',(select coalesce(jsonb_agg(to_jsonb(c) order by name),'[]') from charm.finance_payees c where staff_id=charm.actor() or charm.finance_reader()),
 'staff',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'active',active) order by name),'[]') from charm.users where charm.finance_reader()));
end$$;

revoke all on function charm.hr_attendance_list(date,date,bigint),charm.hr_attendance_save(uuid,bigint,date,text,time,time,text),
 charm.hr_performance_list(date,date,bigint),charm.hr_performance_save(uuid,bigint,bigint,date,numeric,text,text,text,text),
 charm.hr_people_records_list(date,date,bigint),charm.hr_people_record_save(uuid,bigint,bigint,text,date,text,text,text),
 charm.hr_contract_list(),charm.hr_contract_save(bigint,jsonb),charm.hr_contract_attach(bigint,text) from public,anon;
grant execute on function charm.hr_attendance_list(date,date,bigint),charm.hr_attendance_save(uuid,bigint,date,text,time,time,text),
 charm.hr_performance_list(date,date,bigint),charm.hr_performance_save(uuid,bigint,bigint,date,numeric,text,text,text,text),
 charm.hr_people_records_list(date,date,bigint),charm.hr_people_record_save(uuid,bigint,bigint,text,date,text,text,text),
 charm.hr_contract_list(),charm.hr_contract_save(bigint,jsonb),charm.hr_contract_attach(bigint,text) to authenticated;

-- Payroll employee and slip lists are callable by HR, Finance and Admin. Salary
-- mutations use validated HR-only implementations; the legacy unchecked entry
-- points remain revoked by migration 111. Finance/Cashier retain disbursement.
create or replace function charm.payroll_employees() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not (charm.hr_operator() or charm.finance_reader()) then raise exception 'forbidden';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'name',e.full_name,'staff_code',e.employee_number,'department',e.department,'position',e.position,
 'email',e.email,'phone',e.phone,'national_id',e.national_id,'employment_type',e.employment_type,'active',e.status='active','status',e.status,'hire_date',e.hire_date,
 'salary_amount',e.basic_salary::text,'salary_allowances',e.allowances::text,'salary_deductions',e.deductions::text,'kra_pin',e.kra_pin,'nssf_number',e.nssf_number,
 'sha_number',e.sha_number,'bank_name',e.bank_name,'bank_account',e.bank_account,'notes',e.notes) order by lower(e.full_name)) from charm.payroll_employees e),'[]'::jsonb);
end$$;
create or replace function charm.payroll_slips(p_period date) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not (charm.hr_operator() or charm.finance_reader()) then raise exception 'forbidden';end if;
 if p_period is null or extract(day from p_period)<>1 then raise exception 'invalid';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'employee_id',s.employee_id,'employee_name',e.full_name,'staff_code',e.employee_number,
 'department',e.department,'period',s.period,'basic_salary',s.basic_salary::text,'allowances',s.allowances::text,'deductions',s.deductions::text,'net_pay',s.net_pay::text,
 'status',s.status,'created_by',s.created_by,'created_at',s.created_at,'paid_by',s.paid_by,'paid_on',s.paid_on,'account_id',s.account_id,'account_name',acc.name,
 'payment_reference',s.payment_reference) order by lower(e.full_name)) from charm.payroll_slips s join charm.payroll_employees e on e.id=s.employee_id
 left join charm.finance_accounts acc on acc.id=s.account_id where s.period=p_period),'[]'::jsonb);
end$$;
create or replace function charm.payroll_payment_history(p_month date) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not (charm.hr_operator() or charm.finance_reader()) then raise exception 'forbidden';end if;
 if p_month is null or extract(day from p_month)<>1 then raise exception 'invalid';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'employee_id',s.employee_id,'employee_name',e.full_name,'staff_code',e.employee_number,
 'department',e.department,'period',s.period,'basic_salary',s.basic_salary::text,'allowances',s.allowances::text,'deductions',s.deductions::text,'net_pay',s.net_pay::text,
 'status',s.status,'created_by',s.created_by,'created_at',s.created_at,'paid_by',s.paid_by,'paid_on',s.paid_on,'account_id',s.account_id,'account_name',acc.name,
 'payment_reference',s.payment_reference) order by s.paid_on desc,lower(e.full_name)) from charm.payroll_slips s join charm.payroll_employees e on e.id=s.employee_id
 left join charm.finance_accounts acc on acc.id=s.account_id where s.status='paid' and s.paid_on>=p_month and s.paid_on<(p_month+interval '1 month')::date),'[]'::jsonb);
end$$;
create or replace function charm.payroll_employee_save(p_key uuid,p_id bigint,p_data jsonb) returns bigint language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();old bigint;id bigint;basic numeric;allowance numeric;deduct numeric;name_value text:=trim(coalesce(p_data->>'name',''));department_value text:=trim(coalesce(p_data->>'department',''));
begin
 if not charm.hr_operator() then raise exception 'forbidden';end if;
 old:=charm.claim(p_key,'payroll_employee_save',jsonb_build_array(p_id,p_data));if old is not null then return old;end if;
 if length(name_value) not between 1 and 200 or length(department_value) not between 1 and 200
 or length(coalesce(p_data->>'employee_number',''))>80 or length(coalesce(p_data->>'position',''))>120 or length(coalesce(p_data->>'email',''))>200
 or length(coalesce(p_data->>'phone',''))>40 or length(coalesce(p_data->>'national_id',''))>80
 or coalesce(p_data->>'status','active') not in ('active','inactive','suspended')
 or coalesce(p_data->>'employment_type','permanent') not in ('permanent','contract','casual','intern','part_time')
 or coalesce(p_data->>'basic_salary','') !~ '^[0-9]{1,10}([.][0-9]{1,2})?$'
 or coalesce(p_data->>'allowances','0') !~ '^[0-9]{1,10}([.][0-9]{1,2})?$'
 or coalesce(p_data->>'deductions','0') !~ '^[0-9]{1,10}([.][0-9]{1,2})?$' then raise exception 'invalid';end if;
 basic:=(p_data->>'basic_salary')::numeric;allowance:=coalesce(p_data->>'allowances','0')::numeric;deduct:=coalesce(p_data->>'deductions','0')::numeric;
 if basic<=0 or allowance<0 or deduct<0 or basic+allowance<=deduct then raise exception 'invalidMoney';end if;
 if p_id is null then
  insert into charm.payroll_employees(employee_number,full_name,department,position,email,phone,national_id,employment_type,status,hire_date,basic_salary,allowances,deductions,kra_pin,nssf_number,sha_number,bank_name,bank_account,notes,created_by,updated_by)
  values(nullif(trim(p_data->>'employee_number'),''),name_value,department_value,coalesce(p_data->>'position',''),coalesce(p_data->>'email',''),coalesce(p_data->>'phone',''),coalesce(p_data->>'national_id',''),coalesce(p_data->>'employment_type','permanent'),coalesce(p_data->>'status','active'),nullif(p_data->>'hire_date','')::date,basic,allowance,deduct,coalesce(p_data->>'kra_pin',''),coalesce(p_data->>'nssf_number',''),coalesce(p_data->>'sha_number',''),coalesce(p_data->>'bank_name',''),coalesce(p_data->>'bank_account',''),coalesce(p_data->>'notes',''),a,a) returning payroll_employees.id into id;
 else
  update charm.payroll_employees set employee_number=nullif(trim(p_data->>'employee_number'),''),full_name=name_value,department=department_value,position=coalesce(p_data->>'position',''),email=coalesce(p_data->>'email',''),phone=coalesce(p_data->>'phone',''),national_id=coalesce(p_data->>'national_id',''),employment_type=coalesce(p_data->>'employment_type','permanent'),status=coalesce(p_data->>'status','active'),hire_date=nullif(p_data->>'hire_date','')::date,basic_salary=basic,allowances=allowance,deductions=deduct,kra_pin=coalesce(p_data->>'kra_pin',''),nssf_number=coalesce(p_data->>'nssf_number',''),sha_number=coalesce(p_data->>'sha_number',''),bank_name=coalesce(p_data->>'bank_name',''),bank_account=coalesce(p_data->>'bank_account',''),notes=coalesce(p_data->>'notes',''),updated_by=a,updated_at=now()
  where payroll_employees.id=p_id returning payroll_employees.id into id;if id is null then raise exception 'notFound';end if;
 end if;
 perform charm.audit(case when p_id is null then 'payrollEmployeeAdded' else 'payrollEmployeeUpdated' end,'payroll_employees',id,jsonb_build_object('name',name_value,'department',department_value));
 return charm.finish(p_key,id);
exception when unique_violation then raise exception 'payrollEmployeeNumberExists';
end$$;
create or replace function charm.payroll_save(p_key uuid,p_id bigint,p_employee bigint,p_period date,p_basic text,p_allowances text,p_deductions text) returns bigint language plpgsql security definer set search_path='' as $$
declare a bigint:=charm.require_actor();old bigint;basic numeric;allowance numeric;deduct numeric;id bigint;
begin
 if not charm.hr_operator() then raise exception 'forbidden';end if;
 old:=charm.claim(p_key,'payroll_save',jsonb_build_array(p_id,p_employee,p_period,p_basic,p_allowances,p_deductions));if old is not null then return old;end if;
 if p_employee is null or p_period is null or extract(day from p_period)<>1 or p_basic !~ '^[0-9]{1,10}([.][0-9]{1,2})?$'
 or coalesce(p_allowances,'0') !~ '^[0-9]{1,10}([.][0-9]{1,2})?$' or coalesce(p_deductions,'0') !~ '^[0-9]{1,10}([.][0-9]{1,2})?$' then raise exception 'invalidMoney';end if;
 basic:=p_basic::numeric;allowance:=coalesce(p_allowances,'0')::numeric;deduct:=coalesce(p_deductions,'0')::numeric;
 if basic<=0 or allowance<0 or deduct<0 or basic+allowance<=deduct or not exists(select 1 from charm.payroll_employees where id=p_employee and status='active') then raise exception 'invalid';end if;
 if p_id is null then
  begin insert into charm.payroll_slips(employee_id,period,basic_salary,allowances,deductions,created_by) values(p_employee,p_period,basic,allowance,deduct,a) returning payroll_slips.id into id;
  exception when unique_violation then raise exception 'payrollExists';end;
 else
  update charm.payroll_slips set basic_salary=basic,allowances=allowance,deductions=deduct where payroll_slips.id=p_id and status='pending' returning payroll_slips.id into id;
  if id is null then raise exception 'financeLocked';end if;
 end if;
 perform charm.audit('payrollPrepared','payroll_slips',id,jsonb_build_object('employee_id',p_employee,'period',p_period,'net_pay',basic+allowance-deduct));return charm.finish(p_key,id);
end$$;

revoke all on function charm.payroll_employees(),charm.payroll_slips(date),charm.payroll_payment_history(date),
 charm.payroll_employee_save(uuid,bigint,jsonb),charm.payroll_save(uuid,bigint,bigint,date,text,text,text) from public,anon;
grant execute on function charm.payroll_employees(),charm.payroll_slips(date),charm.payroll_payment_history(date),
 charm.payroll_employee_save(uuid,bigint,jsonb),charm.payroll_save(uuid,bigint,bigint,date,text,text,text) to authenticated;

-- Migration 111's wrapper allowed Finance to mark payments. Replace with the
-- trusted original implementation but add an explicit Finance/Cashier gate.
create or replace function charm.payroll_mark_paid(p_key uuid,p_id bigint,p_account bigint,p_reference text,p_paid_on date)
returns bigint language plpgsql security definer set search_path='' as $$
begin
 if not (charm.finance_role() in ('finance_officer','cashier') and charm.actor() is not null) then raise exception 'forbidden';end if;
 return charm.payroll_mark_paid_unchecked(p_key,p_id,p_account,p_reference,p_paid_on);
end$$;
revoke all on function charm.payroll_mark_paid(uuid,bigint,bigint,text,date) from public,anon;
grant execute on function charm.payroll_mark_paid(uuid,bigint,bigint,text,date) to authenticated;
revoke all on function charm.payroll_employee_save(uuid,bigint,jsonb),charm.payroll_save(uuid,bigint,bigint,date,text,text,text) from public,anon;
grant execute on function charm.payroll_employee_save(uuid,bigint,jsonb),charm.payroll_save(uuid,bigint,bigint,date,text,text,text) to authenticated;

notify pgrst,'reload schema';
commit;
