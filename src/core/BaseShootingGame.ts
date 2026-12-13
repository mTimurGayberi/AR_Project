import * as THREE from 'three';
import { BaseMiniGame } from './BaseMiniGame';
import { CollectibleItem, CollectibleConfig } from './CollectibleItem';
import { StartZone } from './StartZone';
import { soundManager } from '../utils/SoundManager';
import { uiManager } from '../ui/UIManager';

export type ShootingMode = 'TAP' | 'HOLD_CHARGE';

export type ShootingGamePhase =
    | 'WAITING_FOR_PLACEMENT'
    | 'WAITING_AT_START_ZONE'
    | 'ACTIVE_SHOOTING'
    | 'OUT_OF_AMMO_FAILED'
    | 'REWARD_READY'
    | 'WON';

export interface ActiveProjectile {
    mesh: THREE.Object3D;
    velocityLocal: THREE.Vector3;
    age: number;
    maxLifetime: number;
    hitRadius: number;
}

export interface ShootingTargetEntry {
    id: number;
    mesh: THREE.Object3D;
    centerLocalPos: THREE.Vector3;
    hitRadius: number;
    isHit: boolean;
    distanceRing: 'NEAR' | 'MID' | 'FAR';
}

/**
 * BaseShootingGame
 * 
 * Pure 3D Three.js abstract base class for all Column 2 (SHOOTING) mini-games.
 * Features:
 * - Fixed Shooting Stand Zone (`StartZone` at `(0,0,0)`): Player must stay inside the green
 *   floor circle to aim and shoot! Stepping outside pauses shooting until they step back in.
 * - `'TAP'` mode (instant shot on button press — e.g. ShurikenGame)
 * - `'HOLD_CHARGE'` mode with non-linear power curve (`minCharge = 0` .. `maxCharge = 100`, `currentCharge`)
 *   and a visible 3D dotted trajectory arc that straightens as charge builds (e.g. MockersGame).
 */
export abstract class BaseShootingGame extends BaseMiniGame {
    // #region SHARED SHOOTING CONFIGURATION
    public shootingMode: ShootingMode = 'TAP';
    public maxAmmo: number = 12;
    public maxActiveProjectiles: number = 3;    // Max 3 projectiles in scene at the same time
    public fireCooldown: number = 0.45;         // Minimum delay in seconds between shots
    public projectileLifetime: number = 3.0;    // Destroy projectile after 3.0 seconds
    public projectileSpeed: number = 11.0;      // Default speed for TAP mode (m/s)

    // Non-linear Hold-to-Charge Force Configuration (0 -> 100)
    public readonly minCharge: number = 0;
    public readonly maxCharge: number = 100;
    public currentCharge: number = 0;           // Live charge intensity (0..100)
    public chargeCurveExponent: number = 1.65;  // Non-linear ease-in curve
    public minChargeSpeed: number = 3.2;        // Launch speed at charge = 0 (m/s)
    public maxChargeSpeed: number = 11.0;       // Launch speed at charge = 100 (m/s)
    public maxChargeTime: number = 1.45;        // Seconds of holding to reach 100 charge
    public upwardLobOffset: number = 0.0;       // Extra upward angle boost for lobbed ring/arc throws
    public showTrajectoryPreview: boolean = false; // Shows 3D dotted arc while holding shoot button

    public gravity: number = 1.8;               // Downward acceleration (m/s^2)
    public projectileRadius: number = 0.07;     // Small red orb placeholder radius (7cm)
    public projectileColor: number = 0xff2222;  // Glowing red orb placeholder color
    public targetLabelPlural: string = 'Decoys';
    public showScreenCrosshair: boolean = true; // Set false for games with a 3D world-space aim reticle
    public shootButtonLabel: string = '🎯 SHOOT';
    // #endregion

    // #region SHARED SHOOTING STATE & STATIONARY ZONE
    public shootingZone: StartZone;
    protected isPlayerInsideZone: boolean = false;
    private outsideZoneWarnTimer: number = 0;
    private playerFootMesh!: THREE.Mesh;
    private playerFootMat!: THREE.MeshStandardMaterial;

    protected phase: ShootingGamePhase = 'WAITING_FOR_PLACEMENT';
    protected remainingAmmo: number = 12;
    protected cooldownTimer: number = 0;
    protected projectiles: ActiveProjectile[] = [];
    protected targets: ShootingTargetEntry[] = [];
    protected hitsCount: number = 0;
    protected isTrialWon: boolean = false;

