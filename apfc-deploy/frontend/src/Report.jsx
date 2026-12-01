import React from "react";
import { KVAR_PER_KW } from "./sizing.js";

const n = (v) => Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const rs = (v) => "₹" + Math.round(v).toLocaleString("en-IN");

const CSS = `
  .rep { max-width: 794px; margin: 32px auto 0; background: #fff; color: #1f1f1f; border: 1px solid var(--line); border-radius: 12px; padding: 32px; font-size: 13px; line-height: 1.5; }
  .rep-head { display: flex; justify-content: space-between; align-items: center; gap: 16px; border-bottom: 3px solid var(--accent-dark); padding-bottom: 12px; }
  .rep-head img { height: 40px; }
  .rep h3 { font-size: 11px; letter-spacing: .1em; text-transform: uppercase; color: var(--accent-dark); margin: 20px 0 8px; }
  .rep-title { font-size: 18px; font-weight: 800; text-align: right; }
  .rep-hero { margin-top: 16px; padding: 18px 20px; border-radius: 10px; background: var(--accent-dark); color: #fff; }
  .rep-hero strong { display: block; font-size: 30px; line-height: 1.2; }
  .rep-chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0; }
  .rep-chips span { background: #fff; color: var(--accent-dark); font-weight: 700; border-radius: 4px; padding: 2px 10px; }
  .rep-warn { margin-top: 10px; padding: 10px 14px; border: 2px solid #c62828; border-radius: 8px; color: #b71c1c; font-weight: 600; }
  .rep-money { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
  .rep-money div { border: 1px solid #ddd; border-radius: 8px; padding: 10px; }
  .rep-money b { display: block; font-size: 18px; }
  .rep-bar { display: grid; grid-template-columns: 130px 1fr 110px; align-items: center; gap: 10px; margin-top: 6px; }
  .rep-bar i { display: block; height: 14px; border-radius: 3px; }
  .rep table { width: 100%; border-collapse: collapse; }
  .rep td { padding: 5px 0; border-bottom: 1px solid #e5e5e5; }
  .rep td:nth-child(even) { text-align: right; font-weight: 600; padding-right: 20px; }
  .rep td:last-child { padding-right: 0; }
  .rep-foot { margin-top: 20px; border-top: 3px solid var(--accent); padding-top: 10px; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; font-weight: 600; }
  .rep-addr { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-top: 10px; font-size: 11px; color: #333; break-inside: avoid; }
  .rep-addr b { display: block; color: var(--accent-dark); }
  .rep-note { margin-top: 8px; font-size: 11px; color: #555; }
  /* screen only: an A4 page is narrower than 600px-plus phone rules would assume */
  @media screen and (max-width: 600px) { .rep { padding: 18px; } .rep-money { grid-template-columns: 1fr 1fr; } .rep-addr { grid-template-columns: 1fr; } .rep-bar { grid-template-columns: 1fr; gap: 2px; } }
  @media print {
    @page { size: A4; margin: 12mm; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .app-nav { display: none !important; }
    #root > div { min-height: 0 !important; }
    .container, .print-area { padding: 0 !important; max-width: none; }
    .rep { margin: 0; border: 0; padding: 0; max-width: none; }
    .rep-hero, .rep-money, .rep table { break-inside: avoid; }
  }
`;

/** One-page A4 report shown on screen and saved as PDF. `rows` are [label, value] pairs; empty values are dropped. */
export default function Report({ brand, calc, preparedFor, rows, kwh, kvah, tariff }) {
  const k = parseInt(kwh, 10) || 0;
  const va = parseInt(kvah, 10) || 0;
  const hasMoney = calc.pfActual > 0 && calc.pfActual <= 1 && parseFloat(tariff) > 0;
  const after = Math.min(va, k / 0.99);
  const shown = rows.filter(([, v]) => v);
  const pairs = [];
  for (let i = 0; i < shown.length; i += 2) pairs.push(shown.slice(i, i + 2));

  return (
    <div className="rep">
      <style>{CSS}</style>
      <div className="rep-head">
        <img src={import.meta.env.BASE_URL + brand.logo} alt={brand.name} />
        <div className="rep-title">
          APFC Panel Recommendation
          <div style={{ fontSize: 12, fontWeight: 400 }}>{new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</div>
        </div>
      </div>
      {preparedFor && <div style={{ marginTop: 12 }}>Prepared for <b>{preparedFor}</b></div>}

      {calc.requiredKvar > 0 ? (
        <div className="rep-hero">
          Recommended panel
          <strong>{calc.model ? `${calc.model.kvar} kVAr` : "Custom build"}{calc.unbalanced && " · 3-CT"}</strong>
          {calc.model ? (
            <>
              <div className="rep-chips">{calc.model.steps.map((s, i) => <span key={i}>{s}</span>)}</div>
              <div>Capacitor steps in kVAr · {calc.model.relays} relays · {calc.model.incomer} incomer</div>
            </>
          ) : <div>Above 88.75 kVAr we use panels in parallel or a custom build.</div>}
          <div>Requirement: {calc.requiredKvar.toFixed(2)} kVAr ({KVAR_PER_KW} × {calc.basis} of {n(calc.requiredKvar / KVAR_PER_KW)})</div>
        </div>
      ) : <div className="rep-warn">Enter the connected load to get a panel recommendation.</div>}

      {calc.needsBetterData && <div className="rep-warn">Preliminary: recorded MD and {calc.comparedWith} are 30% or more apart. Share the maximum RMD of the last 6 months or the total calculated load to confirm the size.</div>}
      {calc.unbalanced && <div className="rep-warn">Unbalanced load expected (80% or more is single-phase). Use a 3-phase APFC panel with 3 CT inputs, one per phase. A single-CT panel assumes the load is balanced.</div>}

      {hasMoney && (
        <>
          <h3>What low power factor costs you</h3>
          <div className="rep-money">
            <div>Power factor now<b>{calc.pfActual.toFixed(2)}</b></div>
            <div>Monthly penalty<b>{rs(calc.monthlyLossRs)}</b></div>
            <div>Monthly saving at PF 0.99<b>{rs(calc.monthlySavingRs)}</b></div>
            <div>Yearly saving at PF 0.99<b>{rs(calc.monthlySavingRs * 12)}</b></div>
          </div>
          <h3>Billed units per month</h3>
          {[["Now", va, "var(--accent)"], ["At PF 0.99", after, "var(--accent-dark)"]].map(([label, units, color]) => (
            <div className="rep-bar" key={label}>
              <span>{label}</span>
              <span><i style={{ width: `${(units / va) * 100}%`, background: color }} /></span>
              <b>{Math.round(units).toLocaleString("en-IN")} kVAh</b>
            </div>
          ))}
        </>
      )}

      {pairs.length > 0 && (
        <>
          <h3>Figures used</h3>
          <table>
            <tbody>
              {pairs.map((pair) => (
                <tr key={pair[0][0]}>{pair.map(([label, v]) => <React.Fragment key={label}><td>{label}</td><td>{v}</td></React.Fragment>)}</tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <div className="rep-note">Estimate based on the figures above from one month's bill, counting energy charges only. Actual savings depend on your load.</div>
      <div className="rep-foot"><span>{brand.name}</span><span>Call us: +91 {brand.phone}</span></div>
      <div className="rep-addr">
        {brand.addresses.map(([label, text]) => <div key={label}><b>{label}</b>{text}</div>)}
      </div>
    </div>
  );
}
