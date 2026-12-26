// Gravity Visualizer Pro — Application Controller
// Connects PhysicsEngine, Renderer3D, Renderer2D, Presets, Inspector Drawer, Hotkeys & Export/Import.

import {
    CFG,
    SCENE_PRESETS,
    SINGLE_BODY_PRESETS,
    formatMass,
    formatPos,
    formatSchwarzschild,
    formatSpeed,
    formatTime,
    inferBodyKind,
    normalizeLegacyBody,
} from './config.js';
import { PhysicsEngine } from './physics.js';
import { Renderer3D } from './renderer3d.js';
import { Renderer2D } from './renderer2d.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

// ---------- STATE ----------
const state = {
    running: true,
    timeScale: 1.0,
    units: localStorage.getItem('gv-units') || 'si',
    theme: localStorage.getItem('gv-theme') || 'dark',
    presetId: 'solar',
    selectedBodyId: null,
    minkowskiRefId: null,
    followSelected: false,
    spawnMode: false,
    showGrid: true,
    showTrails: true,
    showVectors: true,
    showCurvature: true,
    maximizedId: null,
    logs: [],
    fps: 60,
};

// ---------- DOM ----------
const UI = {
    presetSel: $('#presetSel'),
    btnResetScene: $('#btnResetScene'),
    btnStepBack: $('#btnStepBack'),
    btnPlayPause: $('#btnPlayPause'),
    btnStepFwd: $('#btnStepFwd'),
    timeScaleSlider: $('#timeScaleSlider'),
    timeScaleBtn: $('#timeScaleBtn'),
    btnRelToggle: $('#btnRelToggle'),
    collMode: $('#collMode'),
    btnSpawnMode: $('#btnSpawnMode'),
    btnThemeToggle: $('#btnThemeToggle'),
    btnResetCam: $('#btnResetCam'),
    btnPanelToggle: $('#btnPanelToggle'),
    mainGrid: $('#mainGrid'),
    drawer: $('#drawer'),
    drawerBackdrop: $('#drawerBackdrop'),
    btnCloseDrawer: $('#btnCloseDrawer'),
    presetGrid: $('#presetGrid'),
    sliderC: $('#sliderC'), valC: $('#valC'),
    sliderEps: $('#sliderEps'), valEps: $('#valEps'),
    sliderTrail: $('#sliderTrail'), valTrail: $('#valTrail'),
    chkGrid: $('#chkGrid'), chkTrails: $('#chkTrails'),
    chkVectors: $('#chkVectors'), chkCurvature: $('#chkCurvature'),
    btnZeroCOM: $('#btnZeroCOM'), btnClearAll: $('#btnClearAll'),
    quickAddGrid: $('#quickAddGrid'),
    objCount: $('#objCount'), objList: $('#objList'),
    selectedEditorWrap: $('#selectedEditorWrap'),
    editName: $('#editName'), editMass: $('#editMass'),
    editDensity: $('#editDensity'), editVel: $('#editVel'),
    editIsBH: $('#editIsBH'),
    btnApplyEdit: $('#btnApplyEdit'), btnDelFromDrawer: $('#btnDelFromDrawer'),
    inpMass: $('#inpMass'), inpDensity: $('#inpDensity'),
    inpPos: $('#inpPos'), inpVel: $('#inpVel'),
    btnAddBody: $('#btnAddBody'),
    unitSel: $('#unitSel'),
    btnExportJSON: $('#btnExportJSON'), btnImportJSON: $('#btnImportJSON'),
    btnExportCSV: $('#btnExportCSV'), fileInput: $('#fileInput'),
    btnScreenshots: $('#btnScreenshots'),
    logBox: $('#logBox'), btnClearLogs: $('#btnClearLogs'), btnSaveLogs: $('#btnSaveLogs'),
    infoCard: $('#infoCard'), infoSwatch: $('#infoSwatch'), infoTitle: $('#infoTitle'),
    infoMass: $('#infoMass'), infoVel: $('#infoVel'), infoGamma: $('#infoGamma'),
    infoTau: $('#infoTau'), infoRs: $('#infoRs'), infoPos: $('#infoPos'),
    btnCloseInfo: $('#btnCloseInfo'),
    btnFollowBody: $('#btnFollowBody'),
    btnSetMinkRef: $('#btnSetMinkRef'),
    btnDeleteSelected: $('#btnDeleteSelected'),
    toast: $('#toast'),
};

