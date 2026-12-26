// Pure ES6 N-Body Gravitational Physics Engine (zero DOM / Three.js dependency).
// Integrator: 2nd-order Symplectic Velocity Verlet with optional 1PN Schwarzschild GR precession.
// Also computes Lorentz gamma, gravitational time dilation, proper time, collisions, and rewind snapshots.

import {
    CFG,
    clamp,
    computeBodyColor,
    computeSchwarzschildRadius,
    computeVisualRadius,
} from './config.js';

let _uidCounter = 1;

function nextId(prefix = 'body') {
    return `${prefix}_${_uidCounter++}`;
}

export class SimBody {
    constructor(opts = {}, physicsCfg = {}) {
        const G = physicsCfg.G ?? CFG.G;
        const c = physicsCfg.c ?? CFG.DEFAULT_C;
        this.id = opts.id || nextId(opts.isBH ? 'bh' : 'obj');
        this.name = opts.name || this.id;
        this.mass = Math.max(0.05, Number(opts.mass) || 10);
        this.density = Math.max(100, Number(opts.density) || 3000);
        this.isBH = !!opts.isBH;
        this.color = computeBodyColor(this.mass, this.isBH, opts.color || null);

        const p = opts.pos || [0, 0, 0];
        const v = opts.vel || [0, 0, 0];
        this.px = Number(p[0]) || 0;
        this.py = Number(p[1]) || 0;
        this.pz = Number(p[2]) || 0;
        this.vx = Number(v[0]) || 0;
        this.vy = Number(v[1]) || 0;
        this.vz = Number(v[2]) || 0;

        this.ax = 0;
        this.ay = 0;
        this.az = 0;

        this.properTime = Number(opts.properTime) || 0;
        this.gamma = 1.0;
        this.beta = 0.0;
        this.timeDilation = 1.0;
        this.rs = computeSchwarzschildRadius(this.mass, G, c);
        this.radius = computeVisualRadius(this.mass, this.density, this.isBH, G, c);

        // History ring buffer for 2D trails & Minkowski diagram: [{x, y, z, vx, vy, vz, t, tau}]
        this.history = [];
    }

    get pos() {
        return [this.px, this.py, this.pz];
    }

    get vel() {
        return [this.vx, this.vy, this.vz];
    }

    get speed() {
        return Math.hypot(this.vx, this.vy, this.vz);
    }

    refreshMetrics(G, c) {
        this.rs = computeSchwarzschildRadius(this.mass, G, c);
        this.radius = computeVisualRadius(this.mass, this.density, this.isBH, G, c);
        this.color = computeBodyColor(this.mass, this.isBH, this.isBH ? '#090b12' : this.color);
    }

    recordHistory(t, maxLen) {
        this.history.push({
            x: this.px,
            y: this.py,
            z: this.pz,
            vx: this.vx,
            vy: this.vy,
            vz: this.vz,
            t,
            tau: this.properTime,
        });
        while (this.history.length > maxLen) {
            this.history.shift();
        }
    }

    snapshot() {
        return {
            id: this.id,
            name: this.name,
            mass: this.mass,
            density: this.density,
            isBH: this.isBH,
            color: this.color,
            pos: [this.px, this.py, this.pz],
            vel: [this.vx, this.vy, this.vz],
            properTime: this.properTime,
        };
    }
}

export class PhysicsEngine {
    constructor(options = {}) {
        this.G = options.G ?? CFG.G;
        this.c = options.c ?? CFG.DEFAULT_C;
        this.softening = options.softening ?? CFG.DEFAULT_SOFTENING;
        this.relativity = options.relativity ?? false;
        this.collisionMode = options.collisionMode ?? 'merge';
        this.trailLen = options.trailLen ?? CFG.DEFAULT_TRAIL_LEN;
        this.historyBufLen = options.historyBufLen ?? CFG.HISTORY_BUF_LEN;
        this.telemetryBufLen = options.telemetryBufLen ?? CFG.TELEMETRY_BUF_LEN;

        this.bodies = [];
        this.time = 0;
        this.historyBuffer = [];
        this.telemetry = [];
        this.initialEnergy = null;

        this.onBodyAdded = null;
        this.onBodyRemoved = null;
        this.onLog = null;
        this.onRewindSync = null;

        this.lastStats = {
            kinetic: 0,
            potential: 0,
            total: 0,
            driftPct: 0,
            maxBeta: 0,
            maxGamma: 1,
            com: [0, 0, 0],
            momentum: [0, 0, 0],
        };
    }