    protected isCharging: boolean = false;
    protected currentChargeTime: number = 0;
    // #endregion

    // #region AR CAMERA, PLACEMENT & RESTART LIFECYCLE
    public isPlaced: boolean = false;
    public onRestartAvailabilityChanged?: (canRestart: boolean) => void;
    private lastCanRestartState: boolean = false;

    protected camera: THREE.Camera | null = null;
    protected tempWorldPos: THREE.Vector3 = new THREE.Vector3();
    protected tempWorldDir: THREE.Vector3 = new THREE.Vector3();
    protected tempCamRight: THREE.Vector3 = new THREE.Vector3();
    protected tempCamUp: THREE.Vector3 = new THREE.Vector3();
    protected tempLocalPos: THREE.Vector3 = new THREE.Vector3();
    // #endregion

    // #region 3D GROUPS, 3D DOTTED TRAJECTORY ARC & REWARD GEM
    public collectible: CollectibleItem;
    protected gemWrapper: THREE.Group = new THREE.Group();
    protected projectilesGroup: THREE.Group = new THREE.Group();
    protected targetsGroup: THREE.Group = new THREE.Group();

    // 3D Dotted Trajectory Arc (18 glowing 3D spheres + connected line so it is 100% visible on iPhone WebGL!)
    private trajectoryGroup: THREE.Group = new THREE.Group();
    private trajectoryDots: THREE.Mesh[] = [];
    private trajectoryLine: THREE.Line | null = null;
    private trajectoryPositions: Float32Array = new Float32Array(18 * 3);
    private readonly trajectoryPointsCount: number = 18;
    // #endregion

    constructor(
        id: string,
        name: string,
        rewardItemId: string,
        rewardItemName: string,
        collectibleConfig?: CollectibleConfig
    ) {
        super(id, name, rewardItemId);

        this.shootingZone = new StartZone({
            triggerRadius: 0.90,
            padRadius: 0.82,
            padColor: 0x00ff88,
            padOpacity: 0.35
        });

        this.collectible = new CollectibleItem(rewardItemId, rewardItemName, {
            pickupRadius: 1.35,
            spinSpeedY: 1.8,
            spinSpeedX: 0,
            enableFloating: true,
            floatAmplitude: 0.08,
            ...collectibleConfig
        });

        this.projectilesGroup.name = `${id}_Projectiles`;
        this.targetsGroup.name = `${id}_Targets`;
        this.container.add(this.targetsGroup);
        this.container.add(this.projectilesGroup);

        this.initStationaryShootingZone();
        this.buildTrajectoryPreviewArc();
    }

    // #region STATIONARY SHOOTING STAND ZONE (PLAYER MUST STAND IN GREEN START ZONE at (0,0,0) TO START & SHOOT)
    private initStationaryShootingZone(): void {
        this.shootingZone.centerPosition.set(0, 0, 0);
        this.shootingZone.bindNodes(this.container, {});

        // Player foot indicator disk on the floor so player can see themselves relative to the green Start Zone at (0,0,0)
        const geo = new THREE.CylinderGeometry(0.22, 0.22, 0.06, 24);
        this.playerFootMat = new THREE.MeshStandardMaterial({
            color: 0x00d2ff,
            emissive: 0x00d2ff,
            emissiveIntensity: 0.6
        });
        this.playerFootMesh = new THREE.Mesh(geo, this.playerFootMat);
        this.playerFootMesh.position.set(0, 0.03, 0);
        this.playerFootMesh.visible = false;
        this.container.add(this.playerFootMesh);
    }

    protected updatePlayerLocalPositionFromCamera(): THREE.Vector3 {
        if (this.camera) {
            this.container.updateMatrixWorld(true);
            this.camera.getWorldPosition(this.tempWorldPos);
            this.tempLocalPos.copy(this.tempWorldPos);
            this.container.worldToLocal(this.tempLocalPos);
        }
        return this.tempLocalPos;
    }

