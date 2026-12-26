// Physical configuration, unit display conversions, visual scaling, and curated presets.
// Coordinate convention (aligned across 3D GridHelper and all 2D views):
//   Horizontal orbital plane: X–Z   |   Vertical axis: Y (up)

export const CFG = {
    G: 1.0,                 // Dimensionless simulation gravitational constant
    DEFAULT_C: 40.0,        // Effective speed of light (adjustable slider for GR effects)
    DEFAULT_SOFTENING: 0.35,
    DT_BASE: 0.032,         // Base sim time per frame at 1.0x speed
    SUBSTEPS: 4,            // Velocity Verlet substeps per frame
    MAX_BODIES: 80,
    DEFAULT_TRAIL_LEN: 180,
    HISTORY_BUF_LEN: 600,
    TELEMETRY_BUF_LEN: 220,

    // Real-world display scaling (simulation units -> human-readable SI / Astro)
    DISPLAY: {
        si: {
            massFactor: 1.9885e27,    // 1000 sim mass ~= 1 Jupiter-class -> 1.99e30 kg (Sun)
            distFactor: 1.496e9,      // 10 sim units ~= 0.1 AU (~1.5e10 m)
            velFactor: 3.16e3,        // m/s
            massUnit: 'кг',
            distUnit: 'м',
            velUnit: 'м/с',
            timeFactor: 1.0,
            timeUnit: 'с',
        },
        astro: {
            massFactor: 1e-3,         // 1000 sim mass = 1.00 M☉
            distFactor: 0.05,         // 20 sim units = 1.00 AU
            velFactor: 3.16,          // km/s
            massUnit: 'M☉',
            distUnit: 'а.е.',
            velUnit: 'км/с',
            timeFactor: 0.01,
            timeUnit: 'лет',
        },
    },
};

export function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
}

export function computeSchwarzschildRadius(mass, G = CFG.G, c = CFG.DEFAULT_C) {
    return (2 * G * mass) / (c * c);
}

export function computeVisualRadius(mass, density = 3000, isBH = false, G = CFG.G, c = CFG.DEFAULT_C) {
    if (isBH) {
        const rs = computeSchwarzschildRadius(mass, G, c);
        return clamp(0.85 + rs * 0.55, 0.9, 3.2);
    }
    const safeMass = Math.max(0.01, mass);
    const safeDensity = Math.max(100, density);
    const rhoScale = Math.pow(3000 / safeDensity, 0.25);
    const r = (0.38 + 0.19 * Math.cbrt(safeMass)) * clamp(rhoScale, 0.65, 1.45);
    return clamp(r, 0.42, 3.6);
}

export function computeBodyColor(mass, isBH = false, explicitColor = null) {
    if (explicitColor) return explicitColor;
    if (isBH) return '#090b12';
    // Physically inspired spectral palette by mass
    if (mass >= 800) return '#fbbf24';     // G-type bright yellow star
    if (mass >= 350) return '#60a5fa';     // B/A-type blue-white star
    if (mass >= 120) return '#fb923c';     // K-type orange dwarf
    if (mass >= 25) return '#38bdf8';      // Ice / gas giant
    if (mass >= 8) return '#34d399';       // Terrestrial / ocean world
    if (mass >= 2) return '#c084fc';       // Minor planet / exoplanet
    return '#e2e8f0';                      // Comet / asteroid
}

export function inferBodyKind(mass, isBH = false) {
    if (isBH) return { kind: 'bh', icon: '🌑', label: 'Чёрная дыра' };
    if (mass >= 120) return { kind: 'star', icon: '⭐', label: 'Звезда' };
    if (mass >= 2) return { kind: 'planet', icon: '🪐', label: 'Планета' };
    return { kind: 'comet', icon: '☄️', label: 'Комета' };
}

export function formatMass(mass, units = 'si') {
    const u = CFG.DISPLAY[units] || CFG.DISPLAY.si;
    const val = mass * u.massFactor;
    if (units === 'astro') {
        return val >= 0.01 ? `${val.toFixed(3)} ${u.massUnit}` : `${val.toExponential(2)} ${u.massUnit}`;
    }
    return `${val.toExponential(2)} ${u.massUnit}`;
}

export function formatSpeed(speed, units = 'si') {
    const u = CFG.DISPLAY[units] || CFG.DISPLAY.si;
    const val = speed * u.velFactor;
    if (units === 'astro') {
        return `${val.toFixed(2)} ${u.velUnit}`;
    }
    return val >= 1e5 ? `${val.toExponential(2)} ${u.velUnit}` : `${val.toFixed(0)} ${u.velUnit}`;
}

export function formatPos(pos, units = 'si') {
    const u = CFG.DISPLAY[units] || CFG.DISPLAY.si;
    if (units === 'astro') {
        const f = u.distFactor;
        return `(${(pos[0] * f).toFixed(2)}, ${(pos[1] * f).toFixed(2)}, ${(pos[2] * f).toFixed(2)}) ${u.distUnit}`;
    }
    return `(${pos[0].toFixed(1)}, ${pos[1].toFixed(1)}, ${pos[2].toFixed(1)})`;
}

