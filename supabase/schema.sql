-- =============================================================================
-- Above & Beyond — Session data app (clinical core)
-- Run once in the Supabase SQL editor. Additive: it does not touch the existing
-- `assessments` table used by the assessment app.
--
-- Access model: every table is locked to signed-in, ACTIVE staff. The first
-- account ever created becomes an active admin; every later account starts
-- inactive and sees nothing until an admin activates it on the Team page.
-- =============================================================================

create extension if not exists pgcrypto;
create schema if not exists private;

-- ── STAFF ────────────────────────────────────────────────────────────────────
create table public.staff (
  id         uuid primary key references auth.users (id) on delete cascade,
  full_name  text not null,
  email      text,
  role       text not null default 'therapist' check (role in ('therapist','supervisor','admin')),
  active     boolean not null default false,
  created_at timestamptz not null default now()
);

create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare first_user boolean;
begin
  select not exists (select 1 from public.staff) into first_user;
  insert into public.staff (id, full_name, email, role, active)
  values (new.id,
          coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)),
          new.email,
          case when first_user then 'admin' else 'therapist' end,
          first_user);
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create function private.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff where id = (select auth.uid()) and active);
$$;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff where id = (select auth.uid()) and active and role = 'admin');
$$;

grant usage on schema private to authenticated;
grant execute on function private.is_staff() to authenticated;
grant execute on function private.is_admin() to authenticated;

-- ── REPOSITORY (center-wide) ─────────────────────────────────────────────────
create table public.curricula (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  color       text not null default '#1E75BC',
  description text,
  created_at  timestamptz not null default now()
);

create table public.prompts (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique,
  name       text not null,
  color      text not null default '#718096',
  kind       text not null default 'prompt' check (kind in ('prompt','incorrect','independent')),
  sort_order int not null default 0
);

create table public.behavior_codes (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique,
  name       text not null,
  created_at timestamptz not null default now()
);

-- Reusable target templates
create table public.databank_targets (
  id                     uuid primary key default gen_random_uuid(),
  title                  text not null,
  curriculum_id          uuid references public.curricula (id) on delete set null,
  subcategory            text,                                 -- grouping inside a curriculum
  method                 text not null,
  clinical_description   text,
  simplified_description text,
  config                 jsonb not null default '{}'::jsonb,
  prompt_codes           jsonb not null default '[]'::jsonb,
  created_at             timestamptz not null default now()
);
create index on public.databank_targets (curriculum_id);

-- ── CLIENTS ──────────────────────────────────────────────────────────────────
create table public.clients (
  id                 uuid primary key default gen_random_uuid(),
  airtable_client_id text,
  client_no          text,
  full_name          text not null,
  nickname           text,
  date_of_birth      date,
  gender             text,
  status             text not null default 'active' check (status in ('pending','active','at_risk','assessment_only','on_hold','discharged')),
  date_admitted      date,
  date_discharged    date,
  note               text,
  profile            jsonb not null default '{}'::jsonb,   -- guardians, school, etc.
  created_at         timestamptz not null default now()
);
create index on public.clients (airtable_client_id);

create table public.client_staff (
  client_id uuid not null references public.clients (id) on delete cascade,
  staff_id  uuid not null references public.staff (id) on delete cascade,
  primary key (client_id, staff_id)
);
create index on public.client_staff (staff_id);

-- ── TARGETS ──────────────────────────────────────────────────────────────────
create table public.targets (
  id                     uuid primary key default gen_random_uuid(),
  client_id              uuid not null references public.clients (id) on delete cascade,
  curriculum_id          uuid references public.curricula (id) on delete set null,
  title                  text not null,
  method                 text not null check (method in
                           ('prompting','trial','percentage','frequency','duration','latency','interval','probe')),
  status                 text not null default 'pending' check (status in
                           ('pending','in_acquisition','paused','mastered','discontinued')),
  clinical_description   text,
  simplified_description text,
  config                 jsonb not null default '{}'::jsonb,  -- goal + success metric, per method
  prompt_codes           jsonb not null default '[]'::jsonb,  -- snapshot: [{code,name,color,kind}]
  track_behaviors        boolean not null default false,
  rec_rule               text not null default 'consecutive' check (rec_rule in ('total','consecutive','off')),
  rec_count              int not null default 2,
  maintenance            jsonb not null default '{"enabled":false,"every":7,"unit":"day"}'::jsonb,
  next_target_id         uuid references public.targets (id) on delete set null,  -- progression chain
  kind                   text not null default 'target' check (kind in ('target','group')),  -- a group holds items, no data
  group_id               uuid references public.targets (id) on delete cascade,              -- item of a grouped target
  introduced_at          date,
  paused_at              date,
  reintroduced_at        date,
  mastered_at            date,
  discontinued_at        date,
  created_at             timestamptz not null default now()
);
create index on public.targets (client_id, status);
create index on public.targets (curriculum_id);
create index on public.targets (next_target_id);
create index on public.targets (group_id);

