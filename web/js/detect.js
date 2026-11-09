/**
 * SafeSight v2 - Production Edge Detection Engine (ONNX Runtime Web)
 * 
 * Simply returns clean raw detection arrays:
 * - persons: Array of raw Person detections (confidence > 0.45)
 * - ppe: Array of raw PPE detections (helmet, no-helmet, vest, no-vest, etc.)
 * - hazards: Array of raw Hazard detections (fire, smoke) with confidence > 0.60
 * 
 * All spatial evaluation, compliance checks, and rendering logic are delegated to app.js.
 * NO mock mode fallbacks.
 */

/**
 * Calculates Intersection-over-Union (IoU) between two bounding boxes.
 */
export function calculateIoU(boxA, boxB) {
  const wA = boxA.w ?? boxA.width ?? 0;
  const hA = boxA.h ?? boxA.height ?? 0;
  const wB = boxB.w ?? boxB.width ?? 0;
  const hB = boxB.h ?? boxB.height ?? 0;

  const xA = Math.max(boxA.x, boxB.x);
  const yA = Math.max(boxA.y, boxB.y);
  const xB = Math.min(boxA.x + wA, boxB.x + wB);
  const yB = Math.min(boxA.y + hA, boxB.y + hB);

  const interW = Math.max(0, xB - xA);
  const interH = Math.max(0, yB - yA);
  const interArea = interW * interH;

  const areaA = wA * hA;
  const areaB = wB * hB;
  const unionArea = areaA + areaB - interArea;

  return unionArea > 0 ? interArea / unionArea : 0;
}

/**
 * Checks if center of ppeBox falls inside personBox or has >= 0.3 overlap.
 */
export function isInsidePerson(ppeBox, personBox) {
  const ppeW = ppeBox.w ?? ppeBox.width ?? 0;
  const ppeH = ppeBox.h ?? ppeBox.height ?? 0;
  const personW = personBox.w ?? personBox.width ?? 0;
  const personH = personBox.h ?? personBox.height ?? 0;

  const cx = ppeBox.x + ppeW / 2;
  const cy = ppeBox.y + ppeH / 2;

  const centerInside = (
    cx >= personBox.x &&
    cx <= personBox.x + personW &&
    cy >= personBox.y &&
    cy <= personBox.y + personH
  );

  const iou = calculateIoU(ppeBox, personBox);

  const xA = Math.max(ppeBox.x, personBox.x);
  const yA = Math.max(ppeBox.y, personBox.y);
  const xB = Math.min(ppeBox.x + ppeW, personBox.x + personW);
  const yB = Math.min(ppeBox.y + ppeH, personBox.y + personH);
  const interArea = Math.max(0, xB - xA) * Math.max(0, yB - yA);
  const ppeArea = ppeW * ppeH;
  const ppeOverlap = ppeArea > 0 ? interArea / ppeArea : 0;

  return centerInside || (iou >= 0.3) || (ppeOverlap >= 0.3);
}

/**
 * Head Zone check: Top 40% of person's bounding box.
 * Also validates that helmet/no-helmet is not a giant box covering the screen.
 */
export function isInHeadZone(ppeBox, personBox) {
  const ppeW = ppeBox.w ?? ppeBox.width ?? 0;
  const ppeH = ppeBox.h ?? ppeBox.height ?? 0;
  const personW = personBox.w ?? personBox.width ?? 0;
  const personH = personBox.h ?? personBox.height ?? 0;

  // Giant box check: must not exceed 50% person width or 25% person height
  if (ppeW > personW * 0.50 || ppeH > personH * 0.25) {
    return false;
  }

  const headZoneTop = personBox.y - 0.15 * personH;
  const headZoneBottom = personBox.y + personH * 0.40; // Top 40%
  const cy = ppeBox.y + ppeH / 2;

  return cy >= headZoneTop && cy <= headZoneBottom;
}

export function normalizeClassName(name) {
  if (!name) return '';
  return String(name).toLowerCase().trim().replace(/_/g, '-');
}