let toastTimer = null;
function showToast(msg) {
    UI.toast.textContent = msg;
    UI.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => UI.toast.classList.remove('show'), 2200);
}

function log(msg) {
    const entry = `[${physics.time.toFixed(2)}] ${msg}`;
    state.logs.push(entry);
    if (state.logs.length > 250) state.logs.shift();
    if (UI.logBox) {
        UI.logBox.textContent = state.logs.join('\n');
        UI.logBox.scrollTop = UI.logBox.scrollHeight;
    }
}

// ---------- ENGINE & RENDERERS ----------
const physics = new PhysicsEngine({
    c: CFG.DEFAULT_C,
    softening: CFG.DEFAULT_SOFTENING,
    relativity: false,
    collisionMode: 'merge',
    trailLen: CFG.DEFAULT_TRAIL_LEN,
});

const r3d = new Renderer3D({
    sideEl: $('#vp-3d-side'),
    isoEl: $('#vp-3d-iso'),
    physics,
    onSelectBody: (id) => selectBody(id),
    onDeselect: () => deselectBody(),
    getSelectedId: () => state.selectedBodyId,
    getRefId: () => state.minkowskiRefId,
    getShowGrid: () => state.showGrid,
    getShowTrails: () => state.showTrails,
    getFollowSelected: () => state.followSelected,
});

const r2d = new Renderer2D({
    topEl: $('#vp-2d-top'),
    sideEl: $('#vp-2d-side'),
    minkEl: $('#vp-minkowski'),
    teleEl: $('#vp-telemetry'),
    physics,
    onSelectBody: (id) => selectBody(id),
    onDeselect: () => deselectBody(),
    onSpawnBody: (pos, vel) => spawnFromSlingshot(pos, vel),
    getSelectedId: () => state.selectedBodyId,
    getRefId: () => state.minkowskiRefId,
    getShowGrid: () => state.showGrid,
    getShowVectors: () => state.showVectors,
    getShowTrails: () => state.showTrails,
    getShowCurvature: () => state.showCurvature,
    getSpawnMode: () => state.spawnMode,
    getUnits: () => state.units,
    getFps: () => state.fps,
});

physics.onBodyAdded = (b) => {
    r3d.addBody(b);
    updateObjectListUI();
};
physics.onBodyRemoved = (b) => {
    r3d.removeBody(b);
    if (state.selectedBodyId === b.id) {
        state.selectedBodyId = null;
        state.followSelected = false;
        UI.infoCard.classList.remove('visible');
        UI.selectedEditorWrap.style.display = 'none';
    }
    if (state.minkowskiRefId === b.id) {
        state.minkowskiRefId = null;
    }
    updateObjectListUI();
};
physics.onLog = (m) => log(m);
physics.onRewindSync = () => {
    updateObjectListUI();
    updateInfoCard();
};

// ---------- THEME ----------
function applyTheme(t) {
    state.theme = t === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    localStorage.setItem('gv-theme', state.theme);
    UI.btnThemeToggle.textContent = state.theme === 'light' ? '🌙' : '☀️';
    r3d.applyTheme(state.theme);
    r2d.applyTheme(state.theme);
}

// ---------- PRESETS ----------
function populatePresets() {
    UI.presetSel.innerHTML = '';
    UI.presetGrid.innerHTML = '';
    for (const p of Object.values(SCENE_PRESETS)) {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = `${p.icon} ${p.short}`;
        UI.presetSel.appendChild(opt);

        const card = document.createElement('button');
        card.className = 'preset-card';
        card.dataset.preset = p.id;
        const title = document.createElement('span');
        title.className = 'preset-card-title';
        title.textContent = `${p.icon} ${p.name}`;
        const desc = document.createElement('span');
        desc.className = 'preset-card-desc';
        desc.textContent = p.description;
        card.appendChild(title);
        card.appendChild(desc);
        card.addEventListener('click', () => loadPreset(p.id));
        UI.presetGrid.appendChild(card);
    }
}

