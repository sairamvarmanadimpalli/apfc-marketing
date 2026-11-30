import React, { useState, useMemo, useEffect } from "react";
import {
  Download, RefreshCw, AlertCircle, CheckCircle2, Loader2, ExternalLink, Zap
} from "lucide-react";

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
// PRICING & SIZING (Actual DeepAndWide panel configurations)
// ---------------------------------------------------------------------------

// Actual panel SKUs manufactured by DeepAndWide
const PANEL_CONFIGS = [
  { rating: 11, steps: [1, 2, 3, 5] },
  { rating: 15, steps: [2, 3, 5, 5] },
  { rating: 20, steps: [2, 3, 5, 10] },
  { rating: 25, steps: [2, 3, 5, 5, 10] },
  { rating: 30, steps: [2, 3, 5, 10, 10] },
  { rating: 35, steps: [2, 3, 5, 5, 10, 10] },
  { rating: 40, steps: [2, 3, 5, 10, 20] },
  { rating: 45, steps: [2, 3, 5, 5, 10, 20] },
  { rating: 50, steps: [2, 3, 5, 10, 10, 20] },
  { rating: 60, steps: [2, 3, 5, 10, 20, 20] },
  { rating: 70, steps: [2, 3, 5, 10, 10, 20, 20] },
  { rating: 80, steps: [2, 3, 5, 10, 20, 20, 20] },
  { rating: 90, steps: [2, 3, 5, 10, 10, 20, 20, 20] },
  { rating: 100, steps: [2, 3, 5, 10, 20, 20, 20, 20] },
  { rating: 110, steps: [2, 3, 5, 10, 10, 20, 20, 20, 20] },
  { rating: 120, steps: [2, 3, 5, 10, 20, 20, 20, 20, 20] },
];

// Calculate cost for a single capacitor step
function priceForStep(stepKvar) {
  if (stepKvar === 1) return 2400;
  if (stepKvar === 2) return 4000;
  if (stepKvar === 3) return 5400;
  if (stepKvar === 5) return 8000;
  // After 5 kVAR: minimum ₹1400 per kVAR
  if (stepKvar === 10) return 14000;
  if (stepKvar === 20) return 28000;
  if (stepKvar === 40) return 56000;
  // Fallback for any other size: ₹1400/kVAR minimum
  return stepKvar * 1400;
}

// Calculate total panel cost from step configuration
function calculatePanelCost(steps, customAddon = 0, withoutInstallation = false) {
  let baseCost = steps.reduce((total, step) => total + priceForStep(step), 0);

  // Add custom addon cost (1 or 2 kVAR)
  if (customAddon > 0) {
    baseCost += priceForStep(customAddon);
  }

  // Add ₹3000 minimum charge if panel cost < ₹40,000
  if (baseCost < 40000) {
    baseCost += 3000;
  }

  // Apply 5% discount if without installation
  if (withoutInstallation) {
    baseCost = baseCost * 0.95;
  }

  return Math.round(baseCost);
}