    _log(msg) {
        if (this.onLog) this.onLog(msg);
    }

    clear(silent = false) {
        const old = this.bodies;
        this.bodies = [];
        for (const b of old) {
            if (this.onBodyRemoved) this.onBodyRemoved(b);
        }
        this.time = 0;
        this.historyBuffer = [];
        this.telemetry = [];
        this.initialEnergy = null;
        if (!silent) this._log('Сцена очищена');
    }

    addBody(opts, silent = false) {
        if (this.bodies.length >= CFG.MAX_BODIES) {
            if (!silent) this._log(`Достигнут лимит (${CFG.MAX_BODIES} тел)`);
            return null;
        }
        const b = new SimBody(opts, { G: this.G, c: this.c });
        b.recordHistory(this.time, this.trailLen);
        this.bodies.push(b);
        if (this.onBodyAdded) this.onBodyAdded(b);
        if (!silent) this._log(`Добавлен объект: ${b.name}`);
        return b;
    }

    removeBodyById(id, silent = false) {
        const idx = this.bodies.findIndex((b) => b.id === id);
        if (idx === -1) return null;
        const [removed] = this.bodies.splice(idx, 1);
        if (this.onBodyRemoved) this.onBodyRemoved(removed);
        if (!silent) this._log(`Удалён: ${removed.name}`);
        this.resetEnergyBaseline();
        return removed;
    }

    findBody(id) {
        return this.bodies.find((b) => b.id === id) || null;
    }

    loadBodies(defs, opts = {}) {
        this.clear(true);
        if (opts.c !== undefined) this.c = opts.c;
        if (opts.softening !== undefined) this.softening = opts.softening;
        if (opts.relativity !== undefined) this.relativity = opts.relativity;
        if (opts.collisionMode !== undefined) this.collisionMode = opts.collisionMode;
        if (opts.time !== undefined) this.time = opts.time;

        for (const d of defs) {
            this.addBody(d, true);
        }
        if (opts.zeroCOM !== false && this.bodies.length > 1) {
            this.zeroMomentum(true);
        }
        this.computeAccelerations();
        this.updateRelativisticState(0);
        this.recordTelemetry(true);
    }

    zeroMomentum(silent = false) {
        if (this.bodies.length === 0) return;
        let totalM = 0;
        let px = 0, py = 0, pz = 0;
        let cx = 0, cy = 0, cz = 0;
        for (const b of this.bodies) {
            totalM += b.mass;
            px += b.mass * b.vx;
            py += b.mass * b.vy;
            pz += b.mass * b.vz;
            cx += b.mass * b.px;
            cy += b.mass * b.py;
            cz += b.mass * b.pz;
        }
        if (totalM <= 0) return;
        const vcx = px / totalM, vcy = py / totalM, vcz = pz / totalM;
        const x0 = cx / totalM, y0 = cy / totalM, z0 = cz / totalM;
        for (const b of this.bodies) {
            b.vx -= vcx;
            b.vy -= vcy;
            b.vz -= vcz;
            // Re-center only if COM drifted significantly (> 1e-6)
            if (Math.hypot(x0, y0, z0) > 1e-6 && this.time === 0) {
                b.px -= x0;
                b.py -= y0;
                b.pz -= z0;
                if (b.history.length > 0) {
                    b.history[b.history.length - 1].x = b.px;
                    b.history[b.history.length - 1].y = b.py;
                    b.history[b.history.length - 1].z = b.pz;
                    b.history[b.history.length - 1].vx = b.vx;
                    b.history[b.history.length - 1].vy = b.vy;
                    b.history[b.history.length - 1].vz = b.vz;
                }
            }
        }
        this.resetEnergyBaseline();
        if (!silent) this._log('Импульс системы скомпенсирован (СО центра масс)');
    }

    resetEnergyBaseline() {
        const s = this.computeStats();
        this.initialEnergy = s.total;
        this.lastStats = s;
    }

    refreshAllRadii() {
        for (const b of this.bodies) {
            b.refreshMetrics(this.G, this.c);
        }
    }

