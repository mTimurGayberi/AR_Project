import * as THREE from 'three';
import { BasePuzzleGame } from '../core/BasePuzzleGame';
import { soundManager } from '../utils/SoundManager';
import { uiManager } from '../ui/UIManager';

export interface FindDifferenceConfig {
    timeLimitSeconds?: number;     // Default: 60s (1 minute)
    wrongPenaltySeconds?: number;  // Default: 15s deduction per wrong tap
    totalDifferences?: number;     // Default: 6 differences (`dif1.png` .. `dif6.png`)
}

interface DifferenceLayerSlot {
    index: number;                 // 0 .. 5 (corresponding to dif1 .. dif6)
    idNumber: number;              // 1 .. 6
    layerMesh: THREE.Mesh;
    layerMat: THREE.MeshBasicMaterial;
    hitButtonMesh: THREE.Mesh;     // Invisible 3D virtual button fitted to this cutout's opaque bounding box!
    foundRingRight: THREE.Mesh;    // Glowing emerald ring shown briefly on Right painting when found
    foundRingLeft: THREE.Mesh;     // Glowing emerald ring shown briefly on Left painting when found
    foundRingTimer: number;        // Auto-hide countdown timer (seconds) for the green circle
    isFound: boolean;
    isCustomTextureApplied: boolean;
    centerLocalX: number;
    centerLocalY: number;
    boxWidth: number;
    boxHeight: number;
}

/**
 * FindDifferenceGame
 * 
 * Column 3 (PUZZLE) — Game #3: Spot the Differences Paintings Trial (`Game_4_DifferenceSpot`).
 * Inherits the 60-second countdown timer, -15s wrong-tap time penalty, power-off on time expiration,
 * and Reward Gem spawning from `BasePuzzleGame`.
 * 
 * Architecture:
 * - Two `720 x 1280` (9:16 portrait aspect ratio) 3D framed paintings side-by-side at eye level:
 *   - **Left Painting ("Original Reference")**: Displays `original.png`.
 *   - **Right Painting ("Interactive Difference Canvas")**:
 *     - Base canvas layer (`z = 0`) displays `original.png`.
 *     - 6 full-canvas transparent overlay layers (`dif1.png` .. `dif6.png`) stacked at `z = +0.002m .. +0.007m`.
 *     - When each `dif<N>.png` texture loads, `computeOpaqueBoundsFromTexture()` scans its alpha channel
 *       to find the exact `[uMin..uMax, vMin..vMax]` rectangle of the visible difference cutout and sizes
 *       `hitButtonMesh` (the virtual 3D button at `z = +0.012m`) right over that cutout!
 *     - Tapping a virtual difference button marks that difference found (`+1 / 6`) and lights up a green ring.
 *     - Tapping anywhere else on either painting canvas triggers `applyWrongPlayTimePenalty()` (`-15s`) and
 *       flashes a red cross marker at the tapped spot.
 *     - If the 60s timer reaches `00:00`, both paintings power off (turn dark/inactive) until Restart (`🔄`).
 */
export class FindDifferenceGame extends BasePuzzleGame {
    // #region PAINTING DIMENSIONS (720 x 1280 -> 9:16 PORTRAIT)
    public readonly canvasWidth: number = 0.63;   // 0.63m wide (720px ratio)
    public readonly canvasHeight: number = 1.12;  // 1.12m tall (1280px ratio)
    public readonly paintingCenterY: number = 1.18;
    public readonly paintingDistanceZ: number = -1.55;
    public readonly paintingOffsetX: number = 0.44;
    // #endregion

    // #region 3D PAINTING GROUPS & DIFFERENCE SLOTS
    private paintingsRoot: THREE.Group = new THREE.Group();
    private leftPaintingGroup: THREE.Group = new THREE.Group();
    private rightPaintingGroup: THREE.Group = new THREE.Group();

