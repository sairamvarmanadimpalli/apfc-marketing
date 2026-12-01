import React, { useState, useMemo, useEffect } from "react";
import {
  Download, RefreshCw, AlertCircle, CheckCircle2, Loader2, ExternalLink, Zap, Camera
} from "lucide-react";
import { assessLoad } from "./sizing.js";
import Report from "./Report.jsx";

/**
 * APFC One-Card Sales Pitch Generator — DeepAndWide Technologies
 *
 * Pricing rule:
 *   <  25 kVAR -> Rs. 2000 / kVAR
 *   25-35 kVAR -> Rs. 1800 / kVAR
 *   >  35 kVAR -> Rs. 1500 / kVAR
 *
 * Backend: Cloudflare Worker at API_BASE serving /api/bill?scno=&type=
 * Override via ?api=https://your-worker.workers.dev for staging.
 */

// ---------------------------------------------------------------------------
// CONFIG — change this after you deploy the Worker
// ---------------------------------------------------------------------------
const DEFAULT_API_BASE = "https://apfc-bill-fetcher.sairamvarmanadimpalli.workers.dev";

function getApiBase() {
  const params = new URLSearchParams(window.location.search);
  return params.get("api") || DEFAULT_API_BASE;
}

// ---------------------------------------------------------------------------
// BRAND: one codebase, two builds. `VITE_BRAND=concap` builds the Concap copy at /concap-calculator/.
// ---------------------------------------------------------------------------
const BRAND = import.meta.env.VITE_BRAND === "concap"
  ? { key: "Concap", name: "Concap Electtricals Private Limited",
      addresses: [
        ["Head Office", "Plot No. 8, Road No. 82, 2nd Floor, Film Nagar Road, Jubilee Hills, Hyderabad, Telangana - 500 033"],
        ["Unit 1", "Plot No. 90 & 91, Pilerne Industrial Estate, Pilerne, Bardez, Goa - 403511"],
        ["Unit 2", "D-3/5 & D3/6, Goa IDC, Corlim Industrial Estate, Corlim, IIHAS - 403110, Goa"],
      ], card: "CONCAP CAPACITORS", logo: "concap-logo.png",
      accent: "#e31921", accentDark: "#2e3a8c", accentLight: "#eef0fa", phone: "98664 19393", tel: "+919866419393" }
  : { key: "DeepAndWide", name: "DeepAndWide Technologies", card: "DeepAndWide Technologies", logo: null,
      accent: "#f87171", accentDark: "#dc2626", accentLight: "#fef2f2", phone: "98664 19393", tel: "+919866419393" };
const AUTO_FETCH = BRAND.key !== "Concap"; // Concap copy has no SC-number bill fetch, only photo upload and typing
const BILL_READER_URL = "https://apfc-api.deepandwide.in/read-bill";
const GOOGLE_SHEET_URL = "https://script.google.com/macros/s/AKfycbyQFq8Ps_MwZc3COzIaa-FLNkC3dFtRlMwQWFLXtju1L32ltkPewiYGKAuOy5jGON4/exec";

/** Phone photo -> JPEG base64, longest side 1800 px, so uploads stay ~300-600 KB. */
function shrinkPhoto(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1800 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL("image/jpeg", 0.85).split(",")[1]);
    };
    img.onerror = () => reject(new Error("not an image"));
    img.src = URL.createObjectURL(file);
  });
}

// ---------------------------------------------------------------------------
// PANEL MODELS (the 16 models in the Concap APFC brochure). No prices on the calculator.
// ---------------------------------------------------------------------------
const PANEL_MODELS = [
  { kvar: 13.75, steps: [1.25, 2.5, 2.5, 2.5, 5], relays: 5, incomer: "63 A" },
  { kvar: 18.75, steps: [1.25, 2.5, 5, 5, 5], relays: 5, incomer: "63 A" },
  { kvar: 23.75, steps: [1.25, 2.5, 5, 5, 10], relays: 5, incomer: "63 A" },
  { kvar: 28.75, steps: [1.25, 2.5, 5, 10, 10], relays: 5, incomer: "63 A" },
  { kvar: 33.75, steps: [1.25, 2.5, 5, 5, 10, 10], relays: 6, incomer: "100 A" },
  { kvar: 38.75, steps: [1.25, 2.5, 5, 10, 20], relays: 5, incomer: "100 A" },
  { kvar: 43.75, steps: [1.25, 2.5, 5, 5, 10, 20], relays: 6, incomer: "100 A" },
  { kvar: 48.75, steps: [1.25, 2.5, 5, 10, 10, 20], relays: 6, incomer: "100 A" },
  { kvar: 53.75, steps: [1.25, 2.5, 5, 5, 10, 10, 20], relays: 7, incomer: "160 A" },
  { kvar: 58.75, steps: [1.25, 2.5, 5, 10, 20, 20], relays: 6, incomer: "160 A" },
  { kvar: 63.75, steps: [1.25, 2.5, 5, 5, 10, 20, 20], relays: 7, incomer: "160 A" },
  { kvar: 68.75, steps: [1.25, 2.5, 5, 10, 10, 20, 20], relays: 7, incomer: "160 A" },
  { kvar: 73.75, steps: [1.25, 2.5, 5, 5, 10, 10, 20, 20], relays: 8, incomer: "160 A" },
  { kvar: 78.75, steps: [1.25, 2.5, 5, 10, 20, 20, 20], relays: 7, incomer: "160 A" },
  { kvar: 83.75, steps: [1.25, 2.5, 5, 5, 10, 20, 20, 20], relays: 8, incomer: "200 A" },
  { kvar: 88.75, steps: [1.25, 2.5, 5, 10, 10, 20, 20, 20], relays: 8, incomer: "200 A" },
];

/** Smallest brochure model that covers the need ("always round up"); null above 88.75 kVAr (parallel / custom build). */
function pickModel(requiredKvar) {
  if (!(requiredKvar > 0)) return null;
  return PANEL_MODELS.find((m) => m.kvar >= requiredKvar) || null;
}


// HT vs LT auto-detect — letters prefix = HT (e.g. MCL3800), pure digits = LT
function detectType(scno) {
  const s = (scno || "").trim().toUpperCase();
  if (/^[A-Z]{2,4}\d+$/.test(s)) return "HT";
  if (/^\d{6,16}$/.test(s)) return "LT";
  return null;
}

// Detect utility based on SC number format
function detectUtility(scno) {
  const s = (scno || "").trim();
  // APEPDCL LT: 16-digit USC or 8-digit legacy
  if (/^\d{16}$/.test(s)) return "APEPDCL";
  if (/^\d{8}$/.test(s)) return "APEPDCL";
  // TSSPDCL: 9-digit typical, or alpha-numeric HT
  if (/^\d{9,15}$/.test(s)) return "TSSPDCL";
  if (/^[A-Z]{2,4}\d+$/i.test(s)) return "TSSPDCL";
  return null;
}

