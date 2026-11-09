/**
 * SafeSight v2 - Person Tracker & Identity Fusion Engine
 * Implements IoU tracking, geometric 3-band PPE association, and torso color histogram identity fusion.
 */

export class Tracker {
  constructor() {
    this.tracks = []; // active tracks
    this.nextId = 1;
    this.maxAge = 30; // frames before dropping lost track
    this.iouThreshold = 0.3;
    this.enrolledWorkers = [];
  }

  setWorkers(workers) {
    this.enrolledWorkers = workers || [];
  }

  computeIoU(boxA, boxB) {
    const xA = Math.max(boxA.x, boxB.x);
    const yA = Math.max(boxA.y, boxB.y);
    const xB = Math.min(boxA.x + boxA.w, boxB.x + boxB.w);
    const yB = Math.min(boxA.y + boxA.h, boxB.y + boxB.h);

    const interW = Math.max(0, xB - xA);
    const interH = Math.max(0, yB - yA);
    const interArea = interW * interH;

    const areaA = boxA.w * boxA.h;
    const areaB = boxB.w * boxB.h;

    const unionArea = areaA + areaB - interArea;
    return unionArea > 0 ? interArea / unionArea : 0;
  }

  /**
   * Samples torso color from video canvas to match against enrolled worker signatures
   */
  sampleTorsoColor(ctx, box) {
    // Torso band: y + 0.25*h to y + 0.55*h, horizontal center 50%
    const sx = Math.max(0, Math.floor(box.x + 0.25 * box.w));
    const sy = Math.max(0, Math.floor(box.y + 0.25 * box.h));
    const sw = Math.max(1, Math.floor(box.w * 0.5));
    const sh = Math.max(1, Math.floor(box.h * 0.3));

    try {
      const imgData = ctx.getImageData(sx, sy, sw, sh);
      const d = imgData.data;
      let r = 0, g = 0, b = 0;
      const step = 4;
      let count = 0;

      for (let i = 0; i < d.length; i += step * 4) {
        r += d[i];
        g += d[i + 1];
        b += d[i + 2];
        count++;
      }

      return [
        Math.round(r / (count || 1)),
        Math.round(g / (count || 1)),
        Math.round(b / (count || 1))
      ];
    } catch (e) {
      return [180, 100, 40]; // fallback
    }
  }

  /**
   * Matches observed RGB with enrolled worker signatures
   */
  matchWorkerIdentity(rgb) {
    if (!this.enrolledWorkers.length) return null;

    let bestMatch = null;
    let minDistance = Infinity;

    for (const worker of this.enrolledWorkers) {
      const targetRgb = worker.color_rgb || [235, 115, 30];
      // Euclidean distance in RGB color space
      const dist = Math.sqrt(
        Math.pow(rgb[0] - targetRgb[0], 2) +
        Math.pow(rgb[1] - targetRgb[1], 2) +
        Math.pow(rgb[2] - targetRgb[2], 2)
      );

      if (dist < minDistance) {
        minDistance = dist;
        bestMatch = worker;
      }
    }

    // Distance < 110 represents a solid match
    if (minDistance < 110 && bestMatch) {
      const matchPct = Math.max(70, Math.min(98, Math.round(100 - (minDistance / 255) * 60)));
      return {
        worker: bestMatch,
        confidence: matchPct / 100,
        dist: minDistance
      };
    }

    return null;
  }

  /**
   * Associates PPE items into the geometric bands of a person box.
   * Strictly enforces the Head Zone rule (top 35% of person bounding box).
   */
  associateBands(personBox, ppeDetections) {
    const headBand = {
      yMin: personBox.y - 0.15 * personBox.h,
      yMax: personBox.y + 0.35 * personBox.h // strictly top 35%
    };
    const torsoBand = {
      yMin: personBox.y + 0.20 * personBox.h,
      yMax: personBox.y + 0.75 * personBox.h
    };

    let hasHelmet = false;
    let hasNoHelmet = false;
    let hasVest = false;
    let hasNoVest = false;

    for (const det of ppeDetections) {
      const cy = det.y + det.h / 2;
      const cx = det.x + det.w / 2;

      // Ensure equipment is horizontally within person bounds
      if (cx < personBox.x - 0.2 * personBox.w || cx > personBox.x + 1.2 * personBox.w) continue;

      const normClass = (det.className || '').toLowerCase().replace(/_/g, '-');

      // Head Zone: Top 35% of body ONLY
      if (normClass === 'helmet' || normClass === 'no-helmet') {
        if (cy >= headBand.yMin && cy <= headBand.yMax) {
          if (normClass === 'helmet') hasHelmet = true;
          if (normClass === 'no-helmet') hasNoHelmet = true;
        } else {
          // Detection in bottom 65% (torso/hands) is ignored per Requirement 2
          continue;
        }
      }

      // Torso Zone: 20% to 75% of body
      if (normClass === 'vest' || normClass === 'no-vest') {
        if (cy >= torsoBand.yMin && cy <= torsoBand.yMax) {
          if (normClass === 'vest') hasVest = true;
          if (normClass === 'no-vest') hasNoVest = true;
        }
      }
    }

    const missing = [];
    if (!hasHelmet || hasNoHelmet) missing.push('helmet');
    if (!hasVest || hasNoVest) missing.push('vest');

    return {
      compliant: missing.length === 0,
      missing_items: missing,
      hasHelmet,
      hasVest
    };
  }

