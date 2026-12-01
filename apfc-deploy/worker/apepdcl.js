// APEPDCL LT bill history, ported from apfc-bulk-loss-calculator/apfc_core.py (find_consumer,
// fetch_bill_details_html, fetch_consumer_meta, parse_bill_table). Only the fields the calculator
// uses are read: never phone, address or government ID numbers.
const BASE = "https://epccbopn.apeasternpower.com/jw/EPCCB";
const HISTORY_MONTHS = -35;
const RMD_MONTHS = 6;
const RATE_MIN = 1, RATE_MAX = 15; // outside this, fixed charges dominate and it is not a per-unit rate
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

const text = (html) => html.replace(/<[^>]*>/g, "").replace(/&nbsp;| /g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const rowsOf = (html) => html.split(/<tr\b[^>]*>/i).slice(1).map((r) => r.split(/<\/tr>|<\/table>/i)[0]);
const cellsOf = (row) => row.split(/<t[dh]\b[^>]*>/i).slice(1).map((c) => text(c.split(/<\/t[dh]>/i)[0]));
const num = (v) => (v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const monthKey = (m) => { const [mm, yyyy] = m.split("/").map(Number); return yyyy * 12 + mm; };

/** Indian financial year of a date, e.g. "2026-2027". */
export function finYear(d = new Date()) {
  const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${y}-${y + 1}`;
}

export function parseBillTable(html, mf = 1) {
  for (const table of html.split(/<table\b[^>]*>/i).slice(1)) {
    const [head, ...rows] = rowsOf(table);
    const header = head ? cellsOf(head).map((h) => h.toLowerCase()) : [];
    if (!header.some((h) => h.includes("rmd"))) continue;
    const bills = [];
    for (const row of rows) {
      const cells = cellsOf(row);
      if (cells.length < header.length - 2) continue;
      const get = (...names) => cells[header.findIndex((h) => names.includes(h))];
      const month = get("bill month year", "bill month", "month");
      if (!/^\d{1,2}\/\d{4}$/.test(month || "")) continue;
      const prev = num(get("prev. rdg", "prev rdg")), pres = num(get("pres. rdg", "pres rdg"));
      const prevVa = num(get("prev. kvah", "prev kvah")), presVa = num(get("pres. kvah", "pres kvah"));
      const prevStat = get("prev. stat", "prev stat"), presStat = get("pres. stat", "pres stat");
      let kwh = null, note = null;
      if (prev != null && pres != null) {
        if (prevStat !== presStat) note = "meter status changed, kWh not calculated";
        else if (pres < prev) note = "meter reading reset, kWh not calculated";
        else if (pres === prev) { kwh = 0; note = "kWh reading unchanged, the meter may be stalled"; }
        else kwh = (pres - prev) * mf;
      }
      const kvah = num(get("bill units")) ?? (prevVa != null && presVa != null ? (presVa - prevVa) * mf : null);
      const subsidised = header.some((h, i) => (h.startsWith("subsidy") || h === "billed subsidy")
        && !["", "-", "0", "0.0", "0.00", "no", "false", "none", "nan", undefined].includes(cells[i]?.toLowerCase()));
      const afterSubsidy = num(get("amt. after subsidy", "amt after subsidy", "amt. aftersubsidy", "amt aftersubsidy"));
      const energy = num(get("eng. chg.", "eng chg", "energy charges", "energy charge"));
      const amount = subsidised ? afterSubsidy : energy ?? afterSubsidy;
      const rate = amount != null && kvah ? Math.round((amount / kvah) * 100) / 100 : null;
      bills.push({ month, kwh, kvah, rmd: num(get("rmd")), note, rate: rate >= RATE_MIN && rate <= RATE_MAX ? rate : null });
    }
    return bills.sort((a, b) => monthKey(b.month) - monthKey(a.month)); // newest first
  }
  return [];
}

/** Multiplication factor, contracted load (kW), connection type and name from the consumer page. */
export function parseMeta(html) {
  const cells = html.split(/<td\b[^>]*>/i).slice(1).map((c) => text(c.split(/<\/td>/i)[0]));
  const value = (label) => {
    const i = cells.findIndex((c) => c.toLowerCase().replace(/\s*:$/, "") === label && c.endsWith(":"));
    const v = i < 0 ? "" : cells[i + 1] || "";
    return v === "-" ? "" : v;
  };
  const load = value("contracted load (load unit)").match(/^([\d.]+)\s*(HP|KW)$/i);
  return {
    mf: num(value("multiplication factor")) ?? 1,
    loadKw: load ? Math.round(Number(load[1]) * (load[2].toUpperCase() === "HP" ? 0.746 : 1) * 100) / 100 : null,
    type: value("billing type (lt or ht)").toUpperCase() || null,
    name: value("name") || null,
  };
}

/** Latest bill plus the 6-month peak demand, in the field names the calculator reads. */
export function summarise(bills, meta) {
  const latest = bills.find((b) => b.kvah != null);
  if (!latest) return null;
  const peaks = bills.slice(0, RMD_MONTHS).map((b) => b.rmd).filter((v) => v > 0);
  const out = {
    consumerName: meta.name, connectedLoadKw: meta.loadKw, mf: meta.mf, billMonth: latest.month,
    recordedMdKw: latest.rmd, maxRmd6mKw: peaks.length ? Math.max(...peaks) : null,
    kwh: latest.kwh == null ? null : Math.round(latest.kwh), kvah: Math.round(latest.kvah),
    energyChargeRate: latest.rate, note: latest.note,
    powerFactor: latest.kwh && latest.kvah ? Number((latest.kwh / latest.kvah).toFixed(3)) : null,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v != null));
}

export class NotFound extends Error {}

export async function fetchApepdclLt(scno) {
  const signal = AbortSignal.timeout(30000);
  const cookies = new Map();
  const get = async (page, params, referer) => {
    const url = `${BASE}/${page}?${new URLSearchParams(params)}`;
    const headers = { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" };
    if (cookies.size) headers.Cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    if (referer) Object.assign(headers, { Referer: referer, "X-Requested-With": "XMLHttpRequest" });
    const resp = await fetch(url, { signal, headers });
    if (!resp.ok) throw new Error(`upstream returned ${resp.status}`);
    for (const c of resp.headers.getSetCookie()) {
      const pair = c.split(";")[0], eq = pair.indexOf("=");
      cookies.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
    return resp.text();
  };

  const search = await get("just.jsp", { showdetails: "true", ScNumber: `  ${scno}`, Match: "E", area: "", OfficeId: "" });
  const m = search.match(/OpenHisWin\('([^']*)','([^']*)','([^']*)',\s*'([^']*)','([^']*)','([^']*)'\)/);
  if (!m) throw new NotFound("no consumer record found");
  const [, idh, status, officeid, consid, ukscno] = m;
  const referer = `${BASE}/just.jsp?${new URLSearchParams({ IDH: idh, Status: status, OfficeId: officeid, consid, UKSCNO: ukscno })}`;
  const common = { consid, months: HISTORY_MONTHS, Section_Office: officeid, scno: idh, finyr: finYear() };

  const billsHtml = await get("Search_BillDetails.jsp", common, referer);
  const meta = parseMeta(await get("Search_customerdetails.jsp", { ...common, userid: "null", ukscno }, referer));
  const data = summarise(parseBillTable(billsHtml, meta.mf), meta);
  if (!data) throw new NotFound("no bill history found");
  return { data, type: meta.type, sourceUrl: `${BASE}/just.jsp` };
}
