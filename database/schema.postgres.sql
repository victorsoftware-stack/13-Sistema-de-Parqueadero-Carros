-- ============================================================================
-- ParkFlow Pro - Production PostgreSQL 16+ Database Schema
-- Follows PostgreSQL & Supabase Best Practices:
--   * Lowercase identifiers & SQL-standard BIGINT GENERATED ALWAYS AS IDENTITY
--   * TIMESTAMPTZ for timezone-safe shift calculations (Day vs Night)
--   * NUMERIC(12,2) for exact financial precision (zero floating-point drift)
--   * Explicit B-Tree indexes on every foreign key
--   * Partial unique indexes preventing double-booked spots & duplicate plates
--   * Row-Level Security (RLS) enforcing Admin / Operator / Customer isolation
-- ============================================================================

begin;

-- 1. USERS & ROLES (RBAC)
create table if not exists users (
  id bigint generated always as identity primary key,
  email text not null unique,
  password_hash text not null,
  full_name text not null,
  phone text not null,
  document_id text not null unique,
  role text not null check (role in ('ADMIN', 'OPERATOR', 'CUSTOMER')),
  preferred_locale text not null default 'es' check (preferred_locale in ('es', 'en')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists users_role_active_idx
  on users (role)
  where is_active = true;

-- 2. SHIFT CONFIGURATIONS & TARIFFS (DAY vs NIGHT)
create table if not exists tariff_configs (
  id bigint generated always as identity primary key,
  vehicle_type text not null check (vehicle_type in ('SEDAN', 'SUV', 'PICKUP', 'HATCHBACK', 'EV', 'MOTORCYCLE')),
  day_hourly_rate numeric(12,2) not null check (day_hourly_rate >= 0),
  night_hourly_rate numeric(12,2) not null check (night_hourly_rate >= 0),
  night_flat_cap numeric(12,2) check (night_flat_cap is null or night_flat_cap >= 0),
  grace_minutes integer not null default 15 check (grace_minutes >= 0),
  billing_increment_minutes integer not null default 15 check (billing_increment_minutes in (1, 15, 30, 60)),
  day_start_hour smallint not null default 6 check (day_start_hour between 0 and 23),
  night_start_hour smallint not null default 18 check (night_start_hour between 0 and 23),
  currency_code text not null default 'USD',
  updated_by bigint references users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (vehicle_type)
);

create index if not exists tariff_configs_updated_by_idx on tariff_configs (updated_by);

-- 3. OPERATIONAL SHIFTS (TURNO DIURNO / TURNO NOCTURNO)
create table if not exists shifts (
  id bigint generated always as identity primary key,
  shift_type text not null check (shift_type in ('DAY', 'NIGHT')),
  operator_id bigint not null references users(id) on delete restrict,
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  opening_cash numeric(12,2) not null default 0.00 check (opening_cash >= 0),
  closing_cash numeric(12,2) check (closing_cash is null or closing_cash >= 0),
  expected_cash numeric(12,2) not null default 0.00,
  status text not null default 'OPEN' check (status in ('OPEN', 'CLOSED')),
  handover_notes text,
  created_at timestamptz not null default now()
);

create index if not exists shifts_operator_id_idx on shifts (operator_id);
create unique index if not exists shifts_single_open_idx
  on shifts (status)
  where status = 'OPEN';

-- 4. PARKING ZONES & SPOTS
create table if not exists parking_spots (
  id bigint generated always as identity primary key,
  code text not null unique, -- e.g. A-01, B-04, C-02
  zone text not null check (zone in ('A', 'B', 'C')),
  zone_label_es text not null,
  zone_label_en text not null,
  floor_level smallint not null default 1,
  spot_type text not null check (spot_type in ('STANDARD', 'COVERED', 'EV', 'VIP', 'ACCESSIBLE')),
  status text not null default 'AVAILABLE' check (status in ('AVAILABLE', 'OCCUPIED', 'RESERVED', 'MAINTENANCE')),
  notes text,
  updated_at timestamptz not null default now()
);

create index if not exists parking_spots_zone_status_idx on parking_spots (zone, status);

-- 5. VEHICLE OWNERS (CUSTOMERS / DRIVERS)
create table if not exists vehicle_owners (
  id bigint generated always as identity primary key,
  user_id bigint references users(id) on delete set null,
  full_name text not null,
  document_id text not null,
  phone text not null,
  email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists vehicle_owners_user_id_idx on vehicle_owners (user_id);
create index if not exists vehicle_owners_document_id_idx on vehicle_owners (document_id);

-- 6. VEHICLES (WITH PLATE & PHOTO)
create table if not exists vehicles (
  id bigint generated always as identity primary key,
  plate text not null unique, -- Always normalized UPPERCASE without spaces
  owner_id bigint not null references vehicle_owners(id) on delete restrict,
  brand text not null,
  model text not null,
  color text not null,
  vehicle_type text not null check (vehicle_type in ('SEDAN', 'SUV', 'PICKUP', 'HATCHBACK', 'EV', 'MOTORCYCLE')),
  image_url text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists vehicles_owner_id_idx on vehicles (owner_id);

-- 7. PARKING SESSIONS (ARRIVAL -> INSPECTION -> PAYMENT -> EXIT)
create table if not exists parking_sessions (
  id bigint generated always as identity primary key,
  ticket_code text not null unique, -- e.g. PKF-20261214-0001
  vehicle_id bigint not null references vehicles(id) on delete restrict,
  spot_id bigint not null references parking_spots(id) on delete restrict,
  entry_shift_id bigint not null references shifts(id) on delete restrict,
  exit_shift_id bigint references shifts(id) on delete restrict,
  checked_in_by bigint not null references users(id) on delete restrict,
  checked_out_by bigint references users(id) on delete restrict,
  entry_photo_url text not null,
  entry_time timestamptz not null default now(),
  exit_time timestamptz,
  entry_shift_type text not null check (entry_shift_type in ('DAY', 'NIGHT')),
  status text not null default 'PARKED' check (status in ('PARKED', 'PAID', 'COMPLETED', 'CANCELLED')),
  day_minutes integer not null default 0 check (day_minutes >= 0),
  night_minutes integer not null default 0 check (night_minutes >= 0),
  day_amount numeric(12,2) not null default 0.00,
  night_amount numeric(12,2) not null default 0.00,
  total_amount numeric(12,2) not null default 0.00,
  notes text,
  inspection_checklist jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Foreign key indexes (CRITICAL per Postgres best practices)
create index if not exists parking_sessions_vehicle_id_idx on parking_sessions (vehicle_id);
create index if not exists parking_sessions_spot_id_idx on parking_sessions (spot_id);
create index if not exists parking_sessions_entry_shift_id_idx on parking_sessions (entry_shift_id);
create index if not exists parking_sessions_exit_shift_id_idx on parking_sessions (exit_shift_id);
create index if not exists parking_sessions_checked_in_by_idx on parking_sessions (checked_in_by);
create index if not exists parking_sessions_checked_out_by_idx on parking_sessions (checked_out_by);

-- Partial unique indexes: enforce operational invariants at DB level!
-- 1) No vehicle can be parked twice simultaneously
create unique index if not exists parking_sessions_one_active_per_vehicle_idx
  on parking_sessions (vehicle_id)
  where status in ('PARKED', 'PAID');

-- 2) No parking spot can hold two active vehicles simultaneously
create unique index if not exists parking_sessions_one_active_per_spot_idx
  on parking_sessions (spot_id)
  where status in ('PARKED', 'PAID');

-- Partial index for fast active dashboard queries
create index if not exists parking_sessions_active_entry_time_idx
  on parking_sessions (entry_time desc)
  where status in ('PARKED', 'PAID');

-- 8. PAYMENTS & RECEIPTS
create table if not exists payments (
  id bigint generated always as identity primary key,
  receipt_number text not null unique, -- e.g. REC-20261214-0001
  session_id bigint not null references parking_sessions(id) on delete restrict,
  shift_id bigint not null references shifts(id) on delete restrict,
  processed_by bigint references users(id) on delete set null,
  amount numeric(12,2) not null check (amount >= 0),
  currency_code text not null default 'USD',
  method text not null check (method in ('CASH', 'CARD', 'TRANSFER', 'QR_DIGITAL')),
  payment_status text not null default 'COMPLETED' check (payment_status in ('COMPLETED', 'REFUNDED')),
  paid_at timestamptz not null default now(),
  reference_code text
);

create index if not exists payments_session_id_idx on payments (session_id);
create index if not exists payments_shift_id_idx on payments (shift_id);
create index if not exists payments_processed_by_idx on payments (processed_by);
create index if not exists payments_paid_at_idx on payments (paid_at desc);

-- 9. AUDIT LOGS
create table if not exists audit_logs (
  id bigint generated always as identity primary key,
  actor_user_id bigint references users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists audit_logs_actor_idx on audit_logs (actor_user_id);
create index if not exists audit_logs_created_at_idx on audit_logs (created_at desc);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES FOR PRODUCTION MULTI-ROLE ISOLATION
-- Expects session parameters: app.current_user_id and app.current_user_role
-- ============================================================================

alter table parking_sessions enable row level security;
alter table payments enable row level security;

create policy parking_sessions_staff_all on parking_sessions
  for all
  using (current_setting('app.current_user_role', true) in ('ADMIN', 'OPERATOR'));

create policy parking_sessions_customer_own on parking_sessions
  for select
  using (
    current_setting('app.current_user_role', true) = 'CUSTOMER'
    and exists (
      select 1
      from vehicles v
      join vehicle_owners vo on vo.id = v.owner_id
      where v.id = parking_sessions.vehicle_id
        and vo.user_id = nullif(current_setting('app.current_user_id', true), '')::bigint
    )
  );

create policy payments_staff_all on payments
  for all
  using (current_setting('app.current_user_role', true) in ('ADMIN', 'OPERATOR'));

create policy payments_customer_own on payments
  for select
  using (
    current_setting('app.current_user_role', true) = 'CUSTOMER'
    and exists (
      select 1
      from parking_sessions ps
      join vehicles v on v.id = ps.vehicle_id
      join vehicle_owners vo on vo.id = v.owner_id
      where ps.id = payments.session_id
        and vo.user_id = nullif(current_setting('app.current_user_id', true), '')::bigint
    )
  );

commit;