function populateQuickAdd() {
    UI.quickAddGrid.innerHTML = '';
    for (const [key, spec] of Object.entries(SINGLE_BODY_PRESETS)) {
        const btn = document.createElement('button');
        const ic = document.createElement('span');
        ic.textContent = spec.icon;
        ic.style.fontSize = '15px';
        const lb = document.createElement('span');
        lb.textContent = spec.label;
        btn.appendChild(ic);
        btn.appendChild(lb);
        btn.addEventListener('click', () => {
            const orb = physics.computeOrbitalSpawn(key === 'comet' ? 38 : null, key === 'comet' ? 4 : 0.6);
            const b = physics.addBody({
                name: `${spec.label}-${physics.bodies.length + 1}`,
                mass: spec.mass,
                density: spec.density,
                isBH: spec.isBH,
                color: spec.color,
                pos: orb.pos,
                vel: key === 'comet' ? [orb.vel[0] * 0.72, orb.vel[1] - 0.35, orb.vel[2] * 0.72] : orb.vel,
            });
            if (b) {
                physics.resetEnergyBaseline();
                selectBody(b.id);
                showToast(`Добавлен: ${b.name}`);
            }
        });
        UI.quickAddGrid.appendChild(btn);
    }
}

function syncPhysicsControls() {
    UI.sliderC.value = physics.c;
    UI.valC.textContent = String(Math.round(physics.c));
    UI.sliderEps.value = physics.softening;
    UI.valEps.textContent = physics.softening.toFixed(2);
    UI.sliderTrail.value = physics.trailLen;
    UI.valTrail.textContent = String(physics.trailLen);
    UI.collMode.value = physics.collisionMode;
    UI.btnRelToggle.classList.toggle('active', physics.relativity);
    UI.presetSel.value = state.presetId;
    $$('.preset-card').forEach((el) => {
        el.classList.toggle('active', el.dataset.preset === state.presetId);
    });
}

function loadPreset(presetId) {
    const preset = SCENE_PRESETS[presetId];
    if (!preset) return;
    state.presetId = presetId;
    state.selectedBodyId = null;
    state.minkowskiRefId = null;
    state.followSelected = false;
    UI.infoCard.classList.remove('visible');
    UI.selectedEditorWrap.style.display = 'none';

    r3d.clearAll();
    physics.loadBodies(preset.build(), {
        c: preset.c,
        softening: preset.softening,
        relativity: preset.relativity,
        collisionMode: preset.collisionMode,
        zeroCOM: true,
    });
    r2d.resetViews();
    r3d.resetCameras();
    syncPhysicsControls();
    updateObjectListUI();
    log(`Сцена загружена: ${preset.name}`);
    showToast(`${preset.icon} ${preset.name}`);
}

// ---------- SELECTION & EDITOR ----------
function selectBody(id) {
    const b = physics.findBody(id);
    if (!b) return;
    state.selectedBodyId = id;
    UI.infoCard.classList.add('visible');
    UI.selectedEditorWrap.style.display = 'block';
    UI.editName.value = b.name;
    UI.editMass.value = b.mass;
    UI.editDensity.value = b.density;
    UI.editVel.value = `${b.vx.toFixed(2)}, ${b.vy.toFixed(2)}, ${b.vz.toFixed(2)}`;
    UI.editIsBH.checked = b.isBH;
    updateInfoCard();
    updateObjectListUI();
}

function deselectBody() {
    state.selectedBodyId = null;
    state.followSelected = false;
    UI.infoCard.classList.remove('visible');
    UI.selectedEditorWrap.style.display = 'none';
    UI.btnFollowBody.classList.remove('active');
    updateObjectListUI();
}

function deleteSelected() {
    if (!state.selectedBodyId) return;
    const b = physics.removeBodyById(state.selectedBodyId);
    if (b) showToast(`Удалён: ${b.name}`);
}

function updateInfoCard() {
    const b = state.selectedBodyId ? physics.findBody(state.selectedBodyId) : null;
    if (!b) {
        UI.infoCard.classList.remove('visible');
        return;
    }
    const kind = inferBodyKind(b.mass, b.isBH);
    UI.infoSwatch.style.background = b.isBH ? '#f97316' : b.color;
    UI.infoTitle.textContent = `${kind.icon} ${b.name}`;
    UI.infoMass.textContent = formatMass(b.mass, state.units);
    UI.infoVel.textContent = `${formatSpeed(b.speed, state.units)} (${b.beta.toFixed(3)}c)`;
    UI.infoGamma.textContent = b.gamma.toFixed(4);
    UI.infoTau.textContent = formatTime(b.properTime, state.units);
    UI.infoRs.textContent = formatSchwarzschild(b.rs, state.units);
    UI.infoPos.textContent = formatPos(b.pos, state.units);
    UI.btnFollowBody.classList.toggle('active', state.followSelected);
    UI.btnSetMinkRef.classList.toggle('active', state.minkowskiRefId === b.id);
    UI.btnSetMinkRef.textContent = state.minkowskiRefId === b.id ? '📐 СО активна' : '📐 СО';
}

