// Run: node apepdcl.check.js  (made-up bill data, no network)
import assert from "node:assert/strict";
import { finYear, parseBillTable, parseMeta, summarise } from "./apepdcl.js";

const row = (...c) => `<tr>${c.map((v) => `<td>${v}</td>`).join("")}</tr>`;
const head = row("Bill Month Year", "Prev. Rdg", "Pres. Rdg", "Prev. Stat", "Pres. Stat", "Bill Units", "RMD", "Eng. Chg.", "Amt. after Subsidy", "Subsidy (Tariff)");
const html = `<table><tr><td>x</td></tr></table><table>${head}
${row("09/2026", "1000", "1090", "01", "01", "1000", "30", "7000", "9000", "0")}
${row("10/2026", "1090", "1180", "01", "01", "1000", "25", "8000", "5000", "-")}
${row("03/2026", "1", "2", "01", "01", "10", "99", "80", "90", "")}
${row("04/2026", "1", "2", "01", "01", "10", "1", "80", "90", "")}
${row("05/2026", "1", "2", "01", "01", "10", "1", "80", "90", "")}
${row("06/2026", "1", "2", "01", "01", "10", "1", "80", "90", "")}
${row("07/2026", "1", "2", "01", "01", "10", "1", "80", "90", "")}</table>`;
const meta = parseMeta(`<table><tr><td>Name:</td><td>TEST&nbsp;SHOP</td><td>Phone Number:</td><td>999</td></tr>
<tr><td>Multiplication Factor:</td><td>10</td><td>Contracted Load (Load Unit):</td><td>50HP</td></tr>
<tr><td>Billing Type (LT or HT):</td><td>lt</td></tr></table>`);
assert.deepEqual(meta, { mf: 10, loadKw: 37.3, type: "LT", name: "TEST SHOP" });

const bills = parseBillTable(html, meta.mf);
assert.equal(bills[0].month, "10/2026"); // newest first
const d = summarise(bills, meta);
assert.deepEqual([d.kwh, d.kvah, d.recordedMdKw, d.maxRmd6mKw, d.energyChargeRate], [900, 1000, 25, 30, 8]); // 03/2026 is outside 6 months
assert.ok(!JSON.stringify(d).includes("999")); // phone is never returned

const one = (...c) => parseBillTable(`<table>${head}${row(...c)}</table>`)[0];
assert.equal(one("10/2026", "5", "4", "01", "01", "10", "1", "80", "90", "").kwh, null);
assert.equal(one("10/2026", "5", "9", "01", "02", "10", "1", "80", "90", "").kwh, null);
assert.equal(one("10/2026", "5", "9", "01", "01", "10", "1", "80", "40", "12").rate, 4); // subsidised: post-subsidy rate
assert.equal(summarise([], meta), null);
assert.equal(finYear(new Date("2027-03-31")), "2026-2027");
assert.equal(finYear(new Date("2027-04-01")), "2027-2028");
console.log("apepdcl ok");
