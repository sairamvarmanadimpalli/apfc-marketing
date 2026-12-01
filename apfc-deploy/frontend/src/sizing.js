export const KVAR_PER_KW = 0.8; // Sairam, 30 Nov 2026: kVAr required = 0.8 × contracted load
export const SINGLE_PHASE_PCT = 80;
export const LOAD_GAP = 0.3;

const num = (v) => parseFloat(v) || 0;

/**
 * Which load to size on, and which warnings to show. All arguments are raw input strings.
 * When recorded MD is 30% or more away from connected load (either side), the 6-month max RMD
 * or total calculated load replaces connected load; if both are given, the larger wins.
 * HT passes contracted MD in kVA, so that kVA is compared with kVA.
 */
export function assessLoad({ connectedLoad, recordedMd, maxRmd6m, totalLoad, singlePhasePct, contractedKva }) {
  const cl = num(connectedLoad);
  const rmd = num(recordedMd);
  const against = num(contractedKva) || cl;
  const loadGap = against > 0 && rmd > 0 && Math.abs(against - rmd) / against >= LOAD_GAP - 1e-9;
  const better = loadGap ? Math.max(num(maxRmd6m), num(totalLoad), 0) : 0;
  const basisLoad = better || cl;
  const basis = !better ? "connected load" : better === num(totalLoad) ? "total calculated load" : "6-month max RMD";
  const pct = num(singlePhasePct);
  return {
    loadGap,
    comparedWith: num(contractedKva) ? "contracted MD" : "connected load",
    needsBetterData: loadGap && !better,
    basis,
    requiredKvar: basisLoad * KVAR_PER_KW,
    unbalanced: pct >= SINGLE_PHASE_PCT && pct <= 100,
  };
}
