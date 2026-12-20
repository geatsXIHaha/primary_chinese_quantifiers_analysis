from __future__ import annotations
import json
from typing import Any
import re
import ssl
import httpx
from openai import BadRequestError, OpenAI
from settings import settings
from .prompts import CLASSIFY_SYSTEM, NORM_SYSTEM
from .taxonomy import NA, SEMANTIC_COLORS, TAXONOMY, TBD


def _tls_verify() -> Any:
    """KIMI_CA_CERT if given; otherwise the Windows/macOS certificate store, so servers signed by an
    organisation's internal root CA are trusted like they are in the browser."""
    if settings.kimi_ca_cert:
        return settings.kimi_ca_cert
    try:
        import truststore
        return truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    except ImportError:
        return True


def _make_client() -> OpenAI | None:
    if not settings.kimi_url:
        return None
    # The OpenAI client appends /chat/completions itself; accept a full endpoint URL too.
    base_url = re.sub(r"/chat/completions/?$", "", settings.kimi_url.strip()).rstrip("/")
    # Self-hosted Kimi (vLLM) usually needs no key; Moonshot's public API does.
    return OpenAI(api_key=settings.kimi_api_key or "EMPTY", base_url=base_url,
                  http_client=httpx.Client(verify=_tls_verify(), timeout=300))


# Kimi exposes an OpenAI-compatible Chat Completions API at KIMI_URL (Moonshot or self-hosted).
client = _make_client()
_strict_schema_supported = True

CLASSIFY_SCHEMA = {
 "type":"object","additionalProperties":False,"properties":{"items":{"type":"array","items":{
  "type":"object","additionalProperties":False,"properties":{
   "id":{"type":"string"},"is_quantifier":{"type":["boolean","null"]},"reason":{"type":"string"},
   "headword":{"type":"string"},"collocation":{"type":"string"},"sentence":{"type":"string"},
   "semantic_domain":{"type":"string"},"semantic_subdomain":{"type":"string"},"semantic_detail":{"type":"string"},
   # Servers that enforce json_schema (vLLM) can then only produce labels from the 《华文》 system.
   "level1":{"type":"string","enum":[*TAXONOMY,TBD,NA]},
   "level2":{"type":"string","enum":[*{l2 for subs in TAXONOMY.values() for l2 in subs},TBD,NA]},
   "level3":{"type":"string","enum":[*{l3 for subs in TAXONOMY.values() for thirds in subs.values() for l3 in thirds},TBD,NA]},
   "semantic_colors":{"type":"array","items":{"type":"string","enum":SEMANTIC_COLORS}},"construction_type":{"type":"string"},"warning":{"type":"string"}
  },"required":["id","is_quantifier","reason","headword","collocation","sentence","semantic_domain","semantic_subdomain","semantic_detail","level1","level2","level3","semantic_colors","construction_type","warning"]
 }}},"required":["items"]}

DICT_SUMMARY_SYSTEM = """你是汉语量词词典注释整理助手。只依据输入的词典原文进行简洁总结，不补写词典没有提供的义项、例词、使用限制或页码。把注释整理为简洁释义、适用中心语/语义类别、原文中确实出现的例证、使用条件。不能确认的字段留空并标记待核对。简洁总结必须与原文区分保存，不能冒充词典原文。"""
DICT_SUMMARY_SCHEMA = {"type":"object","additionalProperties":False,"properties":{
 "concise_summary":{"type":"string"},"uses":{"type":"array","items":{"type":"string"}},
 "verified_examples":{"type":"array","items":{"type":"string"}},"usage_conditions":{"type":"array","items":{"type":"string"}},
 "review_flags":{"type":"array","items":{"type":"string"}}
},"required":["concise_summary","uses","verified_examples","usage_conditions","review_flags"]}

NORM_SCHEMA = {"type":"object","additionalProperties":False,"properties":{
 "result":{"type":"string","enum":["supported","explicit_mismatch","conditional","not_specified","dictionary_annotation_missing"]},
 "reason":{"type":"string"},"evidence_text":{"type":"string"},"evidence_page":{"type":"string"},"conditions":{"type":"string"}
},"required":["result","reason","evidence_text","evidence_page","conditions"]}


def _ask(model:str, system:str, payload:dict[str,Any], schema:dict[str,Any])->dict[str,Any]:
    global _strict_schema_supported
    if client is None or not model: raise RuntimeError("未配置 KIMI_URL 或 KIMI_MODEL")
    # The schema also goes into the prompt; the required keys are checked after parsing.
    schema_text="只输出一个 JSON 对象，不要输出任何其他文字。JSON 必须符合以下 JSON Schema：\n"+json.dumps(schema,ensure_ascii=False)
    messages=[{"role":"system","content":system+"\n\n"+schema_text},{"role":"user","content":json.dumps(payload,ensure_ascii=False)}]
    response=None
    if _strict_schema_supported:
        # Self-hosted vLLM enforces the schema exactly; Moonshot's API may reject it, then use JSON mode.
        try:
            response=client.chat.completions.create(model=model,messages=messages,response_format={
                "type":"json_schema","json_schema":{"name":"research_result","strict":True,"schema":schema}})
        except BadRequestError:
            _strict_schema_supported=False
    if response is None:
        response=client.chat.completions.create(model=model,messages=messages,response_format={"type":"json_object"})
    content=response.choices[0].message.content if response.choices else ""
    if not content: raise RuntimeError("模型没有返回结构化结果")
    result=json.loads(content)
    missing=[k for k in schema.get("required",[]) if k not in result]
    if missing: raise RuntimeError(f"模型返回的 JSON 缺少字段：{', '.join(missing)}")
    return result


