import * as THREE from 'three';
import { BaseMiniGame } from './BaseMiniGame';
import { CollectibleItem, CollectibleConfig } from './CollectibleItem';
import { soundManager } from '../utils/SoundManager';
import { uiManager } from '../ui/UIManager';

export type PuzzleGamePhase =
    | 'WAITING_FOR_PLACEMENT'
    | 'ACTIVE_PUZZLE'
    | 'TIME_UP_FAILED'
    | 'REWARD_READY'
    | 'WON';

/**
 * BasePuzzleGame
 * 
 * Abstract 3D Three.js base class for all Column 3 (PUZZLE) mini-games:
 * - Game 3: Spot the Differences Paintings (`FindDifferenceGame`)
 * - Game 6: Boxes (`BoxesGame`)
 * - Game 9: Puzzle III (`PuzzleGame`)
 * 
 * Centralizes:
 * - Countdown Timer Logic (`puzzleTimeLimit = 60s`, live `remainingTime`, auto power-off on `00:00`)
 * - Wrong-Play Time Deduction (`wrongPenaltySeconds = 15s` subtracted from `remainingTime` + red vignette flash)
 * - Goal Progress Tracking (`solvedCount / totalGoals`)
 * - Screen Tap / Pointer Raycasting (`raycaster`, `pointerNDC`, and `onPuzzlePointerDown` hook)
 * - AR Camera, Floor Placement & HUD Restart lifecycle
 * - Golden Reward Gem creation, tap/proximity pickup, and victory celebration
 */
export abstract class BasePuzzleGame extends BaseMiniGame {
    // #region SHARED PUZZLE TIMER & PENALTY CONFIGURATION
    public puzzleTimeLimit: number = 60.0;      // 60 seconds (1 minute) to solve the puzzle
    public wrongPenaltySeconds: number = 15.0;  // -15 seconds penalty on wrong play/tap
    public totalGoals: number = 6;              // Number of goals/differences to find
    public goalLabelPlural: string = 'Differences';
    public wrongActionCooldown: number = 0.45;  // Prevents accidental double-tap double penalty
    // #endregion

    // #region SHARED PUZZLE STATE
    protected phase: PuzzleGamePhase = 'WAITING_FOR_PLACEMENT';
    protected remainingTime: number = 60.0;
    protected solvedCount: number = 0;
    protected isTrialWon: boolean = false;
    protected wrongCooldownTimer: number = 0;
    private lastDisplayedWholeSecond: number = -1;
    // #endregion

    // #region AR PLACEMENT, CAMERA, RAYCASTER & RESTART LIFECYCLE
    public isPlaced: boolean = false;
    public onRestartAvailabilityChanged?: (canRestart: boolean) => void;
    private lastCanRestartState: boolean = false;

    protected camera: THREE.Camera | null = null;
    protected raycaster: THREE.Raycaster = new THREE.Raycaster();
    protected pointerNDC: THREE.Vector2 = new THREE.Vector2();
    protected tempWorldPos: THREE.Vector3 = new THREE.Vector3();
    protected tempLocalPos: THREE.Vector3 = new THREE.Vector3();
    // #endregion

    // #region SHARED REWARD GEM
    public collectible: CollectibleItem;
    protected gemWrapper: THREE.Group = new THREE.Group();
    // #endregion

    constructor(
        id: string,
        name: string,
        rewardItemId: string,
        rewardItemName: string,
        collectibleConfig?: CollectibleConfig
    ) {
        super(id, name, rewardItemId);

        this.collectible = new CollectibleItem(rewardItemId, rewardItemName, {
            pickupRadius: 1.35,
            spinSpeedY: 1.8,
            spinSpeedX: 0,
            enableFloating: true,
            floatAmplitude: 0.08,
            ...collectibleConfig
        });

        this.setupSharedPointerListener();
    }