create table public.phase_lines (
  id         uuid primary key default gen_random_uuid(),
  target_id  uuid not null references public.targets (id) on delete cascade,
  line_date  date not null,
  label      text not null
);
create index on public.phase_lines (target_id);

-- ── SESSIONS ─────────────────────────────────────────────────────────────────
create table public.sessions (
  id           uuid primary key default gen_random_uuid(),
  client_id    uuid not null references public.clients (id) on delete cascade,
  staff_id     uuid references public.staff (id) on delete set null,
  session_date date not null default current_date,
  status       text not null default 'in_progress' check (status in ('in_progress','completed')),
  started_at   timestamptz not null default now(),
  ended_at     timestamptz,
  note         text
);
create index on public.sessions (client_id, session_date);
create index on public.sessions (staff_id);

create table public.session_entries (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references public.sessions (id) on delete cascade,
  target_id   uuid not null references public.targets (id) on delete cascade,
  recorded    boolean not null default true,
  data        jsonb not null default '{}'::jsonb,   -- raw tallies / trials / timings
  value       numeric,                              -- headline metric, set when the session ends
  success     boolean,                              -- met the target's goal this session
  comment     text,
  updated_at  timestamptz not null default now(),
  unique (session_id, target_id)
);
create index on public.session_entries (target_id);

create table public.abc_records (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references public.clients (id) on delete cascade,
  session_id  uuid references public.sessions (id) on delete set null,
  staff_id    uuid references public.staff (id) on delete set null,
  occurred_at timestamptz not null default now(),
  antecedent  text,
  behavior    text,
  consequence text,
  reason      text
);
create index on public.abc_records (client_id);
create index on public.abc_records (session_id);
create index on public.abc_records (staff_id);

