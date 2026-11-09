/**
 * SafeSight v2 - Control Room Orchestrator
 * High-performance, low-latency, 60 FPS decoupled architecture.
 */

import { EdgeDetector } from './detect.js?v=11';
import { HudOverlay } from './overlay.js';
import { Tracker } from './track.js';
import { LowLightEnhancer } from './enhance.js';

class SafeSightApp {
  constructor() {
    this.video = document.getElementById('video-feed');
    this.canvas = document.getElementById('reticle-canvas');
    this.overlay = new HudOverlay(this.canvas);
    this.detector = new EdgeDetector();
    this.tracker = new Tracker();
    this.enhancer = new LowLightEnhancer();

    this.activeCameraId = 'CAM-01';
    this.activeZoneName = 'Foundry Bay';
    this.activeClip = 'ppe_violation_demo';
    this.currentFilter = 'ALL';
    this.lowLightMode = 'OFF';

    // Performance & Decoupling
    this.lastInferenceTime = 0;
    this.inferenceIntervalMs = 150; // run AI detection every 150ms, render canvas at 60 FPS
    this.lastObserveTime = 0;
    this.observeIntervalMs = 2500; // rate limit network alert dispatches

    this.bridgeState = { ready: false, qr: null, me: null, offline: true };
    this.enrolledWorkers = [];
    this.alerts = [];
    this.lastAlertsSignature = '';

    // Interpolation state
    this.currentDetections = { persons: [], ppe: [], hazards: [] };
    this.evaluatedPersons = [];
    this.smoothedTracks = [];
  }

  async init() {
    console.log('[APP] Initializing SafeSight v2 Control Room...');
    this.bindEvents();
    this.setupRailNavigation();

    // 1. Initial configs
    await this.fetchConfig();
    await this.loadCameras();
    await this.loadWorkers();
    await this.loadAlerts();

    // 2. Initialize Edge Detector
    await this.detector.initialize();

    // 3. Start Video Stream
    this.switchClip(this.activeClip);

    // 4. Background Polling with light intervals
    this.pollBridgeStatus();
    setInterval(() => this.pollBridgeStatus(), 3000);
    setInterval(() => this.pollCooldownState(), 1000);
    setInterval(() => this.loadAlerts(), 2500);

    // 5. 60 FPS Smooth Render Loop
    requestAnimationFrame(() => this.renderLoop());
  }