    // Spawn a body on a stable tangential circular orbit around the dominant mass.
    computeOrbitalSpawn(desiredRadius = null, inclination = 0) {
        if (this.bodies.length === 0) {
            return { pos: [0, 0, 0], vel: [0, 0, 0] };
        }
        let dom = this.bodies[0];
        for (const b of this.bodies) {
            if (b.mass > dom.mass) dom = b;
        }
        const r = desiredRadius ?? (14 + Math.random() * 26);
        const angle = Math.random() * Math.PI * 2;
        const speed = Math.sqrt((this.G * dom.mass) / Math.max(2, r));
        const px = dom.px + Math.cos(angle) * r;
        const pz = dom.pz + Math.sin(angle) * r;
        const py = dom.py + (Math.random() - 0.5) * inclination * 2;
        const vx = dom.vx - Math.sin(angle) * speed;
        const vz = dom.vz + Math.cos(angle) * speed;
        const vy = dom.vy;
        return { pos: [px, py, pz], vel: [vx, vy, vz] };
    }

    computeAccelerations() {
        const n = this.bodies.length;
        const G = this.G;
        const eps2 = this.softening * this.softening;
        const c2 = Math.max(1e-6, this.c * this.c);
        const useGR = this.relativity;

        for (let i = 0; i < n; i++) {
            const b = this.bodies[i];
            b.ax = 0;
            b.ay = 0;
            b.az = 0;
        }

        for (let i = 0; i < n; i++) {
            const a = this.bodies[i];
            for (let j = i + 1; j < n; j++) {
                const b = this.bodies[j];
                const dx = b.px - a.px;
                const dy = b.py - a.py;
                const dz = b.pz - a.pz;
                const r2Raw = dx * dx + dy * dy + dz * dz;
                const r2 = r2Raw + eps2;
                const invR = 1.0 / Math.sqrt(r2);
                const invR3 = invR * invR * invR;

                // Newtonian gravity: G / (r^2 + eps^2)^(3/2) * r_vec
                let factor = G * invR3;

                // General Relativity 1PN Schwarzschild orbital precession correction:
                //   a_GR = + 3 * G * M * L^2 / (c^2 * r^5) * r_vec  (attractive, exact perihelion shift!)
                if (useGR) {
                    const dvx = b.vx - a.vx;
                    const dvy = b.vy - a.vy;
                    const dvz = b.vz - a.vz;
                    // Specific relative angular momentum r x v_rel
                    const lx = dy * dvz - dz * dvy;
                    const ly = dz * dvx - dx * dvz;
                    const lz = dx * dvy - dy * dvx;
                    const L2 = lx * lx + ly * ly + lz * lz;
                    // Guard against singular boost inside deep softening core
                    const rawRatio = (3.0 * L2) / (c2 * r2);
                    const grBoost = Math.min(rawRatio, 0.85);
                    factor *= 1.0 + grBoost;
                }

                const fx = factor * dx;
                const fy = factor * dy;
                const fz = factor * dz;

                a.ax += b.mass * fx;
                a.ay += b.mass * fy;
                a.az += b.mass * fz;

                b.ax -= a.mass * fx;
                b.ay -= a.mass * fy;
                b.az -= a.mass * fz;
            }
        }
    }

    updateRelativisticState(dt) {
        const n = this.bodies.length;
        const c2 = Math.max(1e-6, this.c * this.c);
        const G = this.G;
        const eps = this.softening;

        for (let i = 0; i < n; i++) {
            const a = this.bodies[i];
            const v2 = a.vx * a.vx + a.vy * a.vy + a.vz * a.vz;
            const beta2 = clamp(v2 / c2, 0, 0.99);
            a.beta = Math.sqrt(beta2);
            a.gamma = 1.0 / Math.sqrt(1.0 - beta2);
            a.rs = computeSchwarzschildRadius(a.mass, G, this.c);

            // Gravitational potential term sum_j (2GM_j / (c^2 * r_ij))
            let gravTerm = 0;
            if (this.relativity) {
                for (let j = 0; j < n; j++) {
                    if (i === j) continue;
                    const b = this.bodies[j];
                    const r = Math.hypot(b.px - a.px, b.py - a.py, b.pz - a.pz) + eps;
                    gravTerm += (2 * G * b.mass) / (c2 * r);
                }
            }
            const dilationSq = Math.max(0.01, 1.0 - beta2 - gravTerm);
            a.timeDilation = Math.sqrt(dilationSq);
            if (dt > 0) {
                a.properTime += dt * a.timeDilation;
            }
        }
    }

    pushRewindSnapshot() {
        this.historyBuffer.push({
            time: this.time,
            bodies: this.bodies.map((b) => b.snapshot()),
        });
        while (this.historyBuffer.length > this.historyBufLen) {
            this.historyBuffer.shift();
        }
    }

