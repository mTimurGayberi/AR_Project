import * as THREE from 'three';
import { BaseShootingGame, ActiveProjectile, ShootingTargetEntry } from '../core/BaseShootingGame';
import { soundManager } from '../utils/SoundManager';
import { uiManager } from '../ui/UIManager';

export interface MockersConfig {
    maxAmmo?: number; // Number of rings/projectiles (default: 10)
}

interface StickTargetSpec {
    posX: number;
    posZ: number;
    poleHeight: number;
    ring: 'NEAR' | 'MID' | 'FAR';
    colorHex: number;
}

interface AttachedRingAnimation {
    ringMesh: THREE.Object3D;
    targetY: number;
}

/**
 * MockersGame
 * 
 * Column 2 (SHOOTING) — Game #5: "Mockers Game" (Hold-to-Charge Ring Toss / Candle Stick Game).
 * Inherits non-linear charge accumulation (`minCharge = 0` .. `maxCharge = 100`, `currentCharge`),
 * live 3D trajectory curve preview, and camera look-direction aiming from `BaseShootingGame`.
 * 
 * Gameplay:
 * - 3 Sticks (Candle Poles) are visible simultaneously in front of the player at Near (-1.45m),
 *   Mid (-2.25m), and Far (-3.05m) distances, slightly offset left and right along the player's view line.
 * - Aim with your phone's look direction.
 * - Press and HOLD `[🎯 SHOOT]` to accumulate shooting intensity (`0` -> `100` along a smooth non-linear curve);
 *   as charge increases, the translucent 3D trajectory curve stretches out and goes straighter!
 * - Release `[🎯 SHOOT]` to throw a 3D Circle (Ring) along that trajectory and attach it onto each of the 3 sticks!
 */
export class MockersGame extends BaseShootingGame {
    private readonly stickSpecs: StickTargetSpec[] = [
        // Stick 1 (Near — 2.10m ahead, offset to the LEFT)
        { posX: -0.45, posZ: -2.10, poleHeight: 0.80, ring: 'NEAR', colorHex: 0x38bdf8 },
        // Stick 2 (Mid  — 3.35m ahead, offset to the RIGHT — 1.25m further back!)
        { posX:  0.48, posZ: -3.35, poleHeight: 0.88, ring: 'MID',  colorHex: 0xfbbf24 },
        // Stick 3 (Far  — 4.65m ahead, offset to the LEFT-CENTER — 1.30m further back!)
        { posX: -0.32, posZ: -4.65, poleHeight: 0.96, ring: 'FAR',  colorHex: 0xf43f5e },
    ];

    private stickFlameMeshes: THREE.Mesh[] = [];
    private attachedRingsGroup: THREE.Group = new THREE.Group();
    private slidingRings: AttachedRingAnimation[] = [];

    constructor(config?: MockersConfig) {
        super('game_05_mockers', 'Mockers Game', 'item_05_mockers_gem', 'Mockers Gem');

        this.shootingMode = 'HOLD_CHARGE';
        this.showTrajectoryPreview = true;       // Show translucent 3D curve that straightens with charge!
        this.targetLabelPlural = 'Sticks';

        this.maxAmmo = config?.maxAmmo ?? 10;
        this.maxActiveProjectiles = 3;
        this.fireCooldown = 0.35;
        this.projectileLifetime = 3.0;

        // Non-linear charge curve (0 -> 100) and lobbed arc physics for 2.1m .. 4.65m range
        this.chargeCurveExponent = 1.65;         // Smooth non-linear power curve
        this.minChargeSpeed = 3.6;               // Gentle toss at low charge
        this.maxChargeSpeed = 12.8;              // Strong far throw at 100 charge to reach 4.65m stick
        this.maxChargeTime = 1.50;
        this.upwardLobOffset = 0.28;             // Upward lob angle so ring arcs onto the vertical sticks
        this.gravity = 5.4;                      // Realistic ring-toss gravity arc
        this.projectileRadius = 0.14;            // 14cm ring radius
    }

    public init(parentContainer: THREE.Group | THREE.Scene | any): void {
        this.addLighting();
        this.attachedRingsGroup.name = 'MockersAttachedRings';
        this.container.add(this.attachedRingsGroup);

        this.buildThreeSticks();
        this.buildRewardGemNode(new THREE.Vector3(0, 1.05, -1.25));

        const targetParent = parentContainer?.element || parentContainer;
        if (targetParent && typeof targetParent.add === 'function') {
            targetParent.add(this.container);
        }

        console.log('[MockersGame] Initialized 3-Stick Hold-to-Charge Ring Toss.');
    }

    private addLighting(): void {
        const ambient = new THREE.AmbientLight(0xffffff, 1.4);
        this.container.add(ambient);

        const dirLight = new THREE.DirectionalLight(0xffffff, 1.7);
        dirLight.position.set(2, 6, 4);
        this.container.add(dirLight);
    }