    // #region SCREEN TAP / RAYCAST LISTENER
    private setupSharedPointerListener(): void {
        if (typeof window === 'undefined') return;

        window.addEventListener('pointerdown', (e: PointerEvent) => {
            if (!this.isActive || !this.isPlaced || !this.container.visible) return;
            if (!this.camera) return;

            const targetEl = e.target as HTMLElement | null;
            if (
                targetEl &&
                targetEl.closest &&
                targetEl.closest('#game-hud, #puzzle-ui-progress-badge, .zcomponent-zappar-three-place-ui-button, .splash')
            ) {
                return;
            }

            this.pointerNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
            this.pointerNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
            this.raycaster.setFromCamera(this.pointerNDC, this.camera);

            // 1. Check if player tapped the Reward Gem when puzzle is solved
            if (this.phase === 'REWARD_READY' && this.gemWrapper.visible) {
                const gemHits = this.raycaster.intersectObject(this.gemWrapper, true);
                if (gemHits.length > 0) {
                    this.collectible.collect();
                    this.onWin();
                    return;
                }
            }

            // 2. Forward tap to active puzzle subclass during ACTIVE_PUZZLE
            if (this.phase === 'ACTIVE_PUZZLE') {
                this.onPuzzlePointerDown(this.raycaster, e);
            }
        });
    }

    /**
     * Subclasses implement their 3D raycast interaction here (e.g. tapping a difference cutout or painting canvas).
     */
    protected abstract onPuzzlePointerDown(raycaster: THREE.Raycaster, event: PointerEvent): void;
    // #endregion

    // #region SHARED PUZZLE GOAL & PENALTY ENGINE (60s TIMER / -15s WRONG PLAY)
    /**
     * Called by subclass when the player finds/solves one puzzle goal (e.g. 1 of 6 differences).
     */
    protected registerPuzzleGoalSolved(): void {
        if (this.phase !== 'ACTIVE_PUZZLE') return;

        this.solvedCount++;
        this.refreshPuzzleUIBadge(true);

        soundManager.playSimonTone(this.solvedCount % 4, false);
        this.vibrate(55);

        if (this.solvedCount >= this.totalGoals) {
            this.handleAllPuzzleGoalsSolved();
        } else {
            uiManager.puzzleUI.showPuzzleGoalFound(this.solvedCount, this.totalGoals, this.goalLabelPlural);
        }
    }

    /**
     * Called by subclass when the player makes a wrong play/tap.
     * Deducts `wrongPenaltySeconds` (15s) from `remainingTime`, flashes red vignette,
     * and triggers time-over power-off if `remainingTime` drops to 0.
     */
    protected applyWrongPlayTimePenalty(): void {
        if (this.phase !== 'ACTIVE_PUZZLE') return;
        if (this.wrongCooldownTimer > 0) return;

        this.wrongCooldownTimer = this.wrongActionCooldown;
        this.remainingTime = Math.max(0, this.remainingTime - this.wrongPenaltySeconds);
        this.refreshPuzzleUIBadge(true);

        soundManager.playWallCollision();
        this.vibrate([200, 70, 200]);

        if (this.remainingTime <= 0) {
            this.handlePuzzleTimeExpired();
        } else {
            uiManager.puzzleUI.showWrongTapPenalty(this.wrongPenaltySeconds, this.remainingTime);
        }
    }

    /**
     * Triggered when all goals (e.g. 6/6 differences) are solved before time runs out!
     */
    protected handleAllPuzzleGoalsSolved(): void {
        this.phase = 'REWARD_READY';
        this.stopTimer();
        this.gemWrapper.visible = true;
        soundManager.startOrbLoop();
        this.vibrate([120, 60, 160]);
        this.syncRestartAvailability(true);
        uiManager.puzzleUI.showAllPuzzleGoalsSolved(this.totalGoals, this.goalLabelPlural);
    }

    /**
     * Triggered when the 60-second countdown reaches 00:00 (either naturally or via -15s penalties).
     * Powers off the puzzle visuals and requires the player to press Restart.
     */
    protected handlePuzzleTimeExpired(): void {
        if (this.phase === 'TIME_UP_FAILED') return;
        this.remainingTime = 0;
        this.phase = 'TIME_UP_FAILED';
        this.stopTimer();

        soundManager.stopOrbLoop();
        soundManager.playWallCollision();
        this.vibrate([280, 90, 280]);

        this.onPuzzleTimeExpiredCustom();
        this.syncRestartAvailability(true);
        uiManager.puzzleUI.showPuzzleTimeUp(this.solvedCount, this.totalGoals, this.goalLabelPlural);
    }