    private leftBaseMesh!: THREE.Mesh;
    private rightBaseMesh!: THREE.Mesh;
    private leftBaseMat!: THREE.MeshBasicMaterial;
    private rightBaseMat!: THREE.MeshBasicMaterial;

    private leftPowerOffOverlay!: THREE.Mesh;
    private rightPowerOffOverlay!: THREE.Mesh;

    private wrongTapMarker: THREE.Group = new THREE.Group();
    private wrongTapMarkerTimer: number = 0;

    private differenceSlots: DifferenceLayerSlot[] = [];
    private hitButtonsList: THREE.Object3D[] = [];
    private backgroundCanvasesList: THREE.Object3D[] = [];
    // #endregion

    // #region CUSTOM SCENE IMAGE NODES (`original.png`, `dif1.png` .. `dif6.png`)
    private rawOriginalNode: any = null;
    private rawDiffNodes: (any | null)[] = [null, null, null, null, null, null];
    private rawFolderNode: any = null;
    private isOriginalTextureApplied: boolean = false;
    private assetScanTimer: number = 0;

    // Fallback default cutout positions (normalized UV 0..1) used before/until custom PNG alpha bounds load
    private readonly fallbackCutoutUVs: { u: number; v: number; w: number; h: number; color: number }[] = [
        { u: 0.72, v: 0.14, w: 0.18, h: 0.10, color: 0xf97316 }, // dif1 (bottom-right floor item)
        { u: 0.34, v: 0.18, w: 0.18, h: 0.10, color: 0x38bdf8 }, // dif2 (bottom-left cushion/item)
        { u: 0.45, v: 0.42, w: 0.18, h: 0.10, color: 0xa855f7 }, // dif3 (center table item)
        { u: 0.74, v: 0.38, w: 0.16, h: 0.10, color: 0xfacc15 }, // dif4 (right edge table/wall detail)
        { u: 0.38, v: 0.56, w: 0.24, h: 0.14, color: 0xf43f5e }, // dif5 (upper-middle glowing bowl/lamp)
        { u: 0.68, v: 0.72, w: 0.18, h: 0.12, color: 0x10b981 }, // dif6 (upper-right window panes)
    ];
    // #endregion

    constructor(config?: FindDifferenceConfig) {
        super('game_03_paintings', 'Spot the Differences Trial', 'item_03_paintings_gem', 'Paintings Gem');

        this.puzzleTimeLimit = config?.timeLimitSeconds ?? 60.0;
        this.wrongPenaltySeconds = config?.wrongPenaltySeconds ?? 15.0;
        this.totalGoals = config?.totalDifferences ?? 6;
        this.goalLabelPlural = 'Differences';
    }

    public init(parentContainer: THREE.Group | THREE.Scene | any): void {
        this.addLighting();
        this.buildTwoFramedPaintings();
        this.buildWrongTapMarker();
        this.buildRewardGemNode(new THREE.Vector3(0, this.paintingCenterY, this.paintingDistanceZ + 0.25));

        const targetParent = parentContainer?.element || parentContainer;
        if (targetParent && typeof targetParent.add === 'function') {
            targetParent.add(this.container);
        }

        console.log('[FindDifferenceGame] Initialized 2 Framed 720x1280 Paintings + 6 Layered Difference Buttons.');
    }

    private addLighting(): void {
        const ambient = new THREE.AmbientLight(0xffffff, 1.45);
        this.container.add(ambient);

        const dirLight = new THREE.DirectionalLight(0xffffff, 1.6);
        dirLight.position.set(1.5, 4.5, 3.0);
        this.container.add(dirLight);
    }