export function formatTime(t, units = 'si') {
    const u = CFG.DISPLAY[units] || CFG.DISPLAY.si;
    if (units === 'astro') return `${(t * u.timeFactor).toFixed(3)} ${u.timeUnit}`;
    return `${t.toFixed(2)} ${u.timeUnit}`;
}

export function formatSchwarzschild(rs, units = 'si') {
    const u = CFG.DISPLAY[units] || CFG.DISPLAY.si;
    if (units === 'astro') return `${(rs * u.distFactor).toFixed(4)} ${u.distUnit}`;
    return `${(rs * u.distFactor).toExponential(2)} ${u.distUnit}`;
}

// Convert legacy SI JSON imports (masses ~ 1e11..1e22) cleanly into simulation units.
export function normalizeLegacyBody(raw) {
    const m = Number(raw.mass) || 10;
    const isLegacySI = m > 1e8;
    const mass = isLegacySI ? clamp(Math.pow(10, (Math.log10(m) - 10) * 0.25 + 1.0), 1, 2000) : clamp(m, 0.05, 10000);
    const pos = Array.isArray(raw.pos) && raw.pos.length === 3 ? raw.pos.map(Number) : [0, 0, 0];
    const vel = Array.isArray(raw.vel) && raw.vel.length === 3 ? raw.vel.map(Number) : [0, 0, 0];
    return {
        id: raw.id || null,
        name: raw.name || null,
        mass,
        density: Number(raw.density) || 3000,
        isBH: !!raw.isBH,
        color: raw.color || null,
        pos: pos.map((v) => (Number.isFinite(v) ? v : 0)),
        vel: vel.map((v) => (Number.isFinite(v) ? v : 0)),
    };
}

