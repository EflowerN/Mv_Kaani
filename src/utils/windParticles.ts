import type * as maplibregl from 'maplibre-gl';
import { sampleWind, type WindGrid } from './windField';

// Screen pixels moved per frame for each km/h of wind (100 km/h ≈ 4 px/frame ≈ 240 px/s).
// Motion is in screen space like Windy, so it looks the same at every zoom level.
const PX_PER_FRAME_PER_KMH = 0.04;
// One particle per this many CSS pixels of map, capped for big screens
const AREA_PER_PARTICLE = 450;
const MAX_PARTICLES = 2000;
const MIN_AGE = 40;
const MAX_AGE = 110;
// Each frame keeps this much of the previous trails, which gives the fading streaks
const TRAIL_KEEP = 0.92;

/**
 * Animated wind particles on a 2D canvas laid over the map's WebGL canvas, below the HTML
 * markers. Particles live in screen coordinates and sample the wind grid wherever they are.
 */
export class WindParticles {
  private readonly map: maplibregl.Map;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private grid: WindGrid | null = null;
  private xs = new Float32Array(0);
  private ys = new Float32Array(0);
  private ages = new Uint16Array(0);
  private maxAges = new Uint16Array(0);
  private width = 0;
  private height = 0;
  private dpr = 1;
  private raf: number | null = null;
  private running = false;

  constructor(map: maplibregl.Map) {
    this.map = map;
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'position:absolute;inset:0;pointer-events:none;';
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
    // Right after the WebGL canvas, so markers (later siblings) stay on top
    const gl = map.getCanvas();
    gl.parentElement?.insertBefore(this.canvas, gl.nextSibling);
    this.resize();
    map.on('resize', this.resize);
    // Trails from before a pan/zoom no longer line up with the map
    map.on('move', this.clear);
  }

  setGrid(grid: WindGrid | null) {
    this.grid = grid;
    this.clear();
    // Fresh positions so the new field fills in evenly
    for (let k = 0; k < this.xs.length; k++) this.spawn(k);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.canvas.style.display = '';
    this.raf = requestAnimationFrame(this.frame);
  }

  stop() {
    this.running = false;
    if (this.raf !== null) cancelAnimationFrame(this.raf);
    this.raf = null;
    this.clear();
    this.canvas.style.display = 'none';
  }

  destroy() {
    this.stop();
    this.map.off('resize', this.resize);
    this.map.off('move', this.clear);
    this.canvas.remove();
  }

  private resize = () => {
    const el = this.map.getContainer();
    this.width = el.clientWidth;
    this.height = el.clientHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(this.width * this.dpr));
    this.canvas.height = Math.max(1, Math.round(this.height * this.dpr));
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;

    const count = Math.min(MAX_PARTICLES, Math.round((this.width * this.height) / AREA_PER_PARTICLE));
    this.xs = new Float32Array(count);
    this.ys = new Float32Array(count);
    this.ages = new Uint16Array(count);
    this.maxAges = new Uint16Array(count);
    for (let k = 0; k < count; k++) {
      this.spawn(k);
      // Stagger lifetimes so they don't all respawn on the same frame
      this.ages[k] = Math.floor(Math.random() * this.maxAges[k]);
    }
  };

  private clear = () => {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  };

  private spawn(k: number) {
    this.xs[k] = Math.random() * this.width;
    this.ys[k] = Math.random() * this.height;
    this.ages[k] = 0;
    this.maxAges[k] = MIN_AGE + Math.floor(Math.random() * (MAX_AGE - MIN_AGE));
  }

  private frame = () => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.frame);
    const grid = this.grid;
    const ctx = this.ctx;
    const dpr = this.dpr;

    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = `rgba(0,0,0,${TRAIL_KEEP})`;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.globalCompositeOperation = 'source-over';
    if (!grid) return;

    // Map rotation: screen directions of east and north
    const bearing = (this.map.getBearing() * Math.PI) / 180;
    const cosB = Math.cos(bearing);
    const sinB = Math.sin(bearing);

    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1.1 * dpr;
    ctx.beginPath();
    for (let k = 0; k < this.xs.length; k++) {
      const x = this.xs[k];
      const y = this.ys[k];
      const { lng, lat } = this.map.unproject([x, y]);
      const w = this.ages[k] >= this.maxAges[k] ? null : sampleWind(grid, lng, lat);
      if (!w) {
        this.spawn(k);
        continue;
      }
      const nx = x + (w[0] * cosB - w[1] * sinB) * PX_PER_FRAME_PER_KMH;
      const ny = y - (w[0] * sinB + w[1] * cosB) * PX_PER_FRAME_PER_KMH;
      if (nx < 0 || ny < 0 || nx > this.width || ny > this.height) {
        this.spawn(k);
        continue;
      }
      ctx.moveTo(x * dpr, y * dpr);
      ctx.lineTo(nx * dpr, ny * dpr);
      this.xs[k] = nx;
      this.ys[k] = ny;
      this.ages[k]++;
    }
    ctx.stroke();
  };
}
