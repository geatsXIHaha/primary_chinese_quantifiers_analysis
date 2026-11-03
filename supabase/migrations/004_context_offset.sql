-- Apply after 003. Position of this occurrence's classifier inside raw_context (0-based).
-- A sentence can contain the same character twice (一笔一画 … 笔画); this tells the LLM and the
-- review page which one this candidate is. NULL = unknown (old or manually added rows).
alter table public.occurrence_candidates add column if not exists context_offset integer;