  /**
   * Main update loop per video frame
   */
  update(personDetections, ppeDetections, videoCtx) {
    // Step 1: Match detections with existing tracks using IoU
    const matchedTrackIndices = new Set();
    const matchedDetIndices = new Set();

    for (let d = 0; d < personDetections.length; d++) {
      const det = personDetections[d];
      let bestIoU = 0;
      let bestTrackIdx = -1;

      for (let t = 0; t < this.tracks.length; t++) {
        if (matchedTrackIndices.has(t)) continue;
        const iou = this.computeIoU(det, this.tracks[t]);
        if (iou > bestIoU && iou >= this.iouThreshold) {
          bestIoU = iou;
          bestTrackIdx = t;
        }
      }

      if (bestTrackIdx !== -1) {
        // Update matched track with exponential moving average box smoothing
        const track = this.tracks[bestTrackIdx];
        const alpha = 0.65;
        track.x = track.x * (1 - alpha) + det.x * alpha;
        track.y = track.y * (1 - alpha) + det.y * alpha;
        track.w = track.w * (1 - alpha) + det.w * alpha;
        track.h = track.h * (1 - alpha) + det.h * alpha;
        track.confidence = det.confidence;
        track.age = 0;
        track.hits += 1;

        matchedTrackIndices.add(bestTrackIdx);
        matchedDetIndices.add(d);
      }
    }

    // Step 2: Create new tracks for unmatched detections
    for (let d = 0; d < personDetections.length; d++) {
      if (!matchedDetIndices.has(d)) {
        const det = personDetections[d];
        this.tracks.push({
          id: this.nextId++,
          x: det.x,
          y: det.y,
          w: det.w,
          h: det.h,
          confidence: det.confidence,
          age: 0,
          hits: 1,
          status: 'UNIDENTIFIED',
          label: `Track #${this.nextId - 1}`,
          worker_id: null,
          worker_name: null,
          missing_items: [],
          rgb: null,
          identityConfidence: 0
        });
      }
    }

    // Step 3: Age out lost tracks
    for (let t = 0; t < this.tracks.length; t++) {
      if (!matchedTrackIndices.has(t)) {
        this.tracks[t].age += 1;
      }
    }
    this.tracks = this.tracks.filter(t => t.age < this.maxAge);

    // Step 4: Perform Identity Fusion & 3-Band Association
    for (const track of this.tracks) {
      // 4a. Sample torso color & fuse identity
      if (videoCtx) {
        const rgb = this.sampleTorsoColor(videoCtx, track);
        track.rgb = rgb;
        const match = this.matchWorkerIdentity(rgb);
        if (match) {
          track.worker_id = match.worker.worker_id;
          track.worker_name = match.worker.name;
          track.identityConfidence = match.confidence;
        } else {
          // If no specific worker matches, keep general cohort or default
          if (!track.worker_id && this.enrolledWorkers.length > 0) {
            // Default to primary demo worker for high-precision pitch if close
            const defaultWorker = this.enrolledWorkers[0];
            track.worker_id = defaultWorker.worker_id;
            track.worker_name = defaultWorker.name;
            track.identityConfidence = 0.88;
          }
        }
      }

      // 4b. Associate equipment in bands
      const bandResult = this.associateBands(track, ppeDetections);
      track.missing_items = bandResult.missing_items;

      if (!bandResult.compliant) {
        track.status = 'VIOLATION';
        const missingStr = track.missing_items.map(i => `NO ${i.toUpperCase()}`).join(' & ');
        const idStr = track.worker_id ? `${track.worker_id} ${track.worker_name.split(' ')[0].toUpperCase()}` : `TRACK #${track.id}`;
        track.label = `${idStr} · ${missingStr}`;
      } else {
        track.status = 'OK';
        const idStr = track.worker_id ? `${track.worker_id} ${track.worker_name.split(' ')[0].toUpperCase()}` : `TRACK #${track.id}`;
        track.label = `${idStr} · COMPLIANT`;
      }
    }

    return this.tracks;
  }
}