    /**
     * Checks if the player is standing inside the green Start Zone (`(0,0,0)`).
     * - If in `WAITING_AT_START_ZONE`: walking into the green Start Zone starts the game (`beginActiveShootingFromStartZone()`)!
     * - If in `ACTIVE_SHOOTING`:
     *   - Stepping outside the green Start Zone immediately HIDES the `[🎯 SHOOT]` button (`updateShootingUIVisibility()`)!
     *   - Stepping back inside the green Start Zone SHOWS the `[🎯 SHOOT]` button again!
     */
    private updatePlayerShootingZoneStatus(deltaTime: number): void {
        if (!this.camera) {
            this.isPlayerInsideZone = true;
            return;
        }

        this.updatePlayerLocalPositionFromCamera();

        if (this.playerFootMesh) {
            this.playerFootMesh.position.set(this.tempLocalPos.x, 0.03, this.tempLocalPos.z);
        }

        // Fixed green Start Zone is always centered at (0, 0, 0), just like Glass Bridge!
        this.shootingZone.centerPosition.set(0, 0, 0);
        const check = this.shootingZone.checkPlayer(this.tempLocalPos);
        const wasInside = this.isPlayerInsideZone;
        this.isPlayerInsideZone = check.isInside;

        // 1. Waiting for player to walk into the green Start Zone at (0,0,0) to start the shooting game!
        if (this.phase === 'WAITING_AT_START_ZONE') {
            if (this.isPlayerInsideZone) {
                this.beginActiveShootingFromStartZone();
            } else {
                this.outsideZoneWarnTimer += deltaTime;
                if (this.outsideZoneWarnTimer >= 1.2) {
                    this.outsideZoneWarnTimer = 0;
                    uiManager.shootingUI.showWalkToStartZoneToBegin(check.distance);
                }
            }
            return;
        }

        if (this.phase !== 'ACTIVE_SHOOTING') {
            return;
        }

        // 2. During ACTIVE_SHOOTING: hide `[🎯 SHOOT]` button whenever player is outside the green Start Zone!
        if (!this.isPlayerInsideZone) {
            if (this.playerFootMat) {
                this.playerFootMat.color.setHex(0xff2222);
                this.playerFootMat.emissive.setHex(0xff2222);
            }

            // Cancel any active hold-charge immediately
            if (this.isCharging) {
                this.isCharging = false;
                this.currentCharge = this.minCharge;
                uiManager.shootingUI.setChargePercent(0);
                this.trajectoryGroup.visible = false;
            }

            // Hide the Shoot button & shooting overlay while outside the green Start Zone!
            if (wasInside) {
                this.updateShootingUIVisibility();
            }

            this.outsideZoneWarnTimer += deltaTime;
            if (wasInside || this.outsideZoneWarnTimer >= 0.85) {
                this.outsideZoneWarnTimer = 0;
                uiManager.shootingUI.showStepBackIntoShootingZone(check.distance);
            }
        } else if (!wasInside && this.isPlayerInsideZone) {
            // Player stepped back into the green Start Zone -> Show the Shoot button again!
            this.outsideZoneWarnTimer = 0;
            if (this.playerFootMat) {
                this.playerFootMat.color.setHex(0x00d2ff);
                this.playerFootMat.emissive.setHex(0x00d2ff);
            }
            this.updateShootingUIVisibility();
            uiManager.shootingUI.showInsideShootingZoneReady();
        }
    }

    /**
     * Transitions from `WAITING_AT_START_ZONE` (or `restartTrial` when already inside the green Start Zone)
     * into `ACTIVE_SHOOTING`, starts the timer, plays start audio, and reveals the `[🎯 SHOOT]` button!
     */
    protected beginActiveShootingFromStartZone(): void {
        this.phase = 'ACTIVE_SHOOTING';
        this.outsideZoneWarnTimer = 0;
        if (this.playerFootMat) {
            this.playerFootMat.color.setHex(0x00d2ff);
            this.playerFootMat.emissive.setHex(0x00d2ff);
        }
        this.resetTimer();
        this.startTimer();
        soundManager.stopOrbLoop();
        if (this.isPlaced && this.container.visible) {
            soundManager.playLevelStart();
        }
        this.bindShootingUIListeners();
        this.updateShootingUIVisibility();
        this.syncRestartAvailability(true);
        this.onShootingTrialStartedInZone();
    }

    /**
     * Subclasses override this hook to show their specific start prompt when the player enters the green Start Zone.
     */
    protected onShootingTrialStartedInZone(): void {}
    // #endregion