function updateObjectListUI() {
    UI.objCount.textContent = String(physics.bodies.length);
    UI.objList.innerHTML = '';
    for (const b of physics.bodies) {
        const li = document.createElement('li');
        li.className = 'obj-item' + (b.id === state.selectedBodyId ? ' selected' : '');

        const left = document.createElement('div');
        left.className = 'obj-left';
        const dot = document.createElement('span');
        dot.className = 'obj-dot';
        dot.style.background = b.isBH ? '#f97316' : b.color;
        const info = document.createElement('div');
        const nameEl = document.createElement('div');
        nameEl.className = 'obj-name';
        nameEl.textContent = b.name;
        const metaEl = document.createElement('div');
        metaEl.className = 'obj-meta mono';
        metaEl.textContent = `M=${b.mass.toFixed(1)} · v=${b.speed.toFixed(1)}`;
        info.appendChild(nameEl);
        info.appendChild(metaEl);
        left.appendChild(dot);
        left.appendChild(info);

        const badges = document.createElement('div');
        badges.className = 'obj-badges';
        if (b.isBH) badges.textContent += '🌑';
        if (b.id === state.minkowskiRefId) badges.textContent += '📐';
        if (b.id === state.selectedBodyId && state.followSelected) badges.textContent += '🎯';

        li.appendChild(left);
        li.appendChild(badges);
        li.addEventListener('click', () => selectBody(b.id));
        UI.objList.appendChild(li);
    }
}

function spawnFromSlingshot(pos, vel) {
    const mass = Math.max(0.1, parseFloat(UI.inpMass.value) || 18);
    const density = Math.max(100, parseFloat(UI.inpDensity.value) || 4000);
    const b = physics.addBody({
        name: `Тело-${physics.bodies.length + 1}`,
        mass,
        density,
        pos,
        vel,
    });
    if (b) {
        physics.resetEnergyBaseline();
        selectBody(b.id);
        showToast(`Запущено: ${b.name} (v=${b.speed.toFixed(1)})`);
    }
}

function setRunning(val) {
    state.running = val;
    UI.btnPlayPause.textContent = state.running ? '⏸' : '▶';
    UI.btnPlayPause.title = state.running ? 'Пауза (Space)' : 'Старт (Space)';
}

function setTimeScale(v) {
    state.timeScale = Number(v);
    UI.timeScaleSlider.value = String(state.timeScale);
    const prefix = state.timeScale < 0 ? '⏪ ' : '';
    UI.timeScaleBtn.textContent = `${prefix}×${Math.abs(state.timeScale).toFixed(1)}`;
}

function toggleSpawnMode(forceVal) {
    state.spawnMode = forceVal !== undefined ? forceVal : !state.spawnMode;
    document.body.classList.toggle('spawn-mode', state.spawnMode);
    UI.btnSpawnMode.classList.toggle('active', state.spawnMode);
    if (state.spawnMode) showToast('Кликните и потяните на 2D-виде для запуска тела');
}

function toggleDrawer(open) {
    const next = open !== undefined ? open : !UI.drawer.classList.contains('open');
    UI.drawer.classList.toggle('open', next);
    UI.drawerBackdrop.classList.toggle('open', next);
}

function toggleMaximize(vpId) {
    if (state.maximizedId === vpId || vpId === null) {
        state.maximizedId = null;
        UI.mainGrid.classList.remove('has-maximized');
        $$('.viewport').forEach((v) => v.classList.remove('maximized'));
        $$('[data-max]').forEach((b) => { b.textContent = '⤢'; });
    } else {
        state.maximizedId = vpId;
        UI.mainGrid.classList.add('has-maximized');
        $$('.viewport').forEach((v) => v.classList.toggle('maximized', v.id === vpId));
        $$('[data-max]').forEach((b) => { b.textContent = b.dataset.max === vpId ? '⤡' : '⤢'; });
    }
    // Force immediate + post-layout WebGL resize
    r3d.resizeAll();
    requestAnimationFrame(() => r3d.resizeAll());
    setTimeout(() => r3d.resizeAll(), 60);
}