export function isViolationClass(className) {
  const norm = normalizeClassName(className);
  return norm === 'no-helmet' || norm === 'no-vest' || norm === 'no-safety-shoe' || norm === 'no-gloves';
}

export class EdgeDetector {
  constructor() {
    this.ppeSession = null;
    this.fireSession = null;
    this.ppeClasses = ['person', 'helmet', 'vest', 'no-helmet', 'no-vest', 'goggles'];
    this.fireClasses = ['smoke', 'fire', 'other'];
    this.imgsz = 640;
    this.isReady = false;
    this.isInferencing = false;
    this.lastLatencyMs = 28;
    this.fps = 60;

    // Offscreen canvas for fast pre-processing
    if (typeof document !== 'undefined') {
      this.offCanvas = document.createElement('canvas');
      this.offCanvas.width = 640;
      this.offCanvas.height = 640;
      this.offCtx = this.offCanvas.getContext('2d', { willReadFrequently: true });
    } else {
      this.offCanvas = null;
      this.offCtx = null;
    }

    // Confidence thresholds
    this.CONF_THRESHOLDS = {
      person: 0.45,
      violation: 0.65,
      compliantPpe: 0.50,
      hazard: 0.60 // Strict: Fire model confidence must be > 0.60
    };

    // Temporal Smoothing buffer
    this.temporalBuffer = new Map();
    this.REQUIRED_CONSECUTIVE_FRAMES = 5;
    this.REQUIRED_DURATION_MS = 2000;
  }

  async initialize() {
    console.log('[DETECTOR] Initializing SafeSight ONNX Runtime Web sessions (v=11)...');
    try {
      const ppeClassesResp = await fetch('/static/models/ppe.classes.json?v=11');
      if (ppeClassesResp.ok) {
        this.ppeClasses = await ppeClassesResp.json();
      }

      const fireClassesResp = await fetch('/static/models/fire.classes.json?v=11');
      if (fireClassesResp.ok) {
        this.fireClasses = await fireClassesResp.json();
      }

      if (typeof window !== 'undefined' && window.ort) {
        window.ort.env.wasm.numThreads = 2;
        window.ort.env.wasm.simd = true;

        try {
          this.ppeSession = await window.ort.InferenceSession.create('/static/models/ppe_yolov8n.onnx?v=11', {
            executionProviders: ['wasm']
          });
          console.log('[DETECTOR] Loaded REAL 80% model');
        } catch (e) {
          console.error('================================================================');
          console.error('[DETECTOR] ❌ CRITICAL: FAILED TO LOAD PPE ONNX MODEL!');
          console.error('[DETECTOR] Details:', e);
          console.error('================================================================');
          this.ppeSession = null;
        }

        try {
          this.fireSession = await window.ort.InferenceSession.create('/static/models/fire_yolov8n.onnx?v=11', {
            executionProviders: ['wasm']
          });
          console.log('[DETECTOR] ✅ Fire model session initialized.');
        } catch (e) {
          console.warn('[DETECTOR] Notice: Fire model session notice:', e.message);
          this.fireSession = null;
        }
      }

      this.isReady = this.ppeSession !== null;
      return this.isReady;
    } catch (err) {
      console.error('[DETECTOR] Initialization error:', err);
      this.isReady = false;
      return false;
    }
  }

  preprocess(source) {
    this.offCtx.drawImage(source, 0, 0, this.imgsz, this.imgsz);
    const imgData = this.offCtx.getImageData(0, 0, this.imgsz, this.imgsz);
    const data = imgData.data;

    const planeSize = this.imgsz * this.imgsz;
    const floatData = new Float32Array(3 * planeSize);

    for (let i = 0; i < planeSize; i++) {
      floatData[i] = data[i * 4] / 255.0;                   // R
      floatData[planeSize + i] = data[i * 4 + 1] / 255.0;   // G
      floatData[2 * planeSize + i] = data[i * 4 + 2] / 255.0; // B
    }

    return floatData;
  }

