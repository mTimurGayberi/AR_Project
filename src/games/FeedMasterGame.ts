import * as THREE from 'three';
import { BaseShootingGame, ActiveProjectile, ShootingTargetEntry } from '../core/BaseShootingGame';
import { soundManager } from '../utils/SoundManager';
import { uiManager } from '../ui/UIManager';

export interface FeedMasterConfig {
    maxAmmo?: number;
    requiredHits?: number;
    flightDelaySeconds?: number;
    minSpinSpeed?: number;
    maxSpinSpeed?: number;
}

/**
 * FeedMasterGame (Game 8 — Column 2: SHOOTING)
 *
 * Hilarious circus spinning-wheel timing mini-game:
 * - Master is strapped to a large upright spinning circus wheel 3m in front of the player.
 * - A fixed stationary aim reticle sits near 12 o'clock (slightly below the top wheel rim).
 * - No manual aiming needed: standing inside the green Start Zone reveals `[🍙 THROW SUSHI]`
 *   and automatically launches sushi straight toward the 12 o'clock aim point with a consistent
 *   flight travel delay (~0.44s), so the player must read the rotation and lead their timing!
 * - Goal: Feed Master 9 sushi rolls out of 12 total tries.
 * - Wheel spins slowly at the start and speeds up with every successful mouth hit!
 */
export class FeedMasterGame extends BaseShootingGame {
    // #region CONFIGURATION & WHEEL GEOMETRY CONSTANTS
    public readonly requiredHits: number;
    public readonly flightDelaySeconds: number;
    public readonly minSpinSpeed: number;
    public readonly maxSpinSpeed: number;

    private readonly wheelDistanceZ: number = -3.0;
    private readonly wheelCenterY: number = 1.48;
    private readonly wheelRadius: number = 0.94;
    private readonly mouthOrbitRadius: number = 0.60; // Near 12 o'clock, slightly below the 0.94m rim
    private readonly mouthHitRadius: number = 0.25;    // Generous, fun timing window on mobile
    // #endregion

    // #region 3D SCENE REFERENCES & STATE
    private wheelAssemblyGroup: THREE.Group = new THREE.Group();
    private wheelPivot: THREE.Group = new THREE.Group();
    private stuckSushiGroup: THREE.Group = new THREE.Group();
    private masterPlaceholderGroup: THREE.Group = new THREE.Group();
    private customMasterWrapper: THREE.Group = new THREE.Group();
    private mouthGroup: THREE.Group = new THREE.Group();
    private mouthCavityMesh!: THREE.Mesh;
    private mouthTongueMesh!: THREE.Mesh;
    private mouthRimMat!: THREE.MeshStandardMaterial;

    // Optional Custom Mattercraft GLB Asset Bindings (`master.glb` & `sushi.glb`)
    private rawMasterNode: any = null;
    private rawSushiNode: any = null;
    private rawFolderNode: any = null;
    private sushiTemplateObj: THREE.Object3D | null = null;
    private isCustomMasterApplied: boolean = false;
    private isCustomSushiReady: boolean = false;
    private assetScanTimer: number = 0;

    private aimReticleGroup: THREE.Group = new THREE.Group();
    private aimReticleRingMat!: THREE.MeshBasicMaterial;
    private aimReticleDotMat!: THREE.MeshBasicMaterial;

    private mouthTargetEntry: ShootingTargetEntry | null = null;
    private wheelAngle: number = 0; // Radians around +Z (decreases for clockwise spin)
    private currentSpinSpeed: number = 1.05;
    private chompAnimTimer: number = 0;
    private reticlePulseTime: number = 0;
    // #endregion

    constructor(config: FeedMasterConfig = {}) {
        super(
            'feed_master',
            'Feed the Master',
            'item_feed_master_gem',
            '🍙 Master’s Sushi Gem'
        );

        this.shootingMode = 'TAP';
        this.maxAmmo = config.maxAmmo ?? 12;
        this.requiredHits = config.requiredHits ?? 9;
        this.flightDelaySeconds = config.flightDelaySeconds ?? 0.44;
        this.minSpinSpeed = config.minSpinSpeed ?? 1.05;
        this.maxSpinSpeed = config.maxSpinSpeed ?? 3.15;

        this.remainingAmmo = this.maxAmmo;
        this.maxActiveProjectiles = 3;
        this.fireCooldown = 0.35;
        this.projectileLifetime = 2.0;
        this.gravity = 0.0; // Straight, consistent flight delay into the fixed 12-o'clock aim reticle
        this.projectileRadius = 0.065;
        this.targetLabelPlural = 'Sushi Fed';
        this.showScreenCrosshair = false; // Uses the 3D stationary reticle on the spinning wheel
        this.shootButtonLabel = '🍙 THROW SUSHI';
        this.currentSpinSpeed = this.minSpinSpeed;
    }

    protected override getRequiredHitsCount(): number {
        return this.requiredHits;
    }