function downloadFile(content, filename, mime) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

// ---------- EVENTS ----------
UI.presetSel.addEventListener('change', (e) => loadPreset(e.target.value));
UI.btnResetScene.addEventListener('click', () => loadPreset(state.presetId));
UI.btnPlayPause.addEventListener('click', () => setRunning(!state.running));
UI.btnStepBack.addEventListener('click', () => { setRunning(false); physics.rewindOneStep(); });
UI.btnStepFwd.addEventListener('click', () => { setRunning(false); physics.step(CFG.DT_BASE); });
UI.timeScaleSlider.addEventListener('input', (e) => setTimeScale(parseFloat(e.target.value)));
UI.timeScaleBtn.addEventListener('click', () => setTimeScale(1.0));

UI.btnRelToggle.addEventListener('click', () => {
    physics.relativity = !physics.relativity;
    physics.resetEnergyBaseline();
    syncPhysicsControls();
    log(`Поправки ОТО: ${physics.relativity ? 'ВКЛ' : 'ВЫКЛ'}`);
    showToast(physics.relativity ? 'ОТО: включено (1PN прецессия)' : 'ОТО: выключено (Ньютон)');
});

UI.collMode.addEventListener('change', (e) => {
    physics.collisionMode = e.target.value;
    log(`Столкновения: ${e.target.value}`);
});

UI.btnSpawnMode.addEventListener('click', () => toggleSpawnMode());
UI.btnThemeToggle.addEventListener('click', () => applyTheme(state.theme === 'dark' ? 'light' : 'dark'));
UI.btnResetCam.addEventListener('click', () => {
    r3d.resetCameras();
    r2d.resetViews();
    showToast('Камеры и масштаб сброшены');
});
UI.btnPanelToggle.addEventListener('click', () => toggleDrawer());
UI.btnCloseDrawer.addEventListener('click', () => toggleDrawer(false));
UI.drawerBackdrop.addEventListener('click', () => toggleDrawer(false));

$$('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
        $$('.tab-btn').forEach((b) => b.classList.remove('active'));
        $$('.tab-pane').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        $(`#tab-${btn.dataset.tab}`).classList.add('active');
    });
});

$$('[data-max]').forEach((btn) => {
    btn.addEventListener('click', () => toggleMaximize(btn.dataset.max));
});

UI.sliderC.addEventListener('input', (e) => {
    physics.c = parseFloat(e.target.value);
    UI.valC.textContent = String(Math.round(physics.c));
    physics.refreshAllRadii();
});
UI.sliderEps.addEventListener('input', (e) => {
    physics.softening = parseFloat(e.target.value);
    UI.valEps.textContent = physics.softening.toFixed(2);
    physics.resetEnergyBaseline();
});
UI.sliderTrail.addEventListener('input', (e) => {
    physics.trailLen = parseInt(e.target.value, 10);
    UI.valTrail.textContent = String(physics.trailLen);
});

UI.chkGrid.addEventListener('change', (e) => { state.showGrid = e.target.checked; });
UI.chkTrails.addEventListener('change', (e) => { state.showTrails = e.target.checked; });
UI.chkVectors.addEventListener('change', (e) => { state.showVectors = e.target.checked; });
UI.chkCurvature.addEventListener('change', (e) => { state.showCurvature = e.target.checked; });

UI.btnZeroCOM.addEventListener('click', () => {
    physics.zeroMomentum();
    showToast('Система переведена в СО центра масс');
});
UI.btnClearAll.addEventListener('click', () => {
    r3d.clearAll();
    physics.clear();
    state.selectedBodyId = null;
    state.minkowskiRefId = null;
    state.followSelected = false;
    UI.infoCard.classList.remove('visible');
    UI.selectedEditorWrap.style.display = 'none';
    updateObjectListUI();
    showToast('Сцена очищена');
});

UI.btnAddBody.addEventListener('click', () => {
    const mass = Math.max(0.05, parseFloat(UI.inpMass.value) || 18);
    const density = Math.max(100, parseFloat(UI.inpDensity.value) || 4000);
    const pos = UI.inpPos.value.split(',').map((x) => parseFloat(x.trim()));
    const vel = UI.inpVel.value.split(',').map((x) => parseFloat(x.trim()));
    if (pos.length !== 3 || vel.length !== 3 || pos.some(Number.isNaN) || vel.some(Number.isNaN)) {
        showToast('Ошибка: укажите 3 числа через запятую');
        return;
    }
    const b = physics.addBody({ mass, density, pos, vel });
    if (b) {
        physics.resetEnergyBaseline();
        selectBody(b.id);
        showToast(`Добавлен: ${b.name}`);
    }
});