    /**
     * Builds all 3 vertical Sticks (Candle Pillars) visible simultaneously at Near, Mid, and Far distances,
     * slightly offset left and right along the player's view line.
     */
    private buildThreeSticks(): void {
        this.targets = [];
        this.stickFlameMeshes = [];

        const basePedestalGeo = new THREE.CylinderGeometry(0.18, 0.22, 0.06, 24);
        const basePedestalMat = new THREE.MeshStandardMaterial({
            color: 0x1e293b,
            roughness: 0.5,
            metalness: 0.3
        });

        for (let i = 0; i < this.stickSpecs.length; i++) {
            const spec = this.stickSpecs[i];
            const stickGroup = new THREE.Group();
            stickGroup.name = `MockersStick_${i}_${spec.ring}`;
            stickGroup.position.set(spec.posX, 0, spec.posZ);

            // 1. Floor Base Pedestal
            const baseMesh = new THREE.Mesh(basePedestalGeo, basePedestalMat);
            baseMesh.position.y = 0.03;
            stickGroup.add(baseMesh);

            // 2. Glowing Stopper Collar near bottom where attached rings come to rest
            const collarGeo = new THREE.TorusGeometry(0.11, 0.015, 12, 24);
            collarGeo.rotateX(Math.PI / 2);
            const collarMat = new THREE.MeshBasicMaterial({ color: spec.colorHex });
            const collarMesh = new THREE.Mesh(collarGeo, collarMat);
            collarMesh.position.y = 0.14;
            stickGroup.add(collarMesh);

            // 3. Vertical Stick / Candle Pole
            const poleGeo = new THREE.CylinderGeometry(0.038, 0.045, spec.poleHeight, 20);
            const poleMat = new THREE.MeshStandardMaterial({
                color: 0xf8fafc,
                emissive: spec.colorHex,
                emissiveIntensity: 0.2,
                roughness: 0.35
            });
            const poleMesh = new THREE.Mesh(poleGeo, poleMat);
            poleMesh.position.y = spec.poleHeight * 0.5;
            stickGroup.add(poleMesh);

            // 4. Glowing Top Tip / Candle Flame (distinguishes / turns green when ringed!)
            const flameGeo = new THREE.ConeGeometry(0.055, 0.14, 16);
            const flameMat = new THREE.MeshBasicMaterial({
                color: spec.colorHex
            });
            const flameMesh = new THREE.Mesh(flameGeo, flameMat);
            flameMesh.position.y = spec.poleHeight + 0.08;
            stickGroup.add(flameMesh);
            this.stickFlameMeshes.push(flameMesh);

            this.targetsGroup.add(stickGroup);

            const entry: ShootingTargetEntry = {
                id: i,
                mesh: stickGroup,
                centerLocalPos: new THREE.Vector3(spec.posX, spec.poleHeight * 0.65, spec.posZ),
                hitRadius: 0.22,
                isHit: false,
                distanceRing: spec.ring
            };
            this.targets.push(entry);
        }
    }

    /**
     * Spawns a horizontal 3D Circle / Ring (`THREE.TorusGeometry`) as the thrown projectile!
     */
    protected override createProjectileMesh(): THREE.Object3D {
        const ringGroup = new THREE.Group();
        const torusGeo = new THREE.TorusGeometry(this.projectileRadius, 0.022, 16, 32);
        torusGeo.rotateX(Math.PI / 2); // Lay ring flat horizontally

        const torusMat = new THREE.MeshStandardMaterial({
            color: 0x38bdf8,
            emissive: 0x0284c7,
            emissiveIntensity: 0.85,
            roughness: 0.2,
            metalness: 0.3
        });

        const torusMesh = new THREE.Mesh(torusGeo, torusMat);
        ringGroup.add(torusMesh);
        return ringGroup;
    }

    /**
     * Strict Top-Target-Only Hit Check:
     * Only counts as a hit if the thrown circle hits the TOP TARGET TIP of the stick
     * (`topTargetY = spec.poleHeight + 0.08`).
     * If the circle hits the lower pole body of the stick, it bounces off and does NOT count!
     */
    protected override checkProjectileTargetHit(proj: ActiveProjectile, target: ShootingTargetEntry): boolean {
        const spec = this.stickSpecs[target.id];
        if (!spec) return false;

        const dx = proj.mesh.position.x - spec.posX;
        const dz = proj.mesh.position.z - spec.posZ;
        const horizontalDist = Math.sqrt(dx * dx + dz * dz);

        const topTargetY = spec.poleHeight + 0.08;
        const dyTop = proj.mesh.position.y - topTargetY;
        const distToTopTarget = Math.sqrt(dx * dx + dyTop * dyTop + dz * dz);

        // 1. Success ONLY if the circle hits the TOP TARGET of the stick!
        if (distToTopTarget <= 0.21 && proj.mesh.position.y >= spec.poleHeight - 0.06) {
            return true;
        }

        // 2. If the circle hits the lower stick pole below the top target, bounce/deflect it off the pole!
        if (horizontalDist <= 0.14 && proj.mesh.position.y >= 0.05 && proj.mesh.position.y < spec.poleHeight - 0.06) {
            proj.velocityLocal.x = -proj.velocityLocal.x * 0.4 + (dx >= 0 ? 0.8 : -0.8);
            proj.velocityLocal.z = -proj.velocityLocal.z * 0.35;
        }

        return false;
    }

