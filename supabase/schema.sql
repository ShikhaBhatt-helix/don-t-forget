-- Run this once in Supabase: SQL Editor > New query > paste > Run.

create extension if not exists pgcrypto;

-- One row per browser/phone, identified by a cookie. No sign-in in v1.
create table if not exists devices (
  id uuid primary key,
  tz text not null default 'Asia/Kolkata',
  morning_time text not null default '09:00',
  evening_before boolean not null default true,
  evening_time text not null default '18:00',
  messages_used integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references devices(id) on delete cascade,
  source text not null check (source in ('text', 'audio')),
  original_text text,
  transcript text,
  summary text,
  language text,
  parsed jsonb,
  -- pending = waiting for the user's decision, saved = tasks created, note = kept as a note.
  -- Discarded messages are deleted, not hidden.
  status text not null default 'pending' check (status in ('pending', 'saved', 'note')),
  created_at timestamptz not null default now()
);
create index if not exists messages_device_idx on messages (device_id, status, created_at desc);

create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references devices(id) on delete cascade,
  message_id uuid references messages(id) on delete set null,
  title text not null,
  notes text,
  due_date date,
  due_time text,
  recurrence text,
  done boolean not null default false,
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists tasks_device_idx on tasks (device_id, done, due_date);

create table if not exists reminders (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references tasks(id) on delete cascade,
  device_id uuid not null references devices(id) on delete cascade,
  at timestamptz not null,
  sent boolean not null default false
);
create index if not exists reminders_due_idx on reminders (sent, at);

create table if not exists push_subscriptions (
  endpoint text primary key,
  device_id uuid not null references devices(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_device_idx on push_subscriptions (device_id);

create table if not exists waitlist (
  email text primary key,
  device_id uuid,
  created_at timestamptz not null default now()
);

-- Added in the Don't Forget redesign (safe to run again on an existing database):
-- sub-items for a task, and a note when the date still needs checking.
alter table tasks add column if not exists subtasks jsonb not null default '[]'::jsonb;
alter table tasks add column if not exists date_check text;

-- The app only talks to the database from the server with the service-role key.
-- Turn on row level security with no policies so the public anon key can read nothing.
alter table devices enable row level security;
alter table messages enable row level security;
alter table tasks enable row level security;
alter table reminders enable row level security;
alter table push_subscriptions enable row level security;
alter table waitlist enable row level security;

-- Let the server (service_role key) read and write the tables.
-- Needed on newer Supabase projects, where this is not granted automatically.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
