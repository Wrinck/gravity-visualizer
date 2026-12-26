// HiDPI 2D Viewports Renderer:
//   - vp-2d-top:       X–Z orbital plane with spacetime curvature wells, pan/zoom & slingshot spawn
//   - vp-2d-side:      X–Y side view with velocity & gravity acceleration vectors, pan/zoom & spawn
//   - vp-minkowski:    Relativistic Lorentz-boosted Minkowski spacetime diagram (ct' vs x')
//   - vp-telemetry:    Live Symplectic Energy & Relativistic KPI dashboard

import { clamp, formatTime } from './config.js';

function parseCssColorToRgb(col) {
    if (!col) return [255, 255, 255];
    col = col.trim();
    if (col.startsWith('#')) {
        const h = col.slice(1);
        if (h.length === 3) {
            return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
        }
        return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }
    const mHsl = col.match(/hsl\(\s*([\d.]+)[,\s]+([\d.]+)%[,\s]+([\d.]+)%/i);
    if (mHsl) {
        const h = parseFloat(mHsl[1]) / 360;
        const s = parseFloat(mHsl[2]) / 100;
        const l = parseFloat(mHsl[3]) / 100;
        if (s === 0) return [l * 255, l * 255, l * 255];
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;
        const hue = (t) => {
            if (t < 0) t += 1;
            if (t > 1) t -= 1;
            if (t < 1 / 6) return p + (q - p) * 6 * t;
            if (t < 1 / 2) return q;
            if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
            return p;
        };
        return [Math.round(hue(h + 1 / 3) * 255), Math.round(hue(h) * 255), Math.round(hue(h - 1 / 3) * 255)];
    }
    return [200, 220, 255];
}

function rgba(col, alpha) {
    const [r, g, b] = parseCssColorToRgb(col);
    return `rgba(${r},${g},${b},${alpha})`;
}

export class Renderer2D {
    constructor(opts) {
        this.physics = opts.physics;
        this.onSelectBody = opts.onSelectBody;
        this.onDeselect = opts.onDeselect;
        this.onSpawnBody = opts.onSpawnBody;
        this.getSelectedId = opts.getSelectedId;
        this.getRefId = opts.getRefId;
        this.getShowGrid = opts.getShowGrid;
        this.getShowVectors = opts.getShowVectors;
        this.getShowTrails = opts.getShowTrails;
        this.getShowCurvature = opts.getShowCurvature;
        this.getSpawnMode = opts.getSpawnMode;
        this.getUnits = opts.getUnits;
        this.getFps = opts.getFps;

        this.top = this._initCanvas(opts.topEl);
        this.side = this._initCanvas(opts.sideEl);
        this.mink = this._initCanvas(opts.minkEl);
        this.tele = this._initCanvas(opts.teleEl);

        this.zoom2D = 2.6;
        this.zoomMink = 4.2;
        this.panTop = { x: 0, z: 0 };
        this.panSide = { x: 0, y: 0 };
        this.panMink = { x: 0 };
        this.spawnDrag = null; // { viewKey, startScreen, curScreen, worldPos, worldVel }

        this.palette = {};
        this.applyTheme('dark');

        this._bind2DInteractions(this.top, 'top');
        this._bind2DInteractions(this.side, 'side');
        this._bindMinkowskiInteractions(this.mink);
    }

    _initCanvas(container) {
        const cvs = document.createElement('canvas');
        container.appendChild(cvs);
        const ctx = cvs.getContext('2d');
        const entry = { container, cvs, ctx, w: 300, h: 200, dpr: 1 };

        const resize = () => {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const w = Math.max(10, container.clientWidth);
            const h = Math.max(10, container.clientHeight);
            entry.w = w;
            entry.h = h;
            entry.dpr = dpr;
            cvs.width = Math.round(w * dpr);
            cvs.height = Math.round(h * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        };
        resize();
        new ResizeObserver(resize).observe(container);
        return entry;
    }

    applyTheme(theme) {
        const isLight = theme === 'light';
        this.palette = {
            isLight,
            bg: isLight ? '#f6f6f3' : '#09090b',
            gridMajor: isLight ? 'rgba(9,9,11,0.10)' : 'rgba(255,255,255,0.085)',
            gridMinor: isLight ? 'rgba(9,9,11,0.055)' : 'rgba(255,255,255,0.045)',
            axis: isLight ? 'rgba(9,9,11,0.28)' : 'rgba(255,255,255,0.24)',
            text: isLight ? '#111113' : '#fafafa',
            textMuted: isLight ? '#71717a' : '#71717a',
            vel: isLight ? '#18181b' : '#e4e4e7',
            acc: isLight ? '#b45309' : '#f59e0b',
            cone: isLight ? 'rgba(180,83,9,0.55)' : 'rgba(245,158,11,0.52)',
            coneFill: isLight ? 'rgba(180,83,9,0.045)' : 'rgba(245,158,11,0.045)',
            ke: isLight ? '#0369a1' : '#93c5fd',
            pe: isLight ? '#52525b' : '#a1a1aa',
            te: isLight ? '#047857' : '#34d399',
            teFill: isLight ? 'rgba(4,120,87,0.08)' : 'rgba(52,211,153,0.09)',
            border: isLight ? 'rgba(9,9,11,0.09)' : 'rgba(255,255,255,0.085)',
        };
    }

    resetViews() {
        this.zoom2D = 2.6;
        this.zoomMink = 4.2;
        this.panTop = { x: 0, z: 0 };
        this.panSide = { x: 0, y: 0 };
        this.panMink = { x: 0 };
    }

    _screenToWorld(entry, sx, sy, viewKey) {
        const sc = this.zoom2D;
        const cx = entry.w / 2;
        const cy = entry.h / 2;
        if (viewKey === 'top') {
            return { x: (sx - cx) / sc + this.panTop.x, y: 0, z: -(sy - cy) / sc + this.panTop.z };
        }
        return { x: (sx - cx) / sc + this.panSide.x, y: -(sy - cy) / sc + this.panSide.y, z: 0 };
    }

    _worldToScreen(entry, wx, wy, wz, viewKey) {
        const sc = this.zoom2D;
        const cx = entry.w / 2;
        const cy = entry.h / 2;
        if (viewKey === 'top') {
            return { sx: cx + (wx - this.panTop.x) * sc, sy: cy - (wz - this.panTop.z) * sc };
        }
        return { sx: cx + (wx - this.panSide.x) * sc, sy: cy - (wy - this.panSide.y) * sc };
    }

    _bind2DInteractions(entry, viewKey) {
        const cvs = entry.cvs;
        let mode = null; // 'pan' | 'spawn' | 'click'
        let startX = 0, startY = 0;
        let startPan = { a: 0, b: 0 };

        cvs.addEventListener('wheel', (e) => {
            e.preventDefault();
            const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
            this.zoom2D = clamp(this.zoom2D * factor, 0.8, 32);
        }, { passive: false });

        cvs.addEventListener('pointerdown', (e) => {
            if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
            const rect = cvs.getBoundingClientRect();
            const lx = e.clientX - rect.left;
            const ly = e.clientY - rect.top;
            startX = lx;
            startY = ly;
            const wantSpawn = e.shiftKey || (this.getSpawnMode && this.getSpawnMode() && e.button === 0);
            if (wantSpawn) {
                mode = 'spawn';
                cvs.setPointerCapture(e.pointerId);
                const wp = this._screenToWorld(entry, lx, ly, viewKey);
                this.spawnDrag = {
                    viewKey,
                    start: { x: lx, y: ly },
                    cur: { x: lx, y: ly },
                    worldPos: [wp.x, wp.y, wp.z],
                    worldVel: [0, 0, 0],
                };
            } else {
                mode = 'pending_pan';
                startPan = viewKey === 'top'
                    ? { a: this.panTop.x, b: this.panTop.z }
                    : { a: this.panSide.x, b: this.panSide.y };
            }
        });

        cvs.addEventListener('pointermove', (e) => {
            if (!mode) return;
            const rect = cvs.getBoundingClientRect();
            const lx = e.clientX - rect.left;
            const ly = e.clientY - rect.top;
            const dx = lx - startX;
            const dy = ly - startY;

            if (mode === 'spawn' && this.spawnDrag) {
                this.spawnDrag.cur = { x: lx, y: ly };
                const velScale = 0.16 * (2.6 / this.zoom2D);
                if (viewKey === 'top') {
                    this.spawnDrag.worldVel = [dx * velScale, 0, -dy * velScale];
                } else {
                    this.spawnDrag.worldVel = [dx * velScale, -dy * velScale, 0];
                }
            } else if (mode === 'pending_pan' && Math.hypot(dx, dy) > 5) {
                mode = 'pan';
                cvs.setPointerCapture(e.pointerId);
            }
            if (mode === 'pan') {
                if (viewKey === 'top') {
                    this.panTop.x = startPan.a - dx / this.zoom2D;
                    this.panTop.z = startPan.b + dy / this.zoom2D;
                } else {
                    this.panSide.x = startPan.a - dx / this.zoom2D;
                    this.panSide.y = startPan.b + dy / this.zoom2D;
                }
            }
        });

        cvs.addEventListener('pointerup', (e) => {
            const rect = cvs.getBoundingClientRect();
            const lx = e.clientX - rect.left;
            const ly = e.clientY - rect.top;

            if (mode === 'spawn' && this.spawnDrag) {
                if (this.onSpawnBody) {
                    this.onSpawnBody(this.spawnDrag.worldPos, this.spawnDrag.worldVel);
                }
                this.spawnDrag = null;
            } else if (mode === 'pending_pan' && e.button === 0) {
                let closest = null;
                let minD = 18;
                for (const b of this.physics.bodies) {
                    const { sx, sy } = this._worldToScreen(entry, b.px, b.py, b.pz, viewKey);
                    const hitR = Math.max(minD, b.radius * this.zoom2D * 0.7);
                    const d = Math.hypot(lx - sx, ly - sy);
                    if (d < hitR && d < minD + b.radius * this.zoom2D) {
                        minD = d;
                        closest = b;
                    }
                }
                if (closest) this.onSelectBody?.(closest.id);
                else this.onDeselect?.();
            }
            mode = null;
        });

        cvs.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    _bindMinkowskiInteractions(entry) {
        const cvs = entry.cvs;
        let dragging = false;
        let startX = 0, startPan = 0;

        cvs.addEventListener('wheel', (e) => {
            e.preventDefault();
            const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
            this.zoomMink = clamp(this.zoomMink * factor, 1.2, 24);
        }, { passive: false });

        cvs.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            dragging = true;
            startX = e.clientX;
            startPan = this.panMink.x;
        });
        cvs.addEventListener('pointermove', (e) => {
            if (!dragging) return;
            this.panMink.x = startPan - (e.clientX - startX) / this.zoomMink;
        });
        window.addEventListener('pointerup', () => { dragging = false; });
    }

    _drawArrow(ctx, x1, y1, x2, y2, color, width = 1.6, dashed = false) {
        const len = Math.hypot(x2 - x1, y2 - y1);
        if (len < 2) return;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = width;
        if (dashed) ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.setLineDash([]);
        const ang = Math.atan2(y2 - y1, x2 - x1);
        const hs = Math.min(7, 3 + width * 1.4);
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - hs * Math.cos(ang - 0.45), y2 - hs * Math.sin(ang - 0.45));
        ctx.lineTo(x2 - hs * Math.cos(ang + 0.45), y2 - hs * Math.sin(ang + 0.45));
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    }

    _draw2DView(entry, viewKey) {
        const { ctx, w, h } = entry;
        const pal = this.palette;
        const isTop = viewKey === 'top';
        const showGrid = this.getShowGrid ? this.getShowGrid() : true;
        const showVectors = this.getShowVectors ? this.getShowVectors() : true;
        const showTrails = this.getShowTrails ? this.getShowTrails() : true;
        const showCurvature = this.getShowCurvature ? this.getShowCurvature() : true;
        const selectedId = this.getSelectedId ? this.getSelectedId() : null;
        const refId = this.getRefId ? this.getRefId() : null;
        const sc = this.zoom2D;

        ctx.fillStyle = pal.bg;
        ctx.fillRect(0, 0, w, h);

        // Potential-well radial shading (restrained monochrome / amber for BH)
        if (isTop && showCurvature) {
            for (const b of this.physics.bodies) {
                if (b.mass < 25) continue;
                const { sx, sy } = this._worldToScreen(entry, b.px, b.py, b.pz, viewKey);
                const wellR = clamp(Math.sqrt(b.mass) * sc * 0.42, 20, 170);
                const grad = ctx.createRadialGradient(sx, sy, 1, sx, sy, wellR);
                const glowCol = b.isBH ? '#f59e0b' : (pal.isLight ? '#18181b' : '#ffffff');
                grad.addColorStop(0, rgba(glowCol, b.isBH ? 0.22 : (pal.isLight ? 0.08 : 0.09)));
                grad.addColorStop(0.5, rgba(glowCol, b.isLight ? 0.03 : 0.03));
                grad.addColorStop(1, rgba(glowCol, 0));
                ctx.fillStyle = grad;
                ctx.beginPath();
                ctx.arc(sx, sy, wellR, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        // Warped spacetime grid (Top) or crisp reference grid (Side)
        if (showGrid) {
            const worldStep = sc < 2.2 ? 20 : sc < 4.5 ? 10 : sc < 12 ? 5 : 2;
            const halfW = w / (2 * sc) + worldStep * 2;
            const halfH = h / (2 * sc) + worldStep * 2;
            const panX = isTop ? this.panTop.x : this.panSide.x;
            const panY = isTop ? this.panTop.z : this.panSide.y;
            const minX = Math.floor((panX - halfW) / worldStep) * worldStep;
            const maxX = Math.ceil((panX + halfW) / worldStep) * worldStep;
            const minY = Math.floor((panY - halfH) / worldStep) * worldStep;
            const maxY = Math.ceil((panY + halfH) / worldStep) * worldStep;

            const doWarp = isTop && showCurvature;
            const warpPoint = (wx, wz) => {
                if (!doWarp) return this._worldToScreen(entry, wx, wz, wz, viewKey);
                let ox = 0, oz = 0;
                for (const b of this.physics.bodies) {
                    if (b.mass < 8) continue;
                    const dx = wx - b.px;
                    const dz = wz - b.pz;
                    const d2 = dx * dx + dz * dz + 16;
                    const pull = clamp((b.mass * 0.048) / d2, 0, 0.36);
                    ox -= dx * pull;
                    oz -= dz * pull;
                }
                return this._worldToScreen(entry, wx + ox, 0, wz + oz, 'top');
            };

            ctx.lineWidth = 1;
            const segStep = doWarp ? Math.max(1.2, worldStep / 5) : worldStep;

            for (let gx = minX; gx <= maxX; gx += worldStep) {
                ctx.strokeStyle = Math.abs(gx) < 1e-4 ? pal.axis : pal.gridMajor;
                ctx.beginPath();
                let first = true;
                for (let gy = minY; gy <= maxY; gy += segStep) {
                    const pt = warpPoint(gx, gy);
                    if (first) { ctx.moveTo(pt.sx, pt.sy); first = false; }
                    else ctx.lineTo(pt.sx, pt.sy);
                }
                ctx.stroke();
            }
            for (let gy = minY; gy <= maxY; gy += worldStep) {
                ctx.strokeStyle = Math.abs(gy) < 1e-4 ? pal.axis : pal.gridMajor;
                ctx.beginPath();
                let first = true;
                for (let gx = minX; gx <= maxX; gx += segStep) {
                    const pt = warpPoint(gx, gy);
                    if (first) { ctx.moveTo(pt.sx, pt.sy); first = false; }
                    else ctx.lineTo(pt.sx, pt.sy);
                }
                ctx.stroke();
            }
        }

        // Trails
        if (showTrails) {
            for (const b of this.physics.bodies) {
                const hist = b.history;
                if (hist.length < 2) continue;
                const trailCol = b.isBH ? '#f97316' : b.color;
                ctx.lineWidth = b.id === selectedId ? 2.2 : 1.35;
                // Segmented alpha fade in 4 buckets (fast!)
                const buckets = 4;
                for (let k = 0; k < buckets; k++) {
                    const i0 = Math.floor((k / buckets) * (hist.length - 1));
                    const i1 = Math.floor(((k + 1) / buckets) * (hist.length - 1));
                    if (i1 <= i0) continue;
                    ctx.strokeStyle = rgba(trailCol, 0.14 + (k / buckets) * 0.68);
                    ctx.beginPath();
                    for (let i = i0; i <= i1; i++) {
                        const pt = hist[i];
                        const { sx, sy } = this._worldToScreen(entry, pt.x, pt.y, pt.z, viewKey);
                        if (i === i0) ctx.moveTo(sx, sy);
                        else ctx.lineTo(sx, sy);
                    }
                    ctx.stroke();
                }
            }
        }

        // Bodies + vectors + collision-free labels
        const placedLabels = [];
        for (const b of this.physics.bodies) {
            const { sx, sy } = this._worldToScreen(entry, b.px, b.py, b.pz, viewKey);
            const rPx = clamp(b.radius * sc * 0.42, b.isBH ? 5.5 : 3.2, 22);

            // Vectors
            if (showVectors) {
                const vx = b.vx;
                const vy = isTop ? -b.vz : -b.vy;
                const vLen = Math.hypot(vx, vy);
                if (vLen > 0.2) {
                    const vScale = clamp(sc * 0.55, 1.5, 3.6);
                    this._drawArrow(ctx, sx, sy, sx + vx * vScale, sy + vy * vScale, pal.vel, 1.5);
                }
                if (!isTop) {
                    const ax = b.ax;
                    const ay = -b.ay;
                    const aLen = Math.hypot(ax, ay);
                    if (aLen > 0.15) {
                        const aDraw = clamp(aLen * 1.4, 8, 34);
                        this._drawArrow(ctx, sx, sy, sx + (ax / aLen) * aDraw, sy + (ay / aLen) * aDraw, pal.acc, 1.25);
                    }
                }
            }

            // Black hole glowing horizon ring
            if (b.isBH) {
                const hGrad = ctx.createRadialGradient(sx, sy, rPx * 0.6, sx, sy, rPx * 2.1);
                hGrad.addColorStop(0, '#000000');
                hGrad.addColorStop(0.55, 'rgba(249,115,22,0.85)');
                hGrad.addColorStop(1, 'rgba(249,115,22,0)');
                ctx.fillStyle = hGrad;
                ctx.beginPath();
                ctx.arc(sx, sy, rPx * 2.1, 0, Math.PI * 2);
                ctx.fill();
            }

            ctx.fillStyle = b.isBH ? '#05060a' : b.color;
            ctx.beginPath();
            ctx.arc(sx, sy, rPx, 0, Math.PI * 2);
            ctx.fill();

            if (b.isBH) {
                ctx.strokeStyle = '#fb923c';
                ctx.lineWidth = 1.6;
                ctx.stroke();
            } else if (pal.isLight) {
                ctx.strokeStyle = 'rgba(15,23,42,0.25)';
                ctx.lineWidth = 1;
                ctx.stroke();
            }

            // Selection & reference rings
            if (b.id === refId) {
                ctx.strokeStyle = '#f59e0b';
                ctx.lineWidth = 1.8;
                ctx.setLineDash([4, 3]);
                ctx.beginPath();
                ctx.arc(sx, sy, rPx + 6, 0, Math.PI * 2);
                ctx.stroke();
                ctx.setLineDash([]);
            }
            if (b.id === selectedId) {
                ctx.strokeStyle = pal.isLight ? '#0284c7' : '#ffffff';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(sx, sy, rPx + 3.5, 0, Math.PI * 2);
                ctx.stroke();
            }

            // Clean micro-label: show all on Top orbital plane; on Side view show selected only to avoid baseline crowding
            const showLabel = isTop
                ? (this.physics.bodies.length <= 10 || b.id === selectedId || b.mass >= 200)
                : (b.id === selectedId);
            if (showLabel) {
                ctx.font = '600 10px Inter, sans-serif';
                const tw = ctx.measureText(b.name).width;
                let lx = sx + rPx + 6;
                let ly = isTop ? sy + 3 : sy - rPx - 8;
                if (lx + tw > w - 8) lx = Math.max(8, sx - rPx - tw - 6);
                for (let attempt = 0; attempt < 6; attempt++) {
                    const hit = placedLabels.some(
                        (p) => Math.abs(p.y - ly) < 12 && lx < p.x + p.w + 4 && lx + tw > p.x - 4
                    );
                    if (!hit) break;
                    ly = (isTop ? sy + 3 : sy - rPx - 8) + (attempt % 2 === 0 ? -13 : 13) * (Math.floor(attempt / 2) + 1);
                }
                ly = clamp(ly, 38, h - 26);
                placedLabels.push({ x: lx, y: ly, w: tw });
                ctx.fillStyle = b.id === selectedId ? pal.text : pal.textMuted;
                ctx.fillText(b.name, lx, ly);
            }
        }

        // Slingshot Spawn live preview
        if (this.spawnDrag && this.spawnDrag.viewKey === viewKey) {
            const { start, cur, worldVel } = this.spawnDrag;
            ctx.strokeStyle = '#38bdf8';
            ctx.fillStyle = 'rgba(56,189,248,0.35)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(start.x, start.y, 7, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            this._drawArrow(ctx, start.x, start.y, cur.x, cur.y, '#38bdf8', 2, true);
            const spd = Math.hypot(worldVel[0], worldVel[1], worldVel[2]);
            ctx.font = '600 11px JetBrains Mono, monospace';
            ctx.fillStyle = pal.text;
            ctx.fillText(`v = ${spd.toFixed(1)}`, cur.x + 8, cur.y - 6);
        }

        // Subtle axis badge & scale bar
        ctx.font = '600 10px JetBrains Mono, monospace';
        ctx.fillStyle = pal.textMuted;
        const axisLabel = isTop ? 'X →  Z ↑' : 'X →  Y ↑';
        ctx.fillText(axisLabel, w - 62, h - 10);

        const barUnits = sc < 2.5 ? 20 : sc < 6 ? 10 : 5;
        const barPx = barUnits * sc;
        ctx.strokeStyle = pal.textMuted;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(w - barPx - 76, h - 12);
        ctx.lineTo(w - 76, h - 12);
        ctx.stroke();
        ctx.fillText(`${barUnits}`, w - barPx / 2 - 84, h - 16);
    }

    _drawMinkowski() {
        const entry = this.mink;
        const { ctx, w, h } = entry;
        const pal = this.palette;
        const selectedId = this.getSelectedId ? this.getSelectedId() : null;
        const refId = this.getRefId ? this.getRefId() : null;
        const refBody = refId ? this.physics.findBody(refId) : null;
        const c = Math.max(1.0, this.physics.c);
        const tNow = this.physics.time;

        ctx.fillStyle = pal.bg;
        ctx.fillRect(0, 0, w, h);

        const cx = w / 2;
        const cy = h * 0.62; // Present event near lower-middle so future light cone is roomy
        const xScale = this.zoomMink;
        const ctScale = xScale; // True 45° light cones: 1 unit x == 1 unit ct!

        // Compute instantaneous Lorentz boost into reference body's rest frame
        let refX0 = 0;
        let beta = 0;
        let gamma = 1;
        if (refBody) {
            refX0 = refBody.px;
            beta = clamp(refBody.vx / c, -0.92, 0.92);
            gamma = 1.0 / Math.sqrt(1.0 - beta * beta);
        }

        // Light cone shaded future & past triangles (45° exact!)
        const coneSpan = Math.max(w, h) * 1.1;
        ctx.fillStyle = pal.coneFill;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx - coneSpan, cy - coneSpan);
        ctx.lineTo(cx + coneSpan, cy - coneSpan);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx - coneSpan, cy + coneSpan);
        ctx.lineTo(cx + coneSpan, cy + coneSpan);
        ctx.closePath();
        ctx.fill();

        // Subtle grid
        const gridStep = Math.max(24, xScale * 8);
        ctx.strokeStyle = pal.gridMinor;
        ctx.lineWidth = 1;
        for (let gx = cx % gridStep; gx < w; gx += gridStep) {
            ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
        }
        for (let gy = cy % gridStep; gy < h; gy += gridStep) {
            ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
        }

        // Main ct' and x' axes
        ctx.strokeStyle = pal.axis;
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(w, cy); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, h); ctx.stroke();

        // 45° Light cone boundaries
        ctx.strokeStyle = pal.cone;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(cx - coneSpan, cy - coneSpan);
        ctx.lineTo(cx + coneSpan, cy + coneSpan);
        ctx.moveTo(cx + coneSpan, cy - coneSpan);
        ctx.lineTo(cx - coneSpan, cy + coneSpan);
        ctx.stroke();
        ctx.setLineDash([]);

        // Boosted worldlines — compress ct cleanly so orbital motion spans nicely vertically
        const tVisualGain = 0.22; // Scales c * dt so multiple orbits fit neatly inside the diagram
        const transformEvent = (x, t) => {
            const dx = x - refX0;
            const cdt = (t - tNow) * c * tVisualGain;
            // True Lorentz transformation (x', ct') with sign preserved
            const xPrime = gamma * (dx - beta * cdt) - this.panMink.x;
            const ctPrime = gamma * (cdt - beta * dx);
            return { sx: cx + xPrime * xScale, sy: cy - ctPrime * ctScale };
        };

        for (const b of this.physics.bodies) {
            const hist = b.history;
            if (hist.length < 2) continue;
            const isSel = b.id === selectedId;
            const isRef = b.id === refId;
            let col = b.isBH ? '#f59e0b' : (isSel ? (pal.isLight ? '#111113' : '#fafafa') : b.color);
            if (pal.isLight && !b.isBH && !isSel) {
                const [cr, cg, cb] = parseCssColorToRgb(col);
                if (0.299 * cr + 0.587 * cg + 0.114 * cb > 190) col = '#52525b';
            }

            ctx.strokeStyle = col;
            ctx.lineWidth = isSel || isRef ? 2.6 : 1.7;
            ctx.globalAlpha = isSel || isRef ? 1.0 : 0.78;
            ctx.beginPath();
            for (let i = 0; i < hist.length; i++) {
                const pt = transformEvent(hist[i].x, hist[i].t);
                if (i === 0) ctx.moveTo(pt.sx, pt.sy);
                else ctx.lineTo(pt.sx, pt.sy);
            }
            ctx.stroke();

            // Future worldline tangent ray
            const nowPt = transformEvent(b.px, tNow);
            const relVx = (b.vx - (refBody ? refBody.vx : 0)) / (1 - (beta * clamp(b.vx / c, -0.92, 0.92)) + 1e-6);
            const dtFut = 1.6;
            const futPt = transformEvent(b.px + relVx * dtFut, tNow + dtFut);
            ctx.globalAlpha = 0.45;
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.moveTo(nowPt.sx, nowPt.sy);
            ctx.lineTo(nowPt.sx + (futPt.sx - nowPt.sx) * 2.5, nowPt.sy + (futPt.sy - nowPt.sy) * 2.5);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.globalAlpha = 1.0;

            // Present event marker dot
            ctx.fillStyle = b.isBH ? '#f97316' : b.color;
            ctx.beginPath();
            ctx.arc(nowPt.sx, nowPt.sy, isSel || isRef ? 4.8 : 3.2, 0, Math.PI * 2);
            ctx.fill();
            if (isRef) {
                ctx.strokeStyle = '#f59e0b';
                ctx.lineWidth = 1.6;
                ctx.beginPath();
                ctx.arc(nowPt.sx, nowPt.sy, 7.5, 0, Math.PI * 2);
                ctx.stroke();
            }
        }

        // Clean borderless axis labels & Lorentz frame readout (zero collision with header!)
        ctx.font = '500 9.5px JetBrains Mono, monospace';
        ctx.fillStyle = refBody ? (pal.isLight ? '#b45309' : '#f59e0b') : pal.textMuted;
        const badgeText = refBody
            ? `REF ${refBody.name} · β ${beta.toFixed(3)} · γ ${gamma.toFixed(3)}`
            : `LAB · c=${c.toFixed(0)} · βmax ${this.physics.lastStats.maxBeta.toFixed(3)}`;
        const bw = ctx.measureText(badgeText).width;
        ctx.fillText(badgeText, w - bw - 10, 34);

        ctx.font = '500 10px JetBrains Mono, monospace';
        ctx.fillStyle = pal.textMuted;
        ctx.fillText(refBody ? "ct'" : 'ct', cx + 7, 50);
        ctx.fillText(refBody ? "x'" : 'x', w - 20, cy - 7);
        ctx.fillText('45° cone', cx + 8, h - 10);
    }

    _drawTelemetry() {
        const entry = this.tele;
        const { ctx, w, h } = entry;
        const pal = this.palette;
        const s = this.physics.lastStats;
        const units = this.getUnits ? this.getUnits() : 'si';
        const fps = this.getFps ? this.getFps() : 60;

        ctx.fillStyle = pal.bg;
        ctx.fillRect(0, 0, w, h);

        // Flush hairline instrument strip (zero nested rounded boxes!)
        const stripTop = 28;
        const stripH = 40;
        const stripBot = stripTop + stripH;

        ctx.strokeStyle = pal.border;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, stripTop); ctx.lineTo(w, stripTop);
        ctx.moveTo(0, stripBot); ctx.lineTo(w, stripBot);
        ctx.stroke();

        const tShort = units === 'astro'
            ? `${(this.physics.time * 0.01).toFixed(2)}y`
            : `${this.physics.time.toFixed(1)}s`;
        const cols = [
            { label: 'DRIFT ΔE/E₀', value: `${s.driftPct >= 0 ? '+' : ''}${s.driftPct.toFixed(4)}%`, color: Math.abs(s.driftPct) < 1.0 ? pal.te : pal.acc },
            { label: 'MAX β / γ', value: `${s.maxBeta.toFixed(3)} · ${s.maxGamma.toFixed(3)}`, color: pal.text },
            { label: 'T · FPS · N', value: `${tShort} · ${fps} · ${this.physics.bodies.length}`, color: pal.text },
        ];
        const colW = w / cols.length;
        const valSize = colW < 118 ? 9.5 : 11;
        cols.forEach((k, idx) => {
            const x = idx * colW;
            if (idx > 0) {
                ctx.beginPath();
                ctx.moveTo(x, stripTop);
                ctx.lineTo(x, stripBot);
                ctx.strokeStyle = pal.border;
                ctx.stroke();
            }
            ctx.font = '500 8px JetBrains Mono, monospace';
            ctx.fillStyle = pal.textMuted;
            ctx.fillText(k.label, x + 8, stripTop + 14);

            ctx.font = `600 ${valSize}px JetBrains Mono, monospace`;
            ctx.fillStyle = k.color;
            ctx.fillText(k.value, x + 8, stripTop + 31);
        });

        // Full-bleed edge-to-edge energy plot
        const px = 12;
        const py = stripBot + 12;
        const pw = w - 24;
        const ph = h - py - 24;
        if (ph < 28) return;

        // Subtle horizontal guide lines
        ctx.strokeStyle = pal.gridMinor;
        ctx.lineWidth = 1;
        for (let g = 0; g <= 3; g++) {
            const gy = py + (g / 3) * ph;
            ctx.beginPath();
            ctx.moveTo(px, gy);
            ctx.lineTo(px + pw, gy);
            ctx.stroke();
        }

        const data = this.physics.telemetry;
        if (data.length < 2) {
            ctx.font = '500 10.5px JetBrains Mono, monospace';
            ctx.fillStyle = pal.textMuted;
            ctx.fillText('sampling energy…', px, py + ph / 2);
            return;
        }

        let minV = Infinity, maxV = -Infinity;
        for (const d of data) {
            if (d.ke < minV) minV = d.ke;
            if (d.pe < minV) minV = d.pe;
            if (d.te < minV) minV = d.te;
            if (d.ke > maxV) maxV = d.ke;
            if (d.pe > maxV) maxV = d.pe;
            if (d.te > maxV) maxV = d.te;
        }
        const span = Math.max(1e-3, maxV - minV);
        minV -= span * 0.1;
        maxV += span * 0.1;

        const mapX = (i) => px + (i / (data.length - 1)) * pw;
        const mapY = (v) => py + ph - ((v - minV) / (maxV - minV)) * ph;

        if (minV < 0 && maxV > 0) {
            const zy = mapY(0);
            ctx.strokeStyle = pal.gridMajor;
            ctx.setLineDash([3, 3]);
            ctx.beginPath(); ctx.moveTo(px, zy); ctx.lineTo(px + pw, zy); ctx.stroke();
            ctx.setLineDash([]);
        }

        // Subtle fill under Total Energy E
        ctx.fillStyle = pal.teFill;
        ctx.beginPath();
        ctx.moveTo(mapX(0), py + ph);
        for (let i = 0; i < data.length; i++) ctx.lineTo(mapX(i), mapY(data[i].te));
        ctx.lineTo(mapX(data.length - 1), py + ph);
        ctx.closePath();
        ctx.fill();

        const plotSeries = (key, color, width) => {
            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            ctx.beginPath();
            for (let i = 0; i < data.length; i++) {
                const x = mapX(i);
                const y = mapY(data[i][key]);
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.stroke();
        };

        plotSeries('ke', pal.ke, 1.35);
        plotSeries('pe', pal.pe, 1.35);
        plotSeries('te', pal.te, 1.85);

        // Minimal bottom legend
        ctx.font = '500 9.5px JetBrains Mono, monospace';
        const ly = h - 8;
        const items = [
            { col: pal.ke, txt: `K ${s.kinetic.toFixed(0)}` },
            { col: pal.pe, txt: `U ${s.potential.toFixed(0)}` },
            { col: pal.te, txt: `E ${s.total.toFixed(0)}` },
        ];
        let lx = px;
        for (const it of items) {
            ctx.fillStyle = it.col;
            ctx.fillRect(lx, ly - 5, 8, 2);
            ctx.fillStyle = pal.textMuted;
            ctx.fillText(it.txt, lx + 12, ly);
            lx += ctx.measureText(it.txt).width + 28;
        }
    }

    render() {
        this._draw2DView(this.top, 'top');
        this._draw2DView(this.side, 'side');
        this._drawMinkowski();
        this._drawTelemetry();
    }

    getCanvases() {
        return {
            '2d_top': this.top.cvs,
            '2d_side': this.side.cvs,
            'minkowski': this.mink.cvs,
            'telemetry': this.tele.cvs,
        };
    }
}