    rewindOneStep() {
        if (this.historyBuffer.length === 0) return false;
        const snap = this.historyBuffer.pop();
        this.time = snap.time;

        // Reconcile body set cleanly (even across mergers / collisions / deletions!)
        const currentById = new Map(this.bodies.map((b) => [b.id, b]));
        const snapIds = new Set(snap.bodies.map((s) => s.id));
        const nextBodies = [];

        // Remove bodies not present in snapshot
        for (const b of this.bodies) {
            if (!snapIds.has(b.id)) {
                if (this.onBodyRemoved) this.onBodyRemoved(b);
            }
        }

        for (const s of snap.bodies) {
            let b = currentById.get(s.id);
            if (!b) {
                b = new SimBody(s, { G: this.G, c: this.c });
                b.recordHistory(this.time, this.trailLen);
                if (this.onBodyAdded) this.onBodyAdded(b);
            } else {
                b.mass = s.mass;
                b.density = s.density;
                b.isBH = s.isBH;
                b.color = s.color;
                b.px = s.pos[0]; b.py = s.pos[1]; b.pz = s.pos[2];
                b.vx = s.vel[0]; b.vy = s.vel[1]; b.vz = s.vel[2];
                b.properTime = s.properTime;
                b.refreshMetrics(this.G, this.c);
                // Pop future history entries
                while (b.history.length > 0 && b.history[b.history.length - 1].t > this.time + 1e-6) {
                    b.history.pop();
                }
            }
            nextBodies.push(b);
        }

        this.bodies = nextBodies;
        this.computeAccelerations();
        this.updateRelativisticState(0);
        this.lastStats = this.computeStats();
        if (this.onRewindSync) this.onRewindSync();
        return true;
    }

    step(dtFrame, substeps = CFG.SUBSTEPS) {
        if (this.bodies.length === 0 || Math.abs(dtFrame) < 1e-7) return;

        // Rewind mode
        if (dtFrame < 0) {
            const steps = clamp(Math.round(Math.abs(dtFrame) / (CFG.DT_BASE * 0.8)), 1, 4);
            for (let k = 0; k < steps; k++) {
                if (!this.rewindOneStep()) break;
            }
            return;
        }

        // Clamp dt to remain stable across tab switches
        const clampedDt = Math.min(dtFrame, CFG.DT_BASE * 4.5);
        this.pushRewindSnapshot();

        const nSub = Math.max(1, substeps);
        const h = clampedDt / nSub;

        for (let s = 0; s < nSub; s++) {
            this.computeAccelerations();

            // Velocity Verlet half-kick + full drift
            for (let i = 0; i < this.bodies.length; i++) {
                const b = this.bodies[i];
                b.vx += 0.5 * b.ax * h;
                b.vy += 0.5 * b.ay * h;
                b.vz += 0.5 * b.az * h;

                b.px += b.vx * h;
                b.py += b.vy * h;
                b.pz += b.vz * h;
            }

            // Recompute accelerations at new positions (using half-kick velocities for 1PN term)
            this.computeAccelerations();

            // Second half-kick
            for (let i = 0; i < this.bodies.length; i++) {
                const b = this.bodies[i];
                b.vx += 0.5 * b.ax * h;
                b.vy += 0.5 * b.ay * h;
                b.vz += 0.5 * b.az * h;
            }

            this.resolveCollisions();
            this.time += h;
        }

        this.updateRelativisticState(clampedDt);
        for (let i = 0; i < this.bodies.length; i++) {
            this.bodies[i].recordHistory(this.time, this.trailLen);
        }
        this.recordTelemetry(false);
    }

