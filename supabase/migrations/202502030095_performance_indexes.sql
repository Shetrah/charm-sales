-- Performance indexes for the most frequently queried filter columns.
-- All are CREATE INDEX IF NOT EXISTS -- safe to apply multiple times.
-- None change data or existing schema; all are additive.
begin;

-- orders: the Records component filters by salesperson_id, status, and confirmed_at frequently
create index if not exists orders_salesperson_status
  on charm.orders (salesperson_id, status, id desc);
create index if not exists orders_status_id
  on charm.orders (status, id desc);
create index if not exists orders_confirmed_at
  on charm.orders (confirmed_at desc) where confirmed_at is not null;

-- payments: filtered by status and order_id in every payment list and verification
create index if not exists payments_status_order
  on charm.payments (status, order_id, id desc);
create index if not exists payments_order_id
  on charm.payments (order_id, id desc);
create index if not exists payments_received_at
  on charm.payments (received_at desc) where received_at is not null;

-- clients: filtered by salesperson_id on every client list load
create index if not exists clients_salesperson_lifecycle
  on charm.clients (salesperson_id, lifecycle_status, id desc);
create index if not exists clients_lifecycle_status
  on charm.clients (lifecycle_status, id desc);

-- visits: filtered by salesperson_id + date on attendance and field reports
create index if not exists visits_salesperson_checkin
  on charm.visits (salesperson_id, check_in_at desc);
create index if not exists visits_client_id
  on charm.visits (client_id, id desc);

-- plans (itineraries): status + salesperson + date are the main filters
create index if not exists plans_salesperson_status
  on charm.plans (salesperson_id, status, id desc);

-- expenses (travel requests): same filter pattern as plans
create index if not exists expenses_salesperson_status
  on charm.expenses (salesperson_id, status, id desc);

-- reports (work reports): status + salesperson + date
create index if not exists reports_salesperson_status
  on charm.reports (salesperson_id, status, date desc);
create index if not exists reports_date_status
  on charm.reports (date desc, status);

-- audit_logs: actor_id + created_at for per-user audit views; entity+id for record lookups
create index if not exists audit_logs_actor_created
  on charm.audit_logs (actor_id, created_at desc);
create index if not exists audit_logs_entity_id
  on charm.audit_logs (entity, entity_id, created_at desc);
create index if not exists audit_logs_created_at
  on charm.audit_logs (created_at desc);

-- users: employment_type filter used in work report and application pages
create index if not exists users_role_employment_active
  on charm.users (role, employment_type, active)
  where role = 'salesperson';

-- order_balances (view backed by orders+payments): the balance view is queried
-- with salesperson_id and balance>0 for outstanding reports
-- (view indexes are on underlying tables -- orders and payments above cover this)

-- finance_requests: status + required_date are the main admin filters
create index if not exists finance_requests_status_date
  on charm.finance_requests (status, required_date desc);
create index if not exists finance_requests_owner_status
  on charm.finance_requests (owner_id, status, id desc);

-- production_batches: status is the most common filter
create index if not exists production_batches_status_started
  on charm.production_batches (status, started_at desc);
create index if not exists production_batches_completed
  on charm.production_batches (completed_at desc) where completed_at is not null;

commit;
