import * as THREE from 'three';
import { BasePuzzleGame } from '../core/BasePuzzleGame';
import { soundManager } from '../utils/SoundManager';
import { uiManager } from '../ui/UIManager';

export interface BoxesGameConfig {
    timeLimitSeconds?: number;
    rows?: number;
    cols?: number;
}

interface BoxTileSlot {
    index: number;
    row: number;
    col: number;
    mesh: THREE.Mesh;
    frontMat: THREE.MeshBasicMaterial;
    sideMat: THREE.MeshStandardMaterial;
    tileCanvas: HTMLCanvasElement;
    tileTexture: THREE.CanvasTexture;
    /** 4 discrete clockwise rotation states: 0 (0°), 1 (90°), 2 (180°), 3 (270°) */
    state: number;
    /** Monotonic clockwise step counter so spinning 270° -> 0° always turns forward smoothly */
    visualSteps: number;
    currentVisualAngle: number;
    targetVisualAngle: number;
    /** Visually correct rotation states (usually [0], or [0,2] / [0,1,2,3] for symmetric/blank cells) */
    validStates: number[];
    /**
     * Starts FALSE for every cell on game start (even cells that randomly start at 0°),
     * so an untouched 0° cell counts as correct AND can still be rotated if tapped.
     * Becomes TRUE once the player rotates the cell into a valid orientation!
     */
    isLocked: boolean;
}

/**
 * BoxesGame (Game 6 — Column 3: PUZZLE)
 *
 * 3D 3-row x 5-column (15-box) rotating picture puzzle:
 * - Automatically slices a single 1200x720 picture into 15 crisp 240x240 box faces.
 * - Uses a built-in procedural placeholder artwork until a custom PNG is dragged into `Game_6_Boxes`.
 * - Each box has 4 states: 0°, 90°, 180°, 270°. Tapping rotates it smoothly 90° clockwise.
 * - Start & Lock Rule:
 *   - On start, every box randomizes into state 0, 1, 2, or 3 with `isLocked = false`.
 *   - Any box starting at 0° counts as correct if untouched, while remaining rotatable if tapped.
 *   - Once the player rotates a box into its correct orientation, it locks in place.
 * - Complete all 15 boxes within 60 seconds to spawn and claim the golden Reward Gem!
 */
export class BoxesGame extends BasePuzzleGame {
    // #region GRID & PHYSICAL LAYOUT CONFIGURATION
    public readonly rows: number;
    public readonly cols: number;
    private readonly sourceWidthPx: number = 1200;
    private readonly sourceHeightPx: number = 720;
    private readonly cellSizePx: number = 240;

    private readonly boardDistanceZ: number = -2.15;
    private readonly boardCenterY: number = 1.32;
    private readonly boxSize: number = 0.295;
    private readonly boxDepth: number = 0.13;
    private readonly boxGap: number = 0.022;
    private readonly spinLerpSpeed: number = 15.0;
    // #endregion

    // #region 3D SCENE REFERENCES & STATE
    private boardGroup: THREE.Group = new THREE.Group();
    private powerOffOverlay!: THREE.Mesh;
    private slots: BoxTileSlot[] = [];
    private boxMeshesList: THREE.Mesh[] = [];

    // Optional Custom Mattercraft 1200x720 PNG Binding
    private rawPictureNode: any = null;
    private rawFolderNode: any = null;
    private isCustomPictureApplied: boolean = false;
    private textureScanTimer: number = 0;
    // #endregion

    constructor(config?: BoxesGameConfig) {
        super('game_06_boxes', 'Boxes Puzzle', 'item_06_boxes_gem', 'Boxes Gem');

        this.rows = config?.rows ?? 3;
        this.cols = config?.cols ?? 5;
        this.puzzleTimeLimit = config?.timeLimitSeconds ?? 60.0;
        this.wrongPenaltySeconds = 0; // No tap penalty in rotation puzzle
        this.totalGoals = this.rows * this.cols; // 15 boxes
        this.goalLabelPlural = 'Boxes';
        this.remainingTime = this.puzzleTimeLimit;
    }