    resolveCollisions() {
        const n = this.bodies.length;
        if (n < 2) return;

        const mode = this.collisionMode;
        const toRemove = new Set();
        const toAdd = [];

        for (let i = 0; i < this.bodies.length; i++) {
            const a = this.bodies[i];
            if (toRemove.has(a)) continue;
            for (let j = i + 1; j < this.bodies.length; j++) {
                const b = this.bodies[j];
                if (toRemove.has(b)) continue;

                const dx = b.px - a.px;
                const dy = b.py - a.py;
                const dz = b.pz - a.pz;
                const dist = Math.hypot(dx, dy, dz);
                const minD = (a.radius + b.radius) * 0.85;
                if (dist >= minD) continue;

                const totalM = a.mass + b.mass;
                const cx = (a.mass * a.px + b.mass * b.px) / totalM;
                const cy = (a.mass * a.py + b.mass * b.py) / totalM;
                const cz = (a.mass * a.pz + b.mass * b.pz) / totalM;
                const cvx = (a.mass * a.vx + b.mass * b.vx) / totalM;
                const cvy = (a.mass * a.vy + b.mass * b.vy) / totalM;
                const cvz = (a.mass * a.vz + b.mass * b.vz) / totalM;

                // Determine effective action (fixes original missing `bh` fallback!)
                let action = mode;
                if (mode === 'bh') {
                    const maxRs = Math.max(a.rs, b.rs);
                    const collapse = a.isBH || b.isBH || dist < maxRs * 2.2 || totalM >= 1300;
                    action = collapse ? 'bh_collapse' : 'merge';
                }

                if (action === 'bh_collapse') {
                    toRemove.add(a);
                    toRemove.add(b);
                    const dominant = a.mass >= b.mass ? a : b;
                    toAdd.push({
                        name: dominant.isBH ? dominant.name : `ЧД-${_uidCounter}`,
                        mass: totalM,
                        density: 1e18,
                        isBH: true,
                        color: '#090b12',
                        pos: [cx, cy, cz],
                        vel: [cvx, cvy, cvz],
                        properTime: Math.max(a.properTime, b.properTime),
                    });
                    this._log(`Коллапс / слияние ЧД: ${a.name} + ${b.name}`);
                } else if (action === 'merge') {
                    toRemove.add(a);
                    toRemove.add(b);
                    const dominant = a.mass >= b.mass ? a : b;
                    const newDensity = (a.mass * a.density + b.mass * b.density) / totalM;
                    toAdd.push({
                        name: dominant.name,
                        mass: totalM,
                        density: newDensity,
                        isBH: a.isBH || b.isBH,
                        color: dominant.color,
                        pos: [cx, cy, cz],
                        vel: [cvx, cvy, cvz],
                        properTime: dominant.properTime,
                    });
                    this._log(`Слияние: ${a.name} + ${b.name}`);
                } else if (action === 'elastic') {
                    const safeDist = dist > 1e-6 ? dist : 1e-6;
                    const nx = dx / safeDist;
                    const ny = dy / safeDist;
                    const nz = dz / safeDist;
                    const rvx = b.vx - a.vx;
                    const rvy = b.vy - a.vy;
                    const rvz = b.vz - a.vz;
                    const vn = rvx * nx + rvy * ny + rvz * nz;
                    if (vn < 0) {
                        const e = 0.98;
                        const jImp = (-(1 + e) * vn) / (1 / a.mass + 1 / b.mass);
                        a.vx -= (jImp / a.mass) * nx;
                        a.vy -= (jImp / a.mass) * ny;
                        a.vz -= (jImp / a.mass) * nz;
                        b.vx += (jImp / b.mass) * nx;
                        b.vy += (jImp / b.mass) * ny;
                        b.vz += (jImp / b.mass) * nz;
                    }
                    // Mass-weighted separation to prevent overlap/sticking
                    const overlap = minD - dist + 0.02;
                    a.px -= nx * overlap * (b.mass / totalM);
                    a.py -= ny * overlap * (b.mass / totalM);
                    a.pz -= nz * overlap * (b.mass / totalM);
                    b.px += nx * overlap * (a.mass / totalM);
                    b.py += ny * overlap * (a.mass / totalM);
                    b.pz += nz * overlap * (a.mass / totalM);
                } else if (action === 'fragment') {
                    // Conserve momentum strictly & respect MAX_BODIES
                    if (a.isBH || b.isBH || this.bodies.length + 1 >= CFG.MAX_BODIES) {
                        toRemove.add(a);
                        toRemove.add(b);
                        toAdd.push({
                            name: a.mass >= b.mass ? a.name : b.name,
                            mass: totalM,
                            density: Math.max(a.density, b.density),
                            isBH: a.isBH || b.isBH,
                            pos: [cx, cy, cz],
                            vel: [cvx, cvy, cvz],
                        });
                    } else {
                        toRemove.add(a);
                        toRemove.add(b);
                        const cnt = 3;
                        const mPer = totalM / cnt;
                        const ejectSpeed = Math.min(3.5, 0.45 * Math.hypot(a.vx - b.vx, a.vy - b.vy, a.vz - b.vz) + 0.8);
                        const baseAng = Math.atan2(dz, dx) + 0.5;
                        for (let k = 0; k < cnt; k++) {
                            const ang = baseAng + (k / cnt) * Math.PI * 2;
                            const offset = Math.max(1.1, minD * 0.9);
                            toAdd.push({
                                name: `Фраг-${_uidCounter}`,
                                mass: mPer,
                                density: Math.min(a.density, b.density),
                                isBH: false,
                                pos: [cx + Math.cos(ang) * offset, cy + (k - 1) * 0.15, cz + Math.sin(ang) * offset],
                                vel: [cvx + Math.cos(ang) * ejectSpeed, cvy, cvz + Math.sin(ang) * ejectSpeed],
                            });
                        }
                        this._log(`Фрагментация: ${a.name} + ${b.name} → ${cnt} фрагм.`);
                    }
                }
            }
        }

        if (toRemove.size > 0) {
            this.bodies = this.bodies.filter((b) => {
                if (toRemove.has(b)) {
                    if (this.onBodyRemoved) this.onBodyRemoved(b);
                    return false;
                }
                return true;
            });
            for (const nb of toAdd) {
                this.addBody(nb, true);
            }
            if (mode === 'fragment' || mode === 'merge' || mode === 'bh') {
                this.resetEnergyBaseline();
            }
        }
    }