UI.btnApplyEdit.addEventListener('click', () => {
    const b = state.selectedBodyId ? physics.findBody(state.selectedBodyId) : null;
    if (!b) return;
    const newVel = UI.editVel.value.split(',').map((x) => parseFloat(x.trim()));
    if (newVel.length !== 3 || newVel.some(Number.isNaN)) {
        showToast('Ошибка формата скорости');
        return;
    }
    b.name = UI.editName.value.trim() || b.name;
    b.mass = Math.max(0.05, parseFloat(UI.editMass.value) || b.mass);
    b.density = Math.max(100, parseFloat(UI.editDensity.value) || b.density);
    b.isBH = UI.editIsBH.checked;
    b.vx = newVel[0]; b.vy = newVel[1]; b.vz = newVel[2];
    b.refreshMetrics(physics.G, physics.c);
    r3d.rebuildBody(b);
    physics.resetEnergyBaseline();
    updateInfoCard();
    updateObjectListUI();
    showToast(`Обновлено: ${b.name}`);
});

UI.btnDelFromDrawer.addEventListener('click', deleteSelected);
UI.btnDeleteSelected.addEventListener('click', deleteSelected);
UI.btnCloseInfo.addEventListener('click', deselectBody);

UI.btnFollowBody.addEventListener('click', () => {
    if (!state.selectedBodyId) return;
    state.followSelected = !state.followSelected;
    if (state.followSelected) {
        const b = physics.findBody(state.selectedBodyId);
        if (b) r3d.focusBody(b);
        showToast('Слежение камерой включено');
    } else {
        showToast('Слежение выключено');
    }
    updateInfoCard();
    updateObjectListUI();
});

UI.btnSetMinkRef.addEventListener('click', () => {
    if (!state.selectedBodyId) return;
    if (state.minkowskiRefId === state.selectedBodyId) {
        state.minkowskiRefId = null;
        showToast('Лабораторная система отсчёта');
    } else {
        state.minkowskiRefId = state.selectedBodyId;
        const b = physics.findBody(state.selectedBodyId);
        showToast(`СО Минковского: ${b ? b.name : ''}`);
    }
    updateInfoCard();
    updateObjectListUI();
});

UI.unitSel.value = state.units;
UI.unitSel.addEventListener('change', (e) => {
    state.units = e.target.value;
    localStorage.setItem('gv-units', state.units);
    updateInfoCard();
});

UI.btnExportJSON.addEventListener('click', () => {
    const payload = {
        meta: {
            version: 2,
            time: physics.time,
            units: state.units,
            c: physics.c,
            softening: physics.softening,
            relativity: physics.relativity,
            collisionMode: physics.collisionMode,
            ref: state.minkowskiRefId,
        },
        bodies: physics.bodies.map((b) => b.snapshot()),
    };
    downloadFile(JSON.stringify(payload, null, 2), `gravity_scene_T${physics.time.toFixed(1)}.json`, 'application/json');
    showToast('JSON экспортирован');
});

UI.btnImportJSON.addEventListener('click', () => UI.fileInput.click());
UI.fileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
        try {
            const d = JSON.parse(ev.target.result);
            if (!Array.isArray(d.bodies)) throw new Error('Не найден массив bodies');
            r3d.clearAll();
            const meta = d.meta || {};
            const normalized = d.bodies.map(normalizeLegacyBody);
            physics.loadBodies(normalized, {
                time: Number(meta.time) || 0,
                c: Number(meta.c) || CFG.DEFAULT_C,
                softening: Number(meta.softening) || CFG.DEFAULT_SOFTENING,
                relativity: !!meta.relativity,
                collisionMode: meta.collisionMode || physics.collisionMode,
                zeroCOM: false,
            });
            if (meta.units === 'si' || meta.units === 'astro') {
                state.units = meta.units;
                UI.unitSel.value = state.units;
            }
            state.minkowskiRefId = meta.ref || null;
            syncPhysicsControls();
            updateObjectListUI();
            log(`Импортировано ${normalized.length} тел из ${file.name}`);
            showToast(`Загружено тел: ${normalized.length}`);
        } catch (err) {
            log(`Ошибка импорта: ${err.message}`);
            showToast(`Ошибка JSON: ${err.message}`);
        }
        UI.fileInput.value = '';
    };
    reader.readAsText(file);
});

