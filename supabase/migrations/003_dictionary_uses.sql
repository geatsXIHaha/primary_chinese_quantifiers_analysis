-- Apply after 001/002. One row = one analysed sense (义项) of a dictionary entry.
-- Imported from the v7 dictionary_uses export by scripts/import_dictionary_uses.py.
create table if not exists public.dictionary_uses (
  id uuid primary key default gen_random_uuid(),
  dictionary_entry_id uuid not null references public.dictionary_entries(id) on delete cascade,
  -- Original v7 IDs, used to re-run the import without duplicating rows.
  legacy_use_id text unique,
  legacy_entry_id text not null default '',
  use_key text not null default '',
  sense_label text not null default '',
  usage_type text not null default '',
  definition_summary text not null default '',
  grammar_pattern text not null default '',
  selectional_constraints text not null default '',
  included_in_core text not null default 'review' check (included_in_core in ('core','review','out_of_scope')),
  evidence_quote text not null default '',
  uncertainty_note text not null default '',
  review_status text not null default 'pending',
  reviewer_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_dictionary_uses_entry on public.dictionary_uses(dictionary_entry_id);

alter table public.dictionary_uses enable row level security;
drop policy if exists "editor read dictionary_uses" on public.dictionary_uses;
create policy "editor read dictionary_uses" on public.dictionary_uses for select to authenticated using (public.is_editor() or public.is_admin());
drop policy if exists "editor insert dictionary_uses" on public.dictionary_uses;
create policy "editor insert dictionary_uses" on public.dictionary_uses for insert to authenticated with check (public.is_editor() or public.is_admin());
drop policy if exists "editor update dictionary_uses" on public.dictionary_uses;
create policy "editor update dictionary_uses" on public.dictionary_uses for update to authenticated using (public.is_editor() or public.is_admin()) with check (public.is_editor() or public.is_admin());
drop policy if exists "admin delete dictionary_uses" on public.dictionary_uses;
create policy "admin delete dictionary_uses" on public.dictionary_uses for delete to authenticated using (public.is_admin());
grant select, insert, update, delete on public.dictionary_uses to authenticated;