    /**
     * Attaches the thrown 3D Circle onto the stick instead of destroying it!
     * Centers the ring on the stick's X/Z axis, turns it emerald green, and slides it down to the base collar.
     */
    protected override onProjectileHitTargetCustom(proj: ActiveProjectile, target: ShootingTargetEntry): boolean {
        const spec = this.stickSpecs[target.id];
        if (!spec) return false;

        // Reparent ring mesh into `attachedRingsGroup` so it stays attached on the stick
        this.projectilesGroup.remove(proj.mesh);
        this.attachedRingsGroup.add(proj.mesh);

        // Snap ring horizontally onto the stick pole and level it flat
        const startY = Math.min(spec.poleHeight, Math.max(0.20, proj.mesh.position.y));
        proj.mesh.position.set(spec.posX, startY, spec.posZ);
        proj.mesh.rotation.set(0, 0, 0);

        // Turn the attached ring glowing emerald green
        proj.mesh.traverse((child: any) => {
            if (child.isMesh && child.material) {
                child.material.color?.setHex(0x10b981);
                if (child.material.emissive) {
                    child.material.emissive.setHex(0x059669);
                }
            }
        });

        // Extinguish / turn the stick's top flame emerald green to show this stick is completed!
        const flame = this.stickFlameMeshes[target.id];
        if (flame && flame.material) {
            (flame.material as THREE.MeshBasicMaterial).color.setHex(0x10b981);
            flame.scale.set(0.7, 0.7, 0.7);
        }

        // Slide ring down to rest at y = 0.16m on the stick's base collar
        this.slidingRings.push({
            ringMesh: proj.mesh,
            targetY: 0.16
        });

        return true; // Keep mesh in scene!
    }

    /**
     * Override `handleTargetHit` so the Stick itself stays visible in the scene with its attached ring!
     */
    protected override handleTargetHit(target: ShootingTargetEntry): void {
        target.isHit = true;
        // Keep `target.mesh.visible = true` so the stick and its attached ring remain visible!
        this.hitsCount++;
        this.refreshAmmoBadgeText();

        soundManager.playSimonTone(this.hitsCount % 4, false);
        this.vibrate(70);

        if (this.hitsCount >= this.targets.length) {
            this.clearActiveProjectiles();
            this.phase = 'REWARD_READY';
            this.updateShootingUIVisibility();
            this.gemWrapper.visible = true;
            soundManager.startOrbLoop();
            this.vibrate([120, 60, 160]);
            uiManager.shootingUI.showAllTargetsCleared(this.targets.length, this.targetLabelPlural);
        } else {
            uiManager.shootingUI.showTargetHit(this.hitsCount, this.targets.length, this.targetLabelPlural);
        }
    }

    /**
     * Animates attached rings sliding smoothly down their stick poles.
     */
    protected override onShootingUpdate(deltaTime: number): void {
        for (let i = this.slidingRings.length - 1; i >= 0; i--) {
            const anim = this.slidingRings[i];
            if (anim.ringMesh.position.y > anim.targetY) {
                anim.ringMesh.position.y = Math.max(anim.targetY, anim.ringMesh.position.y - 1.8 * deltaTime);
            } else {
                this.slidingRings.splice(i, 1);
            }
        }
    }

    private clearAttachedRings(): void {
        this.slidingRings = [];
        for (let i = this.attachedRingsGroup.children.length - 1; i >= 0; i--) {
            const child = this.attachedRingsGroup.children[i];
            this.attachedRingsGroup.remove(child);
            child.traverse((c: any) => {
                if (c.isMesh) {
                    c.geometry?.dispose();
                    c.material?.dispose();
                }
            });
        }
    }

    public override restartTrial(): void {
        this.isActive = true;
        this.isCompleted = false;
        this.isTrialWon = false;
        this.remainingAmmo = this.maxAmmo;
        this.hitsCount = 0;

        this.clearActiveProjectiles();
        this.clearAttachedRings();
        this.collectible.reset();
        this.gemWrapper.visible = false;

        // Reset all 3 sticks and their top flames
        for (let i = 0; i < this.targets.length; i++) {
            this.targets[i].isHit = false;
            this.targets[i].mesh.visible = true;
            const flame = this.stickFlameMeshes[i];
            if (flame && flame.material) {
                (flame.material as THREE.MeshBasicMaterial).color.setHex(this.stickSpecs[i].colorHex);
                flame.scale.set(1, 1, 1);
            }
        }

        this.resetTimer();
        this.startTimer();
        this.shootingZone.setVisible(true);
        soundManager.stopOrbLoop();
        if (this.isPlaced && this.container.visible) {
            soundManager.playLevelStart();
        }

        this.phase = 'ACTIVE_SHOOTING';
        this.bindShootingUIListeners();
        this.updateShootingUIVisibility();
        this.syncRestartAvailability(true);

        uiManager.shootingUI.showMockersStart(this.maxAmmo);
    }

    public override onWin(): void {
        super.onWin();
        uiManager.shootingUI.showMockersVictory();
    }
}