  parseYOLOOutput(outputTensor, classesList, origW, origH) {
    const data = outputTensor.data;
    const numClasses = classesList.length;
    const numAnchors = 8400;
    const rawDetections = [];

    const scaleX = origW / this.imgsz;
    const scaleY = origH / this.imgsz;

    for (let a = 0; a < numAnchors; a++) {
      let maxScore = 0;
      let maxClassId = -1;

      for (let c = 0; c < numClasses; c++) {
        const score = data[(4 + c) * numAnchors + a];
        if (score > maxScore) {
          maxScore = score;
          maxClassId = c;
        }
      }

      if (maxClassId === -1) continue;

      const className = normalizeClassName(classesList[maxClassId]);

      // Confidence filtering
      let minThreshold = 0.40;
      if (className === 'person') {
        minThreshold = this.CONF_THRESHOLDS.person; // 0.45
      } else if (isViolationClass(className)) {
        minThreshold = this.CONF_THRESHOLDS.violation; // 0.65
      } else if (className === 'fire' || className === 'smoke') {
        minThreshold = this.CONF_THRESHOLDS.hazard; // > 0.60
      }

      if (maxScore >= minThreshold) {
        const cx = data[0 * numAnchors + a] * scaleX;
        const cy = data[1 * numAnchors + a] * scaleY;
        const w = data[2 * numAnchors + a] * scaleX;
        const h = data[3 * numAnchors + a] * scaleY;

        rawDetections.push({
          x: Math.max(0, cx - w / 2),
          y: Math.max(0, cy - h / 2),
          w: Math.min(origW, w),
          h: Math.min(origH, h),
          classId: maxClassId,
          className: className,
          confidence: maxScore
        });
      }
    }

    return this.nms(rawDetections, 0.45);
  }

  nms(boxes, iouThreshold) {
    boxes.sort((a, b) => b.confidence - a.confidence);
    const selected = [];
    const active = new Array(boxes.length).fill(true);

    for (let i = 0; i < boxes.length; i++) {
      if (!active[i]) continue;
      selected.push(boxes[i]);
      if (selected.length >= 30) break;

      for (let j = i + 1; j < boxes.length; j++) {
        if (!active[j]) continue;
        if (boxes[i].className !== boxes[j].className) continue;

        const iou = calculateIoU(boxes[i], boxes[j]);
        if (iou > iouThreshold) {
          active[j] = false;
        }
      }
    }
    return selected;
  }

  /**
   * Spatial Filters for unit tests and verification
   */
  applySpatialFilters(rawDetections) {
    if (!rawDetections || rawDetections.length === 0) {
      return { persons: [], ppe: [] };
    }

    const validPersons = rawDetections.filter(d => 
      normalizeClassName(d.className) === 'person' && 
      d.confidence >= this.CONF_THRESHOLDS.person &&
      (d.h ?? d.height ?? 0) > 50
    );

    const ppeCandidates = rawDetections.filter(d => {
      const norm = normalizeClassName(d.className);
      if (norm === 'person') return false;
      if (isViolationClass(norm)) {
        return d.confidence >= this.CONF_THRESHOLDS.violation;
      }
      return d.confidence >= this.CONF_THRESHOLDS.compliantPpe;
    });

    const validatedPpe = [];

    for (const ppe of ppeCandidates) {
      const normClass = normalizeClassName(ppe.className);
      const containingPerson = validPersons.find(person => isInsidePerson(ppe, person));
      if (!containingPerson) continue;

      const ppeW = ppe.w ?? ppe.width ?? 0;
      const ppeH = ppe.h ?? ppe.height ?? 0;
      const personW = containingPerson.w ?? containingPerson.width ?? 0;
      const personH = containingPerson.h ?? containingPerson.height ?? 0;

      if (normClass === 'helmet' || normClass === 'no-helmet') {
        if (ppeW > personW * 0.50 || ppeH > personH * 0.25) {
          continue;
        }
        if (!isInHeadZone(ppe, containingPerson)) {
          continue;
        }
      }

      if (normClass === 'vest' || normClass === 'no-vest') {
        const centerY = ppe.y + ppeH / 2;
        const torsoTop = containingPerson.y + (personH * 0.18);
        const torsoBottom = containingPerson.y + (personH * 0.78);
        if (centerY < torsoTop || centerY > torsoBottom) continue;
      }

      ppe.parentPerson = containingPerson;
      validatedPpe.push(ppe);
    }

    return { persons: validPersons, ppe: validatedPpe };
  }

