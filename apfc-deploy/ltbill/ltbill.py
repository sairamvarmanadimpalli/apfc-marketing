"""Public lookup of SAVED APEPDCL LT bills for the calculator (https://apfc-api.deepandwide.in/lt-bill).

Reads the bulk tool's databases read-only and never contacts APEPDCL. It returns load, demand,
units and rate only: no name, phone or address.

    python ltbill.py            serve on 127.0.0.1:8620
    python ltbill.py build-mf   one-off: collect multiplication factors other than 1 into mf.json
"""
import json
import os
import re
import sqlite3
import sys
import threading
import zlib
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

TOOL = Path(os.environ.get("APFC_TOOL_DIR", "/opt/apfc-tool"))
HERE = Path(__file__).resolve().parent
MF_FILE = HERE / "mf.json"
ORIGIN = "https://www.deepandwide.in"
RMD_MONTHS = 6
# Limits bulk copying; nginx also limits the request rate.
# shortcut: counted in memory, so a restart resets them; persist if abuse shows up.
PER_VISITOR_PER_DAY = 30
ALL_VISITORS_PER_DAY = 2000


def lookup(sc, html_db, results_db, mf_map, core):
    """The calculator's data for one saved LT consumer, or None."""
    row = html_db.execute("SELECT content FROM html WHERE sc = ?", (sc,)).fetchone()
    if not row:
        return None
    info = results_db.execute(
        "SELECT connection_type, contracted_load_kva FROM consumer_results WHERE service_id = ?", (sc,)
    ).fetchone() or (None, None)
    if (info[0] or "").upper() == "HT":
        return None
    mf = mf_map.get(sc, 1.0)
    bills = core.parse_bill_table(zlib.decompress(row[0]).decode("utf-8", "replace"), mf)
    bills.sort(key=lambda b: core.month_key(b["bill_month"]), reverse=True)
    core.compute_losses(bills)
    latest = next((b for b in bills if b["kvah"] is not None), None)
    if latest is None:
        return None
    peaks = [b["rmd"] for b in bills[:RMD_MONTHS] if b["rmd"]]
    kwh, kvah = latest["kwh"], latest["kvah"]
    data = {
        "billMonth": latest["bill_month"], "connectedLoadKw": info[1], "mf": mf,
        "recordedMdKw": latest["rmd"], "maxRmd6mKw": max(peaks) if peaks else None,
        "kwh": None if kwh is None else round(kwh), "kvah": round(kvah),
        "energyChargeRate": None if latest["postsubsidy_rate"] is None else round(latest["postsubsidy_rate"], 2),
        "powerFactor": round(kwh / kvah, 3) if kwh and kvah else None,
        "note": latest["flag"],
    }
    return {k: v for k, v in data.items() if v is not None}


class Quota:
    def __init__(self, per_visitor=PER_VISITOR_PER_DAY, total=ALL_VISITORS_PER_DAY):
        self.per_visitor, self.total = per_visitor, total
        self.day, self.counts, self.lock = None, {}, threading.Lock()

    def allow(self, visitor, today=None):
        with self.lock:
            today = today or date.today()
            if today != self.day:
                self.day, self.counts = today, {}
            if self.counts.get(visitor, 0) >= self.per_visitor or sum(self.counts.values()) >= self.total:
                return False
            self.counts[visitor] = self.counts.get(visitor, 0) + 1
            return True


def read_only(path):
    return sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=10)


def serve():
    sys.path.insert(0, str(TOOL))
    import apfc_core

    mf_map = json.loads(MF_FILE.read_text())  # fail at start rather than silently assume 1
    quota = Quota()

    class Handler(BaseHTTPRequestHandler):
        def reply(self, status, body):
            payload = json.dumps(body).encode()
            self.send_response(status)
            for key, value in (("Content-Type", "application/json"), ("Access-Control-Allow-Origin", ORIGIN),
                               ("Cache-Control", "no-store"), ("Content-Length", str(len(payload)))):
                self.send_header(key, value)
            self.end_headers()
            self.wfile.write(payload)

        def do_GET(self):
            url = urlsplit(self.path)
            if url.path != "/lt-bill":
                return self.reply(404, {"ok": False, "error": "Not found"})
            sc = parse_qs(url.query).get("scno", [""])[0].strip()
            if not re.fullmatch(r"\d{16}", sc):
                return self.reply(400, {"ok": False, "error": "Enter the 16-digit APEPDCL service number."})
            if not quota.allow(self.headers.get("X-Real-IP") or self.client_address[0]):
                return self.reply(429, {"ok": False, "error": "Daily lookup limit reached. Please type the values in."})
            try:
                html_db = read_only(TOOL / "results/full_history/html.sqlite")
                results_db = read_only(TOOL / "results/apfc.db")
                try:
                    data = lookup(sc, html_db, results_db, mf_map, apfc_core)
                finally:
                    html_db.close()
                    results_db.close()
            except Exception as e:  # the reply stays generic; the cause goes to the journal
                print(f"lookup failed: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
                return self.reply(500, {"ok": False, "error": "Saved bill lookup failed. Please type the values in."})
            if data is None:
                return self.reply(404, {"ok": False, "error": "No saved bill for this service number. Please type the values in."})
            self.reply(200, {"ok": True, "type": "LT", "utility": "APEPDCL", "data": data})

        def log_message(self, *args):  # service numbers stay out of the logs
            pass

    ThreadingHTTPServer(("127.0.0.1", 8620), Handler).serve_forever()


def build_mf(results_jsonl, out=MF_FILE):
    """Saved bill pages lack the multiplication factor; the full-history results have it. Last record wins."""
    sc_re = re.compile(r'"service_id": ?"(\d+)"')
    mf_re = re.compile(r'"multiplication_factor": ?([\d.]+)')
    found = {}
    with open(results_jsonl, encoding="utf-8", errors="replace") as f:
        for line in f:
            sc, mf = sc_re.search(line), mf_re.search(line)
            if sc and mf:
                value = float(mf.group(1))
                if value not in (0.0, 1.0):
                    found[sc.group(1)] = value
                else:
                    found.pop(sc.group(1), None)
    Path(out).write_text(json.dumps(found))
    print(f"{len(found)} consumers have a multiplication factor other than 1")


if __name__ == "__main__":
    if sys.argv[1:] == ["build-mf"]:
        build_mf(TOOL / "results/full_history/results.jsonl")
    else:
        serve()
