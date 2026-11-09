/**
 * Verification test for SafeSight v2 Spatial & Geometric Rules
 * Tests:
 * RULE 1: isInsidePerson(ppeBox, personBox) with IoU / overlap >= 0.3
 * RULE 2: isInHeadZone(ppeBox, personBox) with strict max-width (50%) and max-height (25%)
 * RULE 3: Strict Confidence Thresholds (Person > 0.45, Violation > 0.65)
 * RULE 4: Giant box rejection (box wider than 50% or taller than 25% is discarded)
 * RULE 5: applySpatialFilters end-to-end integration
 */
import {
  EdgeDetector,
  isInsidePerson,
  isInHeadZone,
  calculateIoU
} from '../web/js/detect.js';

function runUnitTests() {
  console.log("=========================================================");
  console.log("       SAFESIGHT DETECT.JS RULES VERIFICATION TEST       ");
  console.log("=========================================================");

  const detector = new EdgeDetector();

  // Person: w=200, h=400.
  // 50% max width = 100px.
  // 25% max height = 100px.
  // Top 35% head zone = y from 100 to 240.
  const person = { x: 100, y: 100, w: 200, h: 400, className: 'person', confidence: 0.90 };

  // -------------------------------------------------------------------------
  // RULE 1: Orphaned Box Filtering (No Person = No Alert) via IoU / overlap >= 0.3
  // -------------------------------------------------------------------------
  const ppeInPerson = { x: 150, y: 110, w: 90, h: 50, className: 'no_helmet', confidence: 0.85 };
  const ppeInSky = { x: 750, y: 50, w: 100, h: 80, className: 'no_helmet', confidence: 0.90 };

  if (!isInsidePerson(ppeInPerson, person)) {
    throw new Error("RULE 1 Failed: Expected ppeInPerson to return true");
  }
  if (isInsidePerson(ppeInSky, person)) {
    throw new Error("RULE 1 Failed: Expected ppeInSky to return false (orphaned box in sky)");
  }
  console.log("  [TEST 1] RULE 1 (isInsidePerson): PASS (Sky false-positive rejected, worker box accepted)");

  // -------------------------------------------------------------------------
  // RULE 2: Head Zone Check & Giant Box Spatial Validation
  // -------------------------------------------------------------------------
  // Valid head box: w=90 (<= 100), h=50 (<= 100), centerY = 110 + 25 = 135 (<= 240) -> PASS
  const validHeadBox = { x: 150, y: 110, w: 90, h: 50, className: 'no_helmet', confidence: 0.85 };

  // Giant box (too wide: w=120 > 50% of 200) -> FAIL
  const giantWideBox = { x: 140, y: 110, w: 120, h: 50, className: 'no_helmet', confidence: 0.85 };

  // Giant box (too tall: h=120 > 25% of 400) -> FAIL
  const giantTallBox = { x: 150, y: 110, w: 90, h: 120, className: 'no_helmet', confidence: 0.85 };

  // Box on chest/stomach: y=250, h=50 -> center Y = 275 (> 240) -> FAIL (bottom 65%)
  const chestBox = { x: 150, y: 250, w: 90, h: 50, className: 'no_helmet', confidence: 0.85 };

  // Box on hands/knees: y=380, h=50 -> center Y = 405 (> 240) -> FAIL (bottom 65%)
  const handsBox = { x: 150, y: 380, w: 90, h: 50, className: 'no_helmet', confidence: 0.85 };

  if (!isInHeadZone(validHeadBox, person)) {
    throw new Error("RULE 2 Failed: Valid head box was rejected!");
  }
  if (isInHeadZone(giantWideBox, person)) {
    throw new Error("RULE 2 Failed: Giant wide box (>50% width) was not rejected!");
  }
  if (isInHeadZone(giantTallBox, person)) {
    throw new Error("RULE 2 Failed: Giant tall box (>25% height) was not rejected!");
  }
  if (isInHeadZone(chestBox, person)) {
    throw new Error("RULE 2 Failed: Chest false-positive was not discarded!");
  }
  if (isInHeadZone(handsBox, person)) {
    throw new Error("RULE 2 Failed: Hands false-positive was not discarded!");
  }
  console.log("  [TEST 2] RULE 2 (isInHeadZone): PASS (Giant boxes, chest, & hands false-positives strictly discarded)");

  // -------------------------------------------------------------------------
  // RULE 3: Strict Confidence Thresholds (Person > 0.45, Violation > 0.65)
  // -------------------------------------------------------------------------
  if (detector.CONF_THRESHOLDS.person !== 0.45) {
    throw new Error("RULE 3 Failed: Person threshold must be 0.45");
  }
  if (detector.CONF_THRESHOLDS.violation !== 0.65) {
    throw new Error("RULE 3 Failed: Violation threshold must be 0.65");
  }
  console.log("  [TEST 3] RULE 3 (Confidence Thresholds): PASS (Person >= 0.45, Violation >= 0.65)");

  // -------------------------------------------------------------------------
  // End-to-End: applySpatialFilters Integration
  // -------------------------------------------------------------------------
  const rawDetections = [
    // Valid Person (conf 0.88 >= 0.45)
    { x: 100, y: 100, w: 200, h: 400, className: 'person', confidence: 0.88 },
    // Low-confidence Person (< 0.45) -> Discard
    { x: 500, y: 200, w: 150, h: 300, className: 'person', confidence: 0.35 },
    // Valid No-Helmet (conf 0.85 >= 0.65, w=90 <= 100, h=50 <= 100, inside head zone) -> Keep
    { x: 150, y: 110, w: 90, h: 50, className: 'no_helmet', confidence: 0.85 },
    // Giant No-Helmet box over head & sky (w=160 > 100) -> Discard
    { x: 120, y: 80, w: 160, h: 90, className: 'no_helmet', confidence: 0.95 },
    // False-positive No-Helmet on Chest (conf 0.75, in bottom 65%) -> Discard
    { x: 150, y: 260, w: 90, h: 50, className: 'no_helmet', confidence: 0.75 },
    // False-positive No-Helmet in Sky (conf 0.90, orphaned) -> Discard
    { x: 800, y: 40, w: 100, h: 80, className: 'no_helmet', confidence: 0.90 },
    // Low-confidence No-Helmet (< 0.65) -> Discard
    { x: 150, y: 110, w: 90, h: 50, className: 'no_helmet', confidence: 0.55 },
    // Valid Vest on Torso (conf 0.92 >= 0.50) -> Keep
    { x: 120, y: 220, w: 160, h: 140, className: 'vest', confidence: 0.92 }
  ];

  const filtered = detector.applySpatialFilters(rawDetections);

  if (filtered.persons.length !== 1 || filtered.persons[0].confidence !== 0.88) {
    throw new Error(`Integration Failed: Expected 1 valid person, got ${filtered.persons.length}`);
  }

  if (filtered.ppe.length !== 2) {
    throw new Error(`Integration Failed: Expected exactly 2 valid PPE boxes (1 valid head + 1 vest), got ${filtered.ppe.length}`);
  }

  const ppeClasses = filtered.ppe.map(p => p.className);
  if (!ppeClasses.includes('no_helmet') || !ppeClasses.includes('vest')) {
    throw new Error(`Integration Failed: Unexpected classes retained: ${JSON.stringify(ppeClasses)}`);
  }

  console.log("  [TEST 4] End-to-End applySpatialFilters: PASS (Only genuine head and torso PPE retained, giant boxes eliminated)");

  // -------------------------------------------------------------------------
  // MOCK MODE REMOVAL CHECK
  // -------------------------------------------------------------------------
  const emptyResult = detector.applySpatialFilters([]);
  if (emptyResult.persons.length !== 0 || emptyResult.ppe.length !== 0) {
    throw new Error("Mock Removal Failed: Expected empty arrays when no detections");
  }
  console.log("  [TEST 5] Mock Mode Removal: PASS (Empty input returns clean empty result without mock boxes)");

  console.log("\n=========================================================");
  console.log("   ✅ ALL PRODUCTION DETECTION RULES VERIFIED CLEANLY    ");
  console.log("=========================================================\n");
}

runUnitTests();
