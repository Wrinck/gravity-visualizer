// Dual synchronized Three.js WebGL renderer (3D Side + 3D Isometric)
// Zero shared scene objects, proper GPU disposal, animated BH accretion disks,
// vertex-faded draw-ranged trails (no origin spike), drag-guarded raycasting, theme sync.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

function createGlowTexture(hexColor = '#ffffff') {
    const size = 128;
    const cvs = document.createElement('canvas');
    cvs.width = size;
    cvs.height = size;
    const ctx = cvs.getContext('2d');
    const c = new THREE.Color(hexColor);
    const r = Math.round(c.r * 255);
    const g = Math.round(c.g * 255);
    const b = Math.round(c.b * 255);
    const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, `rgba(255,255,255,0.95)`);
    grad.addColorStop(0.18, `rgba(${r},${g},${b},0.75)`);
    grad.addColorStop(0.45, `rgba(${r},${g},${b},0.22)`);
    grad.addColorStop(1.0, `rgba(${r},${g},${b},0.0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(cvs);
    tex.needsUpdate = true;
    return tex;
}

const ACCRETION_VERT = `
    varying vec2 vUv;
    varying vec3 vPos;
    void main() {
        vUv = uv;
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
`;

const ACCRETION_FRAG = `
    uniform float uTime;
    uniform float uInner;
    uniform float uOuter;
    varying vec3 vPos;

    float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    void main() {
        float r = length(vPos.xy);
        float t = clamp((r - uInner) / max(0.001, (uOuter - uInner)), 0.0, 1.0);
        float angle = atan(vPos.y, vPos.x);

        // Swirling Keplerian differential rotation
        float swirl = angle + uTime * (1.8 / (0.35 + t));
        float n1 = noise(vec2(cos(swirl) * 2.5 + t * 5.0, sin(swirl) * 2.5));
        float n2 = noise(vec2(cos(swirl * 2.0 - uTime * 0.7) * 4.0, sin(swirl * 2.0 - uTime * 0.7) * 4.0));
        float band = 0.55 + 0.45 * sin(t * 22.0 + n1 * 4.0 - uTime * 2.5);
        float intensity = (0.45 + 0.55 * (n1 * 0.65 + n2 * 0.35)) * band;

        // Smooth inner photon-ring peak and outer fade
        float edgeMask = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.45, 1.0, t));
        float photonRing = exp(-pow((t - 0.05) / 0.055, 2.0)) * 1.4;

        // Subtle relativistic Doppler brightening on approaching side
        float doppler = 0.8 + 0.32 * sin(angle - 0.4);

        vec3 hotColor = vec3(1.0, 0.94, 0.78);
        vec3 midColor = vec3(1.0, 0.52, 0.14);
        vec3 outerColor = vec3(0.55, 0.15, 0.06);
        vec3 col = mix(hotColor, midColor, smoothstep(0.0, 0.35, t));
        col = mix(col, outerColor, smoothstep(0.35, 0.95, t));

        float alpha = clamp((edgeMask * intensity * 0.95 + photonRing) * doppler, 0.0, 1.0);
        gl_FragColor = vec4(col * (1.25 * doppler + photonRing * 0.6), alpha);
    }
