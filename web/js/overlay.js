/**
 * SafeSight v2 - Canvas HUD Overlay Renderer
 * Follows the exact Canvas 2D HUD reticle drawing specification from Part C.4.
 */

export class HudOverlay {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.showBands = true;
    this.showRaw = false;

    // Semantic Status Colors from tokens.css
    this.colors = {
      ok: '#3FB950',
      okFill: 'rgba(63, 185, 80, 0.05)',
      warn: '#D29922',
      warnFill: 'rgba(210, 153, 34, 0.06)',
      danger: '#F85149',
      dangerFill: 'rgba(248, 81, 73, 0.09)',
      hazardFill: 'rgba(248, 81, 73, 0.14)',
      keyline: 'rgba(17, 19, 22, 0.85)',
      pillBg: 'rgba(17, 19, 22, 0.92)',
      textPrimary: '#E6E8EB',
      bandLine: 'rgba(79, 140, 255, 0.4)'
    };
  }

  setToggles({ showBands, showRaw }) {
    if (showBands !== undefined) this.showBands = showBands;
    if (showRaw !== undefined) this.showRaw = showRaw;
  }

  clear() {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /**
   * Draw tracked person reticle box
   */
  drawPersonBox(track) {
    const ctx = this.ctx;
    const { x, y, w, h, status, label, confidence } = track;

    let strokeColor = this.colors.ok;
    let fillColor = this.colors.okFill;
    let isDashed = false;

    if (status === 'VIOLATION') {
      strokeColor = this.colors.danger;
      fillColor = this.colors.dangerFill;
    } else if (status === 'UNIDENTIFIED' || status === 'WARNING') {
      strokeColor = this.colors.warn;
      fillColor = this.colors.warnFill;
      isDashed = true;
    }

    ctx.save();

    // 1. Interior fill
    ctx.fillStyle = fillColor;
    ctx.fillRect(x, y, w, h);

    // 2. Outer 1px contrast keyline
    ctx.strokeStyle = this.colors.keyline;
    ctx.lineWidth = 3.5;
    ctx.strokeRect(x - 1, y - 1, w + 2, h + 2);

    // 3. Main 1.5px semantic bounding box
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 1.5;
    if (isDashed) {
      ctx.setLineDash([6, 4]);
    } else {
      ctx.setLineDash([]);
    }
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);

    // 4. Optical tracker L-shaped corner brackets (10px, lineWidth=2.5)
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 2.5;
    const bracketLen = Math.min(10, Math.min(w, h) / 3);

    // Top-Left
    ctx.beginPath();
    ctx.moveTo(x, y + bracketLen);
    ctx.lineTo(x, y);
    ctx.lineTo(x + bracketLen, y);
    ctx.stroke();

    // Top-Right
    ctx.beginPath();
    ctx.moveTo(x + w - bracketLen, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + bracketLen);
    ctx.stroke();

    // Bottom-Left
    ctx.beginPath();
    ctx.moveTo(x, y + h - bracketLen);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x + bracketLen, y + h);
    ctx.stroke();

    // Bottom-Right
    ctx.beginPath();
    ctx.moveTo(x + w - bracketLen, y + h);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x + w, y + h - bracketLen);
    ctx.stroke();

    // 5. Optional 3-Band Diagnostic Guides
    if (this.showBands) {
      ctx.strokeStyle = this.colors.bandLine;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);

      const headY = y + 0.22 * h;
      const torsoY = y + 0.62 * h;

      // Head band
      ctx.beginPath();
      ctx.moveTo(x, headY);
      ctx.lineTo(x + w, headY);
      ctx.stroke();

      // Torso band
      ctx.beginPath();
      ctx.moveTo(x, torsoY);
      ctx.lineTo(x + w, torsoY);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.font = '600 9px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(79, 140, 255, 0.7)';
      ctx.textAlign = 'right';
      ctx.fillText('H:0.22', x + w - 4, headY - 3);
      ctx.fillText('T:0.62', x + w - 4, torsoY - 3);
    }

    // 6. Structured HUD Label Chip (Flush Above Box)
    const confText = `${Math.round(confidence * 100)}%`;
    const fullText = `${label} · ${confText}`;

    ctx.font = '600 11px "JetBrains Mono", monospace';
    const textMetrics = ctx.measureText(fullText);
    const chipWidth = textMetrics.width + 18;
    const chipHeight = 20;
    const chipY = Math.max(0, y - chipHeight - 2);

    // Pill background
    ctx.fillStyle = this.colors.pillBg;
    ctx.fillRect(x, chipY, chipWidth, chipHeight);

    // 3px solid left accent bar
    ctx.fillStyle = strokeColor;
    ctx.fillRect(x, chipY, 3, chipHeight);

    // Text in #E6E8EB
    ctx.fillStyle = this.colors.textPrimary;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(fullText, x + 8, chipY + chipHeight / 2);

    ctx.restore();
  }

  /**
   * Draw Hazard (Fire/Smoke) Box
   */
  drawHazardBox(hazard) {
    const ctx = this.ctx;
    const { x, y, w, h, hazard_type, confidence } = hazard;

    ctx.save();
    // Fill
    ctx.fillStyle = this.colors.hazardFill;
    ctx.fillRect(x, y, w, h);

    // Keyline
    ctx.strokeStyle = this.colors.keyline;
    ctx.lineWidth = 4;
    ctx.strokeRect(x - 1, y - 1, w + 2, h + 2);

    // 2px dashed border + corner ticks
    ctx.strokeStyle = this.colors.danger;
    ctx.lineWidth = 2.0;
    ctx.setLineDash([8, 4]);
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);

    // Corner L-brackets
    const bracketLen = 12;
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.moveTo(x, y + bracketLen); ctx.lineTo(x, y); ctx.lineTo(x + bracketLen, y);
    ctx.moveTo(x + w - bracketLen, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + bracketLen);
    ctx.moveTo(x, y + h - bracketLen); ctx.lineTo(x, y + h); ctx.lineTo(x + bracketLen, y + h);
    ctx.moveTo(x + w - bracketLen, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - bracketLen);
    ctx.stroke();

    // Chip
    const confText = `${Math.round(confidence * 100)}%`;
    const fullText = `${hazard_type.toUpperCase()} · ${confText}`;

    ctx.font = '600 11px "JetBrains Mono", monospace';
    const textMetrics = ctx.measureText(fullText);
    const chipWidth = textMetrics.width + 18;
    const chipHeight = 20;
    const chipY = Math.max(0, y - chipHeight - 2);

    ctx.fillStyle = this.colors.pillBg;
    ctx.fillRect(x, chipY, chipWidth, chipHeight);

    ctx.fillStyle = this.colors.danger;
    ctx.fillRect(x, chipY, 3, chipHeight);

    ctx.fillStyle = this.colors.textPrimary;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(fullText, x + 8, chipY + chipHeight / 2);

    ctx.restore();
  }
}