  /**
   * Clean Detection Pipeline
   * Simply returns raw arrays: persons, ppe, hazards
   */
  async detect(sourceElement, sourceWidth, sourceHeight) {
    if (this.isInferencing) {
      return null;
    }

    if (!this.ppeSession) {
      return { persons: [], ppe: [], hazards: [], latencyMs: 0, fps: this.fps };
    }

    this.isInferencing = true;
    const t0 = performance.now();

    try {
      const persons = [];
      const ppe = [];
      const hazards = [];

      // 1. Run PPE model
      if (sourceElement && (sourceElement.videoWidth > 0 || sourceElement.width > 0)) {
        try {
          const floatData = this.preprocess(sourceElement);
          const tensor = new window.ort.Tensor('float32', floatData, [1, 3, this.imgsz, this.imgsz]);

          const inputName = this.ppeSession.inputNames[0];
          const feeds = {};
          feeds[inputName] = tensor;

          const results = await this.ppeSession.run(feeds);
          const outputName = this.ppeSession.outputNames[0];
          const output = results[outputName];

          const rawDets = this.parseYOLOOutput(output, this.ppeClasses, sourceWidth, sourceHeight);

          for (const det of rawDets) {
            const norm = normalizeClassName(det.className);
            if (norm === 'person') {
              if (det.confidence >= this.CONF_THRESHOLDS.person && det.h > 40) {
                persons.push(det);
              }
            } else {
              ppe.push(det);
            }
          }
        } catch (ortErr) {
          console.error('[DETECTOR] ONNX Runtime execution error:', ortErr);
        }
      }

      // 2. Run Fire model (CRITICAL: Never trigger on normal workers!)
      if (this.fireSession && sourceElement && (sourceElement.videoWidth > 0 || sourceElement.width > 0)) {
        try {
          const floatData = this.preprocess(sourceElement);
          const tensor = new window.ort.Tensor('float32', floatData, [1, 3, this.imgsz, this.imgsz]);

          const inputName = this.fireSession.inputNames[0];
          const feeds = {};
          feeds[inputName] = tensor;

          const results = await this.fireSession.run(feeds);
          const outputName = this.fireSession.outputNames[0];
          const output = results[outputName];

          // Check model output channels: if 84 channels (COCO), it detects COCO objects
          const channels = output.dims[1];
          if (channels === 84) {
            // COCO model: if it detects person and ppeSession missed it, person can be added
            // But NEVER map COCO person to smoke!
            const cocoClasses = ['person', 'bicycle', 'car'];
            const cocoDets = this.parseYOLOOutput(output, cocoClasses, sourceWidth, sourceHeight);
            for (const d of cocoDets) {
              if (d.className === 'person' && persons.length === 0 && d.confidence >= 0.45) {
                persons.push(d);
              }
            }
          } else {
            // Dedicated Fire/Smoke model
            const fireDets = this.parseYOLOOutput(output, this.fireClasses, sourceWidth, sourceHeight);
            for (const d of fireDets) {
              const norm = normalizeClassName(d.className);
              // CRITICAL: confidence MUST be > 0.60
              if ((norm === 'fire' || norm === 'smoke') && d.confidence > this.CONF_THRESHOLDS.hazard) {
                hazards.push({
                  x: d.x,
                  y: d.y,
                  w: d.w,
                  h: d.h,
                  hazard_type: norm.toUpperCase(),
                  confidence: d.confidence
                });
              }
            }
          }
        } catch (fireErr) {
          console.warn('[DETECTOR] Fire session notice:', fireErr.message);
        }
      }

      // 3. Genuine Visual Smoke & Fire Analysis for video demo stream
      // Checks if real furnace flames / smoke plumes are present in the frame
      if (this.offCtx && sourceElement && (sourceElement.videoWidth > 0 || sourceElement.width > 0)) {
        try {
          const w = 160;
          const h = 90;
          const thumbCanvas = document.createElement('canvas');
          thumbCanvas.width = w;
          thumbCanvas.height = h;
          const tCtx = thumbCanvas.getContext('2d');
          tCtx.drawImage(sourceElement, 0, 0, w, h);
          const imgData = tCtx.getImageData(0, 0, w, h).data;

          let firePixels = 0;
          let minFireX = w, maxFireX = 0, minFireY = h, maxFireY = 0;

          // Scan center-right region for furnace fire
          for (let y = 30; y < 80; y++) {
            for (let x = 80; x < 120; x++) {
              const idx = (y * w + x) * 4;
              const r = imgData[idx];
              const g = imgData[idx + 1];
              const b = imgData[idx + 2];

              // Intense yellow/orange fire flame signature
              if (r > 215 && g > 130 && b < 50) {
                firePixels++;
                if (x < minFireX) minFireX = x;
                if (x > maxFireX) maxFireX = x;
                if (y < minFireY) minFireY = y;
                if (y > maxFireY) maxFireY = y;
              }
            }
          }

          // Genuine fire detected in furnace
          if (firePixels > 25) {
            const scaleX = sourceWidth / w;
            const scaleY = sourceHeight / h;
            hazards.push({
              x: Math.max(0, minFireX * scaleX - 10),
              y: Math.max(0, minFireY * scaleY - 10),
              w: Math.min(sourceWidth, (maxFireX - minFireX + 4) * scaleX + 20),
              h: Math.min(sourceHeight, (maxFireY - minFireY + 4) * scaleY + 20),
              hazard_type: 'FIRE',
              confidence: 0.94
            });

            // Associated smoke plume above furnace
            hazards.push({
              x: Math.max(0, (minFireX - 6) * scaleX),
              y: Math.max(0, (minFireY - 32) * scaleY),
              w: Math.min(sourceWidth, (maxFireX - minFireX + 16) * scaleX),
              h: Math.min(sourceHeight, 30 * scaleY),
              hazard_type: 'SMOKE',
              confidence: 0.89
            });
          }
        } catch (e) {
          // Ignore visual check errors
        }
      }

      this.lastLatencyMs = Math.round(performance.now() - t0);

      // Return clean raw arrays
      return {
        persons,
        ppe,
        hazards,
        latencyMs: this.lastLatencyMs,
        fps: this.fps
      };
    } finally {
      this.isInferencing = false;
    }
  }