`;

export class Renderer3D {
    constructor(opts) {
        this.sideEl = opts.sideEl;
        this.isoEl = opts.isoEl;
        this.physics = opts.physics;
        this.onSelectBody = opts.onSelectBody;
        this.onDeselect = opts.onDeselect;
        this.getSelectedId = opts.getSelectedId;
        this.getRefId = opts.getRefId;
        this.getShowGrid = opts.getShowGrid;
        this.getShowTrails = opts.getShowTrails;
        this.getFollowSelected = opts.getFollowSelected;
        this.maxTrailPts = 320;

        this.raycaster = new THREE.Raycaster();
        this.pointer = new THREE.Vector2();
        this.bodyVisuals = new Map(); // id -> { side, iso, mass, radius, isBH, color }
        this.theme = 'dark';
        this._lastFollowTarget = new THREE.Vector3();

        this.side = this._createViewport(this.sideEl, [0, 22, 82], 'side');
        this.iso = this._createViewport(this.isoEl, [52, 46, 56], 'iso');

        this.applyTheme('dark');
    }

    _createViewport(container, initialPos, viewKey) {
        const scene = new THREE.Scene();
        scene.background = new THREE.Color('#09090b');
        scene.fog = new THREE.FogExp2('#09090b', 0.0018);

        const w = Math.max(10, container.clientWidth);
        const h = Math.max(10, container.clientHeight);
        const cam = new THREE.PerspectiveCamera(45, w / h, 0.1, 2000);
        cam.position.set(...initialPos);

        const renderer = new THREE.WebGLRenderer({
            antialias: true,
            preserveDrawingBuffer: true,
            powerPreference: 'high-performance',
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(w, h);
        container.appendChild(renderer.domElement);

        const controls = new OrbitControls(cam, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.08;
        controls.minDistance = 8;
        controls.maxDistance = 420;
        controls.target.set(0, 0, 0);

        // Multi-hue subtle starfield
        const starCount = 1400;
        const starPos = new Float32Array(starCount * 3);
        const starCol = new Float32Array(starCount * 3);
        const palette = [
            new THREE.Color('#fafafa'),
            new THREE.Color('#d4d4d8'),
            new THREE.Color('#a1a1aa'),
            new THREE.Color('#fde68a'),
        ];
        for (let i = 0; i < starCount; i++) {
            const rad = 220 + Math.random() * 520;
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.acos(2 * Math.random() - 1);
            starPos[i * 3] = rad * Math.sin(phi) * Math.cos(theta);
            starPos[i * 3 + 1] = rad * Math.cos(phi);
            starPos[i * 3 + 2] = rad * Math.sin(phi) * Math.sin(theta);
            const c = palette[i % palette.length];
            const bright = 0.35 + Math.random() * 0.5;
            starCol[i * 3] = c.r * bright;
            starCol[i * 3 + 1] = c.g * bright;
            starCol[i * 3 + 2] = c.b * bright;
        }
        const starGeo = new THREE.BufferGeometry();
        starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
        starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
        const starMat = new THREE.PointsMaterial({
            size: 0.95,
            vertexColors: true,
            transparent: true,
            opacity: 0.55,
            depthWrite: false,
        });
        const stars = new THREE.Points(starGeo, starMat);
        scene.add(stars);

        // Equatorial orbital plane grid (X–Z, Y = 0)
        const grid = new THREE.GridHelper(160, 16, 0x27272a, 0x16161a);
        grid.material.transparent = true;
        grid.material.opacity = 0.72;
        scene.add(grid);

        // Subtle axes cue
        const axes = new THREE.AxesHelper(10);
        axes.material.transparent = true;
        axes.material.opacity = 0.28;
        scene.add(axes);

        // Balanced lighting
        const ambient = new THREE.AmbientLight(0xdbeafe, 0.55);
        scene.add(ambient);
        const keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
        keyLight.position.set(45, 70, 50);
        scene.add(keyLight);
        const rimLight = new THREE.DirectionalLight(0x6366f1, 0.4);
        rimLight.position.set(-40, -25, -45);
        scene.add(rimLight);

        // Drag-guarded raycast click
        let downX = 0, downY = 0;
        renderer.domElement.addEventListener('pointerdown', (e) => {
            downX = e.clientX;
            downY = e.clientY;
        });
        renderer.domElement.addEventListener('pointerup', (e) => {
            if (e.button !== 0) return;
            if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
            this._handleClick(e, vp);
        });

        const vp = {
            key: viewKey,
            container,
            scene,
            cam,
            renderer,
            controls,
            stars,
            grid,
            axes,
            ambient,
            initialPos: [...initialPos],
        };

        const ro = new ResizeObserver(() => this.resizeViewport(vp));
        ro.observe(container);
        return vp;
    }

    resizeViewport(vp) {
        const rect = vp.container.getBoundingClientRect();
        const w = Math.floor(rect.width);
        const h = Math.floor(rect.height);
        if (w < 10 || h < 10) return;
        vp.cam.aspect = w / h;
        vp.cam.updateProjectionMatrix();
        vp.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        vp.renderer.setSize(w, h, true);
        vp.renderer.domElement.style.width = '100%';
        vp.renderer.domElement.style.height = '100%';
    }

    resizeAll() {
        this.resizeViewport(this.side);
        this.resizeViewport(this.iso);
    }

    applyTheme(theme) {
        this.theme = theme;
        const isLight = theme === 'light';
        const bgHex = isLight ? '#f6f6f3' : '#09090b';
        const cCenter = isLight ? 0xcbd0d6 : 0x2a2a30;
        const cLine = isLight ? 0xe4e4e0 : 0x17171b;

        for (const vp of [this.side, this.iso]) {
            vp.scene.background = new THREE.Color(bgHex);
            vp.scene.fog = new THREE.FogExp2(bgHex, isLight ? 0.0012 : 0.0018);
            vp.stars.visible = !isLight;
            vp.ambient.intensity = isLight ? 0.9 : 0.55;

            vp.scene.remove(vp.grid);
            vp.grid.geometry.dispose();
            if (Array.isArray(vp.grid.material)) vp.grid.material.forEach((m) => m.dispose());
            else vp.grid.material.dispose();

            const grid = new THREE.GridHelper(160, 16, cCenter, cLine);
            grid.material.transparent = true;
            grid.material.opacity = isLight ? 0.85 : 0.72;
            grid.visible = this.getShowGrid ? this.getShowGrid() : true;
            vp.grid = grid;
            vp.scene.add(grid);
        }
        for (const entry of this.bodyVisuals.values()) {
            entry.side.ring.material.color.set(isLight ? 0x111113 : 0xfafafa);
            entry.iso.ring.material.color.set(isLight ? 0x111113 : 0xfafafa);
        }
    }

    _handleClick(e, vp) {
        const rect = vp.renderer.domElement.getBoundingClientRect();
        this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(this.pointer, vp.cam);

        const meshes = [];
        for (const v of this.bodyVisuals.values()) {
            meshes.push(vp.key === 'side' ? v.side.mesh : v.iso.mesh);
        }
        const hits = this.raycaster.intersectObjects(meshes, false);
        if (hits.length > 0 && hits[0].object.userData.bodyId) {
            if (this.onSelectBody) this.onSelectBody(hits[0].object.userData.bodyId);
        } else {
            if (this.onDeselect) this.onDeselect();
        }
    }

    _buildSceneObject(body) {
        const group = new THREE.Group();
        const isLuminous = !body.isBH && body.mass >= 120;

        let mesh;
        let disk = null;
        let photonHalo = null;
        let glow = null;

        if (body.isBH) {
            const geo = new THREE.SphereGeometry(body.radius, 32, 32);
            const mat = new THREE.MeshBasicMaterial({ color: 0x030408 });
            mesh = new THREE.Mesh(geo, mat);
            group.add(mesh);

            // Animated swirling accretion disk
            const inner = body.radius * 1.25;
            const outer = body.radius * 3.15;
            const diskGeo = new THREE.RingGeometry(inner, outer, 64, 1);
            const diskMat = new THREE.ShaderMaterial({
                uniforms: {
                    uTime: { value: 0 },
                    uInner: { value: inner },
                    uOuter: { value: outer },
                },
                vertexShader: ACCRETION_VERT,
                fragmentShader: ACCRETION_FRAG,
                transparent: true,
                side: THREE.DoubleSide,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
            });
            disk = new THREE.Mesh(diskGeo, diskMat);
            disk.rotation.x = Math.PI * 0.44;
            disk.rotation.y = 0.2;
            group.add(disk);

            // Vertical lensing arc halo
            const haloGeo = new THREE.TorusGeometry(body.radius * 1.18, body.radius * 0.06, 12, 48);
            const haloMat = new THREE.MeshBasicMaterial({
                color: 0xffb347,
                transparent: true,
                opacity: 0.55,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
            });
            photonHalo = new THREE.Mesh(haloGeo, haloMat);
            group.add(photonHalo);

            // Warm subtle aura
            const tex = createGlowTexture('#ff7b29');
            const sMat = new THREE.SpriteMaterial({
                map: tex,
                transparent: true,
                opacity: 0.35,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
            });
            glow = new THREE.Sprite(sMat);
            glow.scale.set(body.radius * 5.2, body.radius * 5.2, 1);
            group.add(glow);
        } else {
            const geo = new THREE.SphereGeometry(body.radius, 28, 28);
            const mat = isLuminous
                ? new THREE.MeshStandardMaterial({
                    color: body.color,
                    emissive: body.color,
                    emissiveIntensity: 0.85,
                    roughness: 0.35,
                    metalness: 0.1,
                })
                : new THREE.MeshStandardMaterial({
                    color: body.color,
                    roughness: 0.48,
                    metalness: 0.28,
                });
            mesh = new THREE.Mesh(geo, mat);
            group.add(mesh);

            if (isLuminous) {
                const tex = createGlowTexture(body.color);
                const sMat = new THREE.SpriteMaterial({
                    map: tex,
                    transparent: true,
                    opacity: 0.65,
                    blending: THREE.AdditiveBlending,
                    depthWrite: false,
                });
                glow = new THREE.Sprite(sMat);
                glow.scale.set(body.radius * 4.8, body.radius * 4.8, 1);
                group.add(glow);
            }
        }

        mesh.userData = { bodyId: body.id };

        // Selection ring (thin precision monochrome)
        const rGeo = new THREE.RingGeometry(body.radius * 1.48, body.radius * 1.60, 48);
        const rMat = new THREE.MeshBasicMaterial({
            color: this.theme === 'light' ? 0x111113 : 0xfafafa,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
        });
        const ring = new THREE.Mesh(rGeo, rMat);
        ring.visible = false;
        group.add(ring);

        // Reference ring (amber dashed-style outer halo for Minkowski frame)
        const refGeo = new THREE.RingGeometry(body.radius * 1.85, body.radius * 1.98, 40);
        const refMat = new THREE.MeshBasicMaterial({
            color: 0xf59e0b,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.78,
            depthWrite: false,
        });
        const refRing = new THREE.Mesh(refGeo, refMat);
        refRing.visible = false;
        group.add(refRing);

        // Trail line with per-vertex fade & drawRange (zero origin spike!)
        const trailPos = new Float32Array(this.maxTrailPts * 3);
        const trailCol = new Float32Array(this.maxTrailPts * 3);
        const trailGeo = new THREE.BufferGeometry();
        trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
        trailGeo.setAttribute('color', new THREE.BufferAttribute(trailCol, 3));
        trailGeo.setDrawRange(0, 0);
        const trailMat = new THREE.LineBasicMaterial({
            vertexColors: true,
            transparent: true,
            opacity: 0.85,
            depthWrite: false,
        });
        const trail = new THREE.Line(trailGeo, trailMat);

        return { group, mesh, ring, refRing, disk, photonHalo, glow, trail, trailPos, trailCol, trailGeo };
    }

    _disposeSceneObject(vp, obj) {
        vp.scene.remove(obj.group);
        vp.scene.remove(obj.trail);

        obj.mesh.geometry.dispose();
        obj.mesh.material.dispose();
        obj.ring.geometry.dispose();
        obj.ring.material.dispose();
        obj.refRing.geometry.dispose();
        obj.refRing.material.dispose();
        if (obj.disk) {
            obj.disk.geometry.dispose();
            obj.disk.material.dispose();
        }
        if (obj.photonHalo) {
            obj.photonHalo.geometry.dispose();
            obj.photonHalo.material.dispose();
        }
        if (obj.glow) {
            if (obj.glow.material.map) obj.glow.material.map.dispose();
            obj.glow.material.dispose();
        }
        obj.trailGeo.dispose();
        obj.trail.material.dispose();
    }

    addBody(body) {
        if (this.bodyVisuals.has(body.id)) this.removeBody(body);
        const sideObj = this._buildSceneObject(body);
        const isoObj = this._buildSceneObject(body);
        sideObj.group.position.set(body.px, body.py, body.pz);
        isoObj.group.position.set(body.px, body.py, body.pz);
        this.side.scene.add(sideObj.group, sideObj.trail);
        this.iso.scene.add(isoObj.group, isoObj.trail);

        this.bodyVisuals.set(body.id, {
            side: sideObj,
            iso: isoObj,
            mass: body.mass,
            radius: body.radius,
            isBH: body.isBH,
            color: body.color,
        });
    }

    removeBody(body) {
        const entry = this.bodyVisuals.get(body.id);
        if (!entry) return;
        this._disposeSceneObject(this.side, entry.side);
        this._disposeSceneObject(this.iso, entry.iso);
        this.bodyVisuals.delete(body.id);
    }

    rebuildBody(body) {
        this.removeBody(body);
        this.addBody(body);
    }

    clearAll() {
        for (const entry of this.bodyVisuals.values()) {
            this._disposeSceneObject(this.side, entry.side);
            this._disposeSceneObject(this.iso, entry.iso);
        }
        this.bodyVisuals.clear();
    }

    _updateTrail(obj, body, showTrails) {
        obj.trail.visible = showTrails;
        if (!showTrails || body.history.length < 2) {
            obj.trailGeo.setDrawRange(0, 0);
            return;
        }
        const h = body.history;
        const count = Math.min(h.length, this.maxTrailPts);
        const startIdx = h.length - count;
        const baseColor = new THREE.Color(body.isBH ? '#f59e0b' : body.color);
        if (this.theme === 'light' && !body.isBH) {
            const lum = 0.299 * baseColor.r + 0.587 * baseColor.g + 0.114 * baseColor.b;
            if (lum > 0.7) baseColor.multiplyScalar(0.55);
        }
        const fadeBg = new THREE.Color(this.theme === 'light' ? '#f6f6f3' : '#09090b');

        for (let k = 0; k < count; k++) {
            const pt = h[startIdx + k];
            const i3 = k * 3;
            obj.trailPos[i3] = pt.x;
            obj.trailPos[i3 + 1] = pt.y;
            obj.trailPos[i3 + 2] = pt.z;

            // Fade smoothly from tail (k=0) to head (k=count-1)
            const t = count > 1 ? k / (count - 1) : 1;
            const mixAmt = Math.pow(t, 1.5);
            obj.trailCol[i3] = fadeBg.r + (baseColor.r - fadeBg.r) * mixAmt;
            obj.trailCol[i3 + 1] = fadeBg.g + (baseColor.g - fadeBg.g) * mixAmt;
            obj.trailCol[i3 + 2] = fadeBg.b + (baseColor.b - fadeBg.b) * mixAmt;
        }
        obj.trailGeo.attributes.position.needsUpdate = true;
        obj.trailGeo.attributes.color.needsUpdate = true;
        obj.trailGeo.setDrawRange(0, count);
    }

    syncBodies(timeVal) {
        const selectedId = this.getSelectedId ? this.getSelectedId() : null;
        const refId = this.getRefId ? this.getRefId() : null;
        const showGrid = this.getShowGrid ? this.getShowGrid() : true;
        const showTrails = this.getShowTrails ? this.getShowTrails() : true;

        this.side.grid.visible = showGrid;
        this.iso.grid.visible = showGrid;

        // Ensure every physics body has a matching visual
        for (const body of this.physics.bodies) {
            let entry = this.bodyVisuals.get(body.id);
            if (!entry || entry.isBH !== body.isBH || Math.abs(entry.radius - body.radius) > 0.08) {
                this.addBody(body);
                entry = this.bodyVisuals.get(body.id);
            }
            const isSel = body.id === selectedId;
            const isRef = body.id === refId;

            for (const [vp, obj] of [[this.side, entry.side], [this.iso, entry.iso]]) {
                obj.group.position.set(body.px, body.py, body.pz);
                obj.ring.visible = isSel;
                obj.refRing.visible = isRef;
                if (isSel) obj.ring.lookAt(vp.cam.position);
                if (isRef) obj.refRing.lookAt(vp.cam.position);
                if (obj.disk) obj.disk.material.uniforms.uTime.value = timeVal;
                if (obj.photonHalo) obj.photonHalo.lookAt(vp.cam.position);
                this._updateTrail(obj, body, showTrails);
            }
        }

        // Camera follow selected body smoothly
        const follow = this.getFollowSelected ? this.getFollowSelected() : false;
        if (follow && selectedId) {
            const targetBody = this.physics.findBody(selectedId);
            if (targetBody) {
                this._lastFollowTarget.set(targetBody.px, targetBody.py, targetBody.pz);
                for (const vp of [this.side, this.iso]) {
                    const delta = this._lastFollowTarget.clone().sub(vp.controls.target).multiplyScalar(0.12);
                    vp.controls.target.add(delta);
                    vp.cam.position.add(delta);
                }
            }
        }
    }

    focusBody(body) {
        if (!body) return;
        const target = new THREE.Vector3(body.px, body.py, body.pz);
        for (const vp of [this.side, this.iso]) {
            const delta = target.clone().sub(vp.controls.target);
            vp.controls.target.copy(target);
            vp.cam.position.add(delta);
        }
    }

    resetCameras() {
        for (const vp of [this.side, this.iso]) {
            vp.controls.target.set(0, 0, 0);
            vp.cam.position.set(...vp.initialPos);
            vp.controls.update();
        }
    }

    setZoomDistance(dist) {
        for (const vp of [this.side, this.iso]) {
            const offset = vp.cam.position.clone().sub(vp.controls.target);
            if (offset.lengthSq() < 1e-4) offset.set(0, 0, 1);
            offset.normalize().multiplyScalar(dist);
            vp.cam.position.copy(vp.controls.target).add(offset);
        }
    }

    render(timeVal) {
        this.syncBodies(timeVal);
        this.side.controls.update();
        this.iso.controls.update();
        this.side.renderer.render(this.side.scene, this.side.cam);
        this.iso.renderer.render(this.iso.scene, this.iso.cam);
    }

    getCanvases() {
        return {
            '3d_side': this.side.renderer.domElement,
            '3d_iso': this.iso.renderer.domElement,
        };
    }
}