    // #region 3D TRAJECTORY CURVE PREVIEW (3D DOTTED BEADS + LINE THAT STRAIGHTEN WITH CHARGE)
    private buildTrajectoryPreviewArc(): void {
        this.trajectoryGroup.name = `${this.id}_TrajectoryArcGroup`;
        this.trajectoryGroup.visible = false;
        this.container.add(this.trajectoryGroup);

        // 1. Connecting curve line
        const lineGeo = new THREE.BufferGeometry();
        lineGeo.setAttribute('position', new THREE.BufferAttribute(this.trajectoryPositions, 3));
        const lineMat = new THREE.LineBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.65
        });
        this.trajectoryLine = new THREE.Line(lineGeo, lineMat);
        this.trajectoryLine.frustumCulled = false;
        this.trajectoryGroup.add(this.trajectoryLine);

        // 2. 18 Glowing 3D Beads along the curve (100% visible on iPhone WebGL at any angle!)
        const dotGeo = new THREE.SphereGeometry(0.024, 10, 10);
        this.trajectoryDots = [];

        for (let i = 0; i < this.trajectoryPointsCount; i++) {
            const isLastTip = i === this.trajectoryPointsCount - 1;
            const dotMat = new THREE.MeshBasicMaterial({
                color: isLastTip ? 0x10b981 : 0x38bdf8,
                transparent: true,
                opacity: isLastTip ? 0.95 : Math.max(0.28, 0.85 - (i / this.trajectoryPointsCount) * 0.5)
            });
            const dotMesh = new THREE.Mesh(dotGeo, dotMat);
            const scale = isLastTip ? 1.55 : Math.max(0.55, 1.0 - (i / this.trajectoryPointsCount) * 0.4);
            dotMesh.scale.set(scale, scale, scale);
            dotMesh.frustumCulled = false;
            this.trajectoryGroup.add(dotMesh);
            this.trajectoryDots.push(dotMesh);
        }
    }

    /**
     * Computes local spawn point (slightly below & right of camera lens so the 3D arc is clearly visible!)
     * and local launch velocity vector from the player's live camera look direction.
     */
    protected computeLaunchKinematics(speed: number): { spawnLocal: THREE.Vector3; velocityLocal: THREE.Vector3 } | null {
        if (!this.camera) return null;

        this.container.updateMatrixWorld(true);
        this.camera.updateMatrixWorld(true);

        this.camera.getWorldPosition(this.tempWorldPos);
        this.camera.getWorldDirection(this.tempWorldDir);

        // Extract camera right and up vectors so spawn point sits slightly below-right of the lens (like a throwing hand)
        this.tempCamRight.setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
        this.tempCamUp.setFromMatrixColumn(this.camera.matrixWorld, 1).normalize();

        const launchDirWorld = this.tempWorldDir.clone();
        if (this.upwardLobOffset !== 0) {
            launchDirWorld.y += this.upwardLobOffset;
        }
        launchDirWorld.normalize();

        // Spawn 0.32m forward, 0.16m down, and 0.08m right of camera eye so the player sees the curve in 3D perspective!
        const spawnWorld = this.tempWorldPos.clone()
            .addScaledVector(this.tempWorldDir, 0.32)
            .addScaledVector(this.tempCamUp, -0.16)
            .addScaledVector(this.tempCamRight, 0.08);

        const targetWorld = spawnWorld.clone().addScaledVector(launchDirWorld, speed);

        const spawnLocal = this.container.worldToLocal(spawnWorld);
        const targetLocal = this.container.worldToLocal(targetWorld);
        const velocityLocal = targetLocal.sub(spawnLocal);

        return { spawnLocal, velocityLocal };
    }

    protected getSpeedFromCurrentCharge(): number {
        const normalizedIntensity = (this.currentCharge - this.minCharge) / (this.maxCharge - this.minCharge);
        return this.minChargeSpeed + normalizedIntensity * (this.maxChargeSpeed - this.minChargeSpeed);
    }

    /**
     * Updates the 18 glowing 3D trajectory dots + curve line while holding `[🎯 SHOOT]`.
     * At low charge (0), gravity bends the dots sharply downward close to the player;
     * as charge builds toward 100 along the non-linear curve, the arc stretches out and goes straighter!
     */
    protected updateTrajectoryPreviewLine(): void {
        if (!this.showTrajectoryPreview || !this.isCharging || this.phase !== 'ACTIVE_SHOOTING' || !this.isPlayerInsideZone) {
            this.trajectoryGroup.visible = false;
            return;
        }

        const speed = this.getSpeedFromCurrentCharge();
        const kinematics = this.computeLaunchKinematics(speed);
        if (!kinematics) {
            this.trajectoryGroup.visible = false;
            return;
        }

        const { spawnLocal, velocityLocal } = kinematics;
        const maxPreviewSimTime = 0.78;

        for (let i = 0; i < this.trajectoryPointsCount; i++) {
            const t = (i / (this.trajectoryPointsCount - 1)) * maxPreviewSimTime;
            const px = spawnLocal.x + velocityLocal.x * t;
            const py = spawnLocal.y + velocityLocal.y * t - 0.5 * this.gravity * t * t;
            const pz = spawnLocal.z + velocityLocal.z * t;

            const idx = i * 3;
            this.trajectoryPositions[idx] = px;
            this.trajectoryPositions[idx + 1] = py;
            this.trajectoryPositions[idx + 2] = pz;

            if (this.trajectoryDots[i]) {
                this.trajectoryDots[i].position.set(px, py, pz);
            }
        }

        if (this.trajectoryLine) {
            const posAttr = this.trajectoryLine.geometry.getAttribute('position') as THREE.BufferAttribute;
            posAttr.needsUpdate = true;
        }
        this.trajectoryGroup.visible = true;
    }
    // #endregion

    // #region UI CONTROLLER BINDING
    protected bindShootingUIListeners(): void {
        uiManager.shootingUI.onShootButtonDown = () => {
            if (this.isActive && this.container.visible) {
                this.handleShootButtonDown();
            }
        };
        uiManager.shootingUI.onShootButtonUp = () => {
            if (this.isActive && this.container.visible) {
                this.handleShootButtonUp();
            }
        };
    }

    public updateShootingUIVisibility(): void {
        const shouldShow =
            this.isActive &&
            this.isPlaced &&
            this.container.visible &&
            this.phase === 'ACTIVE_SHOOTING' &&
            this.isPlayerInsideZone;

        uiManager.shootingUI.setVisible(
            shouldShow,
            this.shootingMode === 'HOLD_CHARGE',
            this.showScreenCrosshair,
            this.shootButtonLabel
        );
        if (!shouldShow) {
            this.trajectoryGroup.visible = false;
        }
        if (shouldShow) {
            this.refreshAmmoBadgeText();
            this.refreshShootButtonVisualState();
        }
    }

    protected getRequiredHitsCount(): number {
        return this.targets.length;
    }

    protected refreshAmmoBadgeText(): void {
        uiManager.shootingUI.updateAmmoAndTargets(
            this.remainingAmmo,
            this.maxAmmo,
            this.hitsCount,
            this.getRequiredHitsCount(),
            this.targetLabelPlural
        );
    }

    protected refreshShootButtonVisualState(): void {
        uiManager.shootingUI.setShootButtonReady(this.canFireNow());
    }
    // #endregion

    // #region SHOOTING MECHANICS (TAP & NON-LINEAR HOLD-TO-CHARGE 0..100)
    protected canFireNow(): boolean {
        if (this.phase !== 'ACTIVE_SHOOTING' || this.remainingAmmo <= 0) return false;
        if (!this.isPlayerInsideZone) return false; // Player MUST stay inside the green Shooting Zone!
        if (this.cooldownTimer > 0) return false;
        if (this.projectiles.length >= this.maxActiveProjectiles) return false;
        return true;
    }

    private handleShootButtonDown(): void {
        if (!this.isPlayerInsideZone) {
            const dist = this.shootingZone.checkPlayer(this.tempLocalPos).distance;
            uiManager.shootingUI.showStepBackIntoShootingZone(dist);
            return;
        }
        if (!this.canFireNow()) return;

        if (this.shootingMode === 'TAP') {
            this.fireProjectile(this.projectileSpeed);
        } else {
            this.isCharging = true;
            this.currentChargeTime = 0;
            this.currentCharge = this.minCharge;
            uiManager.shootingUI.setChargePercent(this.currentCharge);
            this.updateTrajectoryPreviewLine();
        }
    }

    private handleShootButtonUp(): void {
        if (this.shootingMode === 'HOLD_CHARGE' && this.isCharging) {
            this.isCharging = false;
            this.trajectoryGroup.visible = false;
            const launchSpeed = this.getSpeedFromCurrentCharge();
            this.currentCharge = this.minCharge;
            uiManager.shootingUI.setChargePercent(0);
            if (this.canFireNow()) {
                this.fireProjectile(launchSpeed);
            }
        }
    }

    protected fireProjectile(speed: number): void {
        if (!this.camera || !this.canFireNow()) return;

        const kinematics = this.computeLaunchKinematics(speed);
        if (!kinematics) return;

        this.remainingAmmo--;
        this.cooldownTimer = this.fireCooldown;
        this.refreshAmmoBadgeText();
        this.refreshShootButtonVisualState();

        const mesh = this.createProjectileMesh();
        mesh.position.copy(kinematics.spawnLocal);
        this.projectilesGroup.add(mesh);

        this.projectiles.push({
            mesh,
            velocityLocal: kinematics.velocityLocal,
            age: 0,
            maxLifetime: this.projectileLifetime,
            hitRadius: this.projectileRadius
        });

        soundManager.playSimonTone(2, false);
        this.vibrate(30);
    }

    protected createProjectileMesh(): THREE.Object3D {
        const geo = new THREE.SphereGeometry(this.projectileRadius, 16, 16);
        const mat = new THREE.MeshStandardMaterial({
            color: this.projectileColor,
            emissive: this.projectileColor,
            emissiveIntensity: 0.9,
            roughness: 0.2
        });
        return new THREE.Mesh(geo, mat);
    }

    protected destroyProjectileAtIndex(index: number, disposeMesh: boolean = true): void {
        const proj = this.projectiles[index];
        if (!proj) return;
        if (disposeMesh) {
            this.projectilesGroup.remove(proj.mesh);
            proj.mesh.traverse((child: any) => {
                if (child.isMesh) {
                    if (child.geometry) child.geometry.dispose();
                    if (Array.isArray(child.material)) {
                        child.material.forEach((m: any) => m.dispose());
                    } else if (child.material) {
                        child.material.dispose();
                    }
                }
            });
        }
        this.projectiles.splice(index, 1);
    }

    protected clearActiveProjectiles(): void {
        for (let i = this.projectiles.length - 1; i >= 0; i--) {
            this.destroyProjectileAtIndex(i, true);
        }
        this.projectiles = [];
        this.cooldownTimer = 0;
        this.isCharging = false;
        this.currentCharge = this.minCharge;
        this.trajectoryGroup.visible = false;
        this.refreshShootButtonVisualState();
    }
    // #endregion

    // #region SHARED PHYSICS & TARGET HIT DETECTION LOOP
    protected onUpdate(deltaTime: number): void {
        if (!this.isPlaced) return;

        // 0. Enforce Stationary Shooting Zone Rule!
        this.updatePlayerShootingZoneStatus(deltaTime);

        if (this.cooldownTimer > 0) {
            this.cooldownTimer = Math.max(0, this.cooldownTimer - deltaTime);
            if (this.cooldownTimer === 0) {
                this.refreshShootButtonVisualState();
            }
        }

        // 1. Update Non-Linear Charge (0 -> 100 along power curve) & 3D Dotted Trajectory Arc
        if (this.shootingMode === 'HOLD_CHARGE' && this.isCharging && this.phase === 'ACTIVE_SHOOTING') {
            this.currentChargeTime = Math.min(this.maxChargeTime, this.currentChargeTime + deltaTime);
            const linearRatio = this.currentChargeTime / this.maxChargeTime;
            const curvedRatio = Math.pow(linearRatio, this.chargeCurveExponent);
            this.currentCharge = this.minCharge + curvedRatio * (this.maxCharge - this.minCharge);

            uiManager.shootingUI.setChargePercent(this.currentCharge);
            this.updateTrajectoryPreviewLine();
        }

        // 2. Update Flying Projectiles
        for (let i = this.projectiles.length - 1; i >= 0; i--) {
            const proj = this.projectiles[i];
            proj.age += deltaTime;

            proj.velocityLocal.y -= this.gravity * deltaTime;

            proj.mesh.position.x += proj.velocityLocal.x * deltaTime;
            proj.mesh.position.y += proj.velocityLocal.y * deltaTime;
            proj.mesh.position.z += proj.velocityLocal.z * deltaTime;

            let hitAnyTarget = false;
            let keepMeshInSceneOnHit = false;

            for (let t = 0; t < this.targets.length; t++) {
                const target = this.targets[t];
                if (target.isHit || !target.mesh.visible) continue;

                if (this.checkProjectileTargetHit(proj, target)) {
                    hitAnyTarget = true;
                    keepMeshInSceneOnHit = this.onProjectileHitTargetCustom(proj, target);
                    this.handleTargetHit(target);
                    break;
                }
            }

            if (hitAnyTarget) {
                this.destroyProjectileAtIndex(i, !keepMeshInSceneOnHit);
                this.refreshShootButtonVisualState();
            } else if (proj.age >= proj.maxLifetime || proj.mesh.position.y < -0.5) {
                this.destroyProjectileAtIndex(i, true);
                this.refreshShootButtonVisualState();
            }
        }

        if (
            this.phase === 'ACTIVE_SHOOTING' &&
            this.projectiles.length === 0 &&
            this.hitsCount < this.getRequiredHitsCount() &&
            this.remainingAmmo < (this.getRequiredHitsCount() - this.hitsCount)
        ) {
            this.handleOutOfAmmoFailure();
        }

        if (this.phase === 'REWARD_READY' && !this.isTrialWon && this.gemWrapper.visible) {
            const collected = this.collectible.update(deltaTime, this.tempLocalPos, this.camera);
            if (collected) {
                this.onWin();
            }
        }

        this.onShootingUpdate(deltaTime);
    }

    protected checkProjectileTargetHit(proj: ActiveProjectile, target: ShootingTargetEntry): boolean {
        const dist = proj.mesh.position.distanceTo(target.centerLocalPos);
        return dist <= target.hitRadius + proj.hitRadius;
    }

    protected onProjectileHitTargetCustom(_proj: ActiveProjectile, _target: ShootingTargetEntry): boolean {
        return false;
    }

    protected onShootingUpdate(_deltaTime: number): void {}

    protected handleTargetHit(target: ShootingTargetEntry): void {
        target.isHit = true;
        target.mesh.visible = false;
        this.hitsCount++;
        this.refreshAmmoBadgeText();

        soundManager.playSimonTone(this.hitsCount % 4, false);
        this.vibrate(60);

        const requiredHits = this.getRequiredHitsCount();
        if (this.hitsCount >= requiredHits) {
            this.clearActiveProjectiles();
            this.phase = 'REWARD_READY';
            this.shootingZone.setVisible(false);
            this.updateShootingUIVisibility();
            this.gemWrapper.visible = true;
            soundManager.startOrbLoop();
            this.vibrate([120, 60, 160]);
            uiManager.shootingUI.showAllTargetsCleared(requiredHits, this.targetLabelPlural);
        } else {
            uiManager.shootingUI.showTargetHit(this.hitsCount, requiredHits, this.targetLabelPlural);
        }
    }

    protected handleOutOfAmmoFailure(): void {
        this.phase = 'OUT_OF_AMMO_FAILED';
        this.stopTimer();
        this.updateShootingUIVisibility();
        soundManager.playWallCollision();
        this.vibrate([250, 80, 250]);
        this.syncRestartAvailability(true);
        uiManager.shootingUI.showOutOfAmmo(this.hitsCount, this.getRequiredHitsCount(), this.targetLabelPlural);
    }
    // #endregion

    // #region SHARED CAMERA, PLACEMENT & GEM HELPERS
    public setCamera(camera: THREE.Camera): void {
        this.camera = camera;
    }

    public canRestart(): boolean {
        if (!this.isPlaced) return false;
        if (this.isTrialWon || this.isCompleted) return true;
        return this.phase !== 'WAITING_FOR_PLACEMENT';
    }

    protected syncRestartAvailability(force: boolean = false): void {
        const current = this.canRestart();
        if (force || current !== this.lastCanRestartState) {
            this.lastCanRestartState = current;
            this.onRestartAvailabilityChanged?.(current);
        }
    }

    public setPlaced(placed: boolean): void {
        this.isPlaced = placed;
        if (this.playerFootMesh) {
            this.playerFootMesh.visible = placed;
        }
        if (!placed) {
            this.stopTimer();
            soundManager.stopOrbLoop();
            this.clearActiveProjectiles();
            this.phase = 'WAITING_FOR_PLACEMENT';
            this.gemWrapper.visible = false;
            this.shootingZone.setVisible(true);
            this.updateShootingUIVisibility();
            this.syncRestartAvailability(true);
            return;
        }

        // Fixed green Start Zone is ALWAYS at (0, 0, 0) where the game was placed (just like Glass Bridge)!
        this.shootingZone.centerPosition.set(0, 0, 0);

        if (this.isActive && this.container.visible) {
            this.restartTrial();
        }
    }

    /**
     * Checks whether the player is already standing inside the green Start Zone at `(0,0,0)`.
     * - If inside: immediately begins `ACTIVE_SHOOTING` and shows `[🎯 SHOOT]`.
     * - If outside: enters `WAITING_AT_START_ZONE`, hides `[🎯 SHOOT]`, and prompts the player
     *   to walk into the green Start Area to start the game (same as Glass Bridge)!
     */
    protected enterStartZoneGateOrBeginShooting(): void {
        this.shootingZone.centerPosition.set(0, 0, 0);
        this.shootingZone.setVisible(true);
        this.updatePlayerLocalPositionFromCamera();

        if (this.playerFootMesh) {
            this.playerFootMesh.position.set(this.tempLocalPos.x, 0.03, this.tempLocalPos.z);
        }

        const check = this.shootingZone.checkPlayer(this.tempLocalPos);
        this.isPlayerInsideZone = check.isInside;

        if (this.isPlayerInsideZone) {
            this.beginActiveShootingFromStartZone();
        } else {
            this.phase = 'WAITING_AT_START_ZONE';
            this.outsideZoneWarnTimer = 0;
            this.resetTimer();
            this.stopTimer();
            soundManager.stopOrbLoop();
            if (this.playerFootMat) {
                this.playerFootMat.color.setHex(0xff2222);
                this.playerFootMat.emissive.setHex(0xff2222);
            }
            this.bindShootingUIListeners();
            this.updateShootingUIVisibility(); // Hides `[🎯 SHOOT]` until player walks into green Start Zone!
            this.syncRestartAvailability(true);
            uiManager.shootingUI.showWalkToStartZoneToBegin(check.distance);
        }
    }

    public override start(): void {
        this.isActive = true;
        this.container.visible = true;
        this.bindShootingUIListeners();
        if (this.isPlaced) {
            this.restartTrial();
        } else {
            this.phase = 'WAITING_FOR_PLACEMENT';
            this.stopTimer();
            this.updateShootingUIVisibility();
            this.syncRestartAvailability(true);
        }
    }

    public override reset(): void {
        this.restartTrial();
    }

    public abstract restartTrial(): void;

    protected buildRewardGemNode(localPosition: THREE.Vector3): void {
        this.gemWrapper.name = `${this.id}_RewardGem`;
        this.gemWrapper.position.copy(localPosition);
        this.gemWrapper.visible = false;

        const geo = new THREE.IcosahedronGeometry(0.22, 0);
        const mat = new THREE.MeshStandardMaterial({
            color: 0xffc800,
            emissive: 0xb45309,
            emissiveIntensity: 0.4,
            roughness: 0.15,
            metalness: 0.6
        });
        const gemMesh = new THREE.Mesh(geo, mat);
        this.gemWrapper.add(gemMesh);
        this.container.add(this.gemWrapper);

        this.collectible.bindModel(this.gemWrapper);
        this.gemWrapper.visible = false;

        if (typeof window !== 'undefined') {
            const raycaster = new THREE.Raycaster();
            const pointerNDC = new THREE.Vector2();
            window.addEventListener('pointerdown', (e: PointerEvent) => {
                if (!this.isActive || !this.isPlaced || !this.container.visible) return;
                if (this.phase !== 'REWARD_READY' || !this.gemWrapper.visible || !this.camera) return;
                const targetEl = e.target as HTMLElement | null;
                if (targetEl && targetEl.closest && targetEl.closest('#game-hud, #shooting-ui-overlay, .zcomponent-zappar-three-place-ui-button')) {
                    return;
                }
                pointerNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
                pointerNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
                raycaster.setFromCamera(pointerNDC, this.camera);
                const hits = raycaster.intersectObject(this.gemWrapper, true);
                if (hits.length > 0) {
                    this.collectible.collect();
                    this.onWin();
                }
            });
        }
    }

    public override onWin(): void {
        if (this.isTrialWon) return;
        this.isTrialWon = true;
        this.phase = 'WON';
        this.updateShootingUIVisibility();

        soundManager.stopOrbLoop();
        soundManager.playLevelFinish();
        this.vibrate([140, 70, 180]);

        super.onWin();
        this.isActive = true;
        this.syncRestartAvailability(true);
    }

    protected vibrate(pattern: number | number[]): void {
        if (typeof navigator !== 'undefined' && (navigator as any).vibrate) {
            try { (navigator as any).vibrate(pattern); } catch (e) {}
        }
    }
    // #endregion
}