UI.btnExportCSV.addEventListener('click', () => {
    let csv = 'ID,Name,T,Mass,X,Y,Z,VX,VY,VZ,Beta,Gamma,ProperTime\n';
    for (const b of physics.bodies) {
        csv += `${b.id},"${b.name}",${physics.time.toFixed(4)},${b.mass},${b.px},${b.py},${b.pz},${b.vx},${b.vy},${b.vz},${b.beta.toFixed(6)},${b.gamma.toFixed(6)},${b.properTime.toFixed(4)}\n`;
    }
    downloadFile(csv, `gravity_coords_T${physics.time.toFixed(1)}.csv`, 'text/csv;charset=utf-8');
    showToast('CSV экспортирован');
});

UI.btnClearLogs.addEventListener('click', () => {
    state.logs = [];
    UI.logBox.textContent = '';
});
UI.btnSaveLogs.addEventListener('click', () => {
    downloadFile(state.logs.join('\n'), `gravity_logs_T${physics.time.toFixed(1)}.txt`, 'text/plain');
});

UI.btnScreenshots.addEventListener('click', async () => {
    if (typeof window.JSZip === 'undefined') {
        showToast('JSZip ещё загружается...');
        return;
    }
    const zip = new window.JSZip();
    const allCanvases = { ...r3d.getCanvases(), ...r2d.getCanvases() };
    for (const [name, cvs] of Object.entries(allCanvases)) {
        const blob = await new Promise((res) => cvs.toBlob(res, 'image/png'));
        if (blob) zip.file(`${name}.png`, blob);
    }
    const content = await zip.generateAsync({ type: 'blob' });
    downloadFile(content, `gravity_visualizer_6views_${Date.now()}.zip`, 'application/zip');
    log('Сохранены скриншоты всех 6 видов (ZIP)');
    showToast('ZIP со всеми 6 видами сохранён');
});

// Keyboard shortcuts
const VP_KEYS = {
    '1': 'vp-3d-side',
    '2': 'vp-3d-iso',
    '3': 'vp-2d-top',
    '4': 'vp-2d-side',
    '5': 'vp-minkowski',
    '6': 'vp-telemetry',
};

window.addEventListener('keydown', (e) => {
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === ' ') {
        e.preventDefault();
        setRunning(!state.running);
    } else if (e.key === 'r' || e.key === 'R') {
        r3d.resetCameras();
        r2d.resetViews();
        showToast('Камеры сброшены');
    } else if (e.key === 'f' || e.key === 'F') {
        if (state.selectedBodyId) UI.btnFollowBody.click();
    } else if (e.key === 's' || e.key === 'S') {
        toggleSpawnMode();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
        deleteSelected();
    } else if (e.key === 'Escape') {
        if (state.maximizedId) toggleMaximize(null);
        else if (UI.drawer.classList.contains('open')) toggleDrawer(false);
        else if (state.spawnMode) toggleSpawnMode(false);
    } else if (VP_KEYS[e.key]) {
        toggleMaximize(VP_KEYS[e.key]);
    }
});

// ---------- MAIN ANIMATION LOOP (never cancelled on pause!) ----------
let frameCount = 0;
let fpsTimer = performance.now();
let lastUiUpdate = 0;

function loop(now) {
    requestAnimationFrame(loop);

    frameCount++;
    if (now - fpsTimer >= 500) {
        state.fps = Math.round((frameCount * 1000) / (now - fpsTimer));
        frameCount = 0;
        fpsTimer = now;
    }

    if (state.running && Math.abs(state.timeScale) > 1e-4) {
        physics.step(CFG.DT_BASE * state.timeScale);
    }

    r3d.render(physics.time);
    r2d.render();

    // Throttled live DOM updates (~12Hz)
    if (now - lastUiUpdate > 85) {
        lastUiUpdate = now;
        if (state.selectedBodyId) updateInfoCard();
    }
}

// ---------- INIT ----------
populatePresets();
populateQuickAdd();
applyTheme(state.theme);
loadPreset('solar');
requestAnimationFrame(loop);

// Expose clean debug handle
window.gvApp = { state, physics, r3d, r2d, loadPreset, selectBody, toggleMaximize, toggleDrawer, applyTheme };
