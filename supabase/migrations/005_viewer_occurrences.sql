-- Apply after 004. Read-only occurrence tables on the dashboard for any logged-in account
-- (viewer, editor, admin). Anonymous visitors still only get the aggregate counts.
-- Only human-confirmed rows are returned, with the confirmed (*_final) value shown and the
-- AI draft as fallback. No review notes, reviewer ids or OCR internals are exposed.

-- Same column as 004, so this file also works if 004 was skipped.
alter table public.occurrence_candidates add column if not exists context_offset integer;

create or replace function public.viewer_occurrences(
  p_source text,
  p_is_quantifier boolean default true,
  p_grade text default null,
  p_classifier text default null,
  p_limit integer default 100,
  p_offset integer default 0
)
returns table(
  id uuid, grade text, unit_name text, pdf_page integer, classifier text, raw_context text, context_offset integer,
  is_quantifier boolean, quantifier_reason text, headword text, collocation text, sentence text,
  semantic_domain text, semantic_subdomain text, semantic_detail text,
  quantifier_level1 text, quantifier_level2 text, quantifier_level3 text,
  semantic_color jsonb, construction_type text, llm_warning text, total_count bigint
)
language sql stable security definer set search_path = public
as $$
  select o.id, o.grade, o.unit_name, o.pdf_page, o.classifier, o.raw_context, o.context_offset,
    o.is_quantifier_final,
    coalesce(nullif(o.quantifier_reason_final,''), o.quantifier_reason_ai, ''),
    coalesce(nullif(o.headword_final,''), o.headword_ai, ''),
    coalesce(nullif(o.collocation_final,''), o.collocation_ai, ''),
    coalesce(nullif(o.sentence_final,''), o.sentence_ai, ''),
    coalesce(nullif(o.semantic_domain_final,''), o.semantic_domain_ai, ''),
    coalesce(nullif(o.semantic_subdomain_final,''), o.semantic_subdomain_ai, ''),
    coalesce(nullif(o.semantic_detail_final,''), o.semantic_detail_ai, ''),
    coalesce(nullif(o.quantifier_level1_final,''), o.quantifier_level1_ai, ''),
    coalesce(nullif(o.quantifier_level2_final,''), o.quantifier_level2_ai, ''),
    coalesce(nullif(o.quantifier_level3_final,''), o.quantifier_level3_ai, ''),
    case when jsonb_array_length(o.semantic_color_final) > 0 then o.semantic_color_final else o.semantic_color_ai end,
    coalesce(nullif(o.construction_type_final,''), o.construction_type_ai, ''),
    o.llm_warning,
    count(*) over ()
  from occurrence_candidates o
  where auth.uid() is not null
    and o.source_type::text = p_source
    and o.is_active and o.is_reviewed and o.is_quantifier_final is not null
    and (p_is_quantifier is null or o.is_quantifier_final = p_is_quantifier)
    and (p_grade is null or o.grade = p_grade)
    and (p_classifier is null or o.classifier = p_classifier)
  order by o.grade, o.pdf_page, o.id
  limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0);
$$;

revoke all on function public.viewer_occurrences(text, boolean, text, text, integer, integer) from public;
grant execute on function public.viewer_occurrences(text, boolean, text, text, integer, integer) to authenticated;
