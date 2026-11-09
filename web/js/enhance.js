/**
 * SafeSight v2 - Low-Light Video Enhancer
 * Evaluates frame luminance Y and applies CLAHE / Gamma correction for dimly-lit CCTV feeds.
 */

export class LowLightEnhancer {
  constructor() {
    this.enabled = true; // Auto mode by default
    this.forceMode = 'AUTO'; // 'AUTO', 'ON', 'OFF'
    this.gamma = 1.6;
    this.gammaLut = new Uint8Array(256);
    this.lastLuminance = 50;

    // Precalculate gamma LUT
    for (let i = 0; i < 256; i++) {
      this.gammaLut[i] = Math.min(255, Math.floor(255 * Math.pow(i / 255, 1 / this.gamma)));
    }
  }

  setMode(mode) {
    this.forceMode = mode;
  }

  /**
   * Calculates luminance Y from an ImageData sample
   */
  measureLuminance(imageData) {
    const data = imageData.data;
    let totalY = 0;
    const step = 16; // sample every 16th pixel for performance
    let samples = 0;

    for (let i = 0; i < data.length; i += step * 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      totalY += 0.299 * r + 0.587 * g + 0.114 * b;
      samples++;
    }

    this.lastLuminance = Math.round(totalY / (samples || 1));
    return this.lastLuminance;
  }

  /**
   * Enhances source canvas into target canvas if low light detected
   */
  process(sourceCanvas, targetCanvas) {
    const ctx = targetCanvas.getContext('2d');
    const width = sourceCanvas.width;
    const height = sourceCanvas.height;

    if (targetCanvas.width !== width || targetCanvas.height !== height) {
      targetCanvas.width = width;
      targetCanvas.height = height;
    }

    ctx.drawImage(sourceCanvas, 0, 0, width, height);

    // Read small sample for luminance
    const sampleCtx = document.createElement('canvas').getContext('2d');
    sampleCtx.canvas.width = 160;
    sampleCtx.canvas.height = 90;
    sampleCtx.drawImage(sourceCanvas, 0, 0, 160, 90);
    const sampleData = sampleCtx.getImageData(0, 0, 160, 90);
    const lum = this.measureLuminance(sampleData);

    const shouldEnhance =
      this.forceMode === 'ON' ||
      (this.forceMode === 'AUTO' && lum < 65);

    if (!shouldEnhance) {
      return { enhanced: false, luminance: lum };
    }

    // Apply fast gamma enhancement
    const imgData = ctx.getImageData(0, 0, width, height);
    const d = imgData.data;
    const lut = this.gammaLut;

    for (let i = 0; i < d.length; i += 4) {
      d[i] = lut[d[i]];         // R
      d[i + 1] = lut[d[i + 1]]; // G
      d[i + 2] = lut[d[i + 2]]; // B
    }

    ctx.putImageData(imgData, 0, 0);
    return { enhanced: true, luminance: lum };
  }
}

