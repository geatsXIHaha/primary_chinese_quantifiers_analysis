-- Apply after 001_initial_schema.sql if the database was created before legacy-ID support.
alter table public.documents add column if not exists legacy_doc_id text not null default '';
alter table public.textbook_unit_ranges add column if not exists legacy_range_id text not null default '';
create unique index if not exists idx_documents_legacy_doc
  on public.documents(source_type, legacy_doc_id) where legacy_doc_id <> '';
create index if not exists idx_unit_ranges_document_page
  on public.textbook_unit_ranges(document_id, start_pdf_page, end_pdf_page);

-- Keep machine-generated dictionary structures separate from the human-approved final fields.
alter table public.dictionary_entries add column if not exists examples_ai_json jsonb not null default '[]'::jsonb;
alter table public.dictionary_entries add column if not exists usage_rules_ai_json jsonb not null default '{}'::jsonb;
alter table public.occurrence_candidates add column if not exists dictionary_norm_conditions_ai text not null default '';