    // #region LIFECYCLE & 3D PLACEHOLDER CONSTRUCTION
    public init(parentContainer: THREE.Group | THREE.Scene | any): void {
        this.addLighting();
        this.buildSpinningWheelArena();
        this.buildStationaryAimReticle();
        this.buildRewardGemNode(new THREE.Vector3(0, 1.25, -1.65));
        this.registerMouthTargetEntry();

        const targetParent = parentContainer?.element || parentContainer;
        if (targetParent && typeof targetParent.add === 'function') {
            targetParent.add(this.container);
        }

        console.log('[FeedMasterGame] Initialized Spinning Wheel Sushi Timing Game.');
    }

    private addLighting(): void {
        const ambient = new THREE.AmbientLight(0xffffff, 1.45);
        this.container.add(ambient);

        const dirLight = new THREE.DirectionalLight(0xffffff, 1.65);
        dirLight.position.set(1.5, 5.5, 4.0);
        this.container.add(dirLight);
    }

    private buildSpinningWheelArena(): void {
        this.wheelAssemblyGroup.name = 'FeedMaster_WheelArena';
        this.targetsGroup.add(this.wheelAssemblyGroup);

        // 1. Sturdy A-Frame Wooden Circus Stand resting cleanly on y = 0
        const woodMat = new THREE.MeshStandardMaterial({
            color: 0x7c4a21,
            roughness: 0.75,
            metalness: 0.08
        });
        const darkWoodMat = new THREE.MeshStandardMaterial({
            color: 0x4b2c12,
            roughness: 0.8
        });

        const baseBar = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.10, 0.65), darkWoodMat);
        baseBar.position.set(0, 0.05, this.wheelDistanceZ - 0.16);
        this.wheelAssemblyGroup.add(baseBar);

        const legHeight = this.wheelCenterY + 0.12;
        const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.11, legHeight, 0.12), woodMat);
        leftLeg.position.set(-0.42, legHeight * 0.5, this.wheelDistanceZ - 0.16);
        leftLeg.rotation.z = -0.22;
        this.wheelAssemblyGroup.add(leftLeg);

        const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.11, legHeight, 0.12), woodMat);
        rightLeg.position.set(0.42, legHeight * 0.5, this.wheelDistanceZ - 0.16);
        rightLeg.rotation.z = 0.22;
        this.wheelAssemblyGroup.add(rightLeg);

        // Center axle hub behind wheel
        const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 0.24, 16), darkWoodMat);
        axle.rotation.x = Math.PI / 2;
        axle.position.set(0, this.wheelCenterY, this.wheelDistanceZ - 0.10);
        this.wheelAssemblyGroup.add(axle);

        // 2. Spinning Wheel Pivot positioned at (0, wheelCenterY, wheelDistanceZ)
        this.wheelPivot.name = 'FeedMaster_WheelPivot';
        this.wheelPivot.position.set(0, this.wheelCenterY, this.wheelDistanceZ);
        this.wheelAssemblyGroup.add(this.wheelPivot);

        // Circus Striped Wheel Disc facing +Z
        const wheelTex = this.createCircusWheelTexture();
        const discGeo = new THREE.CylinderGeometry(this.wheelRadius, this.wheelRadius, 0.08, 36);
        const rimMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.5, metalness: 0.2 });
        const frontFaceMat = new THREE.MeshStandardMaterial({ map: wheelTex, roughness: 0.55 });
        const backFaceMat = new THREE.MeshStandardMaterial({ color: 0x5c3416, roughness: 0.8 });
        // CylinderGeometry material order: [side, top (+Y -> becomes +Z after rotX=+PI/2), bottom (-Y)]
        const wheelDisc = new THREE.Mesh(discGeo, [rimMat, frontFaceMat, backFaceMat]);
        wheelDisc.rotation.x = Math.PI / 2;
        this.wheelPivot.add(wheelDisc);

        // Outer golden decorative rim ring
        const outerRimGeo = new THREE.TorusGeometry(this.wheelRadius, 0.04, 12, 42);
        const outerRimMat = new THREE.MeshStandardMaterial({
            color: 0xf59e0b,
            emissive: 0x78350f,
            emissiveIntensity: 0.25,
            roughness: 0.3,
            metalness: 0.5
        });
        const outerRim = new THREE.Mesh(outerRimGeo, outerRimMat);
        outerRim.position.z = 0.03;
        this.wheelPivot.add(outerRim);

        // Group for missed sushi splats that stick & spin with the wheel
        this.stuckSushiGroup.name = 'FeedMaster_StuckSushi';
        this.wheelPivot.add(this.stuckSushiGroup);

        // 3. Master Placeholder strapped onto the wheel (head & mouth near 12 o'clock!)
        this.buildMasterPlaceholderOnWheel();
    }

    private createCircusWheelTexture(): THREE.CanvasTexture {
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (ctx) {
            const cx = size / 2;
            const cy = size / 2;
            const r = size / 2;
            const segments = 12;

            for (let i = 0; i < segments; i++) {
                const startAngle = (i / segments) * Math.PI * 2;
                const endAngle = ((i + 1) / segments) * Math.PI * 2;
                ctx.beginPath();
                ctx.moveTo(cx, cy);
                ctx.arc(cx, cy, r, startAngle, endAngle);
                ctx.closePath();
                ctx.fillStyle = i % 2 === 0 ? '#fef3c7' : '#dc2626';
                ctx.fill();
            }

            // Inner wooden ring & orbit guide track for visual polish
            ctx.beginPath();
            ctx.arc(cx, cy, r * 0.64, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(120, 53, 15, 0.35)';
            ctx.lineWidth = 6;
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(cx, cy, r * 0.16, 0, Math.PI * 2);
            ctx.fillStyle = '#92400e';
            ctx.fill();
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 6;
            ctx.stroke();
        }
        const tex = new THREE.CanvasTexture(canvas);
        tex.needsUpdate = true;
        return tex;
    }

    private buildMasterPlaceholderOnWheel(): void {
        const masterGroup = this.masterPlaceholderGroup;
        masterGroup.name = 'FeedMaster_MasterPlaceholder';
        masterGroup.position.set(0, 0, 0.05);
        this.wheelPivot.add(masterGroup);

        // Separate wrapper for custom Master GLB model (hidden until bound)
        this.customMasterWrapper.name = 'FeedMaster_CustomMasterGLB';
        this.customMasterWrapper.visible = false;
        this.wheelPivot.add(this.customMasterWrapper);

        const skinMat = new THREE.MeshStandardMaterial({ color: 0xfed7aa, roughness: 0.6 });
        const giMat = new THREE.MeshStandardMaterial({ color: 0xfffbf3, roughness: 0.7 });
        const beltMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.5 });
        const strapMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.8 });
        const beardMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 });
        const headbandMat = new THREE.MeshStandardMaterial({ color: 0xeb3d34, roughness: 0.4 });

        // Torso (Martial Arts Gi)
        const torso = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.54, 0.12), giMat);
        torso.position.set(0, 0.08, 0.02);
        masterGroup.add(torso);

        // Black Belt
        const belt = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.08, 0.14), beltMat);
        belt.position.set(0, -0.05, 0.025);
        masterGroup.add(belt);

        // Outstretched Arms strapped to the wheel
        const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.09), giMat);
        leftArm.position.set(-0.36, 0.22, 0.02);
        leftArm.rotation.z = 0.28;
        masterGroup.add(leftArm);

        const rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.09), giMat);
        rightArm.position.set(0.36, 0.22, 0.02);
        rightArm.rotation.z = -0.28;
        masterGroup.add(rightArm);

        // Spread Legs strapped to the bottom half
        const leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.46, 0.10), giMat);
        leftLeg.position.set(-0.18, -0.40, 0.02);
        leftLeg.rotation.z = -0.22;
        masterGroup.add(leftLeg);

        const rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.46, 0.10), giMat);
        rightLeg.position.set(0.18, -0.40, 0.02);
        rightLeg.rotation.z = 0.22;
        masterGroup.add(rightLeg);

        // Wrist & ankle leather straps (classic circus wheel look!)
        const strapPositions: Array<[number, number]> = [
            [-0.48, 0.26], [0.48, 0.26],
            [-0.22, -0.52], [0.22, -0.52]
        ];
        for (let i = 0; i < strapPositions.length; i++) {
            const strap = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.15, 0.12), strapMat);
            strap.position.set(strapPositions[i][0], strapPositions[i][1], 0.03);
            masterGroup.add(strap);
        }

        // Head positioned so Mouth sits right at y = +mouthOrbitRadius (0.60m, near 12 o'clock!)
        const headCenterY = this.mouthOrbitRadius + 0.07;
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 20), skinMat);
        head.scale.set(1.0, 1.05, 0.65);
        head.position.set(0, headCenterY, 0.04);
        masterGroup.add(head);

        // Red Hachimaki Headband
        const headband = new THREE.Mesh(new THREE.TorusGeometry(0.20, 0.032, 10, 24), headbandMat);
        headband.rotation.x = Math.PI / 2;
        headband.position.set(0, headCenterY + 0.11, 0.04);
        masterGroup.add(headband);

        // Eyes
        const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111827 });
        const leftEye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 10), eyeMat);
        leftEye.position.set(-0.07, headCenterY + 0.05, 0.17);
        masterGroup.add(leftEye);

        const rightEye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 10), eyeMat);
        rightEye.position.set(0.07, headCenterY + 0.05, 0.17);
        masterGroup.add(rightEye);

        // Sensei Mustache framing the mouth
        const leftStache = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.035, 0.03), beardMat);
        leftStache.position.set(-0.09, this.mouthOrbitRadius + 0.055, 0.175);
        leftStache.rotation.z = 0.25;
        masterGroup.add(leftStache);

        const rightStache = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.035, 0.03), beardMat);
        rightStache.position.set(0.09, this.mouthOrbitRadius + 0.055, 0.175);
        rightStache.rotation.z = -0.25;
        masterGroup.add(rightStache);

        // TARGET: Big Open Mouth right at (0, mouthOrbitRadius, 0.20) on wheelPivot so it stays active even when Master GLB replaces placeholder
        this.mouthGroup.name = 'FeedMaster_MouthTarget';
        this.mouthGroup.position.set(0, this.mouthOrbitRadius, 0.20);
        this.wheelPivot.add(this.mouthGroup);

        // Dark open mouth cavity (hidden when custom 3D Master GLB is loaded so his real face shows!)
        this.mouthCavityMesh = new THREE.Mesh(
            new THREE.CircleGeometry(0.115, 24),
            new THREE.MeshBasicMaterial({ color: 0x3b0712 })
        );
        this.mouthCavityMesh.position.z = 0.01;
        this.mouthGroup.add(this.mouthCavityMesh);

        // Cute tongue inside mouth (hidden when custom 3D Master GLB is loaded)
        this.mouthTongueMesh = new THREE.Mesh(
            new THREE.CircleGeometry(0.06, 16),
            new THREE.MeshBasicMaterial({ color: 0xf43f5e })
        );
        this.mouthTongueMesh.position.set(0, -0.045, 0.014);
        this.mouthGroup.add(this.mouthTongueMesh);

        // Glowing target lip ring around Master's mouth so it is unmistakable while spinning!
        this.mouthRimMat = new THREE.MeshStandardMaterial({
            color: 0xfbbf24,
            emissive: 0xf59e0b,
            emissiveIntensity: 0.75,
            roughness: 0.25
        });
        const mouthRim = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.022, 12, 28), this.mouthRimMat);
        mouthRim.position.z = 0.018;
        this.mouthGroup.add(mouthRim);
    }

    // #region CUSTOM MATTERCRAFT 3D GLB ASSET BINDINGS (`master.glb` & `sushi.glb`)
    /**
     * Binds custom Mattercraft 3D GLB models when dragged into the scene or `Game_8_FeedMaster` folder:
     * - `master.glb` (or `sensei.glb`) -> 3D Master figure strapped to the spinning wheel
     * - `sushi.glb` (or `maki.glb`) -> 3D Sushi roll projectile & wheel splats
     * Falls back cleanly to procedural placeholders if not present yet.
     */
    public bindCustomSceneNodes(nodes: {
        masterTemplate?: THREE.Object3D | any;
        sushiTemplate?: THREE.Object3D | any;
        gameFolder?: THREE.Object3D | any;
    }): void {
        this.rawMasterNode = nodes.masterTemplate || null;
        this.rawSushiNode = nodes.sushiTemplate || null;
        this.rawFolderNode = nodes.gameFolder || null;

        this.tryApplyCustomAssets();

        if (nodes.masterTemplate?.loaded && typeof nodes.masterTemplate.loaded.then === 'function') {
            nodes.masterTemplate.loaded.then(() => this.tryApplyCustomAssets());
        }
        if (nodes.sushiTemplate?.loaded && typeof nodes.sushiTemplate.loaded.then === 'function') {
            nodes.sushiTemplate.loaded.then(() => this.tryApplyCustomAssets());
        }
    }

    private hasMeshGeometry(obj: THREE.Object3D | null | undefined): boolean {
        if (!obj) return false;
        let found = false;
        obj.traverse((child: any) => {
            if (child.isMesh) found = true;
        });
        return found;
    }

    private tryApplyCustomAssets(): void {
        const folderObj: THREE.Object3D | null = this.rawFolderNode?.element || this.rawFolderNode || null;

        // 0. Scan inside Game_8_FeedMaster folder children if nodes weren't found at top-level sceneNodes
        if (folderObj && (!this.rawMasterNode || !this.rawSushiNode)) {
            for (let i = 0; i < folderObj.children.length; i++) {
                const child = folderObj.children[i];
                if (child === this.container) continue;
                const lowerName = (child.name || '').toLowerCase();
                if (!this.rawMasterNode && (lowerName.indexOf('master') !== -1 || lowerName.indexOf('sensei') !== -1)) {
                    this.rawMasterNode = child;
                } else if (
                    !this.rawSushiNode &&
                    (lowerName.indexOf('sushi') !== -1 || lowerName.indexOf('maki') !== -1 || lowerName.indexOf('roll') !== -1)
                ) {
                    this.rawSushiNode = child;
                }
            }
        }

        // 1. Bind custom `sushi.glb` for thrown projectiles & splats
        if (!this.isCustomSushiReady && this.rawSushiNode) {
            const candidateObj: THREE.Object3D = this.rawSushiNode?.element || this.rawSushiNode;
            if (this.hasMeshGeometry(candidateObj)) {
                this.sushiTemplateObj = candidateObj;
                this.isCustomSushiReady = true;

                candidateObj.visible = false;
                if (this.rawSushiNode?.visible && typeof this.rawSushiNode.visible === 'object') {
                    this.rawSushiNode.visible.value = false;
                }
                console.log('[FeedMasterGame] Bound custom sushi.glb projectile model!');
            }
        }

        // 2. Bind custom `master.glb` onto the spinning wheel, auto-scaled so his mouth aligns with `y = +mouthOrbitRadius` (12 o'clock)
        if (!this.isCustomMasterApplied && this.rawMasterNode) {
            const masterObj: THREE.Object3D = this.rawMasterNode?.element || this.rawMasterNode;
            if (this.hasMeshGeometry(masterObj)) {
                this.isCustomMasterApplied = true;

                // Hide the static template sitting in the Mattercraft hierarchy
                masterObj.visible = false;
                if (this.rawMasterNode?.visible && typeof this.rawMasterNode.visible === 'object') {
                    this.rawMasterNode.visible.value = false;
                }

                // Clear any previous custom clone
                while (this.customMasterWrapper.children.length > 0) {
                    this.customMasterWrapper.remove(this.customMasterWrapper.children[0]);
                }

                const clone = masterObj.clone(true);
                clone.visible = true;
                clone.position.set(0, 0, 0);
                clone.rotation.set(0, 0, 0);
                clone.scale.set(1, 1, 1);
                clone.traverse((c: any) => {
                    c.visible = true;
                });

                // Measure natural bounding box so we scale Master to ~1.56m tall inside the 1.88m diameter wheel
                clone.updateMatrixWorld(true);
                const rawBox = new THREE.Box3().setFromObject(clone);
                const rawSize = new THREE.Vector3();
                rawBox.getSize(rawSize);

                const desiredHeight = 1.56;
                if (rawSize.y > 0.001) {
                    const scaleFactor = desiredHeight / rawSize.y;
                    clone.scale.multiplyScalar(scaleFactor);
                }

                // Re-measure scaled box and align:
                // - Centered horizontally (X = 0)
                // - Back resting neatly against the front face of the wheel (minZ -> +0.05)
                // - Mouth (~86% of standing height) aligned right at `y = +this.mouthOrbitRadius` (+0.60m)
                clone.updateMatrixWorld(true);
                const scaledBox = new THREE.Box3().setFromObject(clone);
                const scaledSize = new THREE.Vector3();
                const scaledCenter = new THREE.Vector3();
                scaledBox.getSize(scaledSize);
                scaledBox.getCenter(scaledCenter);

                const estimatedMouthLocalY = scaledBox.min.y + scaledSize.y * 0.86;
                const offsetX = -scaledCenter.x;
                const offsetY = this.mouthOrbitRadius - estimatedMouthLocalY;
                const offsetZ = 0.05 - scaledBox.min.z;

                clone.position.set(offsetX, offsetY, offsetZ);
                this.customMasterWrapper.add(clone);
                this.customMasterWrapper.visible = true;

                // Hide procedural body & cartoon mouth cavity, keeping the glowing target ring right over his 3D face!
                this.masterPlaceholderGroup.visible = false;
                if (this.mouthCavityMesh) this.mouthCavityMesh.visible = false;
                if (this.mouthTongueMesh) this.mouthTongueMesh.visible = false;

                // Place the glowing mouth ring slightly in front of Master's 3D face
                const frontFaceZ = Math.min(0.36, Math.max(0.18, scaledSize.z + 0.04));
                this.mouthGroup.position.set(0, this.mouthOrbitRadius, frontFaceZ);

                console.log('[FeedMasterGame] Bound custom master.glb model onto spinning wheel!');
            }
        }
    }
    // #endregion

    /**
     * Builds the FIXED stationary aim reticle near 12 o'clock (slightly below the top wheel rim).
     * Every sushi shot flies straight into this exact spot after `flightDelaySeconds`!
     */
    private buildStationaryAimReticle(): void {
        this.aimReticleGroup.name = 'FeedMaster_StationaryAimReticle';
        this.aimReticleGroup.position.set(
            0,
            this.wheelCenterY + this.mouthOrbitRadius,
            this.wheelDistanceZ + 0.24
        );
        this.targetsGroup.add(this.aimReticleGroup);

        this.aimReticleRingMat = new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.92
        });
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.175, 32), this.aimReticleRingMat);
        this.aimReticleGroup.add(ring);

        // 4 crosshair ticks
        const tickOffsets: Array<[number, number, number]> = [
            [0, 0.21, 0],
            [0, -0.21, 0],
            [0.21, 0, Math.PI / 2],
            [-0.21, 0, Math.PI / 2]
        ];
        for (let i = 0; i < tickOffsets.length; i++) {
            const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.026, 0.09), this.aimReticleRingMat);
            tick.position.set(tickOffsets[i][0], tickOffsets[i][1], 0.002);
            tick.rotation.z = tickOffsets[i][2];
            this.aimReticleGroup.add(tick);
        }

        this.aimReticleDotMat = new THREE.MeshBasicMaterial({
            color: 0xef4444,
            transparent: true,
            opacity: 0.95
        });
        const centerDot = new THREE.Mesh(new THREE.CircleGeometry(0.026, 16), this.aimReticleDotMat);
        centerDot.position.z = 0.004;
        this.aimReticleGroup.add(centerDot);
    }

    private registerMouthTargetEntry(): void {
        this.targets = [];
        this.mouthTargetEntry = {
            id: 0,
            mesh: this.mouthGroup,
            centerLocalPos: new THREE.Vector3(0, this.wheelCenterY + this.mouthOrbitRadius, this.wheelDistanceZ + 0.18),
            hitRadius: this.mouthHitRadius,
            isHit: false,
            distanceRing: 'MID'
        };
        this.targets.push(this.mouthTargetEntry);
    }
    // #endregion

    // #region AUTO-AIM FORWARD LAUNCH (NO CAMERA AIMING REQUIRED!) & SUSHI MESH
    /**
     * Overrides BaseShootingGame launch kinematics:
     * Always fires straight toward the fixed 12-o'clock aim reticle on the spinning wheel
     * with an exact `flightDelaySeconds` travel time regardless of where the player is looking!
     */
    protected override computeLaunchKinematics(_speed: number): { spawnLocal: THREE.Vector3; velocityLocal: THREE.Vector3 } | null {
        const spawnLocal = new THREE.Vector3(0, 1.32, -0.35);

        if (this.camera) {
            this.updatePlayerLocalPositionFromCamera();
            spawnLocal.set(
                this.tempLocalPos.x,
                Math.max(0.85, this.tempLocalPos.y - 0.18),
                this.tempLocalPos.z - 0.30
            );
        }

        const aimTargetLocal = new THREE.Vector3(
            0,
            this.wheelCenterY + this.mouthOrbitRadius,
            this.wheelDistanceZ + 0.16
        );

        const velocityLocal = aimTargetLocal.sub(spawnLocal).divideScalar(this.flightDelaySeconds);
        return { spawnLocal, velocityLocal };
    }

    /**
     * Spawns the custom `sushi.glb` clone when bound in Mattercraft, or falls back to the procedural Maki Sushi Roll.
     */
    protected override createProjectileMesh(): THREE.Object3D {
        if (this.isCustomSushiReady && this.sushiTemplateObj) {
            const wrapper = new THREE.Group();
            wrapper.name = 'ThrownSushiGLBProjectile';

            const clone = this.sushiTemplateObj.clone(true);
            clone.visible = true;
            clone.position.set(0, 0, 0);
            clone.rotation.set(0, 0, 0);
            clone.traverse((c: any) => {
                c.visible = true;
            });

            // Auto-normalize sushi scale to ~0.15m diameter so it's clearly visible flying across 3m in AR
            const box = new THREE.Box3().setFromObject(clone);
            const size = new THREE.Vector3();
            box.getSize(size);
            const maxDim = Math.max(size.x, size.y, size.z);
            if (maxDim > 0.001) {
                clone.scale.multiplyScalar(0.15 / maxDim);
            }

            const centeredBox = new THREE.Box3().setFromObject(clone);
            const center = new THREE.Vector3();
            centeredBox.getCenter(center);
            clone.position.sub(center);

            // Tilt so the top salmon/rice cross-section faces the player while flying
            wrapper.rotation.x = Math.PI / 2;
            wrapper.add(clone);
            return wrapper;
        }

        const sushiGroup = new THREE.Group();

        // Dark green-black Nori seaweed outer band
        const nori = new THREE.Mesh(
            new THREE.CylinderGeometry(0.072, 0.072, 0.085, 18),
            new THREE.MeshStandardMaterial({ color: 0x0f291e, roughness: 0.75 })
        );
        sushiGroup.add(nori);

        // White Sushi Rice core slightly protruding top & bottom
        const rice = new THREE.Mesh(
            new THREE.CylinderGeometry(0.064, 0.064, 0.094, 18),
            new THREE.MeshStandardMaterial({ color: 0xfffbf3, roughness: 0.5 })
        );
        sushiGroup.add(rice);

        // Bright Salmon filling in center
        const salmon = new THREE.Mesh(
            new THREE.CylinderGeometry(0.032, 0.032, 0.10, 14),
            new THREE.MeshStandardMaterial({
                color: 0xf97316,
                emissive: 0xea580c,
                emissiveIntensity: 0.25,
                roughness: 0.35
            })
        );
        salmon.position.set(-0.012, 0, 0.008);
        sushiGroup.add(salmon);

        // Bright Avocado accent beside salmon
        const avocado = new THREE.Mesh(
            new THREE.CylinderGeometry(0.020, 0.020, 0.10, 12),
            new THREE.MeshStandardMaterial({ color: 0x84cc16, roughness: 0.4 })
        );
        avocado.position.set(0.022, 0, -0.010);
        sushiGroup.add(avocado);

        // Tilt so the colorful sushi cross-section faces the player while flying
        sushiGroup.rotation.x = Math.PI / 2;
        return sushiGroup;
    }

    /**
     * Spawns a squashed sushi splat attached directly to the spinning wheel when a shot misses Master's mouth!
     */
    private attachMissedSushiSplatToWheel(impactContainerLocal: THREE.Vector3): void {
        const dx = impactContainerLocal.x;
        const dy = impactContainerLocal.y - this.wheelCenterY;

        // Rotate container-local offset by -wheelAngle to convert into wheelPivot's rotating local frame
        const cosA = Math.cos(-this.wheelAngle);
        const sinA = Math.sin(-this.wheelAngle);
        const localX = dx * cosA - dy * sinA;
        const localY = dx * sinA + dy * cosA;

        const splat = this.createProjectileMesh();
        splat.scale.set(1.25, 0.35, 1.25); // Squashed flat onto the wheel!
        splat.position.set(localX, localY, 0.075);
        this.stuckSushiGroup.add(splat);
    }

    private clearStuckSushiSplats(): void {
        while (this.stuckSushiGroup.children.length > 0) {
            const child = this.stuckSushiGroup.children[0];
            this.stuckSushiGroup.remove(child);
            child.traverse((obj: any) => {
                if (obj.isMesh) {
                    if (obj.geometry) obj.geometry.dispose();
                    if (Array.isArray(obj.material)) {
                        obj.material.forEach((m: any) => m.dispose());
                    } else if (obj.material) {
                        obj.material.dispose();
                    }
                }
            });
        }
    }
    // #endregion

    // #region TIMING HIT CHECK, SPINNING WHEEL UPDATE & SPEED PROGRESSION
    private computeCurrentSpinSpeed(): number {
        if (this.requiredHits <= 1) return this.maxSpinSpeed;
        const progress = Math.min(1, Math.max(0, this.hitsCount / (this.requiredHits - 1)));
        // Smooth progressive acceleration from slow start to fast finish!
        return this.minSpinSpeed + (this.maxSpinSpeed - this.minSpinSpeed) * Math.pow(progress, 1.15);
    }

    private getMouthContainerLocalPos(out: THREE.Vector3): THREE.Vector3 {
        const mouthX = -Math.sin(this.wheelAngle) * this.mouthOrbitRadius;
        const mouthY = this.wheelCenterY + Math.cos(this.wheelAngle) * this.mouthOrbitRadius;
        out.set(mouthX, mouthY, this.wheelDistanceZ + 0.16);
        return out;
    }

    /**
     * Evaluate hit ONLY when the flying sushi reaches the wheel plane (around `flightDelaySeconds`),
     * checking 2D alignment between the sushi and Master's spinning mouth!
     */
    protected override checkProjectileTargetHit(proj: ActiveProjectile, target: ShootingTargetEntry): boolean {
        const reachedWheelPlane =
            proj.age >= this.flightDelaySeconds * 0.90 ||
            proj.mesh.position.z <= this.wheelDistanceZ + 0.22;

        if (!reachedWheelPlane) return false;

        const dx = proj.mesh.position.x - target.centerLocalPos.x;
        const dy = proj.mesh.position.y - target.centerLocalPos.y;
        const dist2D = Math.sqrt(dx * dx + dy * dy);
        return dist2D <= target.hitRadius + proj.hitRadius;
    }

    /**
     * Master's mouth stays visible for all 9 hits!
     * Each hit speeds up the wheel and plays a happy chomp animation; hit 9 spawns the Reward Gem.
     */
    protected override handleTargetHit(_target: ShootingTargetEntry): void {
        this.hitsCount++;
        this.chompAnimTimer = 0.36;
        this.currentSpinSpeed = this.computeCurrentSpinSpeed();
        this.refreshAmmoBadgeText();

        soundManager.playSimonTone(this.hitsCount % 4, false);
        this.vibrate(65);

        if (this.hitsCount >= this.requiredHits) {
            this.clearActiveProjectiles();
            this.phase = 'REWARD_READY';
            this.shootingZone.setVisible(false);
            this.aimReticleGroup.visible = false;
            this.updateShootingUIVisibility();
            this.gemWrapper.visible = true;
            soundManager.startOrbLoop();
            this.vibrate([120, 60, 160]);
            uiManager.shootingUI.showAllTargetsCleared(this.requiredHits, this.targetLabelPlural);
        } else {
            uiManager.shootingUI.showFeedMasterHit(this.hitsCount, this.requiredHits);
        }
    }

    protected override onShootingUpdate(deltaTime: number): void {
        // 0. Retry async GLB detection every 0.5s until custom Master & Sushi models finish loading (if provided)
        if ((!this.isCustomMasterApplied && this.rawMasterNode) || (!this.isCustomSushiReady && this.rawSushiNode) || (this.rawFolderNode && (!this.isCustomMasterApplied || !this.isCustomSushiReady))) {
            this.assetScanTimer += deltaTime;
            if (this.assetScanTimer >= 0.5) {
                this.assetScanTimer = 0;
                this.tryApplyCustomAssets();
            }
        }

        // 1. Spin the wheel smoothly (slowly stops when won/ready)
        if (this.phase === 'ACTIVE_SHOOTING' || this.phase === 'WAITING_AT_START_ZONE') {
            const activeSpeed = this.phase === 'ACTIVE_SHOOTING' ? this.currentSpinSpeed : this.minSpinSpeed * 0.65;
            this.wheelAngle -= activeSpeed * deltaTime; // Clockwise spin
            this.wheelPivot.rotation.z = this.wheelAngle;
        } else if (this.phase === 'REWARD_READY' || this.phase === 'WON') {
            // Gently return Master upright to celebrate!
            const targetAngle = Math.round(this.wheelAngle / (Math.PI * 2)) * (Math.PI * 2);
            this.wheelAngle += (targetAngle - this.wheelAngle) * Math.min(1, deltaTime * 3.5);
            this.wheelPivot.rotation.z = this.wheelAngle;
        }

        // 2. Sync Master's mouth position for hit detection
        if (this.mouthTargetEntry) {
            this.getMouthContainerLocalPos(this.mouthTargetEntry.centerLocalPos);
        }

        // 3. Spin flying sushi rolls & handle MISSED shots that reached the wheel plane without hitting the mouth
        for (let i = this.projectiles.length - 1; i >= 0; i--) {
            const proj = this.projectiles[i];
            proj.mesh.rotation.z += deltaTime * 9.0;

            if (proj.age >= this.flightDelaySeconds || proj.mesh.position.z <= this.wheelDistanceZ + 0.12) {
                // Reached the wheel and didn't trigger mouth hit -> SPLAT on wheel!
                this.attachMissedSushiSplatToWheel(proj.mesh.position);
                this.destroyProjectileAtIndex(i, true);
                this.refreshShootButtonVisualState();

                soundManager.playWallCollision();
                this.vibrate(90);

                if (this.phase === 'ACTIVE_SHOOTING') {
                    const hitsStillNeeded = this.requiredHits - this.hitsCount;
                    if (this.remainingAmmo + this.projectiles.length < hitsStillNeeded) {
                        this.handleOutOfAmmoFailure();
                    } else {
                        uiManager.shootingUI.showFeedMasterMiss(this.remainingAmmo);
                    }
                }
            }
        }

        // 4. Mouth Chomp & Glow Animation on Successful Feed
        if (this.chompAnimTimer > 0) {
            this.chompAnimTimer = Math.max(0, this.chompAnimTimer - deltaTime);
            const chompPhase = Math.sin((this.chompAnimTimer / 0.36) * Math.PI);
            const s = 1.0 + chompPhase * 0.45;
            this.mouthGroup.scale.set(s, s * (1.0 - chompPhase * 0.35), 1.0);
            if (this.mouthRimMat) {
                this.mouthRimMat.color.setHex(0x22c55e);
                this.mouthRimMat.emissive.setHex(0x16a34a);
                this.mouthRimMat.emissiveIntensity = 1.2;
            }
        } else {
            this.mouthGroup.scale.set(1, 1, 1);
            if (this.mouthRimMat) {
                this.mouthRimMat.color.setHex(0xfbbf24);
                this.mouthRimMat.emissive.setHex(0xf59e0b);
                this.mouthRimMat.emissiveIntensity = 0.75;
            }
        }

        // 5. Stationary 12-o'clock Aim Reticle visual feedback
        if (this.aimReticleGroup.visible && this.mouthTargetEntry) {
            this.reticlePulseTime += deltaTime;
            const aimX = 0;
            const aimY = this.wheelCenterY + this.mouthOrbitRadius;
            const distToAim = Math.hypot(
                this.mouthTargetEntry.centerLocalPos.x - aimX,
                this.mouthTargetEntry.centerLocalPos.y - aimY
            );
            const isMouthAligned = distToAim <= this.mouthHitRadius;

            if (isMouthAligned) {
                this.aimReticleRingMat.color.setHex(0x22c55e);
                this.aimReticleDotMat.color.setHex(0x4ade80);
                this.aimReticleGroup.scale.set(1.12, 1.12, 1.0);
            } else {
                const pulse = 1.0 + Math.sin(this.reticlePulseTime * 5.0) * 0.05;
                this.aimReticleRingMat.color.setHex(0x38bdf8);
                this.aimReticleDotMat.color.setHex(0xef4444);
                this.aimReticleGroup.scale.set(pulse, pulse, 1.0);
            }
        }
    }
    // #endregion

    // #region RESTART & WIN HOOKS
    protected override onShootingTrialStartedInZone(): void {
        uiManager.shootingUI.showFeedMasterStart(this.maxAmmo, this.requiredHits);
    }

    public override restartTrial(): void {
        this.clearActiveProjectiles();
        this.clearStuckSushiSplats();

        this.isTrialWon = false;
        this.remainingAmmo = this.maxAmmo;
        this.hitsCount = 0;
        this.chompAnimTimer = 0;
        this.currentSpinSpeed = this.minSpinSpeed;
        // Start Master slightly before 12 o'clock (around 9 o'clock) so the player sees him rotating toward the reticle!
        this.wheelAngle = Math.PI * 0.55;
        this.wheelPivot.rotation.z = this.wheelAngle;

        if (this.mouthTargetEntry) {
            this.mouthTargetEntry.isHit = false;
            this.getMouthContainerLocalPos(this.mouthTargetEntry.centerLocalPos);
        }

        this.aimReticleGroup.visible = true;
        this.collectible.reset();
        this.gemWrapper.visible = false;
        this.refreshAmmoBadgeText();

        if (!this.isPlaced) {
            this.phase = 'WAITING_FOR_PLACEMENT';
            this.stopTimer();
            this.updateShootingUIVisibility();
            this.syncRestartAvailability(true);
            return;
        }

        // Gate start behind the fixed green Start Zone at (0,0,0)
        this.enterStartZoneGateOrBeginShooting();
    }

    public override onWin(): void {
        super.onWin();
        uiManager.shootingUI.showFeedMasterVictory();
    }
    // #endregion
}
