"""《华文》教材量词语法知识 — the classification system every AI draft and review must follow.
Keep in sync with frontend/src/lib/taxonomy.ts.
"""
from __future__ import annotations

# level1 -> level2 -> level3 options ([] = no third level)
TAXONOMY: dict[str, dict[str, list[str]]] = {
    "名量词": {
        "个体量词": [], "集合量词": ["定量词", "不定量词"], "部分量词": [], "专职量词": [],
        "借用名量词": [], "临时名量": [], "度量衡量": ["市制单位量", "公制单位量", "外来单位量", "古代单位量"],
    },
    "动量词": {"专用动量": [], "借用动量": []},
    "兼职量词": {},
    "复合量词": {"组合类": [], "选择类": []},
}
SEMANTIC_COLORS = ["形象色彩", "情态色彩", "格调色彩"]
NA, TBD = "不适用", "待核实"
# Labels the model sometimes uses for a category under a different name.
ALIASES = {"临时量词": "临时名量", "临时名量词": "临时名量", "借用名量": "借用名量词", "度量衡量词": "度量衡量"}


def taxonomy_prompt() -> str:
    lines = []
    for level1, subs in TAXONOMY.items():
        if not subs:
            lines.append(f"- {level1}：无二级、三级分类（二级、三级填“{NA}”）")
            continue
        parts = [f"{level2}（三级：{'/'.join(thirds)}）" if thirds else level2 for level2, thirds in subs.items()]
        lines.append(f"- {level1}：二级 {'、'.join(parts)}")
    return "\n".join(lines)


def normalise_classification(level1: str, level2: str, level3: str, colors: list[str]) -> tuple[str, str, str, list[str], list[str]]:
    """Coerce an AI draft onto the system: unknown labels become 待核实 with a warning for the reviewer."""
    warnings: list[str] = []
    l1, l2, l3 = (ALIASES.get(str(v or "").strip(), str(v or "").strip()) for v in (level1, level2, level3))

    def reject(level: str, value: str) -> str:
        warnings.append(f"AI 的{level}“{value}”不在本研究体系内，已改为待核实")
        return TBD

    if l1 not in TAXONOMY and l1 not in ("", TBD, NA):
        l1 = reject("一级分类", l1)
    subs = TAXONOMY.get(l1)
    if subs is None or not subs:
        # Unknown/undecided level 1, or 兼职量词 which has no sub-levels.
        l2 = l2 if l2 in ("", TBD, NA) else (NA if subs == {} else reject("二级分类", l2))
        l3 = l3 if l3 in ("", TBD, NA) else (NA if subs == {} else reject("三级分类", l3))
    else:
        if l2 not in subs and l2 not in ("", TBD):
            l2 = reject("二级分类", l2)
        thirds = subs.get(l2)
        if thirds is None:
            l3 = l3 if l3 in ("", TBD, NA) else reject("三级分类", l3)
        elif not thirds:
            l3 = NA if l3 not in ("", NA) else l3
        elif l3 not in thirds and l3 not in ("", TBD):
            l3 = reject("三级分类", l3)
    kept = [c for c in (colors or []) if c in SEMANTIC_COLORS]
    dropped = [c for c in (colors or []) if c not in SEMANTIC_COLORS]
    if dropped:
        warnings.append(f"已删除体系外的语义特色：{'、'.join(map(str, dropped))}")
    return l1, l2, l3, kept, warnings