-- ── RECOMMENDATIONS ──────────────────────────────────────────────────────────
create table public.recommendations (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references public.clients (id) on delete cascade,
  target_id   uuid not null references public.targets (id) on delete cascade,
  session_id  uuid references public.sessions (id) on delete set null,
  kind        text not null check (kind in ('mastered','maintenance_failed','next_target')),
  from_status text not null,
  to_status   text not null,
  status      text not null default 'new' check (status in ('new','accepted','ignored')),
  decided_by  uuid references public.staff (id) on delete set null,
  decided_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index on public.recommendations (client_id, status);
create index on public.recommendations (target_id);
create index on public.recommendations (session_id);
create index on public.recommendations (decided_by);

-- ── REPORTS ──────────────────────────────────────────────────────────────────
create table public.reports (
  id           uuid primary key default gen_random_uuid(),
  client_id    uuid not null references public.clients (id) on delete cascade,
  title        text not null,
  date_from    date not null,
  date_to      date not null,
  status       text not null default 'draft' check (status in ('draft','published')),
  body         jsonb not null default '{}'::jsonb,  -- intro, closing, signer, target ids
  created_by   uuid references public.staff (id) on delete set null,
  published_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index on public.reports (client_id);
create index on public.reports (created_by);

-- ── ROW LEVEL SECURITY ───────────────────────────────────────────────────────
alter table public.staff enable row level security;

create policy staff_read on public.staff for select to authenticated
  using (id = (select auth.uid()) or (select private.is_staff()));
create policy staff_admin_update on public.staff for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

do $$
declare t text;
begin
  foreach t in array array[
    'curricula','prompts','behavior_codes','databank_targets','clients','client_staff',
    'targets','phase_lines','sessions','session_entries','abc_records','recommendations','reports']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy active_staff_all on public.%I for all to authenticated
         using ((select private.is_staff())) with check ((select private.is_staff()))', t);
  end loop;
end $$;

-- The clinical library (curricula, prompts, behavior codes, databank) is read by all
-- active staff but changed only by supervisors and admins.
create function private.is_spv() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff where id = (select auth.uid()) and active and role in ('supervisor','admin'));
$$;
grant execute on function private.is_spv() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['curricula','prompts','behavior_codes','databank_targets'] loop
    execute format('drop policy if exists active_staff_all on public.%I', t);
    execute format('create policy staff_read on public.%I for select to authenticated using ((select private.is_staff()))', t);
    execute format('create policy spv_insert on public.%I for insert to authenticated with check ((select private.is_spv()))', t);
    execute format('create policy spv_update on public.%I for update to authenticated using ((select private.is_spv())) with check ((select private.is_spv()))', t);
    execute format('create policy spv_delete on public.%I for delete to authenticated using ((select private.is_spv()))', t);
  end loop;
end $$;

-- ── STARTER DATA (generic ABA terms; edit freely in Repository) ──────────────
insert into public.prompts (code, name, color, kind, sort_order) values
  ('FP', 'Full Physical',    '#E53E3E', 'prompt',      1),
  ('PP', 'Partial Physical', '#F7941D', 'prompt',      2),
  ('M',  'Model',            '#D69E2E', 'prompt',      3),
  ('G',  'Gestural',         '#38A169', 'prompt',      4),
  ('Ve', 'Verbal',           '#319795', 'prompt',      5),
  ('Vi', 'Visual',           '#3182CE', 'prompt',      6),
  ('Ic', 'Incorrect',        '#A0AEC0', 'incorrect',   7),
  ('Id', 'Independent',      '#805AD5', 'independent', 8);

insert into public.curricula (name, color) values
  ('Manding', '#8DC63F'), ('Tacting', '#1E75BC'), ('Intraverbal', '#B83280'),
  ('Listener Responding', '#319795'), ('Imitation', '#D69E2E'), ('Play Skills', '#F7941D'),
  ('Social Skills', '#805AD5'), ('Emotions', '#D53F8C'), ('Behavior Reduction', '#E53E3E');

-- =============================================================================
-- Assessment link, priority program and binder (added December 2026).
-- Expects the assessment app's public.assessments table to exist (assessments_setup.sql).
-- =============================================================================
create table public.priority_programs (
  id              uuid primary key default gen_random_uuid(),
  client_id       uuid not null references public.clients (id) on delete cascade,
  assessment_id   uuid references public.assessments (id) on delete set null,
  assessment_date date,
  summary         text,
  note            text,
  signer          text,
  signer_title    text,
  status          text not null default 'draft' check (status in ('draft','published')),
  created_by      uuid references public.staff (id) on delete set null,
  published_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index on public.priority_programs (client_id);
create index on public.priority_programs (assessment_id);
create index on public.priority_programs (created_by);

create table public.priority_items (
  id                 uuid primary key default gen_random_uuid(),
  program_id         uuid not null references public.priority_programs (id) on delete cascade,
  client_id          uuid not null references public.clients (id) on delete cascade,
  curriculum_id      uuid references public.curricula (id) on delete set null,
  heading            text,
  databank_target_id uuid references public.databank_targets (id) on delete set null,
  title              text not null,
  goal               text not null,
  note               text,
  sort               int not null default 0,
  created_at         timestamptz not null default now()
);
create index on public.priority_items (program_id);
create index on public.priority_items (client_id);
create index on public.priority_items (curriculum_id);
create index on public.priority_items (databank_target_id);

-- Binder Part 1 is a quarter view of targets; these are its extra columns.
alter table public.targets add column priority_item_id uuid references public.priority_items (id) on delete set null;
alter table public.targets add column prompt_hierarchy text;
alter table public.targets add column expected_month date;
alter table public.targets add column binder_note text;
alter table public.targets add column maintained_at date;
create index on public.targets (priority_item_id);

create table public.probes (                         -- binder Part 5
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null references public.clients (id) on delete cascade,
  curriculum_id uuid references public.curricula (id) on delete set null,
  target_id     uuid references public.targets (id) on delete set null,
  priority_item_id uuid references public.priority_items (id) on delete set null,  -- probe of one priority goal
  title         text not null,
  probe_date    date not null default current_date,
  items         jsonb not null default '[]'::jsonb,   -- [{label, trials:[true|false|null x3], note}]
  note          text,
  created_by    uuid references public.staff (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index on public.probes (client_id);
create index on public.probes (curriculum_id);
create index on public.probes (target_id);
create index on public.probes (priority_item_id);
create index on public.probes (created_by);

create table public.caregiver_trainings (            -- binder Part 4
  id              uuid primary key default gen_random_uuid(),
  client_id       uuid not null references public.clients (id) on delete cascade,
  objective       text not null,
  definition      text,
  date_introduced date,
  date_met        date,
  note            text,
  created_by      uuid references public.staff (id) on delete set null,
  created_at      timestamptz not null default now()
);
create index on public.caregiver_trainings (client_id);
create index on public.caregiver_trainings (created_by);

alter table public.priority_programs enable row level security;
alter table public.priority_items enable row level security;
alter table public.probes enable row level security;
alter table public.caregiver_trainings enable row level security;

do $$
declare t text;
begin
  foreach t in array array['priority_programs','priority_items'] loop   -- supervisors write, staff read
    execute format('create policy staff_read on public.%I for select to authenticated using ((select private.is_staff()))', t);
    execute format('create policy spv_insert on public.%I for insert to authenticated with check ((select private.is_spv()))', t);
    execute format('create policy spv_update on public.%I for update to authenticated using ((select private.is_spv())) with check ((select private.is_spv()))', t);
    execute format('create policy spv_delete on public.%I for delete to authenticated using ((select private.is_spv()))', t);
  end loop;
  foreach t in array array['probes','caregiver_trainings'] loop
    execute format('create policy active_staff_all on public.%I for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()))', t);
  end loop;
end $$;

alter table public.assessments add column client_id uuid references public.clients (id) on delete set null;
create index on public.assessments (client_id);
create policy "staff can read assessments" on public.assessments for select to authenticated using ((select private.is_staff()));
create policy "staff can link assessments" on public.assessments for update to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
grant select, update on public.assessments to authenticated;

-- Intake forms (registration, reinforcer survey, M-CHAT results) uploaded as files.
create table public.client_documents (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references public.clients (id) on delete cascade,
  kind        text not null check (kind in ('registration','reinforcer','mchat','other')),
  title       text not null,
  file_path   text not null,
  file_name   text,
  doc_date    date not null default current_date,
  note        text,
  uploaded_by uuid references public.staff (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index on public.client_documents (client_id);
create index on public.client_documents (uploaded_by);
alter table public.client_documents enable row level security;
create policy active_staff_all on public.client_documents for all to authenticated
  using ((select private.is_staff())) with check ((select private.is_staff()));

-- Private bucket: these files hold family details, so only signed-in staff can reach them.
insert into storage.buckets (id, name, public) values ('client-docs', 'client-docs', false) on conflict (id) do nothing;
create policy "staff read client docs" on storage.objects for select to authenticated using (bucket_id = 'client-docs' and (select private.is_staff()));
create policy "staff upload client docs" on storage.objects for insert to authenticated with check (bucket_id = 'client-docs' and (select private.is_staff()));
create policy "staff delete client docs" on storage.objects for delete to authenticated using (bucket_id = 'client-docs' and (select private.is_staff()));

-- Assessments are filled in inside this app by signed-in staff.
create policy "staff can insert assessments" on public.assessments for insert to authenticated with check ((select private.is_staff()));
create policy "staff upload assessment files" on storage.objects for insert to authenticated with check (bucket_id = 'assessment-files' and (select private.is_staff()));

-- Clients: assessment-only children are visible to supervisors and admins only. (Opening a discharged file is limited in the app.)
drop policy if exists active_staff_all on public.clients;
create policy clients_select on public.clients for select to authenticated
  using ((select private.is_staff()) and (status <> 'assessment_only' or (select private.is_spv())));
create policy clients_insert on public.clients for insert to authenticated with check ((select private.is_staff()));
create policy clients_update on public.clients for update to authenticated
  using ((select private.is_staff()) and (status <> 'assessment_only' or (select private.is_spv())))
  with check ((select private.is_staff()));
create policy clients_delete on public.clients for delete to authenticated using ((select private.is_spv()));

-- Assessor role: same access as supervisor. New accounts can also be made by an admin through the add-staff edge function.
alter table public.staff drop constraint if exists staff_role_check;
alter table public.staff add constraint staff_role_check check (role in ('therapist','assessor','supervisor','admin'));
create or replace function private.is_spv() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff where id = (select auth.uid()) and active and role in ('assessor','supervisor','admin'));
$$;

-- Databank: no two targets in one curriculum with the same title once capitals, spaces and punctuation are ignored.
create unique index if not exists databank_targets_title_key on public.databank_targets (coalesce(curriculum_id::text, ''), lower(regexp_replace(title, '[^[:alnum:]]+', '', 'g')));

-- Caregiver training: the specific skills taught to the parent under each objective, [{ text, status: todo | practising | done }].
alter table public.caregiver_trainings add column if not exists specifics jsonb not null default '[]'::jsonb;

-- Several users at once: one open session per child, and one target per priority goal (items of a group excepted).
create unique index if not exists sessions_one_open_per_client on public.sessions (client_id) where status = 'in_progress';
create unique index if not exists targets_one_per_priority_item on public.targets (priority_item_id) where priority_item_id is not null and group_id is null;