// Curated physically balanced scene presets (all orbital plane X–Z, Y-up).
export const SCENE_PRESETS = {
    solar: {
        id: 'solar',
        name: 'Планетарная система',
        short: 'Солнечная',
        icon: '🌞',
        description: 'Звезда и 4 планеты на устойчивых орбитах + наклонная комета.',
        c: 40,
        relativity: false,
        collisionMode: 'merge',
        softening: 0.35,
        build() {
            const M = 1000;
            const G = CFG.G;
            const vc = (r) => Math.sqrt((G * M) / r);
            return [
                { name: 'Гелиос', mass: M, density: 1408, pos: [0, 0, 0], vel: [0, 0, 0], color: '#fbbf24' },
                { name: 'Меркурий', mass: 6, density: 5427, pos: [12, 0, 0], vel: [0, 0, vc(12)], color: '#cbd5e1' },
                { name: 'Венера', mass: 14, density: 5243, pos: [0, 0, -19.5], vel: [vc(19.5), 0, 0], color: '#f59e0b' },
                { name: 'Земля', mass: 18, density: 5514, pos: [-28, 0.8, 0], vel: [0, -0.35, -vc(28)], color: '#38bdf8' },
                { name: 'Марс', mass: 10, density: 3933, pos: [0, -0.5, 38], vel: [-vc(38) * 0.96, 0.15, 0], color: '#f87171' },
                { name: 'Комета', mass: 0.8, density: 700, pos: [44, 5.5, -16], vel: [-1.1, -0.55, 2.9], color: '#67e8f9' },
            ];
        },
    },
    binary: {
        id: 'binary',
        name: 'Двойная звезда',
        short: 'Двойная',
        icon: '✨',
        description: 'Две звезды вокруг общего центра масс и кратная планета.',
        c: 40,
        relativity: false,
        collisionMode: 'merge',
        softening: 0.4,
        build() {
            const M = 520;
            const r = 9.0;
            const vStar = Math.sqrt((CFG.G * M) / (4 * r));
            const vP1 = Math.sqrt((CFG.G * (2 * M)) / 31);
            const vP2 = Math.sqrt((CFG.G * (2 * M)) / 42);
            return [
                { name: 'Альфа A', mass: M, density: 1800, pos: [-r, 0, 0], vel: [0, 0, vStar], color: '#fbbf24' },
                { name: 'Альфа B', mass: M, density: 2600, pos: [r, 0, 0], vel: [0, 0, -vStar], color: '#60a5fa' },
                { name: 'Кеплер-1', mass: 12, density: 4200, pos: [0, 1.5, -31], vel: [vP1, -0.18, 0], color: '#34d399' },
                { name: 'Омега', mass: 5, density: 3000, pos: [42, -1.2, 0], vel: [0, 0.12, vP2 * 0.94], color: '#c084fc' },
            ];
        },
    },
    figure8: {
        id: 'figure8',
        name: 'Восьмёрка (3 тела)',
        short: 'Восьмёрка',
        icon: '♾️',
        description: 'Классическая периодическая хореография Ченсинера–Монтгомери.',
        c: 80,
        relativity: false,
        collisionMode: 'elastic',
        softening: 0.05,
        build() {
            const M = 420;
            const sr = 20.0;
            const sv = Math.sqrt((CFG.G * M) / sr);
            const x1 = 0.97000436 * sr;
            const z1 = -0.24308753 * sr;
            const vx3 = -0.93240737 * sv;
            const vz3 = -0.86473146 * sv;
            return [
                { name: 'Тело 1', mass: M, density: 3000, pos: [x1, 0, z1], vel: [-0.5 * vx3, 0, -0.5 * vz3], color: '#38bdf8' },
                { name: 'Тело 2', mass: M, density: 3000, pos: [-x1, 0, -z1], vel: [-0.5 * vx3, 0, -0.5 * vz3], color: '#fbbf24' },
                { name: 'Тело 3', mass: M, density: 3000, pos: [0, 0, 0], vel: [vx3, 0, vz3], color: '#f472b6' },
            ];
        },
    },
    precession: {
        id: 'precession',
        name: 'Прецессия орбиты (ОТО)',
        short: 'Прецессия',
        icon: '🌀',
        description: 'Эксцентричная орбита у Чёрной дыры: включите/выключите ОТО.',
        c: 34,
        relativity: true,
        collisionMode: 'bh',
        softening: 0.2,
        build() {
            const M = 1400;
            const rp = 10.0;
            const a = 21.0;
            const vp = Math.sqrt(CFG.G * M * (2 / rp - 1 / a));
            const vo = Math.sqrt((CFG.G * M) / 36);
            return [
                { name: 'Стрелец A*', mass: M, density: 1e18, isBH: true, pos: [0, 0, 0], vel: [0, 0, 0], color: '#090b12' },
                { name: 'Звезда S2', mass: 4, density: 4000, pos: [rp, 0, 0], vel: [0, 0, vp], color: '#38bdf8' },
                { name: 'Маяк', mass: 6, density: 3500, pos: [-36, 1.2, 0], vel: [0, -0.1, -vo], color: '#34d399' },
            ];
        },
    },
    bh_merger: {
        id: 'bh_merger',
        name: 'Слияние чёрных дыр',
        short: 'Слияние ЧД',
        icon: '🌑',
        description: 'Две вращающиеся чёрные дыры и звёзды-свидетели.',
        c: 36,
        relativity: true,
        collisionMode: 'bh',
        softening: 0.45,
        build() {
            const M = 700;
            const r = 11.5;
            const vSub = Math.sqrt((CFG.G * M) / (4 * r)) * 0.86;
            const vStar1 = Math.sqrt((CFG.G * (2 * M)) / 30);
            const vStar2 = Math.sqrt((CFG.G * (2 * M)) / 40);
            return [
                { name: 'Гаргантюа A', mass: M, density: 1e18, isBH: true, pos: [-r, 0, 0], vel: [0, 0, vSub], color: '#090b12' },
                { name: 'Гаргантюа B', mass: M, density: 1e18, isBH: true, pos: [r, 0, 0], vel: [0, 0, -vSub], color: '#090b12' },
                { name: 'Звезда-1', mass: 12, density: 2800, pos: [0, 2.2, 30], vel: [-vStar1, -0.25, 0], color: '#fde047' },
                { name: 'Звезда-2', mass: 8, density: 3200, pos: [0, -1.8, -40], vel: [vStar2, 0.2, 0], color: '#60a5fa' },
            ];
        },
    },
    ring: {
        id: 'ring',
        name: 'Аккреционное кольцо',
        short: 'Кольцо',
        icon: '💫',
        description: 'Массивное ядро и 18 кеплеровских тел в плоском диске.',
        c: 45,
        relativity: false,
        collisionMode: 'merge',
        softening: 0.4,
        build() {
            const M = 1200;
            const bodies = [
                { name: 'Ядро', mass: M, density: 2200, pos: [0, 0, 0], vel: [0, 0, 0], color: '#fbbf24' },
            ];
            const count = 18;
            const colors = ['#38bdf8', '#818cf8', '#34d399', '#c084fc', '#67e8f9', '#fb923c'];
            for (let i = 0; i < count; i++) {
                const ang = (i / count) * Math.PI * 2;
                const r = 15 + (i % 3) * 6.5;
                const v = Math.sqrt((CFG.G * M) / r);
                const y = Math.sin(i * 2.1) * 0.65;
                bodies.push({
                    name: `П-${i + 1}`,
                    mass: 2.2 + (i % 4) * 1.1,
                    density: 3200,
                    pos: [Math.cos(ang) * r, y, Math.sin(ang) * r],
                    vel: [-Math.sin(ang) * v, 0, Math.cos(ang) * v],
                    color: colors[i % colors.length],
                });
            }
            return bodies;
        },
    },
};

export const SINGLE_BODY_PRESETS = {
    star: { label: 'Звезда', icon: '⭐', mass: 450, density: 1800, isBH: false, color: '#fbbf24' },
    planet: { label: 'Планета', icon: '🪐', mass: 16, density: 4500, isBH: false, color: '#38bdf8' },
    bh: { label: 'Ч. дыра', icon: '🌑', mass: 750, density: 1e18, isBH: true, color: '#090b12' },
    comet: { label: 'Комета', icon: '☄️', mass: 0.9, density: 800, isBH: false, color: '#67e8f9' },
};