    // #region 3D FRAMED PAINTINGS & 6 LAYERED DIFFERENCE VIRTUAL BUTTONS
    private buildTwoFramedPaintings(): void {
        this.paintingsRoot.name = 'FindDifferencePaintingsRoot';
        this.container.add(this.paintingsRoot);

        // 1. Left Painting Group (Original Reference)
        this.leftPaintingGroup.name = 'LeftPainting_Original';
        this.leftPaintingGroup.position.set(-this.paintingOffsetX, this.paintingCenterY, this.paintingDistanceZ);
        this.leftPaintingGroup.rotation.y = 0.14; // Slightly angled inward toward player
        this.paintingsRoot.add(this.leftPaintingGroup);

        this.buildWoodenFrameForPainting(this.leftPaintingGroup, 0xd97706);

        // 2. Right Painting Group (Modified Interactive Canvas with 6 Difference Layers)
        this.rightPaintingGroup.name = 'RightPainting_Differences';
        this.rightPaintingGroup.position.set(this.paintingOffsetX, this.paintingCenterY, this.paintingDistanceZ);
        this.rightPaintingGroup.rotation.y = -0.14; // Slightly angled inward toward player
        this.paintingsRoot.add(this.rightPaintingGroup);

        this.buildWoodenFrameForPainting(this.rightPaintingGroup, 0x38bdf8);

        // 3. Base Canvas Planes (720x1280 -> 0.63m x 1.12m)
        const canvasGeo = new THREE.PlaneGeometry(this.canvasWidth, this.canvasHeight);

        this.leftBaseMat = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            toneMapped: false,
            side: THREE.DoubleSide
        });
        this.leftBaseMesh = new THREE.Mesh(canvasGeo, this.leftBaseMat);
        this.leftBaseMesh.name = 'LeftOriginalBaseCanvas';
        this.leftBaseMesh.userData.isBackgroundPaintingCanvas = true;
        this.leftPaintingGroup.add(this.leftBaseMesh);

        this.rightBaseMat = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            toneMapped: false,
            side: THREE.DoubleSide
        });
        this.rightBaseMesh = new THREE.Mesh(canvasGeo, this.rightBaseMat);
        this.rightBaseMesh.name = 'RightInteractiveBaseCanvas';
        this.rightBaseMesh.userData.isBackgroundPaintingCanvas = true;
        this.rightPaintingGroup.add(this.rightBaseMesh);

        this.backgroundCanvasesList = [this.leftBaseMesh, this.rightBaseMesh];

        // 4. Power-Off Dark Curtains (shown when 60s timer runs out!)
        const powerOffMat = new THREE.MeshBasicMaterial({
            color: 0x090d16,
            transparent: true,
            opacity: 0.88,
            side: THREE.DoubleSide
        });
        this.leftPowerOffOverlay = new THREE.Mesh(canvasGeo, powerOffMat);
        this.leftPowerOffOverlay.position.z = 0.022;
        this.leftPowerOffOverlay.visible = false;
        this.leftPaintingGroup.add(this.leftPowerOffOverlay);

        this.rightPowerOffOverlay = new THREE.Mesh(canvasGeo, powerOffMat);
        this.rightPowerOffOverlay.position.z = 0.022;
        this.rightPowerOffOverlay.visible = false;
        this.rightPaintingGroup.add(this.rightPowerOffOverlay);

        // 5. Build the 6 Difference Overlay Layers + 6 Virtual 3D Hit Buttons on Right Painting
        this.differenceSlots = [];
        this.hitButtonsList = [];

        for (let i = 0; i < 6; i++) {
            const fb = this.fallbackCutoutUVs[i];
            const layerZ = 0.002 + i * 0.0012; // Stacked slightly in front of rightBaseMesh

            const layerMat = new THREE.MeshBasicMaterial({
                color: 0xffffff,
                transparent: true,
                alphaTest: 0.08,
                toneMapped: false,
                depthWrite: false,
                side: THREE.DoubleSide
            });

            const layerMesh = new THREE.Mesh(canvasGeo, layerMat);
            layerMesh.name = `DifferenceVisualLayer_${i + 1}`;
            layerMesh.position.set(0, 0, layerZ);
            this.rightPaintingGroup.add(layerMesh);

            // Convert fallback UV center & size into local canvas coordinates
            const localX = (fb.u - 0.5) * this.canvasWidth;
            const localY = (fb.v - 0.5) * this.canvasHeight;
            const boxW = Math.max(0.085, fb.w * this.canvasWidth);
            const boxH = Math.max(0.085, fb.h * this.canvasHeight);

            // Virtual 3D Button plane positioned right over the difference cutout at z = +0.014m
            const btnGeo = new THREE.PlaneGeometry(1, 1);
            const btnMat = new THREE.MeshBasicMaterial({
                color: 0x00ff88,
                transparent: true,
                opacity: 0.0, // Invisible virtual button!
                depthWrite: false,
                side: THREE.DoubleSide
            });
            const hitButtonMesh = new THREE.Mesh(btnGeo, btnMat);
            hitButtonMesh.name = `DifferenceVirtualButton_${i + 1}`;
            hitButtonMesh.position.set(localX, localY, 0.014);
            hitButtonMesh.scale.set(boxW, boxH, 1);
            hitButtonMesh.userData.differenceSlotIndex = i;
            this.rightPaintingGroup.add(hitButtonMesh);
            this.hitButtonsList.push(hitButtonMesh);

            // Glowing emerald ring indicator when found (placed on BOTH Right and Left paintings)
            const ringRadius = Math.max(boxW, boxH) * 0.55;
            const ringGeo = new THREE.RingGeometry(ringRadius * 0.80, ringRadius, 28);
            const ringMat = new THREE.MeshBasicMaterial({
                color: 0x10b981,
                side: THREE.DoubleSide
            });

            const foundRingRight = new THREE.Mesh(ringGeo, ringMat);
            foundRingRight.position.set(localX, localY, 0.017);
            foundRingRight.visible = false;
            this.rightPaintingGroup.add(foundRingRight);

            const foundRingLeft = new THREE.Mesh(ringGeo, ringMat);
            foundRingLeft.position.set(localX, localY, 0.017);
            foundRingLeft.visible = false;
            this.leftPaintingGroup.add(foundRingLeft);

            this.differenceSlots.push({
                index: i,
                idNumber: i + 1,
                layerMesh,
                layerMat,
                hitButtonMesh,
                foundRingRight,
                foundRingLeft,
                foundRingTimer: 0,
                isFound: false,
                isCustomTextureApplied: false,
                centerLocalX: localX,
                centerLocalY: localY,
                boxWidth: boxW,
                boxHeight: boxH
            });
        }
    }

    private buildWoodenFrameForPainting(targetGroup: THREE.Group, accentColorHex: number): void {
        const frameMat = new THREE.MeshStandardMaterial({
            color: 0x291810,
            roughness: 0.75,
            metalness: 0.15
        });
        const borderThickness = 0.045;
        const frameDepth = 0.04;

        // Backing board behind canvas
        const backGeo = new THREE.BoxGeometry(this.canvasWidth + 0.02, this.canvasHeight + 0.02, 0.02);
        const backMesh = new THREE.Mesh(backGeo, frameMat);
        backMesh.position.z = -0.015;
        targetGroup.add(backMesh);

        // Top & Bottom bars
        const horizGeo = new THREE.BoxGeometry(this.canvasWidth + borderThickness * 2, borderThickness, frameDepth);
        const topBar = new THREE.Mesh(horizGeo, frameMat);
        topBar.position.set(0, this.canvasHeight * 0.5 + borderThickness * 0.5, 0);
        targetGroup.add(topBar);

        const bottomBar = new THREE.Mesh(horizGeo, frameMat);
        bottomBar.position.set(0, -this.canvasHeight * 0.5 - borderThickness * 0.5, 0);
        targetGroup.add(bottomBar);

        // Left & Right bars
        const vertGeo = new THREE.BoxGeometry(borderThickness, this.canvasHeight, frameDepth);
        const leftBar = new THREE.Mesh(vertGeo, frameMat);
        leftBar.position.set(-this.canvasWidth * 0.5 - borderThickness * 0.5, 0, 0);
        targetGroup.add(leftBar);

        const rightBar = new THREE.Mesh(vertGeo, frameMat);
        rightBar.position.set(this.canvasWidth * 0.5 + borderThickness * 0.5, 0, 0);
        targetGroup.add(rightBar);

        // Glowing top header accent strip
        const accentGeo = new THREE.BoxGeometry(this.canvasWidth * 0.5, 0.016, 0.046);
        const accentMat = new THREE.MeshStandardMaterial({
            color: accentColorHex,
            emissive: accentColorHex,
            emissiveIntensity: 0.65
        });
        const accentBar = new THREE.Mesh(accentGeo, accentMat);
        accentBar.position.set(0, this.canvasHeight * 0.5 + borderThickness + 0.012, 0);
        targetGroup.add(accentBar);
    }

    private buildWrongTapMarker(): void {
        this.wrongTapMarker.name = 'WrongTapRedXMarker';
        this.wrongTapMarker.visible = false;

        const barGeo = new THREE.BoxGeometry(0.11, 0.022, 0.008);
        const barMat = new THREE.MeshBasicMaterial({ color: 0xff2222 });

        const bar1 = new THREE.Mesh(barGeo, barMat);
        bar1.rotation.z = Math.PI / 4;
        const bar2 = new THREE.Mesh(barGeo, barMat);
        bar2.rotation.z = -Math.PI / 4;

        this.wrongTapMarker.add(bar1);
        this.wrongTapMarker.add(bar2);
        this.rightPaintingGroup.add(this.wrongTapMarker);
    }
    // #endregion

    // #region AUTO-BINDING MATTERCRAFT PNG NODES (`original.png`, `dif1.png` .. `dif6.png`)
    /**
     * Binds the PNG nodes dragged into `Game_4_DifferenceSpot` in Mattercraft:
     * - `original.png` -> Applied to Left and Right base painting canvases
     * - `dif1.png` .. `dif6.png` -> Applied to the 6 overlay layers on Right painting,
     *   and their non-transparent alpha pixels are automatically scanned to position each virtual 3D button!
     */
    public bindCustomSceneNodes(nodes: {
        originalNode?: any;
        diffNodes?: (any | null)[];
        gameFolder?: any;
    }): void {
        if (nodes.originalNode) this.rawOriginalNode = nodes.originalNode;
        if (nodes.diffNodes) {
            for (let i = 0; i < 6; i++) {
                if (nodes.diffNodes[i]) this.rawDiffNodes[i] = nodes.diffNodes[i];
            }
        }
        if (nodes.gameFolder) this.rawFolderNode = nodes.gameFolder;

        this.tryApplyCustomPaintingTextures();
    }

    /**
     * Extracts a `THREE.Texture` from a Mattercraft `Image` component (`node.texture` or `node.material.map`)
     * or from a raw Three.js `Object3D` child mesh inside `Game_4_DifferenceSpot`, and hides the raw template node.
     */
    private extractTextureAndHideNode(rawNode: any): THREE.Texture | null {
        if (!rawNode) return null;

        let tex: THREE.Texture | null = null;

        if (rawNode.texture && rawNode.texture.image) {
            tex = rawNode.texture;
        } else if (rawNode.material && rawNode.material.map && rawNode.material.map.image) {
            tex = rawNode.material.map;
        } else if (rawNode.mesh && rawNode.mesh.material && rawNode.mesh.material.map && rawNode.mesh.material.map.image) {
            tex = rawNode.mesh.material.map;
        } else {
            const obj: THREE.Object3D = rawNode.element || rawNode;
            if (obj && typeof obj.traverse === 'function') {
                obj.traverse((child: any) => {
                    if (!tex && child.isMesh && child.material && child.material.map && child.material.map.image) {
                        tex = child.material.map;
                    }
                });
            }
        }

        if (tex) {
            // Hide the raw Mattercraft Image plane so only our 2 framed paintings render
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

    private tryApplyCustomPaintingTextures(): void {
        // 1. Apply `original.png` texture to BOTH Left and Right base painting canvases
        if (!this.isOriginalTextureApplied && this.rawOriginalNode) {
            const origTex = this.extractTextureAndHideNode(this.rawOriginalNode);
            if (origTex) {
                this.isOriginalTextureApplied = true;
                this.leftBaseMat.map = origTex;
                this.leftBaseMat.needsUpdate = true;
                this.rightBaseMat.map = origTex;
                this.rightBaseMat.needsUpdate = true;
                console.log('[FindDifferenceGame] Applied custom original.png texture to Left & Right 720x1280 paintings!');
            }
        }

        // 2. Apply `dif1.png` .. `dif6.png` textures to the 6 overlay layers & auto-fit their virtual 3D hit buttons!
        for (let i = 0; i < 6; i++) {
            const slot = this.differenceSlots[i];
            if (!slot || slot.isCustomTextureApplied) continue;

            const rawDiff = this.rawDiffNodes[i];
            if (!rawDiff) continue;

            const diffTex = this.extractTextureAndHideNode(rawDiff);
            if (diffTex) {
                slot.isCustomTextureApplied = true;
                slot.layerMat.map = diffTex;
                slot.layerMat.needsUpdate = true;

                // Scan non-transparent pixels in dif<N>.png to position its virtual 3D button and green ring!
                this.fitVirtualButtonToOpaquePixels(slot, diffTex);
                console.log(`[FindDifferenceGame] Applied dif${i + 1}.png layer and fitted 3D virtual button!`);
            }
        }
    }

    /**
     * Scans the alpha channel of a `720 x 1280` transparent difference cutout (`dif1.png`..`dif6.png`)
     * to find the exact bounding box of non-transparent pixels, and positions `slot.hitButtonMesh`,
     * `slot.foundRingRight`, and `slot.foundRingLeft` right over that cutout!
     */
    private fitVirtualButtonToOpaquePixels(slot: DifferenceLayerSlot, texture: THREE.Texture): void {
        const img = texture.image as HTMLImageElement | HTMLCanvasElement | ImageBitmap | undefined;
        if (!img || typeof document === 'undefined') return;

        const imgW = (img as any).naturalWidth || (img as any).width || 0;
        const imgH = (img as any).naturalHeight || (img as any).height || 0;
        if (imgW <= 0 || imgH <= 0) return;

        try {
            // Downsample to 180 x 320 for fast alpha bounding-box scan
            const scanW = 180;
            const scanH = 320;
            const tempCanvas = document.createElement('canvas');
            tempCanvas.width = scanW;
            tempCanvas.height = scanH;
            const ctx = tempCanvas.getContext('2d');
            if (!ctx) return;

            ctx.drawImage(img as CanvasImageSource, 0, 0, scanW, scanH);
            const data = ctx.getImageData(0, 0, scanW, scanH).data;

            let minX = scanW;
            let maxX = -1;
            let minY = scanH;
            let maxY = -1;

            for (let y = 0; y < scanH; y++) {
                for (let x = 0; x < scanW; x++) {
                    const alpha = data[(y * scanW + x) * 4 + 3];
                    if (alpha > 28) {
                        if (x < minX) minX = x;
                        if (x > maxX) maxX = x;
                        if (y < minY) minY = y;
                        if (y > maxY) maxY = y;
                    }
                }
            }

            if (maxX >= minX && maxY >= minY) {
                const uCenter = ((minX + maxX) * 0.5) / scanW;
                // Canvas Y goes top->bottom (0..scanH), while Three.js plane UV V goes bottom->top (0..1)
                const vCenter = 1.0 - ((minY + maxY) * 0.5) / scanH;

                const uSpan = (maxX - minX + 1) / scanW;
                const vSpan = (maxY - minY + 1) / scanH;

                const localX = (uCenter - 0.5) * this.canvasWidth;
                const localY = (vCenter - 0.5) * this.canvasHeight;

                // Add generous touch padding (minimum 9.5cm x 9.5cm hit area) so tapping on mobile AR feels great
                const boxW = Math.max(0.095, uSpan * this.canvasWidth + 0.045);
                const boxH = Math.max(0.095, vSpan * this.canvasHeight + 0.045);

                slot.centerLocalX = localX;
                slot.centerLocalY = localY;
                slot.boxWidth = boxW;
                slot.boxHeight = boxH;

                slot.hitButtonMesh.position.set(localX, localY, 0.014);
                slot.hitButtonMesh.scale.set(boxW, boxH, 1);

                slot.foundRingRight.position.set(localX, localY, 0.017);
                slot.foundRingLeft.position.set(localX, localY, 0.017);

                const newRadius = Math.max(boxW, boxH) * 0.56;
                const newRingGeo = new THREE.RingGeometry(newRadius * 0.78, newRadius, 28);
                slot.foundRingRight.geometry.dispose();
                slot.foundRingRight.geometry = newRingGeo;
                slot.foundRingLeft.geometry.dispose();
                slot.foundRingLeft.geometry = newRingGeo;
            }
        } catch (e) {
            console.warn('[FindDifferenceGame] Alpha scan skipped for difference texture:', e);
        }
    }
    // #endregion

    // #region SCREEN TAP INTERACTION (VIRTUAL DIFFERENCE BUTTONS VS WRONG CANVAS TAP)
    protected override onPuzzlePointerDown(raycaster: THREE.Raycaster, _event: PointerEvent): void {
        // 1. Check if the player tapped one of the 6 Difference Virtual Buttons on the Right Painting
        const buttonHits = raycaster.intersectObjects(this.hitButtonsList, false);
        if (buttonHits.length > 0) {
            for (let i = 0; i < buttonHits.length; i++) {
                const hitObj = buttonHits[i].object;
                const slotIdx = hitObj.userData.differenceSlotIndex;
                if (typeof slotIdx === 'number' && this.differenceSlots[slotIdx]) {
                    const slot = this.differenceSlots[slotIdx];
                    if (!slot.isFound) {
                        this.markDifferenceSlotFound(slot);
                        return;
                    } else {
                        // Already found this difference — ignore tap without penalizing player
                        return;
                    }
                }
            }
        }

        // 2. Also allow tapping the matching spot on the Left (Original) painting or Right painting via local coordinates
        const canvasHits = raycaster.intersectObjects(this.backgroundCanvasesList, false);
        if (canvasHits.length > 0) {
            const hit = canvasHits[0];
            const hitPaintingGroup = hit.object === this.leftBaseMesh ? this.leftPaintingGroup : this.rightPaintingGroup;
            const localHitPoint = hit.point.clone();
            hitPaintingGroup.worldToLocal(localHitPoint);

            // Check if localHitPoint falls inside any unfound difference cutout's bounding box
            for (let i = 0; i < this.differenceSlots.length; i++) {
                const slot = this.differenceSlots[i];
                const halfW = slot.boxWidth * 0.55;
                const halfH = slot.boxHeight * 0.55;
                if (
                    Math.abs(localHitPoint.x - slot.centerLocalX) <= halfW &&
                    Math.abs(localHitPoint.y - slot.centerLocalY) <= halfH
                ) {
                    if (!slot.isFound) {
                        this.markDifferenceSlotFound(slot);
                    }
                    return;
                }
            }

            // 3. Tapped on the painting canvas outside all 6 differences -> WRONG ANSWER (-15s penalty!)
            this.showWrongTapFeedbackAt(localHitPoint.x, localHitPoint.y);
            this.applyWrongPlayTimePenalty();
        }
    }

    private markDifferenceSlotFound(slot: DifferenceLayerSlot): void {
        slot.isFound = true;
        slot.foundRingRight.visible = true;
        slot.foundRingLeft.visible = true;
        slot.foundRingTimer = 0.85; // Auto-hide the green circle after 0.85s (just like the wrong tap X!)
        this.registerPuzzleGoalSolved();
    }

    private showWrongTapFeedbackAt(localX: number, localY: number): void {
        this.wrongTapMarker.position.set(localX, localY, 0.019);
        this.wrongTapMarker.visible = true;
        this.wrongTapMarkerTimer = 0.65;
    }
    // #endregion

    // #region TIME-OVER POWER OFF & RESTART LIFECYCLE
    /**
     * Called by `BasePuzzleGame` when the 60s countdown reaches `00:00`.
     * Powers off both paintings (dims canvases with dark overlay and hides unfound difference layers)
     * until the player clicks Restart (`🔄`).
     */
    protected override onPuzzleTimeExpiredCustom(): void {
        if (this.leftPowerOffOverlay) this.leftPowerOffOverlay.visible = true;
        if (this.rightPowerOffOverlay) this.rightPowerOffOverlay.visible = true;

        for (let i = 0; i < this.differenceSlots.length; i++) {
            this.differenceSlots[i].layerMesh.visible = false;
        }
    }

    protected override onPuzzleUpdate(deltaTime: number): void {
        // Periodically scan for async-loaded Mattercraft Image textures
        if (!this.isOriginalTextureApplied || this.hasUnboundDiffTextures()) {
            this.assetScanTimer += deltaTime;
            if (this.assetScanTimer >= 0.25) {
                this.assetScanTimer = 0;
                this.tryApplyCustomPaintingTextures();
            }
        }

        if (this.wrongTapMarkerTimer > 0) {
            this.wrongTapMarkerTimer -= deltaTime;
            if (this.wrongTapMarkerTimer <= 0) {
                this.wrongTapMarkerTimer = 0;
                this.wrongTapMarker.visible = false;
            }
        }

        // Auto-hide each found difference's green circle after its timer expires
        for (let i = 0; i < this.differenceSlots.length; i++) {
            const slot = this.differenceSlots[i];
            if (slot.foundRingTimer > 0) {
                slot.foundRingTimer -= deltaTime;
                if (slot.foundRingTimer <= 0) {
                    slot.foundRingTimer = 0;
                    slot.foundRingRight.visible = false;
                    slot.foundRingLeft.visible = false;
                }
            }
        }
    }

    private hasUnboundDiffTextures(): boolean {
        for (let i = 0; i < this.differenceSlots.length; i++) {
            if (!this.differenceSlots[i].isCustomTextureApplied) return true;
        }
        return false;
    }

    public override restartTrial(): void {
        this.tryApplyCustomPaintingTextures();

        this.isActive = true;
        this.isCompleted = false;
        this.isTrialWon = false;
        this.remainingTime = this.puzzleTimeLimit;
        this.solvedCount = 0;
        this.wrongCooldownTimer = 0;

        this.collectible.reset();
        this.gemWrapper.visible = false;
        this.wrongTapMarker.visible = false;
        this.wrongTapMarkerTimer = 0;

        if (this.leftPowerOffOverlay) this.leftPowerOffOverlay.visible = false;
        if (this.rightPowerOffOverlay) this.rightPowerOffOverlay.visible = false;

        for (let i = 0; i < this.differenceSlots.length; i++) {
            const slot = this.differenceSlots[i];
            slot.isFound = false;
            slot.foundRingTimer = 0;
            slot.layerMesh.visible = true;
            slot.foundRingRight.visible = false;
            slot.foundRingLeft.visible = false;
        }

        this.resetTimer();
        this.startTimer();
        soundManager.stopOrbLoop();
        if (this.isPlaced && this.container.visible) {
            soundManager.playLevelStart();
        }

        this.phase = 'ACTIVE_PUZZLE';
        this.updatePuzzleUIVisibility();
        this.syncRestartAvailability(true);

        uiManager.puzzleUI.showFindDifferenceStart(
            this.totalGoals,
            this.puzzleTimeLimit,
            this.wrongPenaltySeconds
        );
    }

    public override onWin(): void {
        super.onWin();
        uiManager.puzzleUI.showPuzzleVictory('Spot the Differences Paintings');
    }
    // #endregion
}