    /**
     * Hook for subclasses to power off / dim / hide puzzle elements when time runs out.
     */
    protected abstract onPuzzleTimeExpiredCustom(): void;
    // #endregion

    // #region SHARED UPDATE LOOP
    protected onUpdate(deltaTime: number): void {
        if (!this.isPlaced) return;

        if (this.wrongCooldownTimer > 0) {
            this.wrongCooldownTimer = Math.max(0, this.wrongCooldownTimer - deltaTime);
        }

        if (this.phase === 'ACTIVE_PUZZLE') {
            this.remainingTime = Math.max(0, this.remainingTime - deltaTime);
            this.refreshPuzzleUIBadge(false);

            if (this.remainingTime <= 0) {
                this.handlePuzzleTimeExpired();
                return;
            }
        }

        if (this.phase === 'REWARD_READY' && !this.isTrialWon && this.gemWrapper.visible) {
            const localPos = this.updatePlayerLocalPosFromCamera();
            const collected = this.collectible.update(deltaTime, localPos, this.camera);
            if (collected) {
                this.onWin();
            }
        }

        this.onPuzzleUpdate(deltaTime);
    }

    protected onPuzzleUpdate(_deltaTime: number): void {}

    protected refreshPuzzleUIBadge(force: boolean = false): void {
        const wholeSec = Math.ceil(this.remainingTime);
        if (force || wholeSec !== this.lastDisplayedWholeSecond) {
            this.lastDisplayedWholeSecond = wholeSec;
            uiManager.puzzleUI.updatePuzzleStatus(
                this.remainingTime,
                this.solvedCount,
                this.totalGoals,
                this.goalLabelPlural
            );
        }
    }

    public updatePuzzleUIVisibility(): void {
        const shouldShow =
            this.isActive &&
            this.isPlaced &&
            this.container.visible &&
            (this.phase === 'ACTIVE_PUZZLE' || this.phase === 'TIME_UP_FAILED' || this.phase === 'REWARD_READY');

        uiManager.puzzleUI.setVisible(shouldShow);
        if (shouldShow && this.phase === 'ACTIVE_PUZZLE') {
            this.refreshPuzzleUIBadge(true);
        }
    }
    // #endregion

    // #region SHARED CAMERA, PLACEMENT & REWARD GEM LIFECYCLE
    public setCamera(camera: THREE.Camera): void {
        this.camera = camera;
    }

    protected updatePlayerLocalPosFromCamera(): THREE.Vector3 {
        if (this.camera) {
            this.container.updateMatrixWorld(true);
            this.camera.getWorldPosition(this.tempWorldPos);
            this.tempLocalPos.copy(this.tempWorldPos);
            this.container.worldToLocal(this.tempLocalPos);
        }
        return this.tempLocalPos;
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
        if (!placed) {
            this.stopTimer();
            soundManager.stopOrbLoop();
            this.phase = 'WAITING_FOR_PLACEMENT';
            this.gemWrapper.visible = false;
            this.updatePuzzleUIVisibility();
            this.syncRestartAvailability(true);
            return;
        }

        if (this.isActive && this.container.visible) {
            this.restartTrial();
        }
    }

    public override start(): void {
        this.isActive = true;
        this.container.visible = true;
        if (this.isPlaced) {
            this.restartTrial();
        } else {
            this.phase = 'WAITING_FOR_PLACEMENT';
            this.stopTimer();
            this.updatePuzzleUIVisibility();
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

        const geo = new THREE.IcosahedronGeometry(0.21, 0);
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
    }

    public override onWin(): void {
        if (this.isTrialWon) return;
        this.isTrialWon = true;
        this.phase = 'WON';
        this.updatePuzzleUIVisibility();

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