// ---------------------------------------------------------------------------
// MAIN
// ---------------------------------------------------------------------------
export default function App() {
  const [apiBase] = useState(getApiBase());
  const [scno, setScno] = useState("");
  const [serviceType, setServiceType] = useState("AUTO"); // AUTO | LT | HT
  const [utility, setUtility] = useState("AUTO"); // AUTO | TSSPDCL | APEPDCL
  const [customerName, setCustomerName] = useState("");
  const [connectedLoad, setConnectedLoad] = useState("");
  const [recordedMd, setRecordedMd] = useState("");
  const [singlePhasePct, setSinglePhasePct] = useState("");
  const [maxRmd6m, setMaxRmd6m] = useState(""); // asked only when RMD and connected load are far apart
  const [totalLoad, setTotalLoad] = useState("");
  const [kwh, setKwh] = useState("");
  const [kvah, setKvah] = useState("");
  const [prevKwh, setPrevKwh] = useState(""); // meter readings; when both are filled, kWh = (present − previous) × MF
  const [presKwh, setPresKwh] = useState("");
  const [tariff, setTariff] = useState("8.18");
  const [fetchState, setFetchState] = useState("idle");
  const [fetchMsg, setFetchMsg] = useState("");
  const [billPreview, setBillPreview] = useState(null);
  const [resolvedType, setResolvedType] = useState(null);
  const [resolvedUtility, setResolvedUtility] = useState(null);
  const [mf, setMf] = useState("NA"); // Multiplication factor

  // Customer information
  const [custName, setCustName] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [custEmail, setCustEmail] = useState("");
  const [custBusiness, setCustBusiness] = useState("");
  const [submitState, setSubmitState] = useState("idle"); // idle | submitting | success | error
  const [submitMsg, setSubmitMsg] = useState("");
  const [photoState, setPhotoState] = useState("idle"); // idle | reading | done | error
  const [photoMsg, setPhotoMsg] = useState("");
  const [saveAsk, setSaveAsk] = useState(false); // name + phone popup before Save as PDF
  const [saveMsg, setSaveMsg] = useState("");
  const [savedLead, setSavedLead] = useState(false);
  useEffect(() => {
    const prev = parseFloat(prevKwh), pres = parseFloat(presKwh), m = parseFloat(mf) || 1;
    if (prevKwh !== "" && presKwh !== "" && pres >= prev) setKwh(String(Math.round((pres - prev) * m)));
  }, [prevKwh, presKwh, mf]);
  // Editing the readings so they no longer give a total clears the old kWh (but a kWh from the photo/bill fetch stays until then).
  const readingsTouched = React.useRef(false);
  useEffect(() => {
    if (!readingsTouched.current) { readingsTouched.current = true; return; }
    const prev = parseFloat(prevKwh), pres = parseFloat(presKwh);
    if (prevKwh === "" || presKwh === "" || pres < prev) setKwh("");
  }, [prevKwh, presKwh]);
  useEffect(() => { document.title = `APFC Calculator · ${BRAND.name}`; }, []);

  // Re-detect type and utility when SC number changes (if user hasn't manually picked)
  useEffect(() => {
    if (serviceType === "AUTO") {
      const t = detectType(scno);
      if (t) setResolvedType(t);
    } else {
      setResolvedType(serviceType);
    }

    if (utility === "AUTO") {
      const u = detectUtility(scno);
      if (u) setResolvedUtility(u);
    } else {
      setResolvedUtility(utility);
    }
  }, [scno, serviceType, utility]);

  // Calculations
  const calc = useMemo(() => {
    const cl = parseFloat(connectedLoad) || 0;
    const k = parseInt(kwh, 10) || 0;
    const va = parseInt(kvah, 10) || 0;
    const t = parseFloat(tariff) || 0;

    // Debug logging
    console.log('[APFC Debug] Raw values:', { connectedLoad, recordedMd, kwh, kvah, tariff, resolvedType });
    console.log('[APFC Debug] Parsed values:', { cl, k, va, t });

    const reactiveDiff = Math.max(0, va - k);
    const monthlyLossRs = reactiveDiff * t;
    const annualLossRs = monthlyLossRs * 12;
    // The panel holds PF at 0.99, not 1.0, so the bill afterwards is still kWh / 0.99 kVAh; the saving is what drops away.
    const monthlySavingRs = Math.max(0, va - k / 0.99) * t;

    const pfActual = va > 0 ? k / va : null;
    const load = assessLoad({ connectedLoad, recordedMd, maxRmd6m, totalLoad, singlePhasePct });
    const { requiredKvar } = load;
    const model = pickModel(requiredKvar);
    return {
      reactiveDiff, monthlyLossRs, annualLossRs, monthlySavingRs, pfActual,
      ...load, model, custom: requiredKvar > 0 && !model,
    };
  }, [connectedLoad, recordedMd, maxRmd6m, totalLoad, singlePhasePct, kwh, kvah, tariff, resolvedType]);

  // A newly loaded bill may be another customer's, so drop the hand-typed load details.
  const clearLoadDetails = () => { setSinglePhasePct(""); setMaxRmd6m(""); setTotalLoad(""); };

  const handleFetch = async () => {
    if (!scno.trim()) {
      setFetchState("error");
      setFetchMsg("Enter an SC number first.");
      return;
    }
    const type = serviceType === "AUTO" ? detectType(scno.trim()) : serviceType;
    if (!type) {
      setFetchState("error");
      setFetchMsg("Could not detect HT/LT — please pick manually above.");
      return;
    }
    const util = utility === "AUTO" ? (detectUtility(scno.trim()) || "TSSPDCL") : utility;
    setFetchState("loading");
    setFetchMsg(`Fetching ${type} bill from ${util}…`);
    setBillPreview(null);

    try {
      const url = `${apiBase}/api/bill?scno=${encodeURIComponent(scno.trim())}&type=${type}&utility=${util}`;
      const resp = await fetch(url);
      const json = await resp.json();
      if (!json.ok) {
        setFetchState("error");
        setFetchMsg(json.error || "Backend returned an error.");
        return;
      }
      const d = json.data || {};
      clearLoadDetails();
      setResolvedType(json.type);
      setResolvedUtility(json.utility || "TSSPDCL");
      if (d.consumerName) setCustomerName(d.consumerName);

      // HT bills: contracted MD is in kVA. Use approx kW for display, or use contractedMdKva.
      // LT bills: use contractedLoadKw directly.
      if (d.connectedLoadKw) {
        setConnectedLoad(String(d.connectedLoadKw));
      } else if (d.contractedLoadKwApprox) {
        setConnectedLoad(String(d.contractedLoadKwApprox));
      } else if (d.contractedMdKva) {
        // For HT, use contracted MD in kVA as the "load" reference
        setConnectedLoad(String(d.contractedMdKva));
      }

      // Recorded MD: kW for LT, kVA for HT
      const rmdVal = d.recordedMdKw || d.recordedMdKva;
      if (rmdVal) setRecordedMd(String(rmdVal));

      if (d.kwh) setKwh(String(d.kwh));
      if (d.kvah) setKvah(String(d.kvah));
      if (d.mf) setMf(String(d.mf));

      // Auto-fill tariff from bill's actual energy charge rate (HT only — LT bills don't expose this clearly)
      if (d.energyChargeRate) setTariff(String(d.energyChargeRate));

      setBillPreview({
        type: json.type,
        utility: json.utility || "TSSPDCL",
        name: d.consumerName,
        address: d.address,
        category: d.category,
        tariff: d.tariff,
        cl: d.connectedLoadKw || d.contractedLoadKwApprox,
        cmd: d.contractedMdKva,
        rmd: rmdVal,
        units: d.kwh,
        kvah: d.kvah,
        billAmt: d.billAmount || d.netBillAmount || d.totalAmount,
        mf: d.mf,
        pf: d.powerFactor,
        rate: d.energyChargeRate || d.effectiveTariff,
        billMonth: d.billMonth,
        billDate: d.billDate,
        feeder: d.feeder,
        voltage: d.specifiedVoltageKv,
        sourceUrl: json.sourceUrl,
        govtSubsidy: d.govtSubsidy,
        aquaSubsidy: d.aquaSubsidy,
      });
      setFetchState("success");
      const utilLabel = json.utility || "TSSPDCL";
      setFetchMsg(
        d.kvah
          ? `${json.type} bill from ${utilLabel} auto-filled. Verify before sharing.`
          : `${json.type} bill from ${utilLabel} fetched. kVAh not on this bill — enter manually if available.`
      );
    } catch (e) {
      setFetchState("error");
      setFetchMsg(`Network error: ${e.message}. Check backend URL or try manual entry.`);
    }
  };

  const handleSubmitLead = async () => {
    if (!custName.trim() || !custPhone.trim()) {
      setSubmitState("error");
      setSubmitMsg("Please fill in Name and Phone Number.");
      return;
    }

    setSubmitState("submitting");
    setSubmitMsg("Submitting your information...");

    try {
      await sendLead("Quote request");
      setSubmitState("success");
      setSubmitMsg("Thank you! We'll contact you soon.");
      setSavedLead(true);

      // Clear form after 3 seconds
      setTimeout(() => {
        setCustEmail("");
        setCustBusiness("");
        setSubmitState("idle");
        setSubmitMsg("");
      }, 3000);

    } catch (e) {
      setSubmitState("error");
      setSubmitMsg(`Error: ${e.message}. Please try again or call us.`);
    }
  };

  const sendLead = async (trigger) => {
      const leadData = {
        timestamp: new Date().toISOString(),
        name: custName.trim(),
        phone: custPhone.trim(),
        email: custEmail || "—",
        business: custBusiness || "—",
        scNumber: scno || "—",
        serviceType: resolvedType || "—",
        panelRating: (calc.model ? calc.model.kvar : calc.custom ? `Custom (${calc.requiredKvar.toFixed(1)} kVAr)` : "—") + (calc.unbalanced ? " · 3-CT" : ""),
        stepProgression: calc.model ? calc.model.steps.join(" • ") : "—",
        panelCost: "—",
        avgCostPerKvar: "—",
        withoutInstallation: `${BRAND.key} · ${trigger}`, // old 5%-option column, now "source": the sheet script writes fixed columns
        roiMonths: "—",
        monthlyLoss: calc.monthlyLossRs,
        annualLoss: calc.annualLossRs,
        connectedLoad: connectedLoad || "—",
        recordedMd: (recordedMd || "—") + (calc.basis !== "connected load" ? ` · sized on ${calc.basis} ${(calc.requiredKvar / 0.8).toFixed(1)}` : ""),
        kwh: kwh || "—",
        kvah: kvah || "—",
      };

      await fetch(GOOGLE_SHEET_URL, {
        method: "POST",
        mode: "no-cors", // Google Apps Script requires this; the response can't be read
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(leadData),
      });
  };

  const validPhone = (p) => /^(?:\+?91)?[6-9]\d{9}$/.test(p.replace(/[\s-]/g, ""));

  // Save as PDF: take name + phone first (once per visit), store them, then print.
  const handlePrint = () => (savedLead ? window.print() : (setSaveMsg(""), setSaveAsk(true)));
  const saveAndPrint = async () => {
    if (!custName.trim() || !validPhone(custPhone)) {
      setSaveMsg("Please enter your name and a 10-digit mobile number.");
      return;
    }
    setSaveMsg("Saving…");
    try {
      await sendLead("Saved PDF");
    } catch {
      // still let them have their PDF; a lost lead is better than a blocked customer
    }
    setSavedLead(true);
    setSaveAsk(false);
    setTimeout(() => window.print(), 100);
  };

  const readBillPhoto = async (file) => {
    if (!file) return;
    setPhotoState("reading");
    setPhotoMsg("Reading your bill…");
    try {
      const image = await shrinkPhoto(file);
      const r = await fetch(BILL_READER_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image, mime: "image/jpeg" }) });
      const j = await r.json();
      const d = j.data || {};
      if (j.ok) clearLoadDetails();
      if (d.consumerName) setCustomerName(d.consumerName);
      if (d.scNumber) setScno(d.scNumber);
      const load = d.connectedLoadKw || d.contractedDemandKva;
      if (load) setConnectedLoad(String(load));
      const md = d.recordedMdKw || d.recordedMdKva;
      if (md) setRecordedMd(String(md));
      if (d.kwh) setKwh(String(Math.round(d.kwh)));
      if (d.kvah) setKvah(String(Math.round(d.kvah)));
      if (d.energyChargeRate) setTariff(String(d.energyChargeRate));
      if (d.multiplicationFactor) setMf(String(d.multiplicationFactor));
      if (!j.ok) throw new Error(j.error);
      setPhotoState("done");
      setPhotoMsg(d.kvah ? "Filled from your bill photo. Please check the numbers." : "Filled what we could read. kVAh is not on this bill: please type it in.");
    } catch (e) {
      setPhotoState("error");
      setPhotoMsg(e.message && e.message !== "Failed to fetch" && e.message !== "not an image" ? e.message : "Could not read this photo. Please try again or type the values in.");
    }
  };

  const fmtRs = (n) => "₹" + Math.round(n).toLocaleString("en-IN");

  return (
    <div style={{
      minHeight: "100vh",
      background: "var(--paper)",
      fontFamily: "'Outfit', sans-serif",
      color: "var(--ink)",
      padding: "0",
    }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;600&display=swap');

        :root {
          --ink: #1f1f1f;
          --ink-soft: #6b7280;
          --paper: #fffbfa;
          --paper-warm: #fff5f3;
          --accent: ${BRAND.accent};
          --accent-dark: ${BRAND.accentDark};
          --accent-light: ${BRAND.accentLight};
          --sand: #fef7f6;
          --line: rgba(31,31,31,.08);
          --shadow-sm: 0 1px 2px rgba(31,31,31,.04);
          --shadow: 0 4px 6px -1px rgba(31,31,31,.06), 0 2px 4px -2px rgba(31,31,31,.06);
          --shadow-lg: 0 10px 15px -3px rgba(31,31,31,.07), 0 4px 6px -4px rgba(31,31,31,.07);
          --radius: 12px;
        }

        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { margin: 0; background: var(--paper); }

        /* Nav */
        .app-nav {
          position: sticky; top: 0; z-index: 50;
          backdrop-filter: blur(12px); background: rgba(255,255,255,.85);
          border-bottom: 1px solid var(--line);
        }
        .nav-inner {
          max-width: 1280px; margin: 0 auto; padding: 16px 32px;
          display: flex; justify-content: space-between; align-items: center; gap: 24px;
        }
        .logo {
          font-family: 'Outfit', sans-serif; font-weight: 700; font-size: 15px;
          letter-spacing: -.01em; color: var(--ink);
        }
        .logo span { color: var(--accent); }
        .nav-kicker {
          font-family: 'JetBrains Mono', monospace; font-size: 11px;
          letter-spacing: 0.1em; text-transform: uppercase; color: var(--ink-soft);
          font-weight: 400;
        }

        /* Container */
        .container { max-width: 1280px; margin: 0 auto; padding: 48px 32px; }

        /* Header */
        .header {
          text-align: center; margin-bottom: 48px;
        }
        .header h1 {
          font-family: 'Outfit', sans-serif; font-weight: 800;
          font-size: clamp(32px, 5vw, 48px); line-height: 1.2;
          letter-spacing: -.03em; color: var(--ink); margin-bottom: 12px;
        }
        .header h1 em {
          font-style: normal; color: var(--accent); font-weight: 800;
        }
        .header .sub {
          font-size: 16px; color: var(--ink-soft); max-width: 580px;
          margin: 0 auto; line-height: 1.6;
        }

        /* Grid */
        .grid {
          display: grid; grid-template-columns: 1fr; gap: 24px;
        }
        @media (min-width: 900px) {
          .grid { grid-template-columns: 1fr 1fr; }
        }

        /* Panel */
        .panel {
          background: white; border: 1px solid var(--line);
          padding: 32px; border-radius: calc(var(--radius) * 1.5);
          box-shadow: var(--shadow);
        }
        .panel h2 {
          font-family: 'Outfit', sans-serif; font-weight: 700;
          font-size: 18px; color: var(--ink); margin: 0 0 24px 0;
          letter-spacing: -.01em; display: flex; align-items: center; gap: 8px;
        }
        .panel h2 .num {
          display: inline-flex; align-items: center; justify-content: center;
          width: 28px; height: 28px; border-radius: 50%;
          background: var(--accent-light); color: var(--accent-dark);
          font-size: 13px; font-weight: 700;
        }

        /* Field */
        .field { margin-bottom: 20px; }
        .field label {
          display: block; font-family: 'Outfit', sans-serif;
          font-size: 13px; font-weight: 600; color: var(--ink);
          margin-bottom: 8px; letter-spacing: -.01em;
        }
        .field input, .field select {
          width: 100%; background: var(--paper); border: 1px solid var(--line);
          color: var(--ink); padding: 12px 14px;
          font-family: 'Outfit', sans-serif; font-size: 14px;
          border-radius: var(--radius); transition: all .2s;
          min-height: 44px;
        }
        .field input:focus, .field select:focus {
          outline: none; border-color: var(--accent);
          box-shadow: 0 0 0 3px var(--accent-light);
        }
        .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
        @media (max-width: 720px) {
          .row2 { grid-template-columns: 1fr; }
        }

        /* Buttons */
        .btn-primary {
          background: var(--accent); color: white;
          padding: 14px 24px; font-size: 14px; font-weight: 600;
          font-family: 'Outfit', sans-serif;
          border: none; border-radius: var(--radius);
          cursor: pointer; display: inline-flex; align-items: center; gap: 10px;
          text-decoration: none; box-shadow: var(--shadow);
          transition: all .25s; min-height: 44px;
        }
        .btn-primary:hover {
          background: var(--accent-dark); transform: translateY(-2px);
          box-shadow: var(--shadow-lg);
        }
        .btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }

        .btn-ghost {
          background: white; color: var(--ink);
          padding: 14px 20px; font-size: 14px; font-weight: 600;
          font-family: 'Outfit', sans-serif;
          border: 1px solid var(--line); border-radius: var(--radius);
          cursor: pointer; display: inline-flex; align-items: center; gap: 8px;
          text-decoration: none; box-shadow: var(--shadow-sm);
          transition: all .25s; min-height: 44px;
        }
        .btn-ghost:hover {
          border-color: var(--accent); color: var(--accent);
          transform: translateY(-2px); box-shadow: var(--shadow);
        }

        .btn-row { display: flex; gap: 12px; flex-wrap: wrap; }

        /* Status */
        .status {
          margin-top: 16px; padding: 14px 16px; font-size: 13px;
          font-family: 'Outfit', sans-serif;
          border-radius: var(--radius); display: flex; gap: 10px;
          align-items: flex-start; line-height: 1.5;
        }
        .status.success {
          background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0;
        }
        .status.error {
          background: #fef2f2; color: #991b1b; border: 1px solid #fecaca;
        }
        .status.loading {
          background: #fffbeb; color: #92400e; border: 1px solid #fde68a;
        }

        /* Preview */
        .preview {
          margin-top: 20px; padding: 20px; background: var(--sand);
          border-radius: var(--radius); border: 1px solid var(--line);
          font-family: 'JetBrains Mono', monospace; font-size: 12px;
          line-height: 1.8;
        }
        .preview .pk {
          color: var(--ink-soft); display: inline-block; min-width: 70px;
          font-weight: 600;
        }
        .preview .pv { color: var(--ink); }

        /* Type badge */
        .type-badge {
          display: inline-flex; align-items: center; justify-content: center;
          padding: 4px 10px; background: var(--accent-light);
          color: var(--accent-dark); font-family: 'JetBrains Mono', monospace;
          font-size: 11px; font-weight: 600; letter-spacing: 0.1em;
          margin-left: 8px; border-radius: 6px;
        }

        /* Calc rows */
        .calc-row {
          display: flex; justify-content: space-between; padding: 12px 0;
          border-bottom: 1px solid var(--line);
          font-family: 'Outfit', sans-serif; font-size: 14px;
        }
        .calc-row .k {
          color: var(--ink-soft); font-size: 13px; font-weight: 500;
        }
        .calc-row .v {
          color: var(--ink); font-weight: 600;
        }
        .calc-row .v.highlight {
          color: var(--accent-dark); font-weight: 700;
        }

        /* Print card */
        .card-wrap { display: flex; justify-content: center; padding: 32px 0; }
        .pitch-card {
          width: 360px;
          background: linear-gradient(135deg, var(--accent) 0%, var(--accent-dark) 100%);
          color: white; padding: 14px 16px;
          border-radius: calc(var(--radius) * 1.5);
          box-shadow: var(--shadow-lg); position: relative; overflow: visible;
        }
        .pitch-card::before {
          content: ''; position: absolute; inset: 0;
          background: radial-gradient(circle at 30% 20%, rgba(255,255,255,0.1) 0%, transparent 50%);
          pointer-events: none;
        }
        .brand {
          font-size: 7px; letter-spacing: 0.15em; text-transform: uppercase;
          font-family: 'JetBrains Mono', monospace; font-weight: 700;
          color: white; text-align: center; padding-bottom: 5px;
          border-bottom: 1px solid rgba(255,255,255,0.3); position: relative;
        }
        .sc-rmd-row {
          display: flex; justify-content: space-between; align-items: center;
          margin-top: 5px; padding: 3px 6px;
          background: rgba(255,255,255,0.15); border-radius: 3px;
          font-family: 'JetBrains Mono', monospace; font-size: 8px;
          letter-spacing: 0.03em;
        }
        .card-grid {
          display: grid; grid-template-columns: 1fr 1fr; gap: 5px 10px;
          margin-top: 6px; font-family: 'JetBrains Mono', monospace;
          font-size: 8px; position: relative;
        }
        .field-row {
          display: flex; justify-content: space-between; align-items: center; gap: 3px;
        }
        .field-row .lbl {
          letter-spacing: 0.08em; text-transform: uppercase; font-size: 6px;
          color: rgba(255,255,255,0.9); font-weight: 700;
        }
        .field-row .val {
          background: white; color: var(--accent-dark);
          padding: 2px 5px; font-weight: 700; font-size: 8px;
          min-width: 45px; text-align: center; letter-spacing: 0.01em;
          border-radius: 2px;
        }
        .card-footer {
          margin-top: 8px; padding-top: 6px;
          border-top: 1px solid rgba(255,255,255,0.2);
          font-size: 6px; font-family: 'JetBrains Mono', monospace;
          letter-spacing: 0.08em; color: rgba(255,255,255,0.8);
          display: flex; justify-content: space-between;
        }

        .actions { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 20px; }
        .spin { animation: spin 0.8s linear infinite; }
        @keyframes spin { from { transform: rotate(0); } to { transform: rotate(360deg); } }

        .footer-note {
          margin-top: 48px; text-align: center;
          font-family: 'JetBrains Mono', monospace; font-size: 11px;
          color: var(--ink-soft); letter-spacing: 0.05em;
          border-top: 1px solid var(--line); padding-top: 24px;
        }

        @media (max-width: 720px) {
          .container { padding: 32px 20px; }
          .panel { padding: 24px 20px; }
          .header { margin-bottom: 32px; }
        }

        @media print {
          body { background: white !important; }
          .container > *:not(.print-area) { display: none !important; }
          .print-area { display: block !important; padding: 40px; }
        }
      `}</style>

      <nav className="app-nav">
        <div className="nav-inner">
          {BRAND.logo
            ? <img src={import.meta.env.BASE_URL + BRAND.logo} alt={BRAND.name} style={{ height: 34, mixBlendMode: "multiply" }} />
            : <div className="logo">Deep<span>&</span>Wide</div>}
          <div className="nav-kicker">APFC Calculator{AUTO_FETCH && ` · ${resolvedUtility || "TSSPDCL"} ${resolvedUtility === "APEPDCL" ? "(AP Eastern)" : "(Telangana)"}`}</div>
        </div>
      </nav>

      <div className="container">
        <div className="header">
          <h1><em>APFC</em> Calculator</h1>
          <div className="sub">Find the right APFC panel and your monthly loss from {AUTO_FETCH ? "TSSPDCL & APEPDCL bills" : "your electricity bill"} — LT and HT supported</div>
        </div>

        <div className="grid">
          <div className="panel">
            {AUTO_FETCH && (<>
            <h2>
              <span className="num">1</span>Your connection
              {resolvedType && <span className="type-badge">{resolvedType}</span>}
              {resolvedUtility && <span className="type-badge" style={{ marginLeft: 4, background: resolvedUtility === "APEPDCL" ? "#e8f5e9" : "var(--accent-light)", color: resolvedUtility === "APEPDCL" ? "#2e7d32" : "var(--accent-dark)" }}>{resolvedUtility}</span>}
            </h2>
            <div className="field">
              <label>Utility / DISCOM</label>
              <select value={utility} onChange={(e) => setUtility(e.target.value)}>
                <option value="AUTO">AUTO — detect from SC number</option>
                <option value="TSSPDCL">TSSPDCL — Telangana Southern</option>
                <option value="APEPDCL">APEPDCL — AP Eastern</option>
              </select>
            </div>
            <div className="field">
              <label>SC / USC Number {resolvedUtility === "APEPDCL" ? "(16-digit USC like 1413290408002001)" : "(9-digit like 113400807, HT like MCL3800)"}</label>
              <input
                value={scno}
                onChange={(e) => setScno(e.target.value)}
                placeholder={resolvedUtility === "APEPDCL" ? "e.g. 1413290408002001" : "e.g. 113400807 or MCL3800"}
                onKeyDown={(e) => e.key === "Enter" && handleFetch()}
              />
            </div>
            <div className="field">
              <label>Connection Type</label>
              <select value={serviceType} onChange={(e) => setServiceType(e.target.value)}>
                <option value="AUTO">AUTO — detect from SC number</option>
                <option value="LT">LT — Low Tension</option>
                <option value="HT">HT — High Tension</option>
              </select>
            </div>
            <div className="btn-row">
              <button className="btn-primary" onClick={handleFetch} disabled={fetchState === "loading"}>
                {fetchState === "loading"
                  ? <><Loader2 size={16} className="spin" /> Fetching…</>
                  : <><RefreshCw size={16} /> Fetch from {resolvedUtility || "TSSPDCL"}</>}
              </button>
              {billPreview?.sourceUrl && (
                <a href={billPreview.sourceUrl} target="_blank" rel="noopener noreferrer" className="btn-ghost">
                  <ExternalLink size={16} /> Open Source Bill
                </a>
              )}
            </div>

            {fetchMsg && (
              <div className={`status ${fetchState === "success" ? "success" : fetchState === "error" ? "error" : "loading"}`}>
                {fetchState === "success"
                  ? <CheckCircle2 size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                  : fetchState === "loading"
                    ? <Loader2 size={14} className="spin" style={{ flexShrink: 0, marginTop: 2 }} />
                    : <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 2 }} />}
                <span>{fetchMsg}</span>
              </div>
            )}

            {billPreview && (
              <div className="preview">
                <div><span className="pk">TYPE</span><span className="pv">{billPreview.type} · {billPreview.utility}</span></div>
                {billPreview.billMonth && (<div><span className="pk">MONTH</span><span className="pv">{billPreview.billMonth}</span></div>)}
                {billPreview.billDate && !billPreview.billMonth && (<div><span className="pk">DATE</span><span className="pv">{billPreview.billDate}</span></div>)}
                {billPreview.name && (<div><span className="pk">NAME</span><span className="pv">{billPreview.name}</span></div>)}
                {billPreview.address && (<div><span className="pk">ADDR</span><span className="pv">{billPreview.address}</span></div>)}
                {billPreview.category && (<div><span className="pk">CAT</span><span className="pv">{billPreview.category}</span></div>)}
                {billPreview.voltage && (<div><span className="pk">KV</span><span className="pv">{billPreview.voltage} kV</span></div>)}
                {billPreview.feeder && (<div><span className="pk">FEEDER</span><span className="pv">{billPreview.feeder}</span></div>)}
                {billPreview.cmd && (<div><span className="pk">CMD</span><span className="pv">{billPreview.cmd} kVA</span></div>)}
                {billPreview.cl && (<div><span className="pk">CL</span><span className="pv">{billPreview.cl} {billPreview.type === "HT" ? "kVA~" : "kW"}</span></div>)}
                {billPreview.rmd && (<div><span className="pk">RMD</span><span className="pv">{billPreview.rmd} {billPreview.type === "HT" ? "kVA" : "kW"}</span></div>)}
                {billPreview.units && (<div><span className="pk">KWH</span><span className="pv">{billPreview.units.toLocaleString("en-IN")}</span></div>)}
                {billPreview.kvah && (<div><span className="pk">KVAH</span><span className="pv">{billPreview.kvah.toLocaleString("en-IN")}</span></div>)}
                {billPreview.pf && (<div><span className="pk">PF</span><span className="pv">{billPreview.pf}</span></div>)}
                {billPreview.rate && (<div><span className="pk">RATE</span><span className="pv">₹{billPreview.rate}/unit</span></div>)}
                {billPreview.billAmt && (<div><span className="pk">BILL</span><span className="pv">₹{billPreview.billAmt.toLocaleString("en-IN")}</span></div>)}
                {billPreview.govtSubsidy > 0 && (<div><span className="pk">SUBSIDY</span><span className="pv">₹{billPreview.govtSubsidy.toLocaleString("en-IN")} (Govt)</span></div>)}
                {billPreview.aquaSubsidy > 0 && (<div><span className="pk">AQUA</span><span className="pv">₹{billPreview.aquaSubsidy.toLocaleString("en-IN")} (Aqua)</span></div>)}
                {billPreview.mf && (<div><span className="pk">MF</span><span className="pv">{billPreview.mf}</span></div>)}
              </div>
            )}

            <div style={{ height: 32 }} />
            </>)}
            <h2><span className="num">{AUTO_FETCH ? 2 : 1}</span>Your bill</h2>
            <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '12px', border: '2px dashed var(--accent)', borderRadius: 10, cursor: 'pointer', marginBottom: 8, fontWeight: 600, color: 'var(--accent-dark)' }}>
              {photoState === "reading" ? <Loader2 size={16} className="spin" /> : <Camera size={16} />}
              {photoState === "reading" ? "Reading your bill…" : "Upload a photo of the bill"}
              <input type="file" accept="image/*" style={{ display: 'none' }} disabled={photoState === "reading"} onChange={(e) => { readBillPhoto(e.target.files[0]); e.target.value = ""; }} />
            </label>
            {photoMsg && photoState !== "reading" && (
              <div style={{ fontSize: 12, marginBottom: 12, color: photoState === "error" ? 'var(--brick)' : 'var(--moss)' }}>{photoMsg}</div>
            )}
            <div style={{ fontSize: 11, color: 'var(--ink-soft)', marginBottom: 12, textAlign: 'center' }}>or type the values below</div>
            <div className="field"><label>Customer Name</label><input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="e.g. B SRINIVAS" /></div>
            <div className="row2">
              <div className="field"><label>Connected Load (kW)</label><input value={connectedLoad} onChange={(e) => setConnectedLoad(e.target.value)} placeholder="39" /></div>
              <div className="field"><label>Recorded MD (kW or kVA)</label><input value={recordedMd} onChange={(e) => setRecordedMd(e.target.value)} placeholder="36.54" /></div>
            </div>
            {calc.loadGap && (
              <>
                <div role="alert" className="status error" style={{ marginTop: 0, marginBottom: 16 }}>
                  <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span><strong>Recorded MD and connected load differ by 30% or more.</strong> For a better recommendation, enter the maximum RMD of the last 6 months or the total calculated load.</span>
                </div>
                <div className="row2" style={{ alignItems: 'end' }}>
                  <div className="field"><label>Max RMD, last 6 months</label><input inputMode="decimal" value={maxRmd6m} onChange={(e) => setMaxRmd6m(e.target.value)} placeholder="kW or kVA" /></div>
                  <div className="field"><label>Total calculated load (kW)</label><input inputMode="decimal" value={totalLoad} onChange={(e) => setTotalLoad(e.target.value)} placeholder="sum of all equipment" /></div>
                </div>
              </>
            )}
            <div className="field"><label>Single-phase load (% of total)</label><input inputMode="decimal" value={singlePhasePct} onChange={(e) => setSinglePhasePct(e.target.value)} placeholder="e.g. 60" /></div>
            <div className="field" style={{ marginBottom: 6 }}><label>kWh consumed</label></div>
            <div className="row2">
              <div className="field"><label style={{ fontWeight: 400 }}>Previous reading</label><input inputMode="decimal" value={prevKwh} onChange={(e) => setPrevKwh(e.target.value)} placeholder="e.g. 152300" /></div>
              <div className="field"><label style={{ fontWeight: 400 }}>Present reading</label><input inputMode="decimal" value={presKwh} onChange={(e) => setPresKwh(e.target.value)} placeholder="e.g. 159974" /></div>
            </div>
            <div className="row2" style={{ alignItems: 'end' }}>
              <div className="field"><label style={{ fontWeight: 400 }}>MF (multiplication factor)</label><input inputMode="decimal" value={mf === "NA" ? "" : mf} onChange={(e) => setMf(e.target.value || "NA")} placeholder="1" /></div>
              <div className="field" style={{ fontSize: 15, fontWeight: 700, paddingBottom: 10 }}>
                {prevKwh !== "" && presKwh !== "" && parseFloat(presKwh) < parseFloat(prevKwh)
                  ? <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--brick)' }}>Present reading is smaller than previous. Please check.</span>
                  : kwh
                    ? <>= {Number(kwh).toLocaleString("en-IN")} kWh <span style={{ display: 'block', fontSize: 11, fontWeight: 400, color: 'var(--ink-soft)' }}>{prevKwh !== "" && presKwh !== "" ? `(${presKwh} − ${prevKwh}) × ${parseFloat(mf) || 1}` : "from the bill"}</span></>
                    : <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--ink-soft)' }}>Enter both readings</span>}
              </div>
            </div>
            <div className="field"><label>Billed units (kVAh)</label><input value={kvah} onChange={(e) => setKvah(e.target.value)} placeholder="8935" /></div>
            <div className="field"><label>Energy charge (₹ per kVAh)</label><input value={tariff} onChange={(e) => setTariff(e.target.value)} placeholder="8.18" /></div>
          </div>

          <div className="panel">
            <h2><span className="num">{AUTO_FETCH ? 3 : 2}</span>The math</h2>
            {calc.pfActual > 1 && (
              <div style={{ fontSize: 13, color: 'var(--brick)', marginBottom: 10 }}>kWh is more than kVAh, which a meter can't show. Please check the readings, MF and billed units.</div>
            )}
            {calc.pfActual && calc.pfActual <= 1 && (
              <div className="calc-row">
                <span className="k">Power factor</span>
                <span className="v" style={{ color: calc.pfActual < 0.9 ? 'var(--brick)' : calc.pfActual < 0.95 ? 'var(--mustard)' : 'var(--moss)' }}>
                  {calc.pfActual.toFixed(2)} — {calc.pfActual < 0.9 ? 'you\'re losing money here' : calc.pfActual < 0.95 ? 'room to improve' : 'healthy'}
                </span>
              </div>
            )}
<div className="calc-row"><span className="k">Reactive penalty (kVAh − kWh)</span><span className="v">{calc.reactiveDiff.toLocaleString("en-IN")}</span></div>
            <div className="calc-row"><span className="k">Monthly penalty</span><span className="v highlight">{fmtRs(calc.monthlyLossRs)}</span></div>
            <div className="calc-row"><span className="k">Annual penalty</span><span className="v">{fmtRs(calc.annualLossRs)}</span></div>
            <div className="calc-row"><span className="k">Monthly saving at PF 0.99</span><span className="v">{fmtRs(calc.monthlySavingRs)}</span></div>
            <div className="calc-row"><span className="k">kVAr required (0.8 × {calc.basis})</span><span className="v">{calc.requiredKvar > 0 ? calc.requiredKvar.toFixed(2) + " kVAr" : "—"}</span></div>
            {calc.model && (
              <>
                <div className="calc-row"><span className="k">Recommended panel</span><span className="v highlight">{calc.model.kvar} kVAr</span></div>
                <div className="calc-row"><span className="k">Capacitor steps</span><span className="v" style={{ fontSize: 12 }}>{calc.model.steps.join(" + ")} kVAr</span></div>
                <div className="calc-row"><span className="k">Relays · Incomer</span><span className="v">{calc.model.relays} · {calc.model.incomer}</span></div>
              </>
            )}
            {calc.needsBetterData && (
              <div role="alert" className="status error">
                <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>Preliminary recommendation: recorded MD and connected load are 30% or more apart. Enter the 6-month max RMD or total calculated load under "Your bill".</span>
              </div>
            )}
            {calc.unbalanced && (
              <div role="alert" className="status error">
                <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                <span><strong>Unbalanced load expected</strong> (80% or more is single-phase). We recommend a 3-phase APFC panel with 3 CT inputs (one per phase). A single-CT panel assumes the load is balanced.</span>
              </div>
            )}
            {calc.custom && (
              <div style={{ marginTop: '16px', padding: '12px 16px', background: '#e8f5e9', border: '2px solid #2e7d32', borderRadius: '8px', fontSize: '13px', lineHeight: '1.6' }}>
                <strong style={{ color: '#2e7d32', display: 'block', marginBottom: '4px' }}>Custom build</strong>
                Above 88.75 kVAr we use panels in parallel or a custom build. Call us at <a href={"tel:" + BRAND.tel} style={{ color: '#2e7d32', fontWeight: 600 }}>+91 {BRAND.phone}</a>.
              </div>
            )}

            <div className="actions"><button className="btn-primary" onClick={handlePrint}><Download size={16} /> Print / Save as PDF</button></div>
          </div>

          <div className="panel">
            <h2><span className="num">{AUTO_FETCH ? 4 : 3}</span>Quote details</h2>
            <div className="field">
              <label>Name *</label>
              <input
                value={custName}
                onChange={(e) => setCustName(e.target.value)}
                placeholder="Enter your name"
              />
            </div>
            <div className="field">
              <label>Phone Number *</label>
              <input
                value={custPhone}
                onChange={(e) => setCustPhone(e.target.value)}
                placeholder="e.g. 9876543210"
                type="tel"
              />
            </div>
            <div className="field">
              <label>Email</label>
              <input
                value={custEmail}
                onChange={(e) => setCustEmail(e.target.value)}
                placeholder="your.email@example.com"
                type="email"
              />
            </div>
            <div className="field">
              <label>Business/Location Name</label>
              <input
                value={custBusiness}
                onChange={(e) => setCustBusiness(e.target.value)}
                placeholder="e.g. ABC Salon, Hyderabad"
              />
            </div>
            <div style={{ marginTop: '16px', padding: '12px', background: 'rgba(0,0,0,0.02)', borderRadius: '8px', fontSize: '12px', color: 'var(--ink-soft)' }}>
              <strong>Summary:</strong> {calc.model ? `${calc.model.kvar} kVAr ${calc.unbalanced ? "3-CT " : ""}APFC panel (${calc.model.steps.join(" + ")})` : calc.custom ? `Custom ${calc.unbalanced ? "3-CT " : ""}APFC panel` : "—"} • Saving {fmtRs(calc.monthlySavingRs)}/month
            </div>

            {submitMsg && (
              <div style={{
                marginTop: '12px',
                padding: '12px',
                borderRadius: '8px',
                fontSize: '13px',
                background: submitState === 'success' ? '#e8f5e9' : submitState === 'error' ? '#ffebee' : '#fff3e0',
                color: submitState === 'success' ? '#2e7d32' : submitState === 'error' ? '#c62828' : '#e65100',
                border: `1px solid ${submitState === 'success' ? '#2e7d32' : submitState === 'error' ? '#c62828' : '#e65100'}`,
              }}>
                {submitMsg}
              </div>
            )}

            <div className="actions">
              <button
                className="btn-primary"
                onClick={handleSubmitLead}
                disabled={!custName || !custPhone || submitState === 'submitting'}
                style={{ opacity: (!custName || !custPhone || submitState === 'submitting') ? 0.5 : 1 }}
              >
                {submitState === 'submitting' ? 'Submitting...' : 'Submit Quote Request'}
              </button>
            </div>
          </div>
        </div>

        {saveAsk && (
          <div role="dialog" aria-modal="true" aria-label="Your details" onClick={(e) => e.target === e.currentTarget && setSaveAsk(false)}
            style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', display: 'grid', placeItems: 'center', zIndex: 50, padding: 16 }}>
            <div className="panel" style={{ width: '100%', maxWidth: 380 }}>
              <h2 style={{ marginTop: 0 }}>Save your report</h2>
              <p style={{ fontSize: 13, color: 'var(--ink-soft)', marginTop: -4 }}>Enter your name and mobile number to download the PDF.</p>
              <div className="field"><label>Name *</label><input autoFocus value={custName} onChange={(e) => setCustName(e.target.value)} placeholder="Enter your name" /></div>
              <div className="field"><label>Mobile number *</label><input type="tel" inputMode="numeric" value={custPhone} onChange={(e) => setCustPhone(e.target.value)} placeholder="e.g. 9876543210" /></div>
              {saveMsg && <div style={{ fontSize: 12, color: saveMsg === "Saving…" ? 'var(--ink-soft)' : 'var(--brick)', marginBottom: 8 }}>{saveMsg}</div>}
              <div className="actions" style={{ display: 'flex', gap: 8 }}>
                <button className="btn-primary" onClick={saveAndPrint} disabled={saveMsg === "Saving…"}><Download size={16} /> Save as PDF</button>
                <button className="btn-ghost" onClick={() => setSaveAsk(false)}>Cancel</button>
              </div>
            </div>
          </div>
        )}

        <div className="print-area">
          {BRAND.key === "Concap" ? (
            <Report brand={BRAND} calc={calc} kwh={kwh} kvah={kvah} tariff={tariff}
              preparedFor={[customerName || custName, custBusiness].filter(Boolean).join(", ")}
              rows={[
                ["SC number", scno],
                ["Connection", resolvedType],
                ["Connected load", connectedLoad && `${connectedLoad} kW`],
                ["Recorded MD", recordedMd && `${recordedMd} ${resolvedType === "HT" ? "kVA" : "kW"}`],
                ["Max RMD, 6 months", calc.loadGap && maxRmd6m],
                ["Total calculated load", calc.loadGap && totalLoad && `${totalLoad} kW`],
                ["Single-phase load", singlePhasePct && `${singlePhasePct}%`],
                ["Multiplication factor", mf !== "NA" && mf],
                ["kWh consumed", kwh && Number(kwh).toLocaleString("en-IN")],
                ["Billed units (kVAh)", kvah && Number(kvah).toLocaleString("en-IN")],
                ["Energy charge", tariff && `₹${tariff} per kVAh`],
              ]} />
          ) : (
          <div className="card-wrap">
            <div className="pitch-card">
              <div className="brand">{BRAND.card}</div>
              <div className="sc-rmd-row">
                <span>SC: <strong>{scno || "NA"}</strong></span>
                <span>MF: <strong>{mf}</strong></span>
                <span>Peak: <strong>{recordedMd || "NA"} kW</strong></span>
              </div>
              <div className="card-grid">
                <div className="field-row"><span className="lbl">Apparent</span><span className="val">{kvah ? kvah.toLocaleString("en-IN") : "NA"}</span></div>
                <div className="field-row"><span className="lbl">Load</span><span className="val">{connectedLoad || "NA"} kW</span></div>
                <div className="field-row"><span className="lbl">Real</span><span className="val">{kwh ? kwh.toLocaleString("en-IN") : "NA"}</span></div>
                <div className="field-row"><span className="lbl">Panel</span><span className="val">{calc.model ? calc.model.kvar + " kVAr" : calc.custom ? "Custom" : "NA"}</span></div>
                <div className="field-row"><span className="lbl">Penalty</span><span className="val">{calc.reactiveDiff ? calc.reactiveDiff.toLocaleString("en-IN") : "NA"}</span></div>
                <div className="field-row"><span className="lbl">Relays</span><span className="val">{calc.model ? calc.model.relays : "NA"}</span></div>
                <div className="field-row"><span className="lbl">You lose</span><span className="val">{calc.monthlyLossRs > 0 ? "₹" + Math.round(calc.monthlyLossRs).toLocaleString("en-IN") + "/mo" : "NA"}</span></div>
                <div className="field-row"><span className="lbl">Saving</span><span className="val">{calc.monthlySavingRs > 0 ? "₹" + Math.round(calc.monthlySavingRs).toLocaleString("en-IN") + "/mo" : "NA"}</span></div>
              </div>
              {(calc.unbalanced || calc.needsBetterData) && (
                <div className="sc-rmd-row">
                  <span>{[calc.unbalanced && "Unbalanced load: 3-CT panel", calc.needsBetterData && "Preliminary size"].filter(Boolean).join(" · ")}</span>
                </div>
              )}
              <div className="card-footer">
                <span>{customerName ? customerName.toUpperCase().slice(0, 25) : (resolvedType || "—")}</span>
                <span>DM your bill: {BRAND.phone}</span>
              </div>
            </div>
          </div>
          )}
        </div>

        {AUTO_FETCH && (
          <div className="footer-note">
            API: {apiBase} · Override with ?api=https://...
          </div>
        )}
      </div>
    </div>
  );
}