    // #region INITIALIZATION & 3D WALL OF 15 BOXES
    public init(parentContainer: THREE.Group | THREE.Scene | any): void {
        this.addLighting();
        this.buildBoxesWall();
        this.applyImageSourceToAllBoxes(this.createProceduralPlaceholderCanvas());
        this.buildRewardGemNode(new THREE.Vector3(0, 1.15, -1.35));

        const targetParent = parentContainer?.element || parentContainer;
        if (targetParent && typeof targetParent.add === 'function') {
            targetParent.add(this.container);
        }

        console.log('[BoxesGame] Initialized 3x5 (15-box) Rotating Picture Puzzle (1200x720 -> 240x240/cell).');
    }

    private addLighting(): void {
        const ambient = new THREE.AmbientLight(0xffffff, 1.45);
        this.container.add(ambient);

        const dirLight = new THREE.DirectionalLight(0xffffff, 1.5);
        dirLight.position.set(1.5, 4.5, 3.5);
        this.container.add(dirLight);
    }

    private buildBoxesWall(): void {
        this.boardGroup.name = 'BoxesPuzzle_BoardGroup';
        this.boardGroup.position.set(0, this.boardCenterY, this.boardDistanceZ);
        this.container.add(this.boardGroup);

        const step = this.boxSize + this.boxGap;
        const gridWidth = this.cols * step - this.boxGap;
        const gridHeight = this.rows * step - this.boxGap;

        // 1. Dark-Wood Outer Backing Frame & Floor Legs (resting cleanly on y = 0)
        const frameMat = new THREE.MeshStandardMaterial({
            color: 0x3b2314,
            roughness: 0.72,
            metalness: 0.12
        });
        const backingBoard = new THREE.Mesh(
            new THREE.BoxGeometry(gridWidth + 0.18, gridHeight + 0.18, 0.06),
            frameMat
        );
        backingBoard.position.set(0, 0, -this.boxDepth * 0.5 - 0.035);
        this.boardGroup.add(backingBoard);

        const legHeight = Math.max(0.4, this.boardCenterY - gridHeight * 0.5 - 0.05);
        const legGeo = new THREE.BoxGeometry(0.09, legHeight, 0.10);
        const leftLeg = new THREE.Mesh(legGeo, frameMat);
        leftLeg.position.set(-gridWidth * 0.36, -gridHeight * 0.5 - 0.05 - legHeight * 0.5, -this.boxDepth * 0.5 - 0.035);
        this.boardGroup.add(leftLeg);

        const rightLeg = new THREE.Mesh(legGeo, frameMat);
        rightLeg.position.set(gridWidth * 0.36, -gridHeight * 0.5 - 0.05 - legHeight * 0.5, -this.boxDepth * 0.5 - 0.035);
        this.boardGroup.add(rightLeg);

        // 2. Build the 15 Individual 3D Rotating Boxes (3 rows x 5 cols)
        this.slots = [];
        this.boxMeshesList = [];

        const boxGeo = new THREE.BoxGeometry(this.boxSize, this.boxSize, this.boxDepth);
        const startX = -((this.cols - 1) * step) * 0.5;
        const startY = ((this.rows - 1) * step) * 0.5;

        let index = 0;
        for (let r = 0; r < this.rows; r++) {
            for (let c = 0; c < this.cols; c++) {
                const tileCanvas = document.createElement('canvas');
                tileCanvas.width = this.cellSizePx;
                tileCanvas.height = this.cellSizePx;

                const tileTexture = new THREE.CanvasTexture(tileCanvas);
                tileTexture.needsUpdate = true;

                const frontMat = new THREE.MeshBasicMaterial({
                    map: tileTexture,
                    color: 0xffffff,
                    toneMapped: false
                });
                const sideMat = new THREE.MeshStandardMaterial({
                    color: 0xc2956b,
                    roughness: 0.65,
                    metalness: 0.05
                });

                // BoxGeometry face order: [+X, -X, +Y, -Y, +Z (front face), -Z (back)]
                const materials: THREE.Material[] = [
                    sideMat,
                    sideMat,
                    sideMat,
                    sideMat,
                    frontMat,
                    sideMat
                ];

                const boxMesh = new THREE.Mesh(boxGeo, materials);
                boxMesh.name = `PuzzleBox_R${r}_C${c}`;
                boxMesh.position.set(startX + c * step, startY - r * step, 0);
                boxMesh.userData.boxSlotIndex = index;
                this.boardGroup.add(boxMesh);

                this.boxMeshesList.push(boxMesh);
                this.slots.push({
                    index,
                    row: r,
                    col: c,
                    mesh: boxMesh,
                    frontMat,
                    sideMat,
                    tileCanvas,
                    tileTexture,
                    state: 0,
                    visualSteps: 0,
                    currentVisualAngle: 0,
                    targetVisualAngle: 0,
                    validStates: [0],
                    isLocked: false
                });

                index++;
            }
        }

        // 3. Dark Power-Off Curtain (shown when 60s timer expires)
        const powerOffGeo = new THREE.PlaneGeometry(gridWidth + 0.08, gridHeight + 0.08);
        const powerOffMat = new THREE.MeshBasicMaterial({
            color: 0x090d16,
            transparent: true,
            opacity: 0.86,
            side: THREE.DoubleSide
        });
        this.powerOffOverlay = new THREE.Mesh(powerOffGeo, powerOffMat);
        this.powerOffOverlay.position.set(0, 0, this.boxDepth * 0.5 + 0.025);
        this.powerOffOverlay.visible = false;
        this.boardGroup.add(this.powerOffOverlay);
    }