    computeStats() {
        const n = this.bodies.length;
        const G = this.G;
        const eps2 = this.softening * this.softening;
        let ke = 0, pe = 0;
        let totalM = 0, px = 0, py = 0, pz = 0, cx = 0, cy = 0, cz = 0;
        let maxBeta = 0, maxGamma = 1;

        for (let i = 0; i < n; i++) {
            const a = this.bodies[i];
            const v2 = a.vx * a.vx + a.vy * a.vy + a.vz * a.vz;
            ke += 0.5 * a.mass * v2;
            totalM += a.mass;
            px += a.mass * a.vx; py += a.mass * a.vy; pz += a.mass * a.vz;
            cx += a.mass * a.px; cy += a.mass * a.py; cz += a.mass * a.pz;
            if (a.beta > maxBeta) maxBeta = a.beta;
            if (a.gamma > maxGamma) maxGamma = a.gamma;

            for (let j = i + 1; j < n; j++) {
                const b = this.bodies[j];
                const dx = b.px - a.px;
                const dy = b.py - a.py;
                const dz = b.pz - a.pz;
                const r = Math.sqrt(dx * dx + dy * dy + dz * dz + eps2);
                pe -= (G * a.mass * b.mass) / r;
                if (this.relativity) {
                    const dvx = b.vx - a.vx;
                    const dvy = b.vy - a.vy;
                    const dvz = b.vz - a.vz;
                    const lx = dy * dvz - dz * dvy;
                    const ly = dz * dvx - dx * dvz;
                    const lz = dx * dvy - dy * dvx;
                    const L2 = lx * lx + ly * ly + lz * lz;
                    const c2 = Math.max(1e-6, this.c * this.c);
                    const r2 = dx * dx + dy * dy + dz * dz + eps2;
                    // Exact 1PN Schwarzschild effective potential (matches 3*G*M*L^2/(c^2*r^5)*r)
                    pe -= (G * a.mass * b.mass * Math.min(L2 / (c2 * r2), 0.85 / 3.0)) / r;
                }
            }
        }

        const total = ke + pe;
        const e0 = this.initialEnergy ?? total;
        const denom = Math.max(1e-6, Math.abs(e0));
        const driftPct = ((total - e0) / denom) * 100;

        return {
            kinetic: ke,
            potential: pe,
            total,
            driftPct,
            maxBeta,
            maxGamma,
            com: totalM > 0 ? [cx / totalM, cy / totalM, cz / totalM] : [0, 0, 0],
            momentum: [px, py, pz],
        };
    }

    recordTelemetry(resetBaseline = false) {
        const s = this.computeStats();
        if (resetBaseline || this.initialEnergy === null) {
            this.initialEnergy = s.total;
            s.driftPct = 0;
        }
        this.lastStats = s;
        this.telemetry.push({
            t: this.time,
            ke: s.kinetic,
            pe: s.potential,
            te: s.total,
            driftPct: s.driftPct,
            maxBeta: s.maxBeta,
        });
        while (this.telemetry.length > this.telemetryBufLen) {
            this.telemetry.shift();
        }
    }
}
