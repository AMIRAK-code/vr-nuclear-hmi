import * as THREE from 'three';

import { ISA_COLORS, SENSOR_CONFIGS, formatSensorValue } from '../core/config';
import type { PredictionResult, ReactorSnapshot, SensorId } from '../core/types';

interface ChartSpec {
  sensorId: SensorId;
  title: string;
  minY: number;
  maxY: number;
  warnHigh: number;
  tripHigh: number;
  prediction: PredictionResult;
}

/**
 * High-DPI procedural HTML5 Canvas renderer that paints real-time ISA-101
 * dual telemetry trend charts (CORE_TEMP + PRIM_PRESS) with linear-regression
 * predictive trend ghosting into a THREE.CanvasTexture for xb.UIImage.
 */
export class TrendCanvas {
  readonly canvas: HTMLCanvasElement;
  readonly texture: THREE.CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D | null;

  constructor(width = 760, height = 310) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
  }

  render(snapshot: ReactorSnapshot): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const { width, height } = this.canvas;
    ctx.clearRect(0, 0, width, height);

    // Clinical dark HMI chart backdrop
    ctx.fillStyle = '#090e17';
    ctx.fillRect(0, 0, width, height);

    const specs: ChartSpec[] = [
      {
        sensorId: 'CORE_TEMP',
        title: 'T-CORE-01  CORE TEMPERATURE',
        minY: 580,
        maxY: 1280,
        warnHigh: SENSOR_CONFIGS.CORE_TEMP.nominalHigh,
        tripHigh: SENSOR_CONFIGS.CORE_TEMP.tripHigh,
        prediction: snapshot.predictions.CORE_TEMP,
      },
      {
        sensorId: 'PRIM_PRESS',
        title: 'P-PRI-01  PRIMARY PRESSURE',
        minY: 135,
        maxY: 270,
        warnHigh: SENSOR_CONFIGS.PRIM_PRESS.nominalHigh,
        tripHigh: SENSOR_CONFIGS.PRIM_PRESS.tripHigh,
        prediction: snapshot.predictions.PRIM_PRESS,
      },
    ];

    const panelGap = 12;
    const panelH = Math.floor((height - panelGap) / 2);

    specs.forEach((spec, index) => {
      const topY = index * (panelH + panelGap);
      this.drawSingleChart(ctx, 0, topY, width, panelH, spec, snapshot);
    });

    this.texture.needsUpdate = true;
  }

  private drawSingleChart(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    spec: ChartSpec,
    snapshot: ReactorSnapshot
  ): void {
    const padL = 58;
    const padR = 16;
    const padT = 30;
    const padB = 14;
    const plotX = x + padL;
    const plotY = y + padT;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    // Card frame
    ctx.fillStyle = '#0f1726';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);

    const reading = snapshot.readings[spec.sensorId];
    const display = formatSensorValue(
      spec.sensorId,
      reading.value,
      snapshot.unitSystem
    );

    // Header title
    ctx.font = '600 16px "Google Sans", Roboto, sans-serif';
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.title, x + 12, y + 16);

    // Predictive TTT badge
    const ttt = spec.prediction.statusLabel;
    const isDangerTtt =
      spec.prediction.timeToTripSec !== null &&
      spec.prediction.timeToTripSec < 180;
    ctx.font = '700 14px "Google Sans", Roboto, sans-serif';
    ctx.fillStyle = isDangerTtt
      ? '#f87171'
      : spec.prediction.ready
        ? '#4ade80'
        : '#94a3b8';
    ctx.textAlign = 'right';
    ctx.fillText(
      snapshot.predictionEnabled ? `PRED: ${ttt}` : 'PRED: OFF',
      x + w - 132,
      y + 16
    );

    // Live numeric readout
    ctx.font = '700 18px "Google Sans", Roboto, monospace';
    ctx.fillStyle =
      reading.health === 'alarm'
        ? '#f87171'
        : reading.health === 'warning'
          ? '#fbbf24'
          : reading.health === 'stale'
            ? '#9ca3af'
            : '#4ade80';
    ctx.fillText(`${display.formatted} ${display.unit}`, x + w - 12, y + 16);

    const yFor = (v: number): number => {
      const t = (v - spec.minY) / (spec.maxY - spec.minY);
      const clamped = Math.min(Math.max(t, 0), 1);
      return plotY + plotH - clamped * plotH;
    };

    // Subtle horizontal grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    ctx.font = '500 12px Roboto, monospace';
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'right';
    for (let g = 0; g <= 3; g++) {
      const val = spec.minY + ((spec.maxY - spec.minY) * g) / 3;
      const gy = yFor(val);
      ctx.beginPath();
      ctx.moveTo(plotX, gy);
      ctx.lineTo(plotX + plotW, gy);
      ctx.stroke();
      ctx.fillText(Math.round(val).toString(), plotX - 8, gy);
    }

    // Warn high line (amber dotted)
    const warnY = yFor(spec.warnHigh);
    ctx.save();
    ctx.strokeStyle = ISA_COLORS.p2Urgent;
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(plotX, warnY);
    ctx.lineTo(plotX + plotW, warnY);
    ctx.stroke();

    // Trip high line (red dashed)
    const tripY = yFor(spec.tripHigh);
    ctx.strokeStyle = ISA_COLORS.p1Critical;
    ctx.setLineDash([8, 4]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(plotX, tripY);
    ctx.lineTo(plotX + plotW, tripY);
    ctx.stroke();
    ctx.restore();

    // History trace (left 78% of plot) + predictive ghosting (right 22%)
    const samples = snapshot.history[spec.sensorId].slice(-50);
    const historySpanW = snapshot.predictionEnabled ? plotW * 0.76 : plotW;
    const n = samples.length;

    if (n >= 2) {
      const strokeColor =
        reading.health === 'alarm'
          ? '#f87171'
          : reading.health === 'warning'
            ? '#fbbf24'
            : reading.health === 'stale'
              ? '#9ca3af'
              : '#22c55e';

      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const px = plotX + (i / (n - 1)) * historySpanW;
        const py = yFor(samples[i]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Current value marker dot
      const lastX = plotX + historySpanW;
      const lastY = yFor(samples[n - 1]);
      ctx.fillStyle = strokeColor;
      ctx.beginPath();
      ctx.arc(lastX, lastY, 4.2, 0, Math.PI * 2);
      ctx.fill();

      // Predictive trend ghosting line (purple dotted per ISA-101 semantic coding)
      if (
        snapshot.predictionEnabled &&
        spec.prediction.ready &&
        spec.prediction.projectedValues.length > 0
      ) {
        const proj = spec.prediction.projectedValues;
        const projW = plotW - historySpanW;

        ctx.save();
        ctx.strokeStyle = ISA_COLORS.predictedPurple;
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(lastX, lastY);
        for (let i = 0; i < proj.length; i++) {
          const px = lastX + ((i + 1) / proj.length) * projW;
          const py = yFor(proj[i]);
          ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  dispose(): void {
    this.texture.dispose();
  }
}
