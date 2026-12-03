-- Above & Beyond — assessment app: full setup for a fresh Supabase project.
-- Table + policies + the public Storage bucket the app uploads to.

create extension if not exists "pgcrypto";

create table public.assessments (
  id                 uuid primary key default gen_random_uuid(),
  type               text not null,                 -- 'OT' | 'VBMAPP' | 'ABLLS'
  client_name        text,
  client_no          text,
  airtable_client_id text,
  usia               text,
  jenis_kelamin      text,
  diagnosis          text,
  asesor             text,
  assessment_date    text,
  test_round         int,
  total_score        numeric,
  max_score          numeric,
  kesimpulan         text,
  data               jsonb not null default '{}'::jsonb,
  file_path          text,
  report_docx_path   text,
  created_at         timestamptz not null default now()
);

create index on public.assessments (type);
create index on public.assessments (created_at desc);
create index on public.assessments (airtable_client_id);

alter table public.assessments enable row level security;

create policy "anon can read assessments" on public.assessments
  for select to anon using (true);
create policy "anon can insert assessments" on public.assessments
  for insert to anon with check (true);

-- Storage: public bucket for the per-entry Excel and Word files.
insert into storage.buckets (id, name, public)
values ('assessment-files', 'assessment-files', true)
on conflict (id) do nothing;

create policy "anon can upload assessment files" on storage.objects
  for insert to anon with check (bucket_id = 'assessment-files');
