-- Classifier Research Web v3 — local PaddleOCR + Supabase
-- Supabase PostgreSQL schema. Apply in the Supabase SQL editor.
create extension if not exists pgcrypto;

do $$ begin
  create type public.user_role as enum ('admin', 'editor', 'viewer');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.corpus_source_type as enum ('textbook', 'activity_book', 'teacher_guide', 'dictionary');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.job_status as enum ('queued', 'running', 'succeeded', 'failed', 'cancelled');
exception when duplicate_object then null; end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  role public.user_role not null default 'viewer',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.is_editor()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('admin','editor')); $$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'); $$;

create table if not exists public.curriculum_quantifiers (
  id uuid primary key default gen_random_uuid(),
  classifier text not null unique,
  is_active boolean not null default true,
  notes text not null default '',
  created_at timestamptz not null default now()
);

-- One quantifier can be taught in multiple grade/unit combinations.
create table if not exists public.curriculum_points (
  id uuid primary key default gen_random_uuid(),
  quantifier_id uuid not null references public.curriculum_quantifiers(id) on delete cascade,
  grade text not null,
  unit_name text not null,
  source_file text not null default '',
  reviewer_note text not null default '',
  created_at timestamptz not null default now(),
  unique (quantifier_id, grade, unit_name)
);

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  source_type public.corpus_source_type not null,
  grade text not null default '',
  title text not null,
  edition text not null default 'KSSR（增订版）',
  original_filename text not null,
  -- The original PDF stays on the researcher's local OCR computer; only metadata is stored here.
  local_pdf_present boolean not null default false,
  local_pdf_filename text not null default '',
  pdf_sha256 text not null default '',
  page_count integer not null default 0,
  ocr_page_count integer not null default 0,
  status text not null default 'uploaded',
  -- Original v10 / legacy table ID, used to reconnect imported unit-range rows.
  legacy_doc_id text not null default '',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.textbook_unit_ranges (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  start_pdf_page integer not null check (start_pdf_page >= 1),
  end_pdf_page integer not null check (end_pdf_page >= start_pdf_page),
  unit_name text not null,
  legacy_range_id text not null default '',
  created_at timestamptz not null default now(),
  unique (document_id, start_pdf_page, end_pdf_page)
);
create unique index if not exists idx_documents_legacy_doc
  on public.documents(source_type, legacy_doc_id) where legacy_doc_id <> '';
create index if not exists idx_unit_ranges_document_page
  on public.textbook_unit_ranges(document_id, start_pdf_page, end_pdf_page);

