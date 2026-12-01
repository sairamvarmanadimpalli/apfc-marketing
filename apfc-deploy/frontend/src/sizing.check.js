// Run: node src/sizing.check.js
import assert from "node:assert/strict";
import { assessLoad } from "./sizing.js";

const a = (o) => assessLoad({ connectedLoad: "100", recordedMd: "", maxRmd6m: "", totalLoad: "", singlePhasePct: "", ...o });

assert.equal(a({}).loadGap, false); // no RMD, nothing to compare
assert.equal(a({ recordedMd: "71" }).loadGap, false);
assert.equal(a({ recordedMd: "70" }).needsBetterData, true);
assert.equal(a({ recordedMd: "130" }).loadGap, true); // RMD above load counts too
assert.equal(a({ connectedLoad: "", recordedMd: "50" }).loadGap, false);
assert.equal(a({ recordedMd: "50" }).requiredKvar, 80); // still connected load until better data
assert.deepEqual(
  [a({ recordedMd: "50", maxRmd6m: "60" }).requiredKvar, a({ recordedMd: "50", maxRmd6m: "60" }).basis],
  [48, "6-month max RMD"],
);
assert.equal(a({ recordedMd: "50", maxRmd6m: "60", totalLoad: "70" }).basis, "total calculated load");
assert.equal(a({ recordedMd: "90", maxRmd6m: "60" }).requiredKvar, 80); // no gap: extra fields ignored
assert.equal(a({ singlePhasePct: "79" }).unbalanced, false);
assert.equal(a({ singlePhasePct: "80" }).unbalanced, true);
assert.equal(a({ singlePhasePct: "800" }).unbalanced, false);
console.log("sizing ok");