def mark_target(context:str, classifier:str, offset:int|None)->str:
    """Wrap this candidate's occurrence in 【】: a sentence can hold the same character twice (一笔一画…笔画)."""
    if offset is None or context[offset:offset+len(classifier)]!=classifier:
        offset=context.find(classifier)
    if offset<0: return context
    return f"{context[:offset]}【{classifier}】{context[offset+len(classifier):]}"


_OPTION_BRACKET=re.compile(r"[（(]([^（）()]{1,10})[）)]")


def is_exercise_option(context:str, classifier:str, offset:int|None)->bool:
    """True when the candidate is one of several choices inside an exercise bracket, e.g. 一（只 群）小鸟."""
    if offset is None or context[offset:offset+len(classifier)]!=classifier:
        offset=context.find(classifier)
    for m in _OPTION_BRACKET.finditer(context):
        if m.start(1)<=offset<m.end(1):
            return len(re.sub(r"[\s、，,／/|｜]","",m.group(1)))>len(classifier)
    return False


def classify_batch(rows:list[dict[str,Any]], dictionary_senses:dict[str,list[str]]|None=None)->list[dict[str,Any]]:
    senses={r["classifier"]:(dictionary_senses or {}).get(r["classifier"],[]) for r in rows}
    payload={"instructions":"逐条分析，不要合并记录。每条 ocr_context 中用【】标出的那一处才是本条要判断的候选；同一句中其他相同的字属于别的记录，不要混淆。输出 sentence 时去掉【】。"
                            "dictionary_senses 是《汉语量词大词典》对各量词义项的研究者整理摘要：判断是否量词、确定搭配与分类时以它为主要依据；没有列出的用法不等于不是量词，需按语境判断。",
             "dictionary_senses":{k:v for k,v in senses.items() if v},
             "occurrences":[{"id":r["id"],"classifier":r["classifier"],"grade":r["grade"],"unit":r["unit_name"],"source_type":r["source_type"],"page":r["pdf_page"],
                             "ocr_context":mark_target(r["raw_context"],r["classifier"],r.get("context_offset")),
                             **({"exercise_option":True} if r["source_type"]=="activity_book" and is_exercise_option(
                                 r["raw_context"],r["classifier"],r.get("context_offset")) else {})} for r in rows]}
    result=_ask(settings.kimi_model,CLASSIFY_SYSTEM,payload,CLASSIFY_SCHEMA)
    for item in result["items"]:
        item["sentence"]=str(item.get("sentence") or "").replace("【","").replace("】","")
    return result["items"]


def compare_one(occurrence:dict[str,Any], dictionary_entries:list[dict[str,Any]])->dict[str,Any]:
    payload={
      "occurrence":{
        "classifier":occurrence["classifier"],
        "collocation":occurrence.get("collocation_final") or occurrence.get("collocation_ai"),
        "headword":occurrence.get("headword_final") or occurrence.get("headword_ai"),
        "sentence":occurrence.get("sentence_final") or occurrence.get("sentence_ai"),
        "context":occurrence.get("raw_context"),
        "semantic_domain":occurrence.get("semantic_domain_final") or occurrence.get("semantic_domain_ai"),
        "semantic_subdomain":occurrence.get("semantic_subdomain_final") or occurrence.get("semantic_subdomain_ai"),
      },
      "dictionary_entries":[{
        "title":entry.get("dictionary_title"),"edition":entry.get("edition"),
        "page":entry.get("page_number"),"original_annotation":entry.get("raw_annotation"),
        "approved_concise_summary":entry.get("concise_summary_final"),
        "verified_examples":entry.get("examples_json"),"approved_rules":entry.get("usage_rules_json"),
        "approved_senses":[{k:s.get(k) for k in ("sense_label","usage_type","definition_summary","grammar_pattern",
                            "selectional_constraints","evidence_quote","included_in_core","uncertainty_note")}
                           for s in entry.get("senses") or [] if s.get("review_status")=="approved"]
      } for entry in dictionary_entries]
    }
    return _ask(settings.kimi_model,NORM_SYSTEM,payload,NORM_SCHEMA)


def summarize_dictionary(raw_annotation:str, classifier:str)->dict[str,Any]:
    payload={"quantifier":classifier,"dictionary_source_text":raw_annotation,"task":"请生成简洁版注释及结构化原文例证。原文没有写出的内容不能补造。"}
    return _ask(settings.kimi_model,DICT_SUMMARY_SYSTEM,payload,DICT_SUMMARY_SCHEMA)