function pickStepProgression(requiredKvar) {
  // Rounding rules: ≤45 → nearest 5, >45 → nearest 10
  let rounded;
  if (requiredKvar <= 45) {
    rounded = Math.ceil(requiredKvar / 5) * 5;
  } else {
    rounded = Math.ceil(requiredKvar / 10) * 10;
  }

  // Find the smallest standard panel that meets or exceeds the requirement
  const panel = PANEL_CONFIGS.find(p => p.rating >= rounded);

  if (panel) {
    return {
      steps: panel.steps,
      total: panel.rating,
      oversized: false
    };
  }

  // For loads > 120 kVAR, build custom configuration
  // Rule: Each step must be ≤ sum of all previous steps (prevents oscillation)
  const steps = [2, 3, 5]; // Fixed base steps
  let sumSoFar = 10; // 2+3+5
  let remaining = rounded - sumSoFar;

  // Available capacitor sizes
  const availableSteps = [40, 20, 10, 5]; // Largest to smallest

  while (remaining > 0 && steps.length < 16) {
    // Find largest step that:
    // 1. Doesn't exceed sum of all previous steps
    // 2. Helps us reach the target
    let chosenStep = null;

    for (const step of availableSteps) {
      if (step <= sumSoFar && step <= remaining + 10) {
        chosenStep = step;
        break;
      }
    }

    // If no step fits the sum rule, use the sum itself
    if (!chosenStep) {
      chosenStep = Math.min(sumSoFar, remaining);
      // Round to nearest available step
      if (chosenStep >= 35) chosenStep = 40;
      else if (chosenStep >= 15) chosenStep = 20;
      else if (chosenStep >= 7) chosenStep = 10;
      else chosenStep = 5;
    }

    steps.push(chosenStep);
    sumSoFar += chosenStep;
    remaining -= chosenStep;
  }

  // If still need more capacity after 16 channels, use combined capacitors
  while (remaining > 0) {
    // Use 40 kVAR (20+20 combined), respecting sum rule
    const maxAllowed = sumSoFar; // Can't exceed sum of previous
    const step = Math.min(40, maxAllowed, remaining + 10);
    steps.push(step);
    sumSoFar += step;
    remaining -= step;
  }

  const total = steps.reduce((sum, s) => sum + s, 0);

  return {
    steps,
    total,
    oversized: total > 120 // Show note for custom configs
  };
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
  const [kwh, setKwh] = useState("");
  const [kvah, setKvah] = useState("");
  const [tariff, setTariff] = useState("8.18");
  const [fetchState, setFetchState] = useState("idle");
  const [fetchMsg, setFetchMsg] = useState("");
  const [billPreview, setBillPreview] = useState(null);
  const [resolvedType, setResolvedType] = useState(null);
  const [resolvedUtility, setResolvedUtility] = useState(null);
  const [customAddon, setCustomAddon] = useState(0); // 0, 1, or 2 kVAR
  const [withoutInstallation, setWithoutInstallation] = useState(false);
  const [mf, setMf] = useState("NA"); // Multiplication factor

  // Customer information
  const [custName, setCustName] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [custEmail, setCustEmail] = useState("");
  const [custBusiness, setCustBusiness] = useState("");
  const [submitState, setSubmitState] = useState("idle"); // idle | submitting | success | error
  const [submitMsg, setSubmitMsg] = useState("");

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
    const rmd = parseFloat(recordedMd) || cl;
    const k = parseInt(kwh, 10) || 0;
    const va = parseInt(kvah, 10) || 0;
    const t = parseFloat(tariff) || 0;

    // Debug logging
    console.log('[APFC Debug] Raw values:', { connectedLoad, recordedMd, kwh, kvah, tariff, resolvedType });
    console.log('[APFC Debug] Parsed values:', { cl, rmd, k, va, t });

    const reactiveDiff = Math.max(0, va - k);
    const monthlyLossRs = reactiveDiff * t;
    const annualLossRs = monthlyLossRs * 12;
    // The panel holds PF at 0.99, not 1.0, so the bill afterwards is still kWh / 0.99 kVAh; the saving is what drops away.
    const monthlySavingRs = Math.max(0, va - k / 0.99) * t;

    // Smart kVAR sizing based on actual power factor and usage patterns
    let requiredKvarRaw = 0;
    let pfActual = null;
    let sizingBasis = "CL";
    let sizingMethod = "PF"; // PF-based or fallback

    // Step 1: Calculate actual power factor from bill
    pfActual = va > 0 ? k / va : null;

    // Step 2: Smart base load selection based on utilization pattern
    // Utilization ratio tells us how the connection is being used
    const utilization = cl > 0 ? rmd / cl : 1;
    let baseLoad;

    // sizingNote provides plain-English context for the sizing decision
    let sizingNote = "";

    if (rmd <= 0 || cl <= 0) {
      // Missing data - use whichever is available
      baseLoad = rmd > 0 ? rmd : cl;
      sizingBasis = rmd > 0 ? "RMD" : "CL";
      sizingNote = "using available data";
    } else if (utilization > 1.1) {
      // Significantly overloaded (>110%) - size for actual demand
      baseLoad = rmd;
      sizingBasis = "RMD";
      sizingNote = "you're drawing more than contracted";
    } else if (utilization > 1.0) {
      // Slightly overloaded - size for actual demand
      baseLoad = rmd;
      sizingBasis = "RMD";
      sizingNote = "sized on actual demand";
    } else if (utilization < 0.5) {
      // Severely under-utilized (<50%) - likely seasonal or backup connection
      baseLoad = rmd;
      sizingBasis = "RMD";
      sizingNote = "sized conservatively for actual usage";
    } else if (utilization < 0.8) {
      // Under-utilized - size for actual demand to avoid over-design
      baseLoad = rmd;
      sizingBasis = "RMD";
      sizingNote = "sized for actual demand, not over-designed";
    } else {
      // Normal utilization (80-100%) - size for contracted capacity
      baseLoad = cl;
      sizingBasis = "CL";
      sizingNote = "sized for contracted load";
    }

    // Step 3: Calculate kVAR multiplier based on actual PF
    // Formula: kVAR = kW × (tan(acos(PF_current)) - tan(acos(PF_target)))
    const targetPF = 0.99;
    let kvarMultiplier;

    if (pfActual && pfActual > 0.5 && pfActual < 0.99) {
      // Use actual PF-based calculation
      const tanCurrent = Math.tan(Math.acos(pfActual));
      const tanTarget = Math.tan(Math.acos(targetPF));
      kvarMultiplier = tanCurrent - tanTarget;
      sizingMethod = "PF";
    } else if (pfActual && pfActual >= 0.99) {
      // PF already excellent - minimal correction needed
      kvarMultiplier = 0.15;
      sizingMethod = "MIN";
    } else {
      // No valid PF data - assume poor PF (~0.80)
      kvarMultiplier = 0.60; // tan(acos(0.80)) - tan(acos(0.99)) ≈ 0.60
      sizingMethod = "EST";
    }

    // Step 4: Apply safety margin
    // 10% margin for peak demand variations
    const safetyMargin = 1.1;

    requiredKvarRaw = baseLoad * kvarMultiplier * safetyMargin;

    // Step 5: Ensure minimum viable panel (11 kVAR smallest)
    // But only if there's actual reactive loss
    if (reactiveDiff > 100 && requiredKvarRaw < 11) {
      requiredKvarRaw = 11;
    }

    console.log('[APFC Sizing]', {
      pfActual: pfActual?.toFixed(3),
      utilization: utilization.toFixed(2),
      baseLoad,
      sizingBasis,
      sizingNote,
      kvarMultiplier: kvarMultiplier.toFixed(3),
      sizingMethod,
      requiredKvarRaw: requiredKvarRaw.toFixed(1)
    });

    const requiredKvar = Math.ceil(requiredKvarRaw / 5) * 5 || 0;
    const stepResult = pickStepProgression(requiredKvar);
    const recommendedKvar = stepResult.total + customAddon;
    const panelCost = calculatePanelCost(stepResult.steps, customAddon, withoutInstallation);
    const avgCostPerKvar = recommendedKvar > 0 ? Math.round(panelCost / recommendedKvar) : 0;
    const roiMonths = monthlySavingRs > 0 ? panelCost / monthlySavingRs : 0;
    return {
      reactiveDiff, monthlyLossRs, annualLossRs, monthlySavingRs, requiredKvarRaw,
      recommendedKvar, panelCost, avgCostPerKvar, roiMonths,
      steps: stepResult.steps,
      oversized: stepResult.oversized,
      pfActual,
      sizingBasis,
      sizingNote,
      sizingMethod,
      baseLoad,
      kvarMultiplier,
      utilization,
    };
  }, [connectedLoad, recordedMd, kwh, kvah, tariff, resolvedType, customAddon, withoutInstallation]);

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
      // Google Apps Script Web App URL (needs to be deployed by user)
      const GOOGLE_SHEET_URL = "https://script.google.com/macros/s/AKfycbyQFq8Ps_MwZc3COzIaa-FLNkC3dFtRlMwQWFLXtju1L32ltkPewiYGKAuOy5jGON4/exec";

      const leadData = {
        timestamp: new Date().toISOString(),
        name: custName,
        phone: custPhone,
        email: custEmail || "—",
        business: custBusiness || "—",
        scNumber: scno || "—",
        serviceType: resolvedType || "—",
        panelRating: calc.recommendedKvar,
        stepProgression: calc.steps.join(" • ") + (customAddon > 0 ? ` + ${customAddon}` : ""),
        panelCost: calc.panelCost,
        avgCostPerKvar: calc.avgCostPerKvar,
        withoutInstallation: withoutInstallation ? "Yes" : "No",
        roiMonths: calc.roiMonths > 0 ? calc.roiMonths.toFixed(1) : "—",
        monthlyLoss: calc.monthlyLossRs,
        annualLoss: calc.annualLossRs,
        connectedLoad: connectedLoad || "—",
        recordedMd: recordedMd || "—",
        kwh: kwh || "—",
        kvah: kvah || "—",
      };

      const resp = await fetch(GOOGLE_SHEET_URL, {
        method: "POST",
        mode: "no-cors", // Google Apps Script requires this
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(leadData),
      });

      // With no-cors mode, we can't read response, so assume success
      setSubmitState("success");
      setSubmitMsg("Thank you! We'll contact you soon.");

      // Clear form after 3 seconds
      setTimeout(() => {
        setCustName("");
        setCustPhone("");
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

  const fmtRs = (n) => "₹" + Math.round(n).toLocaleString("en-IN");
  const handlePrint = () => window.print();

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
          --accent: #f87171;
          --accent-dark: #dc2626;
          --accent-light: #fef2f2;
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
          <div className="logo">Deep<span>&</span>Wide</div>
          <div className="nav-kicker">APFC Calculator · {resolvedUtility || "TSSPDCL"} {resolvedUtility === "APEPDCL" ? "(AP Eastern)" : "(Telangana)"}</div>
        </div>
      </nav>

      <div className="container">
        <div className="header">
          <h1><em>APFC</em> Calculator</h1>
          <div className="sub">Auto-size panels and calculate ROI from TSSPDCL &amp; APEPDCL bills — LT and HT supported</div>
        </div>

        <div className="grid">
          <div className="panel">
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
            <h2><span className="num">2</span>Your bill</h2>
            <div className="field"><label>Customer Name</label><input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="e.g. B SRINIVAS" /></div>
            <div className="row2">
              <div className="field"><label>Connected Load (kW)</label><input value={connectedLoad} onChange={(e) => setConnectedLoad(e.target.value)} placeholder="39" /></div>
              <div className="field"><label>Recorded MD (kW or kVA)</label><input value={recordedMd} onChange={(e) => setRecordedMd(e.target.value)} placeholder="36.54" /></div>
            </div>
            <div className="row2">
              <div className="field"><label>kWh consumed</label><input value={kwh} onChange={(e) => setKwh(e.target.value)} placeholder="7674" /></div>
              <div className="field"><label>kVAh billed</label><input value={kvah} onChange={(e) => setKvah(e.target.value)} placeholder="8935" /></div>
            </div>
            <div className="field"><label>Energy charge (₹ per kVAh)</label><input value={tariff} onChange={(e) => setTariff(e.target.value)} placeholder="8.18" /></div>
          </div>

          <div className="panel">
            <h2><span className="num">3</span>The math</h2>
            {calc.pfActual && (
              <div className="calc-row">
                <span className="k">Power factor</span>
                <span className="v" style={{ color: calc.pfActual < 0.9 ? 'var(--brick)' : calc.pfActual < 0.95 ? 'var(--mustard)' : 'var(--moss)' }}>
                  {calc.pfActual.toFixed(2)} — {calc.pfActual < 0.9 ? 'you\'re losing money here' : calc.pfActual < 0.95 ? 'room to improve' : 'healthy'}
                </span>
              </div>
            )}
            <div className="calc-row">
              <span className="k">Load utilization</span>
              <span className="v">
                {(calc.utilization * 100).toFixed(0)}%
                {calc.utilization > 1.1 && <span style={{ color: 'var(--brick)', marginLeft: 6 }}>drawing more than contracted</span>}
                {calc.utilization < 0.5 && <span style={{ color: 'var(--ink-soft)', marginLeft: 6 }}>low usage</span>}
              </span>
            </div>
            <div className="calc-row"><span className="k">Reactive penalty (kVAh − kWh)</span><span className="v">{calc.reactiveDiff.toLocaleString("en-IN")}</span></div>
            <div className="calc-row"><span className="k">Monthly penalty</span><span className="v highlight">{fmtRs(calc.monthlyLossRs)}</span></div>
            <div className="calc-row"><span className="k">Annual penalty</span><span className="v">{fmtRs(calc.annualLossRs)}</span></div>
            <div className="calc-row"><span className="k">Monthly saving at PF 0.99</span><span className="v">{fmtRs(calc.monthlySavingRs)}</span></div>
            <div className="calc-row">
              <span className="k">
                Panel size needed
                <span style={{ fontSize: 10, opacity: 0.7, marginLeft: 4 }}>
                  ({calc.sizingNote})
                </span>
              </span>
              <span className="v">
                {calc.recommendedKvar} kVAR
              </span>
            </div>
            <div className="calc-row"><span className="k">Capacitor stages</span><span className="v" style={{ fontSize: 12 }}>{calc.steps.join(" + ")}{customAddon > 0 ? ` + ${customAddon}` : ""} kVAR</span></div>

            <div style={{ marginTop: '16px', padding: '12px', background: 'rgba(0,0,0,0.02)', borderRadius: '8px', border: '1px solid var(--line)' }}>
              <div style={{ marginBottom: '8px', fontSize: '11px', fontFamily: "'JetBrains Mono', monospace", letterSpacing: '0.1em', color: 'var(--ink-soft)', textTransform: 'uppercase' }}>Options</div>

              <div style={{ marginBottom: '10px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={withoutInstallation}
                    onChange={(e) => setWithoutInstallation(e.target.checked)}
                    style={{ cursor: 'pointer' }}
                  />
                  <span>Without Installation (5% discount)</span>
                </label>
                {withoutInstallation && (
                  <div style={{
                    marginTop: '6px',
                    marginLeft: '24px',
                    fontSize: '11px',
                    color: 'var(--accent-dark)',
                    lineHeight: '1.4',
                    fontStyle: 'italic'
                  }}>
                    Installation guide will be provided for your in-house electrician
                  </div>
                )}
              </div>

              <div>
                <div style={{ fontSize: '12px', marginBottom: '6px', color: 'var(--ink-soft)' }}>Custom Add-on:</div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    onClick={() => setCustomAddon(0)}
                    style={{
                      flex: 1,
                      padding: '6px 12px',
                      fontSize: '12px',
                      border: customAddon === 0 ? '2px solid var(--accent-dark)' : '1px solid var(--line)',
                      background: customAddon === 0 ? 'var(--accent-dark)' : 'white',
                      color: customAddon === 0 ? 'white' : 'var(--ink)',
                      borderRadius: '6px',
                      cursor: 'pointer',
                      fontWeight: customAddon === 0 ? 600 : 400
                    }}
                  >None</button>
                  <button
                    onClick={() => setCustomAddon(1)}
                    style={{
                      flex: 1,
                      padding: '6px 12px',
                      fontSize: '12px',
                      border: customAddon === 1 ? '2px solid var(--accent-dark)' : '1px solid var(--line)',
                      background: customAddon === 1 ? 'var(--accent-dark)' : 'white',
                      color: customAddon === 1 ? 'white' : 'var(--ink)',
                      borderRadius: '6px',
                      cursor: 'pointer',
                      fontWeight: customAddon === 1 ? 600 : 400
                    }}
                  >+1 kVAR</button>
                  <button
                    onClick={() => setCustomAddon(2)}
                    style={{
                      flex: 1,
                      padding: '6px 12px',
                      fontSize: '12px',
                      border: customAddon === 2 ? '2px solid var(--accent-dark)' : '1px solid var(--line)',
                      background: customAddon === 2 ? 'var(--accent-dark)' : 'white',
                      color: customAddon === 2 ? 'white' : 'var(--ink)',
                      borderRadius: '6px',
                      cursor: 'pointer',
                      fontWeight: customAddon === 2 ? 600 : 400
                    }}
                  >+2 kVAR</button>
                </div>
              </div>
            </div>

            <div className="calc-row"><span className="k">Panel Cost</span><span className="v highlight">{fmtRs(calc.panelCost)}</span></div>
            {(() => {
              const baseCost = calculatePanelCost(calc.steps, 0, false);
              const withAddon = customAddon > 0 ? calculatePanelCost(calc.steps, customAddon, false) : baseCost;
              const hasMinCharge = baseCost < 40000;
              return (baseCost < 40000 || customAddon > 0 || withoutInstallation) && (
                <div style={{ fontSize: '11px', color: 'var(--ink-soft)', marginTop: '-8px', marginBottom: '8px', paddingLeft: '4px' }}>
                  {hasMinCharge && <div>Incl. ₹3,000 minimum charge</div>}
                  {customAddon > 0 && <div>+₹{priceForStep(customAddon).toLocaleString("en-IN")} for {customAddon} kVAR add-on</div>}
                  {withoutInstallation && <div>5% discount applied</div>}
                </div>
              );
            })()}
            <div className="calc-row"><span className="k">Avg. Cost / kVAR</span><span className="v">₹{calc.avgCostPerKvar.toLocaleString("en-IN")}</span></div>
            <div className="calc-row"><span className="k">ROI</span><span className="v highlight">{calc.roiMonths > 0 ? calc.roiMonths.toFixed(1) + " months" : "—"}</span></div>

            {calc.oversized && (
              <div style={{
                marginTop: '16px',
                padding: '12px 16px',
                background: '#e8f5e9',
                border: '2px solid #2e7d32',
                borderRadius: '8px',
                fontSize: '13px',
                lineHeight: '1.6'
              }}>
                <strong style={{ color: '#2e7d32', display: 'block', marginBottom: '4px' }}>✓ Custom Configuration</strong>
                This is a custom panel ({'>'}{calc.steps.length} channels). We'll confirm the exact configuration and provide a detailed quote. Call us at <a href="tel:+919866419393" style={{ color: '#2e7d32', fontWeight: 600 }}>+91 98664 19393</a>.
              </div>
            )}

            <div className="actions"><button className="btn-primary" onClick={handlePrint}><Download size={16} /> Print / Save as PDF</button></div>
          </div>

          <div className="panel">
            <h2><span className="num">4</span>Quote details</h2>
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
              <strong>Summary:</strong> {calc.recommendedKvar} kVAR APFC Panel • {fmtRs(calc.panelCost)} • ROI: {calc.roiMonths > 0 ? calc.roiMonths.toFixed(1) + " months" : "—"}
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

        <div className="print-area">
          <div className="card-wrap">
            <div className="pitch-card">
              <div className="brand">DeepAndWide Technologies</div>
              <div className="sc-rmd-row">
                <span>SC: <strong>{scno || "NA"}</strong></span>
                <span>MF: <strong>{mf}</strong></span>
                <span>Peak: <strong>{recordedMd || "NA"} kW</strong></span>
              </div>
              <div className="card-grid">
                <div className="field-row"><span className="lbl">Apparent</span><span className="val">{kvah ? kvah.toLocaleString("en-IN") : "NA"}</span></div>
                <div className="field-row"><span className="lbl">Load</span><span className="val">{connectedLoad || "NA"} kW</span></div>
                <div className="field-row"><span className="lbl">Real</span><span className="val">{kwh ? kwh.toLocaleString("en-IN") : "NA"}</span></div>
                <div className="field-row"><span className="lbl">Panel</span><span className="val">{calc.recommendedKvar || "NA"} kVAR</span></div>
                <div className="field-row"><span className="lbl">Penalty</span><span className="val">{calc.reactiveDiff ? calc.reactiveDiff.toLocaleString("en-IN") : "NA"}</span></div>
                <div className="field-row"><span className="lbl">Price</span><span className="val">{calc.panelCost ? "₹" + calc.panelCost.toLocaleString("en-IN") : "NA"}</span></div>
                <div className="field-row"><span className="lbl">You lose</span><span className="val">{calc.monthlyLossRs > 0 ? "₹" + Math.round(calc.monthlyLossRs).toLocaleString("en-IN") + "/mo" : "NA"}</span></div>
                <div className="field-row"><span className="lbl">Payback</span><span className="val">{calc.roiMonths > 0 ? calc.roiMonths.toFixed(0) + " months" : "NA"}</span></div>
              </div>
              <div className="card-footer">
                <span>{customerName ? customerName.toUpperCase().slice(0, 25) : (resolvedType || "—")}</span>
                <span>DM your bill: 98664 19393</span>
              </div>
            </div>
          </div>
        </div>

        <div className="footer-note">
          API: {apiBase} · Override with ?api=https://...
        </div>
      </div>
    </div>
  );
}
