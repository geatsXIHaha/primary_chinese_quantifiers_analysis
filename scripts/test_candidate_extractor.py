from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"backend"))
from ocr.candidate_extractor import find_occurrences

def test_every_occurrence_is_separate():
    blocks=[{"block_id":"b1","text":"桌上有一本书。另一本书在椅子上。","polygon":[1,2,3,4]}]
    rows=find_occurrences(blocks,["本"],"doc","textbook","一年级",1,"单元一","run")
    assert len(rows)==2
    assert rows[0]["classifier"]=="本" and rows[1]["classifier"]=="本"
    assert rows[0]["occurrence_key"] != rows[1]["occurrence_key"]

def test_multiple_quantifiers_and_layout_context():
    blocks=[{"block_id":"b1","text":"一只鸟停在一棵树上。"}]
    rows=find_occurrences(blocks,["只","棵"],"doc","activity_book","二年级",4,"单元二","run")
    assert len(rows)==2
    assert {r["classifier"] for r in rows}=={"只","棵"}
    assert all(r["pdf_page"]==4 and r["unit_name"]=="单元二" for r in rows)

if __name__=="__main__":
    test_every_occurrence_is_separate();test_multiple_quantifiers_and_layout_context();print("2 candidate extraction tests passed")