create table if not exists public.ocr_runs (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  provider text not null,
  model_name text not null,
  extraction_version text not null default 'layout-v1',
  status public.job_status not null default 'queued',
  error_message text not null default '',
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.ocr_pages (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  ocr_run_id uuid not null references public.ocr_runs(id) on delete cascade,
  page_number integer not null check (page_number >= 1),
  plain_text text not null default '',
  markdown_text text not null default '',
  layout_json jsonb not null default '{}'::jsonb,
  page_image_path text not null default '',
  unit_name text not null default '',
  quality_score numeric,
  created_at timestamptz not null default now(),
  unique (ocr_run_id, page_number)
);

-- One row = one occurrence of one target quantifier in one corpus page/block.
-- AI fields never overwrite human-final fields. Reruns upsert by occurrence_key only.
create table if not exists public.occurrence_candidates (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  ocr_run_id uuid references public.ocr_runs(id) on delete set null,
  ocr_page_id uuid references public.ocr_pages(id) on delete set null,
  source_type public.corpus_source_type not null,
  grade text not null default '',
  unit_name text not null default '',
  pdf_page integer not null,
  printed_page text not null default '',
  classifier text not null,
  block_id text not null default '',
  block_polygon jsonb not null default '[]'::jsonb,
  char_offset integer not null default 0,
  raw_context text not null default '',
  occurrence_key text not null unique,
  is_active boolean not null default true,
  -- LLM draft fields
  llm_status text not null default 'not_run',
  is_quantifier_ai boolean,
  quantifier_reason_ai text not null default '',
  quantifier_reason_final text not null default '',
  headword_ai text not null default '',
  collocation_ai text not null default '',
  sentence_ai text not null default '',
  semantic_domain_ai text not null default '',
  semantic_subdomain_ai text not null default '',
  semantic_detail_ai text not null default '',
  quantifier_level1_ai text not null default '',
  quantifier_level2_ai text not null default '',
  quantifier_level3_ai text not null default '',
  semantic_color_ai jsonb not null default '[]'::jsonb,
  construction_type_ai text not null default '',
  llm_warning text not null default '',
  llm_model text not null default '',
  -- Human-approved final fields
  is_quantifier_final boolean,
  is_reviewed boolean not null default false,
  headword_final text not null default '',
  collocation_final text not null default '',
  sentence_final text not null default '',
  semantic_domain_final text not null default '',
  semantic_subdomain_final text not null default '',
  semantic_detail_final text not null default '',
  quantifier_level1_final text not null default '',
  quantifier_level2_final text not null default '',
  quantifier_level3_final text not null default '',
  semantic_color_final jsonb not null default '[]'::jsonb,
  construction_type_final text not null default '',
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  review_note text not null default '',
  -- Norm matching draft and final decision
  dictionary_norm_ai boolean,
  dictionary_norm_status text not null default 'not_run',
  dictionary_norm_reason_ai text not null default '',
  dictionary_norm_conditions_ai text not null default '',
  dictionary_evidence_text text not null default '',
  dictionary_evidence_page text not null default '',
  dictionary_entry_id uuid,
  dictionary_entry_ids jsonb not null default '[]'::jsonb,
  norm_reviewed boolean not null default false,
  dictionary_norm_final boolean,
  norm_reviewed_by uuid references auth.users(id),
  norm_reviewed_at timestamptz,
  norm_review_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_occ_source_grade on public.occurrence_candidates(source_type, grade, classifier);
create index if not exists idx_occ_review_queue on public.occurrence_candidates(is_reviewed, is_quantifier_final);
create index if not exists idx_occ_norm_queue on public.occurrence_candidates(norm_reviewed, dictionary_norm_status);

create table if not exists public.dictionary_entries (
  id uuid primary key default gen_random_uuid(),
  quantifier_id uuid not null references public.curriculum_quantifiers(id) on delete cascade,
  dictionary_title text not null default '《汉语量词大词典》',
  edition text not null default '',
  page_number text not null default '',
  source_document_id uuid references public.documents(id) on delete set null,
  raw_annotation text not null default '',
  concise_summary_ai text not null default '',
  concise_summary_final text not null default '',
  summary_reviewed boolean not null default false,
  summary_reviewed_by uuid references auth.users(id),
  summary_reviewed_at timestamptz,
  -- AI-only drafts; these never overwrite the human-confirmed final JSON.
  examples_ai_json jsonb not null default '[]'::jsonb,
  usage_rules_ai_json jsonb not null default '{}'::jsonb,
  -- Researcher-confirmed dictionary evidence.
  examples_json jsonb not null default '[]'::jsonb,
  usage_rules_json jsonb not null default '{}'::jsonb,
  review_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (quantifier_id, dictionary_title, edition, page_number)
);
alter table public.occurrence_candidates
  drop constraint if exists occurrence_candidates_dictionary_entry_id_fkey;
alter table public.occurrence_candidates
  add constraint occurrence_candidates_dictionary_entry_id_fkey
  foreign key (dictionary_entry_id) references public.dictionary_entries(id) on delete set null;

create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  job_type text not null,
  payload jsonb not null default '{}'::jsonb,
  status public.job_status not null default 'queued',
  progress integer not null default 0 check (progress between 0 and 100),
  message text not null default '',
  error_message text not null default '',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index if not exists idx_jobs_queue on public.jobs(status, created_at);

create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  table_name text not null,
  record_id text not null,
  action text not null,
  changed_by uuid references auth.users(id),
  change_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Read-only views for the three main reviewed occurrence lists and the unresolved queue.
create or replace view public.textbook_occurrences_reviewed with (security_invoker = true) as
select * from public.occurrence_candidates
where source_type='textbook' and is_active and is_reviewed and is_quantifier_final is true;
create or replace view public.activity_book_occurrences_reviewed with (security_invoker = true) as
select * from public.occurrence_candidates
where source_type='activity_book' and is_active and is_reviewed and is_quantifier_final is true;
create or replace view public.teacher_guide_occurrences_reviewed with (security_invoker = true) as
select * from public.occurrence_candidates
where source_type='teacher_guide' and is_active and is_reviewed and is_quantifier_final is true;
create or replace view public.occurrence_review_queue with (security_invoker = true) as
-- Include superseded OCR candidates too: a refresh may deactivate old OCR results,
-- but must not silently remove pending human-review work from the queue.
select * from public.occurrence_candidates
where (not is_reviewed or is_quantifier_final is null);
create or replace view public.textbook_norm_compliant with (security_invoker = true) as
select * from public.occurrence_candidates
where source_type='textbook' and is_active and is_reviewed and is_quantifier_final is true
  and norm_reviewed and dictionary_norm_final is true;
create or replace view public.activity_book_norm_compliant with (security_invoker = true) as
select * from public.occurrence_candidates
where source_type='activity_book' and is_active and is_reviewed and is_quantifier_final is true
  and norm_reviewed and dictionary_norm_final is true;
create or replace view public.teacher_guide_norm_compliant with (security_invoker = true) as
select * from public.occurrence_candidates
where source_type='teacher_guide' and is_active and is_reviewed and is_quantifier_final is true
  and norm_reviewed and dictionary_norm_final is true;

-- Aggregate-only dashboard RPCs. Anonymous users can see counts, not source sentences or files.
create or replace function public.dashboard_usage_by_grade()
returns table(source_type text, grade text, occurrence_count bigint)
language sql stable security definer set search_path = public
as $$
  select o.source_type::text, o.grade, count(*)::bigint
  from occurrence_candidates o
  join curriculum_quantifiers q on q.classifier=o.classifier and q.is_active
  where o.is_active and o.is_reviewed and o.is_quantifier_final is true
  group by o.source_type, o.grade order by o.source_type, o.grade;
$$;

create or replace function public.dashboard_quantifier_counts()
returns table(source_type text, classifier text, grade text, occurrence_count bigint)
language sql stable security definer set search_path = public
as $$
  -- Full 28 quantifiers × 6 grades × 3 corpus types, including zero counts.
  select s.source_type, q.classifier, g.grade, count(o.id)::bigint as occurrence_count
  from curriculum_quantifiers q
  cross join (values ('textbook'),('activity_book'),('teacher_guide')) as s(source_type)
  cross join (values ('一年级'),('二年级'),('三年级'),('四年级'),('五年级'),('六年级')) as g(grade)
  left join occurrence_candidates o on o.classifier=q.classifier and o.source_type::text=s.source_type and o.grade=g.grade
    and o.is_active and o.is_reviewed and o.is_quantifier_final is true
  where q.is_active
  group by s.source_type, q.classifier, g.grade order by s.source_type, g.grade, q.classifier;
$$;

create or replace function public.dashboard_norm_counts()
returns table(source_type text, norm_result text, occurrence_count bigint)
language sql stable security definer set search_path = public
as $$
  select o.source_type::text,
    case when not o.norm_reviewed or o.dictionary_norm_final is null then '待确认'
         when o.dictionary_norm_final then '符合规范'
         else '明确不符合' end as norm_result,
    count(*)::bigint
  from occurrence_candidates o
  join curriculum_quantifiers q on q.classifier=o.classifier and q.is_active
  where o.is_active and o.is_reviewed and o.is_quantifier_final is true
  group by o.source_type, norm_result order by o.source_type, norm_result;
$$;

-- PostgreSQL grants EXECUTE to PUBLIC by default; explicitly restrict the dashboard RPCs
-- to the two roles that are meant to see the aggregate-only dashboard.
revoke all on function public.dashboard_usage_by_grade() from public;
revoke all on function public.dashboard_quantifier_counts() from public;
revoke all on function public.dashboard_norm_counts() from public;
grant execute on function public.dashboard_usage_by_grade() to anon, authenticated;
grant execute on function public.dashboard_quantifier_counts() to anon, authenticated;
grant execute on function public.dashboard_norm_counts() to anon, authenticated;

-- Worker-only job claiming (service_role only).
create or replace function public.claim_next_job()
returns setof public.jobs
language plpgsql security definer set search_path = public
as $$
declare claimed public.jobs;
begin
  select * into claimed from public.jobs where status='queued'
  order by created_at for update skip locked limit 1;
  if claimed.id is null then return; end if;
  update public.jobs set status='running', started_at=now(), progress=1, message='任务已开始'
  where id=claimed.id returning * into claimed;
  return next claimed;
end;
$$;
grant execute on function public.claim_next_job() to service_role;

-- RLS
alter table public.profiles enable row level security;
alter table public.curriculum_quantifiers enable row level security;
alter table public.curriculum_points enable row level security;
alter table public.documents enable row level security;
alter table public.textbook_unit_ranges enable row level security;
alter table public.ocr_runs enable row level security;
alter table public.ocr_pages enable row level security;
alter table public.occurrence_candidates enable row level security;
alter table public.dictionary_entries enable row level security;
alter table public.jobs enable row level security;
alter table public.audit_log enable row level security;

drop policy if exists "profile read own" on public.profiles;
create policy "profile read own" on public.profiles for select to authenticated using (id=auth.uid() or public.is_admin());
drop policy if exists "admin update profiles" on public.profiles;
create policy "admin update profiles" on public.profiles for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Editors can read/write the research workspace. Anonymous users only use aggregate RPCs.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['curriculum_quantifiers','curriculum_points','documents','textbook_unit_ranges','ocr_runs','ocr_pages','occurrence_candidates','dictionary_entries','jobs','audit_log'] LOOP
    EXECUTE format('drop policy if exists "editor read %1$s" on public.%1$I', t);
    EXECUTE format('create policy "editor read %1$s" on public.%1$I for select to authenticated using (public.is_editor() or public.is_admin())', t);
    EXECUTE format('drop policy if exists "editor insert %1$s" on public.%1$I', t);
    EXECUTE format('create policy "editor insert %1$s" on public.%1$I for insert to authenticated with check (public.is_editor() or public.is_admin())', t);
    EXECUTE format('drop policy if exists "editor update %1$s" on public.%1$I', t);
    EXECUTE format('create policy "editor update %1$s" on public.%1$I for update to authenticated using (public.is_editor() or public.is_admin()) with check (public.is_editor() or public.is_admin())', t);
    EXECUTE format('drop policy if exists "admin delete %1$s" on public.%1$I', t);
    EXECUTE format('create policy "admin delete %1$s" on public.%1$I for delete to authenticated using (public.is_admin())', t);
  END LOOP;
END $$;

-- No Supabase Storage bucket is created. Original PDFs remain on the local OCR computer.

-- Create a default read-only profile at signup. An administrator must promote it to editor/admin.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles(id,email,role) values(new.id,new.email,'viewer')
  on conflict (id) do update set email=excluded.email;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace view public.textbook_norm_results with (security_invoker = true) as
select * from public.occurrence_candidates
where source_type='textbook' and is_active and is_reviewed and is_quantifier_final is true and norm_reviewed;
create or replace view public.activity_book_norm_results with (security_invoker = true) as
select * from public.occurrence_candidates
where source_type='activity_book' and is_active and is_reviewed and is_quantifier_final is true and norm_reviewed;
create or replace view public.teacher_guide_norm_results with (security_invoker = true) as
select * from public.occurrence_candidates
where source_type='teacher_guide' and is_active and is_reviewed and is_quantifier_final is true and norm_reviewed;

-- Keep user-added dictionary OCR references and candidate extraction history append-only by default.
create or replace view public.reviewed_not_quantifier_archive with (security_invoker = true) as
select * from public.occurrence_candidates
where is_reviewed and is_quantifier_final is false;
revoke all on function public.claim_next_job() from public, anon, authenticated;
grant execute on function public.claim_next_job() to service_role;


-- Explicit API privileges; row-level security policies above still decide which rows are visible/editable.
grant select, insert, update, delete on public.profiles, public.curriculum_quantifiers, public.curriculum_points,
 public.documents, public.textbook_unit_ranges, public.ocr_runs, public.ocr_pages, public.occurrence_candidates,
 public.dictionary_entries, public.jobs, public.audit_log to authenticated;
grant select on public.textbook_occurrences_reviewed, public.activity_book_occurrences_reviewed,
 public.teacher_guide_occurrences_reviewed, public.occurrence_review_queue, public.reviewed_not_quantifier_archive,
 public.textbook_norm_compliant, public.activity_book_norm_compliant, public.teacher_guide_norm_compliant,
 public.textbook_norm_results, public.activity_book_norm_results, public.teacher_guide_norm_results to authenticated;