    /**
     * Generates a crisp 1200x720 placeholder picture (red ring emblem + subtle directional guides)
     * until a custom 1200x720 PNG is dragged into `Game_6_Boxes` in Mattercraft.
     */
    private createProceduralPlaceholderCanvas(): HTMLCanvasElement {
        const canvas = document.createElement('canvas');
        canvas.width = this.sourceWidthPx;
        canvas.height = this.sourceHeightPx;
        const ctx = canvas.getContext('2d');
        if (ctx) {
            // Warm Fukutsu cream background
            ctx.fillStyle = '#fffbf3';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            // Soft outer frame border so edge pieces have clear orientation
            ctx.strokeStyle = '#d6c3a5';
            ctx.lineWidth = 18;
            ctx.strokeRect(18, 18, canvas.width - 36, canvas.height - 36);

            // Bold red oval ring matching your reference sketch
            ctx.save();
            ctx.translate(canvas.width / 2, canvas.height / 2);
            ctx.scale(1.0, 0.58);
            ctx.beginPath();
            ctx.arc(0, 0, 445, 0, Math.PI * 2);
            ctx.fillStyle = '#eb3d34';
            ctx.fill();

            ctx.beginPath();
            ctx.arc(0, 0, 265, 0, Math.PI * 2);
            ctx.fillStyle = '#fffbf3';
            ctx.fill();
            ctx.restore();

            // Subtle dark-red Japanese wave/sun accent in center so even the center cell has clear orientation
            ctx.fillStyle = '#f59e0b';
            ctx.beginPath();
            ctx.arc(canvas.width / 2, canvas.height / 2 - 22, 46, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#3b2314';
            ctx.fillRect(canvas.width / 2 - 78, canvas.height / 2 + 28, 156, 18);
            ctx.fillRect(canvas.width / 2 - 52, canvas.height / 2 + 56, 104, 14);

            // Corner blossom dots for crisp visual alignment across all 4 corners
            const corners: Array<[number, number, string]> = [
                [95, 95, '#eb3d34'],
                [canvas.width - 95, 95, '#f59e0b'],
                [95, canvas.height - 95, '#3b2314'],
                [canvas.width - 95, canvas.height - 95, '#10b981']
            ];
            for (let i = 0; i < corners.length; i++) {
                ctx.fillStyle = corners[i][2];
                ctx.beginPath();
                ctx.arc(corners[i][0], corners[i][1], 24, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        return canvas;
    }

    /**
     * Slices any Canvas/Image source cleanly into 15 (240x240 px) box front textures
     * and computes each cell's visually symmetric valid states so blank/symmetric tiles
     * never trap the player in invisible guesses.
     */
    private applyImageSourceToAllBoxes(source: CanvasImageSource): void {
        if (typeof document === 'undefined') return;

        // Normalize source onto a 1200x720 offscreen canvas first
        const masterCanvas = document.createElement('canvas');
        masterCanvas.width = this.sourceWidthPx;
        masterCanvas.height = this.sourceHeightPx;
        const masterCtx = masterCanvas.getContext('2d');
        if (!masterCtx) return;

        masterCtx.clearRect(0, 0, this.sourceWidthPx, this.sourceHeightPx);
        masterCtx.drawImage(source, 0, 0, this.sourceWidthPx, this.sourceHeightPx);

        for (let i = 0; i < this.slots.length; i++) {
            const slot = this.slots[i];
            const sx = slot.col * this.cellSizePx;
            const sy = slot.row * this.cellSizePx;

            const ctx = slot.tileCanvas.getContext('2d');
            if (ctx) {
                ctx.clearRect(0, 0, this.cellSizePx, this.cellSizePx);
                ctx.drawImage(
                    masterCanvas,
                    sx,
                    sy,
                    this.cellSizePx,
                    this.cellSizePx,
                    0,
                    0,
                    this.cellSizePx,
                    this.cellSizePx
                );
            }
            slot.tileTexture.needsUpdate = true;
            slot.frontMat.needsUpdate = true;

            // Detect 90° or 180° visual symmetry (e.g. a pure-white center cell accepts 0/90/180/270!)
            slot.validStates = this.detectValidSymmetricStates(slot.tileCanvas);
        }

        // Recount current solved count if active
        if (this.phase === 'ACTIVE_PUZZLE') {
            this.syncSolvedCountAndCheckWin();
        }
    }

    /**
     * Downsamples a 240x240 tile to 24x24 and checks whether rotating it 90° or 180°
     * produces a visually identical image.
     */
    private detectValidSymmetricStates(tileCanvas: HTMLCanvasElement): number[] {
        const n = 24;
        const probe = document.createElement('canvas');
        probe.width = n;
        probe.height = n;
        const ctx = probe.getContext('2d');
        if (!ctx) return [0];

        ctx.drawImage(tileCanvas, 0, 0, n, n);
        const data = ctx.getImageData(0, 0, n, n).data;

        const isVisuallySame = (stepsClockwise: number): boolean => {
            let totalDiff = 0;
            const pixelCount = n * n;
            for (let y = 0; y < n; y++) {
                for (let x = 0; x < n; x++) {
                    let rx = x;
                    let ry = y;
                    if (stepsClockwise === 1) {
                        rx = n - 1 - y;
                        ry = x;
                    } else if (stepsClockwise === 2) {
                        rx = n - 1 - x;
                        ry = n - 1 - y;
                    }
                    const i1 = (y * n + x) * 4;
                    const i2 = (ry * n + rx) * 4;
                    const diff =
                        Math.abs(data[i1] - data[i2]) +
                        Math.abs(data[i1 + 1] - data[i2 + 1]) +
                        Math.abs(data[i1 + 2] - data[i2 + 2]);
                    totalDiff += diff / 3;
                }
            }
            const avgChannelDiff = totalDiff / pixelCount;
            return avgChannelDiff < 3.5; // Practically identical to the human eye
        };

        if (isVisuallySame(1)) {
            return [0, 1, 2, 3]; // Blank or 4-way symmetric tile
        }
        if (isVisuallySame(2)) {
            return [0, 2]; // 180° symmetric tile
        }
        return [0];
    }
    // #endregion

    // #region CUSTOM MATTERCRAFT 1200x720 PNG AUTO-BINDING
    /**
     * Optional binding for a real 1200x720 PNG image dragged into Mattercraft (`Game_6_Boxes`).
     * Automatically extracts its texture, hides the raw image plane, and slices it onto the 15 boxes!
     */
    public bindCustomSceneNodes(nodes: {
        pictureNode?: any;
        gameFolder?: any;
    }): void {
        this.rawPictureNode = nodes.pictureNode || null;
        this.rawFolderNode = nodes.gameFolder || null;

        this.tryApplyCustomPictureTexture();

        if (this.rawPictureNode?.loaded && typeof this.rawPictureNode.loaded.then === 'function') {
            this.rawPictureNode.loaded.then(() => this.tryApplyCustomPictureTexture());
        }
    }

    private extractTextureAndHideNode(rawNode: any): THREE.Texture | null {
        if (!rawNode) return null;

        let tex: THREE.Texture | null = null;
        if (rawNode.texture?.value && rawNode.texture.value.image) {
            tex = rawNode.texture.value;
        } else if (rawNode.material?.map && rawNode.material.map.image) {
            tex = rawNode.material.map;
        } else {
            const obj = rawNode.element || rawNode;
            if (obj && typeof obj.traverse === 'function') {
                obj.traverse((child: any) => {
                    if (!tex && child.isMesh && child.material && child.material.map && child.material.map.image) {
                        tex = child.material.map;
                    }
                });
            }
        }

        if (tex) {
            const el = rawNode.element || rawNode;
            if (el && el !== this.container) {
                el.visible = false;
            }
            if (rawNode.visible && typeof rawNode.visible === 'object' && 'value' in rawNode.visible) {
                rawNode.visible.value = false;
            }
        }

        return tex;
    }

    private tryApplyCustomPictureTexture(): void {
        if (this.isCustomPictureApplied) return;

        // If no explicit node was matched by name, scan children inside Game_6_Boxes folder for any image plane
        if (!this.rawPictureNode && this.rawFolderNode) {
            const folderEl: THREE.Object3D | null = this.rawFolderNode.element || this.rawFolderNode;
            if (folderEl && folderEl.children) {
                for (let i = 0; i < folderEl.children.length; i++) {
                    const child = folderEl.children[i];
                    if (child === this.container) continue;
                    const tex = this.extractTextureAndHideNode(child);
                    if (tex && tex.image) {
                        this.isCustomPictureApplied = true;
                        this.applyImageSourceToAllBoxes(tex.image as CanvasImageSource);
                        console.log('[BoxesGame] Auto-discovered & sliced custom 1200x720 picture from Game_6_Boxes folder!');
                        return;
                    }
                }
            }
        }

        if (this.rawPictureNode) {
            const tex = this.extractTextureAndHideNode(this.rawPictureNode);
            if (tex && tex.image) {
                this.isCustomPictureApplied = true;
                this.applyImageSourceToAllBoxes(tex.image as CanvasImageSource);
                console.log('[BoxesGame] Applied & sliced custom 1200x720 picture onto 15 boxes!');
            }
        }
    }
    // #endregion

    // #region ROTATION INTERACTION, LOCKING & WIN EVALUATION
    private isSlotCorrect(slot: BoxTileSlot): boolean {
        return slot.validStates.indexOf(slot.state) !== -1;
    }

    protected override onPuzzlePointerDown(raycaster: THREE.Raycaster, _event: PointerEvent): void {
        if (this.phase !== 'ACTIVE_PUZZLE') return;

        const hits = raycaster.intersectObjects(this.boxMeshesList, false);
        if (hits.length === 0) return;

        const hitMesh = hits[0].object as THREE.Mesh;
        const slotIdx = hitMesh.userData.boxSlotIndex;
        if (typeof slotIdx !== 'number') return;

        const slot = this.slots[slotIdx];
        if (!slot) return;

        // Locked tiles (rotated into their correct orientation by the player) stay locked!
        if (slot.isLocked) {
            return;
        }

        // Rotate 90° clockwise: 0 -> 1 -> 2 -> 3 -> 0
        slot.state = (slot.state + 1) % 4;
        slot.visualSteps++;
        slot.targetVisualAngle = -slot.visualSteps * (Math.PI / 2);

        // Lock this box once the player rotates it into a valid orientation!
        const nowCorrect = this.isSlotCorrect(slot);
        if (nowCorrect) {
            slot.isLocked = true;
            soundManager.playSimonTone(3, false);
            this.vibrate(45);
        } else {
            soundManager.playSimonTone(slot.state % 3, false);
            this.vibrate(20);
        }

        this.syncSolvedCountAndCheckWin();
    }

    private syncSolvedCountAndCheckWin(): void {
        let correctCount = 0;
        for (let i = 0; i < this.slots.length; i++) {
            if (this.isSlotCorrect(this.slots[i])) {
                correctCount++;
            }
        }

        this.solvedCount = correctCount;
        this.refreshPuzzleUIBadge(true);

        if (this.solvedCount >= this.totalGoals && this.phase === 'ACTIVE_PUZZLE') {
            // Lock all remaining untouched 0° tiles and complete the puzzle!
            for (let i = 0; i < this.slots.length; i++) {
                this.slots[i].isLocked = true;
            }
            this.handleAllPuzzleGoalsSolved();
        }
    }

    protected override onPuzzleUpdate(deltaTime: number): void {
        // 1. Retry async PNG detection every 0.5s until custom texture finishes loading (if provided)
        if (!this.isCustomPictureApplied && (this.rawPictureNode || this.rawFolderNode)) {
            this.textureScanTimer += deltaTime;
            if (this.textureScanTimer >= 0.5) {
                this.textureScanTimer = 0;
                this.tryApplyCustomPictureTexture();
            }
        }

        // 2. Smooth 90° clockwise rotation animation for all 15 boxes
        const stepFactor = Math.min(1, deltaTime * this.spinLerpSpeed);
        for (let i = 0; i < this.slots.length; i++) {
            const slot = this.slots[i];
            const diff = slot.targetVisualAngle - slot.currentVisualAngle;
            if (Math.abs(diff) > 0.002) {
                slot.currentVisualAngle += diff * stepFactor;
                slot.mesh.rotation.z = slot.currentVisualAngle;
            } else if (slot.currentVisualAngle !== slot.targetVisualAngle) {
                slot.currentVisualAngle = slot.targetVisualAngle;
                slot.mesh.rotation.z = slot.currentVisualAngle;
            }
        }
    }

    protected override onPuzzleTimeExpiredCustom(): void {
        if (this.powerOffOverlay) {
            this.powerOffOverlay.visible = true;
        }
    }
    // #endregion

    // #region RESTART & VICTORY LIFECYCLE
    public override restartTrial(): void {
        this.tryApplyCustomPictureTexture();

        this.isActive = true;
        this.isCompleted = false;
        this.isTrialWon = false;
        this.remainingTime = this.puzzleTimeLimit;
        this.wrongCooldownTimer = 0;

        this.collectible.reset();
        this.gemWrapper.visible = false;
        if (this.powerOffOverlay) {
            this.powerOffOverlay.visible = false;
        }

        // Scramble all 15 boxes randomly into states {0, 1, 2, 3} with `isLocked = false`!
        // Guarantee at least ~10 non-solved boxes so the puzzle is always a fun challenge.
        let scrambledNonSolved = 0;
        for (let i = 0; i < this.slots.length; i++) {
            const slot = this.slots[i];
            const randState = Math.floor(Math.random() * 4);
            slot.state = randState;
            slot.visualSteps = randState;
            slot.currentVisualAngle = -randState * (Math.PI / 2);
            slot.targetVisualAngle = slot.currentVisualAngle;
            slot.mesh.rotation.z = slot.currentVisualAngle;
            slot.isLocked = false; // Even boxes starting at 0° stay unlocked so they can still be rotated!

            if (!this.isSlotCorrect(slot)) {
                scrambledNonSolved++;
            }
        }

        // If RNG happened to leave too many tiles solved on start, twist a few asymmetric tiles
        if (scrambledNonSolved < 10) {
            for (let i = 0; i < this.slots.length && scrambledNonSolved < 10; i++) {
                const slot = this.slots[i];
                if (this.isSlotCorrect(slot) && slot.validStates.length < 4) {
                    const forcedState = slot.validStates.indexOf(1) === -1 ? 1 : 3;
                    slot.state = forcedState;
                    slot.visualSteps = forcedState;
                    slot.currentVisualAngle = -forcedState * (Math.PI / 2);
                    slot.targetVisualAngle = slot.currentVisualAngle;
                    slot.mesh.rotation.z = slot.currentVisualAngle;
                    scrambledNonSolved++;
                }
            }
        }

        // Count how many boxes randomly started correct (they count toward winning if left untouched!)
        let initialCorrect = 0;
        for (let i = 0; i < this.slots.length; i++) {
            if (this.isSlotCorrect(this.slots[i])) {
                initialCorrect++;
            }
        }
        this.solvedCount = initialCorrect;

        if (!this.isPlaced) {
            this.phase = 'WAITING_FOR_PLACEMENT';
            this.stopTimer();
            this.updatePuzzleUIVisibility();
            this.syncRestartAvailability(true);
            return;
        }

        this.phase = 'ACTIVE_PUZZLE';
        this.resetTimer();
        this.startTimer();
        soundManager.stopOrbLoop();
        if (this.isPlaced && this.container.visible) {
            soundManager.playLevelStart();
        }
        this.updatePuzzleUIVisibility();
        this.refreshPuzzleUIBadge(true);
        this.syncRestartAvailability(true);
        uiManager.puzzleUI.showBoxesStart(this.totalGoals, Math.round(this.puzzleTimeLimit));
    }

    public override onWin(): void {
        super.onWin();
        uiManager.puzzleUI.showPuzzleVictory('Boxes Puzzle');
    }
    // #endregion
}