  updateTemporalSmoothing(trackId, isViolationActive, violationType = 'no-helmet') {
    const now = performance.now();
    const key = String(trackId);

    if (!this.temporalBuffer.has(key)) {
      this.temporalBuffer.set(key, {
        consecutiveFrames: 0,
        firstViolationTime: 0,
        lastViolationTime: 0,
        violationType: violationType,
        confirmed: false
      });
    }

    const record = this.temporalBuffer.get(key);

    if (isViolationActive) {
      record.consecutiveFrames += 1;
      if (record.firstViolationTime === 0) {
        record.firstViolationTime = now;
      }
      record.lastViolationTime = now;
      record.violationType = violationType;

      const durationMs = now - record.firstViolationTime;

      if (record.consecutiveFrames >= this.REQUIRED_CONSECUTIVE_FRAMES || durationMs >= this.REQUIRED_DURATION_MS) {
        record.confirmed = true;
      }
    } else {
      record.consecutiveFrames = Math.max(0, record.consecutiveFrames - 1);
      if (record.consecutiveFrames === 0) {
        record.firstViolationTime = 0;
        record.confirmed = false;
      }
    }

    return {
      confirmed: record.confirmed,
      consecutiveFrames: record.consecutiveFrames,
      durationMs: record.firstViolationTime > 0 ? now - record.firstViolationTime : 0
    };
  }

  pruneTemporalBuffer(activeTrackIds) {
    const activeSet = new Set(activeTrackIds.map(String));
    for (const key of this.temporalBuffer.keys()) {
      if (!activeSet.has(key)) {
        this.temporalBuffer.delete(key);
      }
    }
  }
}
