"""Run: python check.py  (made-up data; needs the bulk tool repo beside this one for apfc_core)"""
import json
import sqlite3
import sys
import tempfile
import zlib
from datetime import date
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "apfc-bulk-loss-calculator"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import apfc_core  # noqa: E402
import ltbill  # noqa: E402


def row(*cells):
    return "<tr>" + "".join(f"<td>{c}</td>" for c in cells) + "</tr>"


HEAD = row("Bill Month Year", "Prev. Rdg", "Pres. Rdg", "Prev. Stat", "Pres. Stat", "Bill Units", "RMD", "Eng. Chg.")
HTML = ("<table>" + HEAD + row("09/2026", "100", "190", "01", "01", "1000", "30", "7000")
        + row("10/2026", "190", "280", "01", "01", "1000", "25", "8000") + "</table>")
html_db = sqlite3.connect(":memory:")
html_db.execute("CREATE TABLE html (sc TEXT, content BLOB)")
html_db.executemany("INSERT INTO html VALUES (?, ?)", [(sc, zlib.compress(HTML.encode())) for sc in ("1", "2")])
results_db = sqlite3.connect(":memory:")
results_db.execute("CREATE TABLE consumer_results (service_id TEXT, connection_type TEXT, contracted_load_kva REAL, phone TEXT)")
results_db.executemany("INSERT INTO consumer_results VALUES (?, ?, ?, '999')", [("1", "LT", 50.0), ("2", "HT", 90.0)])

data = ltbill.lookup("1", html_db, results_db, {"1": 10.0}, apfc_core)
assert data == {"billMonth": "10/2026", "connectedLoadKw": 50.0, "mf": 10.0, "recordedMdKw": 25.0, "maxRmd6mKw": 30.0,
                "kwh": 900, "kvah": 1000, "energyChargeRate": 8.0, "powerFactor": 0.9}, data
assert ltbill.lookup("2", html_db, results_db, {}, apfc_core) is None  # HT is not served
assert ltbill.lookup("3", html_db, results_db, {}, apfc_core) is None

quota = ltbill.Quota(per_visitor=2, total=3)
day = date(2026, 12, 1)
assert [quota.allow(v, day) for v in "aaabb"] == [True, True, False, True, False]
assert quota.allow("a", date(2026, 12, 2))

with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as tmp:
    src, out = Path(tmp) / "r.jsonl", Path(tmp) / "mf.json"
    src.write_text("\n".join(json.dumps({"service_id": s, "multiplication_factor": m})
                             for s, m in [("1", 10.0), ("2", 1.0), ("3", 20.0), ("3", 1.0)]), encoding="utf-8")
    ltbill.build_mf(src, out)
    assert json.loads(out.read_text()) == {"1": 10.0}
print("ltbill ok")