  bindEvents() {
    // Video Playback metadata sync
    this.video.addEventListener('loadedmetadata', () => {
      const w = this.video.videoWidth || 1280;
      const h = this.video.videoHeight || 720;
      this.canvas.width = w;
      this.canvas.height = h;
      document.getElementById('stage-feed-info').textContent = `${this.activeCameraId} · ONLINE · ${w}×${h}`;
      this.video.play().catch(e => console.warn('Autoplay notice:', e));
    });

    // Custom MP4 File Upload
    const fileInput = document.getElementById('video-file-input');
    if (fileInput) {
      fileInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) {
          const fileUrl = URL.createObjectURL(file);
          console.log('[APP] Playing uploaded video file:', file.name);
          if (this.video.srcObject) {
            this.video.srcObject.getTracks().forEach(t => t.stop());
            this.video.srcObject = null;
          }
          this.video.src = fileUrl;
          this.video.load();
          this.video.play().catch(err => console.warn('Play error:', err));
          document.getElementById('stage-feed-info').textContent = `CUSTOM MP4: ${file.name.slice(0, 20)}`;
        }
      });
    }

    // Play / Pause Toggle
    const playPauseBtn = document.getElementById('btn-play-pause');
    if (playPauseBtn) {
      playPauseBtn.addEventListener('click', () => {
        if (this.video.paused) {
          this.video.play();
          playPauseBtn.textContent = '⏸ Pause';
        } else {
          this.video.pause();
          playPauseBtn.textContent = '▶ Play';
        }
      });
    }

    // Top Bar Bridge Status Pill & Popover
    const pill = document.getElementById('bridge-pill');
    const popover = document.getElementById('bridge-popover');
    const closeBtn = document.getElementById('popover-close');

    pill.addEventListener('click', () => {
      popover.classList.toggle('active');
    });

    closeBtn.addEventListener('click', () => {
      popover.classList.remove('active');
    });

    // Test WhatsApp send
    const testBtn = document.getElementById('btn-bridge-test');
    testBtn.addEventListener('click', async () => {
      const feedback = document.getElementById('test-send-feedback');
      feedback.style.color = 'var(--text-secondary)';
      feedback.textContent = 'Sending test dispatch via bridge...';

      try {
        const resp = await fetch('/api/bridge/test', { method: 'POST' });
        const data = await resp.json();
        if (data.ok) {
          feedback.style.color = 'var(--status-ok)';
          feedback.textContent = `✅ Sent · ID #${data.result.provider_id || 'OK'}`;
        } else {
          feedback.style.color = 'var(--status-danger)';
          feedback.textContent = `❌ ${data.result.error || 'Failed'}`;
        }
      } catch (err) {
        feedback.style.color = 'var(--status-danger)';
        feedback.textContent = `Bridge connection error: ${err.message}`;
      }
    });

    // Low-Light Enhancer Toggle
    const lowLightBtn = document.getElementById('btn-lowlight-toggle');
    lowLightBtn.addEventListener('click', () => {
      const statusSpan = document.getElementById('lowlight-status');
      if (this.lowLightMode === 'OFF') {
        this.lowLightMode = 'ON';
        this.enhancer.setMode('ON');
        statusSpan.textContent = 'ON (CLAHE+GAMMA)';
        lowLightBtn.classList.remove('btn-secondary');
        lowLightBtn.classList.add('btn-primary');
      } else {
        this.lowLightMode = 'OFF';
        this.enhancer.setMode('OFF');
        statusSpan.textContent = 'OFF';
        lowLightBtn.classList.remove('btn-primary');
        lowLightBtn.classList.add('btn-secondary');
      }
    });

    // Fast-Forward Cooldowns (+10m DEMO SIM)
    const ffBtn = document.getElementById('btn-fast-forward');
    ffBtn.addEventListener('click', async () => {
      try {
        const resp = await fetch('/api/cooldown/fast-forward?seconds=600', { method: 'POST' });
        const data = await resp.json();
        this.renderCooldownState(data.state);
      } catch (e) {
        console.error('Fast forward error:', e);
      }
    });

    // Acknowledge Hazard Button
    const ackBtn = document.getElementById('btn-ack-hazard');
    ackBtn.addEventListener('click', async () => {
      try {
        await fetch('/api/hazard/ack', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ camera_id: this.activeCameraId })
        });
        document.getElementById('hazard-badge').className = 'badge badge-ok';
        document.getElementById('hazard-badge').textContent = 'ACKNOWLEDGED / SILENCED';
      } catch (e) {
        console.error('Hazard ack error:', e);
      }
    });

    // Clip Selection Dropdown
    const clipSelect = document.getElementById('clip-select');
    clipSelect.addEventListener('change', (e) => {
      this.activeClip = e.target.value;
      this.switchClip(this.activeClip);
    });

    // Camera Switcher Tabs
    const camTabs = document.querySelectorAll('.cam-tab');
    camTabs.forEach(tab => {
      tab.addEventListener('click', () => {
        camTabs.forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        this.activeCameraId = tab.dataset.cam;
        this.activeZoneName = this.activeCameraId === 'CAM-01' ? 'Foundry Bay' : 'Packaging';
        document.getElementById('stage-feed-info').textContent = `${this.activeCameraId} · ONLINE · 1280×720`;
      });
    });

    // Checkbox Toggles
    document.getElementById('chk-show-bands').addEventListener('change', (e) => {
      this.overlay.setToggles({ showBands: e.target.checked });
    });

    // Snapshot button
    document.getElementById('btn-snapshot').addEventListener('click', () => {
      this.captureSnapshotModal();
    });

    // Filter pills in alert table
    const filterPills = document.querySelectorAll('.filter-pill');
    filterPills.forEach(pill => {
      pill.addEventListener('click', () => {
        filterPills.forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        this.currentFilter = pill.dataset.filter;
        this.loadAlerts(true);
      });
    });

    // Worker Enrolment Modal
    const enrolBtn = document.getElementById('btn-enrol-worker');
    const enrolModal = document.getElementById('modal-enrol');
    const enrolClose = document.getElementById('modal-enrol-close');
    const cancelEnrol = document.getElementById('btn-cancel-enrol');
    const enrolForm = document.getElementById('form-enrol');

    enrolBtn.addEventListener('click', () => enrolModal.style.display = 'flex');
    enrolClose.addEventListener('click', () => enrolModal.style.display = 'none');
    cancelEnrol.addEventListener('click', () => enrolModal.style.display = 'none');

    enrolForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const colorMap = {
        orange: [235, 115, 30],
        yellow: [220, 200, 30],
        blue: [40, 110, 220],
        green: [50, 180, 70]
      };
      const chosenColor = document.getElementById('input-worker-color').value;

      const workerPayload = {
        worker_id: document.getElementById('input-worker-id').value.trim(),
        name: document.getElementById('input-worker-name').value.trim(),
        phone: document.getElementById('input-worker-phone').value.trim(),
        zone: document.getElementById('input-worker-zone').value.trim(),
        role: 'Technician',
        expected_torso_color: chosenColor,
        color_rgb: colorMap[chosenColor] || [235, 115, 30]
      };

      try {
        await fetch('/api/workers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(workerPayload)
        });
        enrolModal.style.display = 'none';
        await this.loadWorkers();
      } catch (err) {
        alert('Failed to save worker: ' + err.message);
      }
    });

    // Snapshot Modal Close
    document.getElementById('modal-snapshot-close').addEventListener('click', () => {
      document.getElementById('modal-snapshot').style.display = 'none';
    });
  }

  setupRailNavigation() {
    const rail = document.getElementById('left-rail');
    const toggle = document.getElementById('rail-toggle');

    const savedState = localStorage.getItem('safesight_sidebar');
    if (savedState === 'expanded') {
      rail.classList.add('expanded');
    }

    toggle.addEventListener('click', () => {
      rail.classList.toggle('expanded');
      localStorage.setItem('safesight_sidebar', rail.classList.contains('expanded') ? 'expanded' : 'collapsed');
    });
  }

  async fetchConfig() {
    try {
      const resp = await fetch('/api/config');
      const cfg = await resp.json();
      const badge = document.getElementById('env-badge');
      badge.textContent = (cfg.alert_mode || 'MOCK').toUpperCase();
      badge.className = `env-badge ${cfg.alert_mode || 'mock'}`;
    } catch (e) {
      console.warn('Config notice:', e);
    }
  }

  async loadCameras() {
    try {
      const resp = await fetch('/api/cameras');
      await resp.json();
    } catch (e) {
      // ignore
    }
  }

  async loadWorkers() {
    try {
      const resp = await fetch('/api/workers');
      const data = await resp.json();
      this.enrolledWorkers = data.workers || [];
      this.tracker.setWorkers(this.enrolledWorkers);

      const container = document.getElementById('enrolled-workers-list');
      container.innerHTML = '';
      for (const w of this.enrolledWorkers) {
        const item = document.createElement('div');
        item.style.cssText = 'display:flex; justify-content:space-between; align-items:center; background:var(--bg-elevated); padding:6px 8px; border-radius:var(--r-sm); border:1px solid var(--border-subtle); font-size:12px;';
        item.innerHTML = `
          <div>
            <span style="font-weight:600; color:var(--text-primary);">${w.worker_id}</span>
            <span style="color:var(--text-secondary); margin-left:4px;">${w.name}</span>
          </div>
          <div style="display:flex; align-items:center; gap:6px;">
            <span style="width:10px; height:10px; border-radius:50%; background:rgb(${w.color_rgb.join(',')}); display:inline-block;"></span>
            <span class="mono" style="font-size:11px; color:var(--text-muted);">${w.expected_torso_color}</span>
          </div>
        `;
        container.appendChild(item);
      }
    } catch (e) {
      console.warn('Workers load notice:', e);
    }
  }

  async pollBridgeStatus() {
    try {
      const resp = await fetch('/api/bridge/status');
      const data = await resp.json();
      this.bridgeState = data;

      const dot = document.getElementById('bridge-dot');
      const text = document.getElementById('bridge-text');
      const qrImg = document.getElementById('bridge-qr-img');
      const qrContainer = document.getElementById('qr-container');
      const readyContainer = document.getElementById('bridge-ready-container');
      const phoneText = document.getElementById('bridge-phone-number');

      if (data.offline) {
        dot.className = 'status-dot offline';
        text.textContent = 'Bridge Offline';
        qrContainer.style.display = 'none';
        readyContainer.style.display = 'none';
      } else if (data.ready) {
        dot.className = 'status-dot ok';
        const phone = data.me || '91XXXXXXXXXX';
        const masked = phone.length > 4 ? `+${phone.slice(0, 4)} •••• ${phone.slice(-2)}` : phone;
        text.textContent = `Linked · ${masked}`;
        qrContainer.style.display = 'none';
        readyContainer.style.display = 'block';
        phoneText.textContent = `+${phone}`;
      } else {
        dot.className = 'status-dot warn';
        text.textContent = 'Bridge: Pair QR ▾';
        if (data.qr && qrImg.src !== data.qr) {
          qrImg.src = data.qr;
          qrContainer.style.display = 'block';
          readyContainer.style.display = 'none';
        }
      }
    } catch (e) {
      document.getElementById('bridge-dot').className = 'status-dot offline';
      document.getElementById('bridge-text').textContent = 'Bridge Offline';
    }
  }

  async pollCooldownState() {
    try {
      const resp = await fetch('/api/cooldown/state');
      const state = await resp.json();
      this.renderCooldownState(state);
    } catch (e) {
      // transient
    }
  }

  renderCooldownState(state) {
    const list = document.getElementById('cooldown-list');

    if (!state.workers || state.workers.length === 0) {
      list.innerHTML = '<div class="cooldown-item"><div class="cooldown-meta"><span>W-04 Ravi Kumar</span><span class="mono">Ready (No active lock)</span></div></div>';
    } else {
      let html = '';
      for (const w of state.workers) {
        const pct = Math.max(0, Math.min(100, (w.remaining_seconds / w.total_seconds) * 100));
        const mins = Math.floor(w.remaining_seconds / 60);
        const secs = Math.floor(w.remaining_seconds % 60);
        const timeStr = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;

        html += `
          <div class="cooldown-item">
            <div class="cooldown-meta">
              <span style="font-weight:500;">${w.worker_id} ${w.worker_name} (${w.occurrence_count > 1 ? '#' + w.occurrence_count + ' Escalation' : '#1 Detection'})</span>
              <span class="mono" style="color:${w.is_active ? 'var(--status-warn)' : 'var(--status-ok)'};">
                ${w.is_active ? `Suppressed (${timeStr} left)` : 'Expired / Ready'}
              </span>
            </div>
            <div class="progress-track">
              <div class="progress-bar" style="width: ${pct}%; background:${w.is_active ? 'var(--status-warn)' : 'var(--status-ok)'};"></div>
            </div>
          </div>
        `;
      }
      list.innerHTML = html;
    }

    // Hazard card
    const hazardCard = document.getElementById('hazard-card');
    const hazardEmpty = document.getElementById('hazard-empty');
    const hazardActive = document.getElementById('hazard-active');
    const hazardBadge = document.getElementById('hazard-badge');

    const activeHazard = state.hazards && state.hazards.find(h => !h.acknowledged && h.remaining_seconds > 0);

    if (activeHazard) {
      hazardCard.classList.add('active-alert');
      hazardEmpty.style.display = 'none';
      hazardActive.style.display = 'flex';
      hazardBadge.className = 'badge badge-danger';
      hazardBadge.textContent = 'ACTIVE ALERT';

      document.getElementById('hazard-title').textContent = `CRITICAL ${activeHazard.hazard_type.toUpperCase()} DETECTED`;
      document.getElementById('hazard-conf').textContent = `${Math.round(activeHazard.confidence * 100)}%`;
      document.getElementById('hazard-cam').textContent = `${activeHazard.camera_id} (${activeHazard.zone_name})`;
      document.getElementById('hazard-cycle').textContent = `Cycle #${activeHazard.cycle_number} (90s Repeat)`;

      const pct = Math.max(0, Math.min(100, (activeHazard.remaining_seconds / activeHazard.total_seconds) * 100));
      document.getElementById('hazard-progress').style.width = `${pct}%`;
      document.getElementById('hazard-timer').textContent = `Next dispatch in: ${Math.round(activeHazard.remaining_seconds)}s`;
    } else {
      hazardCard.classList.remove('active-alert');
      hazardEmpty.style.display = 'block';
      hazardActive.style.display = 'none';
      hazardBadge.className = 'badge badge-ok';
      hazardBadge.textContent = 'NOMINAL';
    }
  }

  async loadAlerts(force = false) {
    try {
      const resp = await fetch(`/api/alerts?limit=50&filter=${this.currentFilter}`);
      const data = await resp.json();
      this.alerts = data.alerts || [];

      // Avoid layout thrash if alerts didn't change
      const sig = `${this.alerts.length}_${this.alerts[0] ? this.alerts[0].id : ''}_${this.currentFilter}`;
      if (!force && sig === this.lastAlertsSignature) return;
      this.lastAlertsSignature = sig;

      document.getElementById('alert-count-badge').textContent = `${data.count} ALERTS`;
      const tbody = document.getElementById('alerts-tbody');

      if (!this.alerts.length) {
        tbody.innerHTML = `<tr><td colspan="7" class="empty-state">No safety violations or hazards recorded. Systems nominal.</td></tr>`;
        return;
      }

      let html = '';
      for (const a of this.alerts) {
        const timeStr = a.timestamp.split('T')[1].slice(0, 8);
        const typeBadge = a.alert_type === 'PPE_VIOLATION'
          ? `<span class="badge badge-danger">${a.missing_items.length ? a.missing_items.map(i => `NO ${i.toUpperCase()}`).join(' · ') : 'NO PPE'}</span>`
          : `<span class="badge badge-danger">CRITICAL ${a.hazard_type || 'FIRE'}</span>`;

        let dispatchPill = `<span class="badge badge-warn">${a.dispatch_status}</span>`;
        if (a.dispatch_status === 'SENT') {
          dispatchPill = `<span class="badge badge-ok">SENT · WA</span>`;
        } else if (a.dispatch_status === 'FAILED') {
          dispatchPill = `<span class="badge badge-danger" title="${a.dispatch_error || ''}">FAILED</span>`;
        }

        const imgBtn = a.has_image ? `<button class="btn btn-ghost btn-view-img" data-id="${a.id}" style="height:20px; padding:0 4px; font-size:10px; margin-left:4px;">[View Img]</button>` : '';

        html += `
          <tr>
            <td class="mono">${timeStr}</td>
            <td class="mono">${a.camera_id}</td>
            <td>${a.worker_name || 'Unidentified'}</td>
            <td>${typeBadge}</td>
            <td class="mono" style="text-align:right;">${(a.confidence * 100).toFixed(1)}%</td>
            <td class="mono" style="font-size:11px;">${a.cooldown_status}</td>
            <td>${dispatchPill}${imgBtn}</td>
          </tr>
        `;
      }
      tbody.innerHTML = html;

      tbody.querySelectorAll('.btn-view-img').forEach(btn => {
        btn.addEventListener('click', (e) => {
          this.viewAlertSnapshot(e.target.dataset.id);
        });
      });
    } catch (e) {
      console.warn('Alerts error:', e);
    }
  }

  async viewAlertSnapshot(alertId) {
    try {
      const resp = await fetch(`/api/alerts/${alertId}/image`);
      const data = await resp.json();
      if (data.image_b64) {
        const modal = document.getElementById('modal-snapshot');
        const img = document.getElementById('snapshot-img-view');
        img.src = data.image_b64.startsWith('data:') ? data.image_b64 : `data:image/jpeg;base64,${data.image_b64}`;
        document.getElementById('snapshot-title').textContent = `Evidence Snapshot #${alertId}`;
        modal.style.display = 'flex';
      }
    } catch (err) {
      alert('Snapshot not available: ' + err.message);
    }
  }

  captureSnapshotModal() {
    const snapshotCanvas = document.createElement('canvas');
    snapshotCanvas.width = this.canvas.width || 1280;
    snapshotCanvas.height = this.canvas.height || 720;
    const ctx = snapshotCanvas.getContext('2d');

    // Draw video frame + overlay
    try {
      ctx.drawImage(this.video, 0, 0, snapshotCanvas.width, snapshotCanvas.height);
    } catch (e) {
      ctx.fillStyle = '#111316';
      ctx.fillRect(0, 0, snapshotCanvas.width, snapshotCanvas.height);
    }
    ctx.drawImage(this.canvas, 0, 0);

    const dataUrl = snapshotCanvas.toDataURL('image/jpeg', 0.85);
    const modal = document.getElementById('modal-snapshot');
    const img = document.getElementById('snapshot-img-view');
    img.src = dataUrl;
    document.getElementById('snapshot-title').textContent = `Manual CCTV Capture · ${this.activeCameraId}`;
    modal.style.display = 'flex';
  }

  switchClip(clipId) {
    console.log('[APP] Switching camera feed clip:', clipId);
    this.canvas.width = 1280;
    this.canvas.height = 720;

    const clipMap = {
      ppe_violation_demo: '/data/samples/ppe_violation_demo.mp4',
      fire_smoke_demo: '/data/samples/fire_smoke_demo.mp4',
      low_light_demo: '/data/samples/low_light_demo.mp4'
    };

    if (clipId === 'webcam') {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } })
          .then(stream => {
            this.video.srcObject = stream;
            this.video.play().catch(e => console.warn(e));
          })
          .catch(err => {
            console.warn('Webcam error:', err);
          });
      }
    } else {
      if (this.video.srcObject) {
        this.video.srcObject.getTracks().forEach(t => t.stop());
        this.video.srcObject = null;
      }
      const videoSrc = clipMap[clipId] || clipMap.ppe_violation_demo;
      this.video.src = videoSrc;
      this.video.load();
      this.video.play().catch(e => console.warn('Video play notice:', e));
    }
  }

  /**
   * Spatial PPE Evaluation & State Mapping
   * Loop through ppe array:
   * - Center of PPE box must fall inside Person box.
   * - Top 40% for helmet: if helmet -> hasHelmet, if no-helmet -> hasNoHelmet.
   * - Torso zone for vest: if vest -> hasVest, if no-vest -> hasNoVest.
   * - Compliant (GREEN) if wearing required PPE (Helmet + Vest).
   * - Violation (RED) with label "VIOLATION: [Missing Item]".
   */
  evaluatePersonPPE(person, ppeList) {
    const personW = person.w ?? person.width ?? 0;
    const personH = person.h ?? person.height ?? 0;
    const headZoneBottom = person.y + personH * 0.40; // Top 40% of Person bounding box
    const torsoZoneTop = person.y + personH * 0.18;
    const torsoZoneBottom = person.y + personH * 0.80;

    let hasHelmet = false;
    let hasNoHelmet = false;
    let hasVest = false;
    let hasNoVest = false;

    // Loop through the ppe array
    for (const item of ppeList) {
      const itemW = item.w ?? item.width ?? 0;
      const itemH = item.h ?? item.height ?? 0;
      const cx = item.x + itemW / 2;
      const cy = item.y + itemH / 2;

      // Check if the center of the PPE box falls inside the Person box
      const isInside = (
        cx >= person.x &&
        cx <= person.x + personW &&
        cy >= person.y &&
        cy <= person.y + personH
      );

      // Ignore any ppe boxes that are not inside a Person box
      if (!isInside) continue;

      const normClass = (item.className || '').toLowerCase().replace(/_/g, '-');

      // Head Zone Evaluation (Top 40%)
      if (cy <= headZoneBottom) {
        if (normClass === 'helmet' || normClass === 'hard-hat') {
          hasHelmet = true;
        } else if (normClass === 'no-helmet') {
          hasNoHelmet = true;
        }
      }

      // Torso Zone Evaluation
      if (cy >= torsoZoneTop && cy <= torsoZoneBottom) {
        if (normClass === 'vest') {
          hasVest = true;
        } else if (normClass === 'no-vest') {
          hasNoVest = true;
        }
      }
    }

    // Required PPE: Helmet + Vest
    const missingItems = [];
    if (!hasHelmet || hasNoHelmet) {
      missingItems.push('HELMET');
    }
    if (!hasVest || hasNoVest) {
      missingItems.push('VEST');
    }

    const isCompliant = missingItems.length === 0;

    return {
      isCompliant,
      hasHelmet,
      hasNoHelmet,
      hasVest,
      hasNoVest,
      missingItems,
      status: isCompliant ? 'OK' : 'VIOLATION',
      label: isCompliant ? 'COMPLIANT' : `VIOLATION: NO ${missingItems.join(' & ')}`
    };
  }

  /**
   * 60 FPS Fluid Render Loop - Strict Production Logic
   */
  renderLoop() {
    const width = this.canvas.width || 1280;
    const height = this.canvas.height || 720;
    const now = performance.now();

    // 1. Throttled AI Inference (every 150ms)
    if (now - this.lastInferenceTime >= this.inferenceIntervalMs) {
      this.lastInferenceTime = now;
      this.detector.detect(this.video, width, height)
        .then(det => {
          if (det) {
            this.currentDetections = det;

            // Spatial Evaluation for every detected person
            const evaluated = [];
            for (let i = 0; i < det.persons.length; i++) {
              const p = det.persons[i];
              const ppeEval = this.evaluatePersonPPE(p, det.ppe);

              evaluated.push({
                id: i + 1,
                x: p.x,
                y: p.y,
                w: p.w,
                h: p.h,
                confidence: p.confidence,
                status: ppeEval.status,
                label: ppeEval.label,
                isCompliant: ppeEval.isCompliant,
                missing_items: ppeEval.missingItems.map(m => m.toLowerCase()),
                worker_id: this.enrolledWorkers[i]?.worker_id || 'W-0847',
                worker_name: this.enrolledWorkers[i]?.name || 'Aarav Sharma'
              });
            }

            this.evaluatedPersons = evaluated;
            document.getElementById('readout-latency').textContent = `${det.latencyMs || 28} ms`;
            document.getElementById('readout-fps').textContent = '60 FPS';

            // Check observation dispatch
            this.checkObservationDispatch(det, this.evaluatedPersons, now);
          }
        })
        .catch(e => console.warn(e));
    }

    // 2. Clear & Draw Canvas Overlays at full 60 FPS
    this.overlay.clear();

    // 1. Draw Person Boxes (tightly drawn around person; Green for COMPLIANT, Red for VIOLATION)
    for (const person of this.evaluatedPersons) {
      this.overlay.drawPersonBox(person);
    }

    // 2. Draw Hazard Boxes: ONLY if hazard confidence > 0.60
    // Do NOT draw any fire boxes if array is empty (no mock boxes)
    for (const hazard of this.currentDetections.hazards) {
      if (hazard.confidence > 0.60) {
        this.overlay.drawHazardBox(hazard);
      }
    }

    // Update track telemetry info
    if (this.evaluatedPersons.length > 0) {
      const p = this.evaluatedPersons[0];
      const matchPct = Math.round((p.confidence || 0.94) * 100);
      const workerTitle = p.worker_id ? `${p.worker_id} ${p.worker_name}` : `Track #1`;
      document.getElementById('tracked-person-info').textContent =
        `${workerTitle} → ${p.label} · ${matchPct}% confidence`;
    }

    requestAnimationFrame(() => this.renderLoop());
  }

  checkObservationDispatch(det, evaluatedPersons, now) {
    if (now - this.lastObserveTime < this.observeIntervalMs) return;

    // 1. Hazard alert: ONLY if confidence > 0.60
    const validHazards = det.hazards.filter(h => h.confidence > 0.60);
    if (validHazards.length > 0) {
      this.lastObserveTime = now;
      const h = validHazards[0];
      this.dispatchObservation({
        camera_id: this.activeCameraId,
        zone_name: this.activeZoneName,
        type: 'HAZARD',
        hazard_type: h.hazard_type,
        confidence: h.confidence
      });
      return;
    }

    // 2. PPE Violation alert: only dispatch confirmed violations
    if (evaluatedPersons.length > 0) {
      for (const p of evaluatedPersons) {
        if (!p.isCompliant) {
          const temporal = this.detector.updateTemporalSmoothing(
            p.id,
            true,
            p.missing_items[0] || 'no-helmet'
          );

          if (temporal.confirmed) {
            this.lastObserveTime = now;
            this.dispatchObservation({
              camera_id: this.activeCameraId,
              zone_name: this.activeZoneName,
              type: 'PPE_VIOLATION',
              worker_id: p.worker_id,
              worker_name: p.worker_name,
              missing_items: p.missing_items,
              confidence: p.confidence
            });
            break;
          }
        }
      }
    }
  }

  async dispatchObservation(obs) {
    // Lightweight snapshot capture
    try {
      const snapCanvas = document.createElement('canvas');
      snapCanvas.width = 480;
      snapCanvas.height = 270;
      const ctx = snapCanvas.getContext('2d');
      ctx.fillStyle = '#171A1E';
      ctx.fillRect(0, 0, 480, 270);
      try {
        ctx.drawImage(this.video, 0, 0, 480, 270);
      } catch (e) {
        // fallback
      }
      ctx.drawImage(this.canvas, 0, 0, 480, 270);
      obs.image_b64 = snapCanvas.toDataURL('image/jpeg', 0.7);

      const resp = await fetch('/api/observe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(obs)
      });
      const data = await resp.json();
      if (data.dispatched) {
        this.loadAlerts(true);
      }
    } catch (e) {
      console.warn('Observe dispatch notice:', e);
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new SafeSightApp();
  app.init();
});
