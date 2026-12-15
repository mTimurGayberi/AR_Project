import type { NotificationType } from '../core/BaseMiniGame';

export interface GameDropdownOption {
    gameNumber: number;
    label: string;
    enabled: boolean;
}

const HUD_ASSETS = {
    fukutsuLogo: new URL('./assets/fukutsu_logo.png', import.meta.url).toString(),
    kitsunebiOrb: new URL('./assets/kitsunebi_orb_icon.png', import.meta.url).toString(),
    pauseBtnBg: new URL('./assets/pause_btn_bg.svg', import.meta.url).toString(),
    pauseBtnBgActive: new URL('./assets/pause_btn_bg_active.svg', import.meta.url).toString(),
    pauseBtnBars: new URL('./assets/pause_btn_bars.svg', import.meta.url).toString(),
    pauseMenuCard: new URL('./assets/pause_menu_card.svg', import.meta.url).toString(),
    pauseBtnResume: new URL('./assets/pause_btn_resume.svg', import.meta.url).toString(),
    pauseBtnRestart: new URL('./assets/pause_btn_restart.svg', import.meta.url).toString(),
    pauseBtnExit: new URL('./assets/pause_btn_exit.svg', import.meta.url).toString(),
    questMapOrb: new URL('./assets/quest_map_orb.png', import.meta.url).toString(),
    questMapPath: new URL('./assets/quest_map_path.svg', import.meta.url).toString(),
    questNodeDefault: new URL('./assets/quest_node_default.svg', import.meta.url).toString(),
    questNodeActive: new URL('./assets/quest_node_active.svg', import.meta.url).toString(),
};

interface QuestMapStationDef {
    gameNumber: number;
    label: string;
    nodeLeft: number;
    nodeTop: number;
    labelLeft: number;
    labelTop: number;
}

/**
 * GameHUD
 * 
 * Figma-faithful WebAR Heads-Up Display ("Fukutsu — AR Project") for all 10 mini-games.
 * Implements Step 1 UI Screens:
 * - Top-Left `||` Pause Button (`Group 13`) -> Opens Figma Pause Menu Modal (`RESUME` / `RESTART` / `EXIT`)
 * - Top-Right `0 / 10` Kitsunebi Orb Counter (`Group 23`) -> Opens Cream S-Curve Quest Map (`iPhone 14 & 15 Pro Max - 14`)
 * - Compact Cream 10-Game Selector Dropdown & Elapsed Timer pill centered in top bar
 * - High-contrast Notification Banner & Red Damage Vignette
 */
export class GameHUD {
    // #region FIGMA DESIGN TOKENS ("FUKUTSU")
    public readonly colors = {
        creamBg: '#fffbf3',
        creamCard: '#fefbf4',
        creamMapBg: '#f6f0e5',
        creamBorder: '#e8dec8',
        creamShadow: '#f2ead7',
        redAccent: '#eb3d34',
        redShadow: '#c40202',
        darkText: '#353230',
        brownText: '#31230e',
        mutedText: '#6b5d4d',
        errorBg: 'rgba(235, 61, 52, 0.96)',
        warningBg: 'rgba(234, 88, 12, 0.96)',
        successBg: 'rgba(16, 185, 129, 0.96)',
        infoBg: 'rgba(255, 251, 243, 0.96)',
    };
    // #endregion

    // #region DOM ELEMENTS & STATE
    private container: HTMLElement | null = null;
    private topBar: HTMLElement | null = null;
    private pauseBtn: HTMLButtonElement | null = null;
    private pauseBtnBgImg: HTMLImageElement | null = null;
    private orbCounterBtn: HTMLButtonElement | null = null;
    private orbCounterTextEl: HTMLElement | null = null;
    private timerPill: HTMLElement | null = null;
    private gameSelectEl: HTMLSelectElement | null = null;
    private alertBanner: HTMLElement | null = null;
    private failVignette: HTMLElement | null = null;

    // Pause Menu Modal (`47:202` — Group 13 Variant2)
    private pauseModalEl: HTMLElement | null = null;
    private pauseRestartBtn: HTMLButtonElement | null = null;
    private isPauseMenuOpen: boolean = false;

    // Quest Map Modal (`92:260` — Cream S-Curve Progression Map)
    private questMapModalEl: HTMLElement | null = null;
    private questMapCounterTextEl: HTMLElement | null = null;
    private questMapNodeImgs: Map<number, HTMLImageElement> = new Map();
    private isQuestMapOpen: boolean = false;

    private hideBannerTimer: any = null;
    private isLaunched: boolean = false;
    private isPlaced: boolean = false;
    private isRestartAllowed: boolean = false;
    private activeGameNumber: number | null = null;
    private collectedCount: number = 0;
    private totalItemsCount: number = 10;

    private dropdownOptions: GameDropdownOption[] = [
        { gameNumber: 1,  label: '1. 🏮 Simon Lanterns [Memory]',    enabled: true },
        { gameNumber: 2,  label: '2. 🥷 Shuriken Throw [Shooting]',  enabled: true },
        { gameNumber: 3,  label: '3. 🖼️ Paintings [Puzzle]',         enabled: true },
        { gameNumber: 4,  label: '4. 🌉 Glass Bridge [Memory]',      enabled: true },
        { gameNumber: 5,  label: '5. 🎯 Mockers Game [Shooting]',    enabled: true },
        { gameNumber: 6,  label: '6. 📦 Boxes [Puzzle]',             enabled: false },
        { gameNumber: 7,  label: '7. 🍜 Cooking [Memory]',           enabled: false },
        { gameNumber: 8,  label: '8. 🍙 Feed the Master [Shooting]', enabled: false },
        { gameNumber: 9,  label: '9. 🧩 Puzzle [Puzzle]',            enabled: false },
        { gameNumber: 10, label: '10. 🔥 Test Fireball [Shooting]',  enabled: false },
    ];

    // 6 S-curve station positions matching Figma `92:260` (430x932 reference, relative to top: 90px)
    private readonly questMapStations: QuestMapStationDef[] = [
        { gameNumber: 1, label: 'Simon Lanterns', nodeLeft: 170, nodeTop: 574, labelLeft: 215.5, labelTop: 673.5 },
        { gameNumber: 2, label: 'Shuriken Throw', nodeLeft: 93,  nodeTop: 423, labelLeft: 142.5, labelTop: 523.5 },
        { gameNumber: 3, label: 'Paintings',      nodeLeft: 244, nodeTop: 423, labelLeft: 288.5, labelTop: 528.5 },
        { gameNumber: 4, label: 'Glass Bridge',   nodeLeft: 170, nodeTop: 268, labelLeft: 215.5, labelTop: 368.5 },
        { gameNumber: 5, label: 'Mockers Game',   nodeLeft: 97,  nodeTop: 124, labelLeft: 142.5, labelTop: 221.5 },
        { gameNumber: 6, label: 'Boxes Puzzle',   nodeLeft: 244, nodeTop: 126, labelLeft: 289.5, labelTop: 221.5 },
    ];
    // #endregion

    // Callbacks wired to index.ts
    public onRestartClicked?: () => void;
    public onResetAllClicked?: () => void;
    public onExitToTitleClicked?: () => void;
    public onPlacementChanged?: (placed: boolean) => void;
    public onGameSelected?: (gameNumber: number) => void;

    constructor() {
        if (typeof document !== 'undefined') {
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', () => this.buildHUD());
            } else {
                this.buildHUD();
            }
        }
    }

    // #region BUILD HUD, PAUSE MODAL & QUEST MAP
    private buildHUD(): void {
        // 1. Full-screen Red Failure Vignette
        this.failVignette = document.createElement('div');
        this.failVignette.id = 'hud-vignette';
        this.failVignette.style.position = 'fixed';
        this.failVignette.style.inset = '0';
        this.failVignette.style.pointerEvents = 'none';
        this.failVignette.style.zIndex = '999990';
        this.failVignette.style.opacity = '0';
        this.failVignette.style.transition = 'opacity 0.3s ease';
        this.failVignette.style.boxShadow = 'inset 0 0 65px 25px rgba(235, 61, 52, 0.8)';
        this.failVignette.style.transform = 'translate3d(0, 0, 0)';
        (this.failVignette.style as any).webkitTransform = 'translate3d(0, 0, 0)';
        document.body.appendChild(this.failVignette);

        // 2. Top Header Container (`#game-hud`)
        this.container = document.createElement('div');
        this.container.id = 'game-hud';
        this.container.style.position = 'fixed';
        this.container.style.top = '46px'; // Clears iOS Dynamic Island & notch
        this.container.style.left = '0';
        this.container.style.right = '0';
        this.container.style.padding = '0 18px';
        this.container.style.boxSizing = 'border-box';
        this.container.style.zIndex = '999999';
        this.container.style.display = 'none'; // Hidden until [START] is tapped
        this.container.style.flexDirection = 'column';
        this.container.style.alignItems = 'center';
        this.container.style.pointerEvents = 'none';
        this.container.style.fontFamily = "'Zen Maru Gothic', system-ui, -apple-system, sans-serif";

        // 3. Top Row: [Left: Pause ||] — [Center: Game Switcher + Timer] — [Right: 0/10 Kitsunebi Orb]
        this.topBar = document.createElement('div');
        this.topBar.id = 'hud-top-bar';
        this.topBar.style.display = 'flex';
        this.topBar.style.alignItems = 'flex-start';
        this.topBar.style.justifyContent = 'space-between';
        this.topBar.style.width = '100%';
        this.topBar.style.maxWidth = '460px';
        this.topBar.style.gap = '10px';
        this.topBar.style.pointerEvents = 'none';

        // 3A. Top-Left Figma Pause Button (`||`)
        this.pauseBtn = this.createFigmaPauseButton(() => this.openPauseMenu());
        this.pauseBtn.id = 'hud-pause-btn';
        this.pauseBtn.style.marginTop = '6px';
        this.topBar.appendChild(this.pauseBtn);

        // 3B. Center Column: Compact Cream 10-Game Selector + Small Timer Pill
        const centerCol = document.createElement('div');
        centerCol.style.display = 'flex';
        centerCol.style.flexDirection = 'column';
        centerCol.style.alignItems = 'center';
        centerCol.style.gap = '5px';
        centerCol.style.flex = '1';
        centerCol.style.minWidth = '0';
        centerCol.style.marginTop = '8px';
        centerCol.style.pointerEvents = 'none';

        this.gameSelectEl = document.createElement('select');
        this.gameSelectEl.id = 'hud-game-select';
        this.gameSelectEl.style.pointerEvents = 'auto';
        this.gameSelectEl.style.touchAction = 'manipulation';
        this.gameSelectEl.style.background = this.colors.creamCard;
        this.gameSelectEl.style.color = this.colors.darkText;
        this.gameSelectEl.style.border = `1.5px solid ${this.colors.creamBorder}`;
        this.gameSelectEl.style.borderRadius = '18px';
        this.gameSelectEl.style.padding = '7px 12px';
        this.gameSelectEl.style.fontFamily = "'Zen Maru Gothic', system-ui, sans-serif";
        this.gameSelectEl.style.fontSize = '12.5px';
        this.gameSelectEl.style.fontWeight = '700';
        this.gameSelectEl.style.lineHeight = '1.2';
        this.gameSelectEl.style.cursor = 'pointer';
        this.gameSelectEl.style.outline = 'none';
        this.gameSelectEl.style.width = '100%';
        this.gameSelectEl.style.maxWidth = '230px';
        this.gameSelectEl.style.boxShadow = `0 3px 0 ${this.colors.creamShadow}, 0 4px 12px rgba(43, 39, 36, 0.14)`;
        (this.gameSelectEl.style as any).webkitTapHighlightColor = 'transparent';

        this.populateDropdownOptions();

        this.gameSelectEl.addEventListener('pointerdown', (e) => e.stopPropagation());
        this.gameSelectEl.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
        this.gameSelectEl.addEventListener('click', (e) => e.stopPropagation());
        this.gameSelectEl.addEventListener('change', (e) => {
            e.stopPropagation();
            const val = parseInt(this.gameSelectEl?.value || '', 10);
            if (!isNaN(val) && val >= 1) {
                this.setVignetteVisible(false);
                this.setActiveGameNumber(val);
                this.onGameSelected?.(val);
            }
        });
        centerCol.appendChild(this.gameSelectEl);

        this.timerPill = document.createElement('div');
        this.timerPill.id = 'hud-counter';
        this.timerPill.style.display = 'none';
        this.timerPill.style.background = 'rgba(254, 251, 244, 0.92)';
        this.timerPill.style.color = this.colors.mutedText;
        this.timerPill.style.border = `1px solid ${this.colors.creamBorder}`;
        this.timerPill.style.borderRadius = '14px';
        this.timerPill.style.padding = '3px 11px';
        this.timerPill.style.fontSize = '11.5px';
        this.timerPill.style.fontWeight = '700';
        this.timerPill.style.boxShadow = '0 2px 8px rgba(43, 39, 36, 0.12)';
        this.timerPill.innerText = '00:00';
        centerCol.appendChild(this.timerPill);

        this.topBar.appendChild(centerCol);

        // 3C. Top-Right Figma Kitsunebi Orb Counter (`Group 23` — 64x64px, opens Quest Map!)
        this.orbCounterBtn = this.createFigmaOrbCounterButton(HUD_ASSETS.kitsunebiOrb, () => this.openQuestMap());
        this.orbCounterBtn.id = 'hud-orb-counter-btn';
        this.topBar.appendChild(this.orbCounterBtn);

        this.container.appendChild(this.topBar);

        // 4. Alert Banner
        this.alertBanner = document.createElement('div');
        this.alertBanner.id = 'hud-banner';
        this.alertBanner.style.marginTop = '10px';
        this.alertBanner.style.padding = '10px 18px';
        this.alertBanner.style.borderRadius = '16px';
        this.alertBanner.style.fontSize = '13.5px';
        this.alertBanner.style.fontWeight = '700';
        this.alertBanner.style.display = 'none';
        this.alertBanner.style.textAlign = 'center';
        this.alertBanner.style.maxWidth = '400px';
        this.alertBanner.style.transition = 'all 0.25s ease';
        this.alertBanner.style.pointerEvents = 'none';
        this.container.appendChild(this.alertBanner);

        document.body.appendChild(this.container);

        // 5. Build Figma Pause Menu Modal (`47:202`) & Quest Map Modal (`92:260`)
        this.buildPauseMenuModal();
        this.buildQuestMapModal();

        // 6. Auto-detect placement state
        this.setupPlacementObserver();
    }

    private createFigmaPauseButton(onClick: () => void, isActiveVariant: boolean = false): HTMLButtonElement {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.style.position = 'relative';
        btn.style.width = '52.85px';
        btn.style.height = '51px';
        btn.style.flexShrink = '0';
        btn.style.padding = '0';
        btn.style.border = 'none';
        btn.style.background = 'transparent';
        btn.style.cursor = 'pointer';
        btn.style.outline = 'none';
        btn.style.pointerEvents = 'auto';
        btn.style.touchAction = 'manipulation';
        (btn.style as any).webkitTapHighlightColor = 'transparent';
        btn.style.transition = 'transform 0.12s ease';

        const bgImg = document.createElement('img');
        bgImg.src = isActiveVariant ? HUD_ASSETS.pauseBtnBgActive : HUD_ASSETS.pauseBtnBg;
        bgImg.alt = '';
        bgImg.width = 53;
        bgImg.height = 51;
        bgImg.style.position = 'absolute';
        bgImg.style.top = '0';
        bgImg.style.left = '0';
        bgImg.style.width = '52.85px';
        bgImg.style.height = '51px';
        bgImg.style.pointerEvents = 'none';
        btn.appendChild(bgImg);

        if (!isActiveVariant) {
            this.pauseBtnBgImg = bgImg;
        }

        const barsImg = document.createElement('img');
        barsImg.src = HUD_ASSETS.pauseBtnBars;
        barsImg.alt = 'Pause';
        barsImg.width = 14;
        barsImg.height = 19;
        barsImg.style.position = 'absolute';
        barsImg.style.left = '50%';
        barsImg.style.top = '50%';
        barsImg.style.transform = 'translate(-50%, -50%)';
        barsImg.style.width = '14px';
        barsImg.style.height = '19px';
        barsImg.style.pointerEvents = 'none';
        btn.appendChild(barsImg);

        btn.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            btn.style.transform = 'scale(0.93)';
        });
        btn.addEventListener('pointerup', (e) => {
            e.stopPropagation();
            btn.style.transform = 'scale(1.0)';
        });
        btn.addEventListener('pointerleave', () => {
            btn.style.transform = 'scale(1.0)';
        });
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            onClick();
        });

        return btn;
    }

    private createFigmaOrbCounterButton(orbAssetUrl: string, onClick: () => void): HTMLButtonElement {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.style.position = 'relative';
        btn.style.width = '64px';
        btn.style.height = '64px';
        btn.style.flexShrink = '0';
        btn.style.padding = '0';
        btn.style.border = 'none';
        btn.style.background = 'transparent';
        btn.style.cursor = 'pointer';
        btn.style.outline = 'none';
        btn.style.pointerEvents = 'auto';
        btn.style.touchAction = 'manipulation';
        (btn.style as any).webkitTapHighlightColor = 'transparent';
        btn.style.transition = 'transform 0.12s ease';

        // Cream rounded card underneath (`41:1142` — inset top 26px, height 38px)
        const card = document.createElement('div');
        card.style.position = 'absolute';
        card.style.left = '0';
        card.style.right = '0';
        card.style.bottom = '0';
        card.style.height = '38px';
        card.style.background = this.colors.creamCard;
        card.style.borderRadius = '12px';
        card.style.boxShadow = `0 4px 0 ${this.colors.creamShadow}, 0 4px 12px rgba(43, 39, 36, 0.14)`;
        card.style.display = 'flex';
        card.style.alignItems = 'center';
        card.style.justifyContent = 'center';
        card.style.paddingTop = '6px';
        card.style.boxSizing = 'border-box';
        card.style.pointerEvents = 'none';

        const countText = document.createElement('span');
        countText.style.fontFamily = "'Zen Maru Gothic', system-ui, sans-serif";
        countText.style.fontWeight = '900';
        countText.style.fontSize = '14px';
        countText.style.color = this.colors.darkText;
        countText.style.textShadow = '0 2px 4px rgba(0, 0, 0, 0.18)';
        countText.style.whiteSpace = 'nowrap';
        countText.innerText = '0 / 10';
        card.appendChild(countText);
        btn.appendChild(card);

        this.orbCounterTextEl = countText;

        // Overlapping Kitsunebi Orb Icon (`297:293` — 38x38 centered at top)
        const orbImg = document.createElement('img');
        orbImg.src = orbAssetUrl;
        orbImg.alt = 'Kitsunebi Orbs';
        orbImg.width = 38;
        orbImg.height = 38;
        orbImg.style.position = 'absolute';
        orbImg.style.top = '0';
        orbImg.style.left = '50%';
        orbImg.style.transform = 'translateX(-50%)';
        orbImg.style.width = '38px';
        orbImg.style.height = '38px';
        orbImg.style.objectFit = 'contain';
        orbImg.style.pointerEvents = 'none';
        btn.appendChild(orbImg);

        btn.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            btn.style.transform = 'scale(0.93)';
        });
        btn.addEventListener('pointerup', (e) => {
            e.stopPropagation();
            btn.style.transform = 'scale(1.0)';
        });
        btn.addEventListener('pointerleave', () => {
            btn.style.transform = 'scale(1.0)';
        });
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            onClick();
        });

        return btn;
    }

    /**
     * Builds the Figma Pause Menu Modal (`47:202` — `Group 13`, `Property 1=Variant2`).
     * Features the dimmed backdrop, cream card SVG, overlapping Fukutsu logo,
     * and the 3 red-text cream pill buttons: RESUME, RESTART, EXIT.
     */
    private buildPauseMenuModal(): void {
        this.pauseModalEl = document.createElement('div');
        this.pauseModalEl.id = 'hud-pause-modal';
        this.pauseModalEl.style.position = 'fixed';
        this.pauseModalEl.style.inset = '0';
        this.pauseModalEl.style.background = 'rgba(0, 0, 0, 0.37)';
        this.pauseModalEl.style.zIndex = '1000005';
        this.pauseModalEl.style.display = 'none';
        this.pauseModalEl.style.alignItems = 'center';
        this.pauseModalEl.style.justifyContent = 'center';
        this.pauseModalEl.style.pointerEvents = 'auto';
        this.pauseModalEl.style.fontFamily = "'Zen Maru Gothic', system-ui, sans-serif";

        this.pauseModalEl.addEventListener('pointerdown', (e) => e.stopPropagation());
        this.pauseModalEl.addEventListener('click', (e) => {
            e.stopPropagation();
            if (e.target === this.pauseModalEl) {
                this.closePauseMenu();
            }
        });

        // Top-left active Pause button mirrors Figma `47:203`
        const topLeftPause = this.createFigmaPauseButton(() => this.closePauseMenu(), true);
        topLeftPause.style.position = 'fixed';
        topLeftPause.style.top = '52px';
        topLeftPause.style.left = '18px';
        this.pauseModalEl.appendChild(topLeftPause);

        // Card container (`278.6 x 425px` holding logo overlapping top of `278.6 x 347.32` card)
        const cardWrap = document.createElement('div');
        cardWrap.style.position = 'relative';
        cardWrap.style.width = '278.6px';
        cardWrap.style.height = '425px';
        cardWrap.style.display = 'flex';
        cardWrap.style.flexDirection = 'column';
        cardWrap.style.alignItems = 'center';

        // Cream card SVG (`pause_menu_card.svg`, exact 278.6 x 347.322 proportions)
        const cardBg = document.createElement('img');
        cardBg.src = HUD_ASSETS.pauseMenuCard;
        cardBg.alt = '';
        cardBg.width = 279;
        cardBg.height = 347;
        cardBg.style.position = 'absolute';
        cardBg.style.top = '78px';
        cardBg.style.left = '0';
        cardBg.style.width = '278.6px';
        cardBg.style.height = '347.32px';
        cardBg.style.pointerEvents = 'none';
        cardWrap.appendChild(cardBg);

        // Overlapping Fukutsu Logo (`232 x 150px` from Figma `219:2576`)
        const logoImg = document.createElement('img');
        logoImg.src = HUD_ASSETS.fukutsuLogo;
        logoImg.alt = 'Fukutsu';
        logoImg.width = 232;
        logoImg.height = 150;
        logoImg.style.position = 'relative';
        logoImg.style.zIndex = '2';
        logoImg.style.width = '232px';
        logoImg.style.height = '150px';
        logoImg.style.objectFit = 'contain';
        logoImg.style.pointerEvents = 'none';
        cardWrap.appendChild(logoImg);

        // Buttons Stack (RESUME, RESTART, EXIT)
        const buttonsStack = document.createElement('div');
        buttonsStack.style.position = 'relative';
        buttonsStack.style.zIndex = '2';
        buttonsStack.style.display = 'flex';
        buttonsStack.style.flexDirection = 'column';
        buttonsStack.style.alignItems = 'center';
        buttonsStack.style.gap = '24px';
        buttonsStack.style.marginTop = '12px';

        const resumeBtn = this.createFigmaPauseOptionButton('RESUME', HUD_ASSETS.pauseBtnResume, () => {
            this.closePauseMenu();
        });
        buttonsStack.appendChild(resumeBtn);

        this.pauseRestartBtn = this.createFigmaPauseOptionButton('RESTART', HUD_ASSETS.pauseBtnRestart, () => {
            this.closePauseMenu();
            this.setVignetteVisible(false);
            this.onRestartClicked?.();
        });
        buttonsStack.appendChild(this.pauseRestartBtn);

        const exitBtn = this.createFigmaPauseOptionButton('EXIT', HUD_ASSETS.pauseBtnExit, () => {
            this.closePauseMenu();
            this.closeQuestMap();
            this.returnToSplashScreen();
            this.onExitToTitleClicked?.();
        });
        buttonsStack.appendChild(exitBtn);

        cardWrap.appendChild(buttonsStack);
        this.pauseModalEl.appendChild(cardWrap);
        document.body.appendChild(this.pauseModalEl);
    }

    private createFigmaPauseOptionButton(label: string, bgSvgUrl: string, onClick: () => void): HTMLButtonElement {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.style.position = 'relative';
        btn.style.width = '208.45px';
        btn.style.height = '52.02px';
        btn.style.padding = '0';
        btn.style.border = 'none';
        btn.style.background = 'transparent';
        btn.style.cursor = 'pointer';
        btn.style.outline = 'none';
        btn.style.display = 'flex';
        btn.style.alignItems = 'center';
        btn.style.justifyContent = 'center';
        btn.style.touchAction = 'manipulation';
        (btn.style as any).webkitTapHighlightColor = 'transparent';
        btn.style.transition = 'transform 0.12s ease';

        const bgImg = document.createElement('img');
        bgImg.src = bgSvgUrl;
        bgImg.alt = '';
        bgImg.width = 208;
        bgImg.height = 52;
        bgImg.style.position = 'absolute';
        bgImg.style.top = '0';
        bgImg.style.left = '0';
        bgImg.style.width = '208.45px';
        bgImg.style.height = '52.02px';
        bgImg.style.pointerEvents = 'none';
        btn.appendChild(bgImg);

        const textEl = document.createElement('span');
        textEl.innerText = label;
        textEl.style.position = 'relative';
        textEl.style.zIndex = '2';
        textEl.style.fontFamily = "'Zen Maru Gothic', system-ui, sans-serif";
        textEl.style.fontWeight = '700';
        textEl.style.fontSize = '14px';
        textEl.style.letterSpacing = '0.4px';
        textEl.style.color = this.colors.redAccent;
        textEl.style.pointerEvents = 'none';
        btn.appendChild(textEl);

        btn.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            btn.style.transform = 'scale(0.95)';
        });
        btn.addEventListener('pointerup', (e) => {
            e.stopPropagation();
            btn.style.transform = 'scale(1.0)';
        });
        btn.addEventListener('pointerleave', () => {
            btn.style.transform = 'scale(1.0)';
        });
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            onClick();
        });

        return btn;
    }

    /**
     * Builds the Figma Cream S-Curve Quest Map Modal (`92:260` — `iPhone 14 & 15 Pro Max - 14`).
     * Opened by tapping the top-right `0 / 10` Kitsunebi orb counter.
     */
    private buildQuestMapModal(): void {
        this.questMapModalEl = document.createElement('div');
        this.questMapModalEl.id = 'hud-quest-map-modal';
        this.questMapModalEl.style.position = 'fixed';
        this.questMapModalEl.style.inset = '0';
        this.questMapModalEl.style.background = this.colors.creamMapBg;
        this.questMapModalEl.style.zIndex = '1000004';
        this.questMapModalEl.style.display = 'none';
        this.questMapModalEl.style.flexDirection = 'column';
        this.questMapModalEl.style.alignItems = 'center';
        this.questMapModalEl.style.justifyContent = 'space-between';
        this.questMapModalEl.style.padding = '52px 0 36px 0';
        this.questMapModalEl.style.boxSizing = 'border-box';
        this.questMapModalEl.style.overflowY = 'auto';
        this.questMapModalEl.style.pointerEvents = 'auto';
        this.questMapModalEl.style.fontFamily = "'Zen Maru Gothic', system-ui, sans-serif";

        this.questMapModalEl.addEventListener('pointerdown', (e) => e.stopPropagation());
        this.questMapModalEl.addEventListener('click', (e) => e.stopPropagation());

        // Top-left Pause button (`92:281`)
        const mapPauseBtn = this.createFigmaPauseButton(() => this.openPauseMenu(), false);
        mapPauseBtn.style.position = 'fixed';
        mapPauseBtn.style.top = '52px';
        mapPauseBtn.style.left = '18px';
        mapPauseBtn.style.zIndex = '5';
        this.questMapModalEl.appendChild(mapPauseBtn);

        // Centered proportional 430x720 map stage (scaled gracefully on narrow viewports)
        const mapStageOuter = document.createElement('div');
        mapStageOuter.style.position = 'relative';
        mapStageOuter.style.width = '100%';
        mapStageOuter.style.display = 'flex';
        mapStageOuter.style.justifyContent = 'center';
        mapStageOuter.style.alignItems = 'center';
        mapStageOuter.style.flex = '1';

        const mapStage = document.createElement('div');
        mapStage.style.position = 'relative';
        mapStage.style.width = '430px';
        mapStage.style.height = '710px';
        mapStage.style.flexShrink = '0';
        mapStage.style.transformOrigin = 'center center';

        const updateMapScale = () => {
            if (typeof window === 'undefined') return;
            const scaleW = Math.min(1, (window.innerWidth - 8) / 430);
            const scaleH = Math.min(1, (window.innerHeight - 160) / 710);
            const s = Math.max(0.62, Math.min(scaleW, scaleH));
            mapStage.style.transform = `scale(${s.toFixed(3)})`;
        };
        updateMapScale();
        if (typeof window !== 'undefined') {
            window.addEventListener('resize', updateMapScale);
        }

        // S-curve winding terracotta path (`quest_map_path.svg`, natural 342.434 x 587)
        const pathImg = document.createElement('img');
        pathImg.src = HUD_ASSETS.questMapPath;
        pathImg.alt = '';
        pathImg.width = 342;
        pathImg.height = 587;
        pathImg.style.position = 'absolute';
        pathImg.style.left = '44px';
        pathImg.style.top = '47px';
        pathImg.style.width = '342.43px';
        pathImg.style.height = '587px';
        pathImg.style.pointerEvents = 'none';
        mapStage.appendChild(pathImg);

        // Top `0 / 10` Orb Counter on the Map (`92:274` — at left 244, top 7 relative to stage)
        const mapBadge = document.createElement('div');
        mapBadge.style.position = 'absolute';
        mapBadge.style.left = '244px';
        mapBadge.style.top = '7px';
        mapBadge.style.width = '64px';
        mapBadge.style.height = '65px';

        const mapBadgeCard = document.createElement('div');
        mapBadgeCard.style.position = 'absolute';
        mapBadgeCard.style.top = '27px';
        mapBadgeCard.style.left = '0';
        mapBadgeCard.style.width = '64px';
        mapBadgeCard.style.height = '38px';
        mapBadgeCard.style.background = this.colors.creamCard;
        mapBadgeCard.style.borderRadius = '12px';
        mapBadgeCard.style.boxShadow = `0 4px 0 ${this.colors.creamShadow}`;
        mapBadgeCard.style.display = 'flex';
        mapBadgeCard.style.alignItems = 'center';
        mapBadgeCard.style.justifyContent = 'center';
        mapBadgeCard.style.paddingTop = '6px';
        mapBadgeCard.style.boxSizing = 'border-box';

        this.questMapCounterTextEl = document.createElement('span');
        this.questMapCounterTextEl.style.fontWeight = '900';
        this.questMapCounterTextEl.style.fontSize = '14px';
        this.questMapCounterTextEl.style.color = '#2b150a';
        this.questMapCounterTextEl.style.textShadow = '0 2px 4px rgba(0, 0, 0, 0.2)';
        this.questMapCounterTextEl.innerText = '0 / 10';
        mapBadgeCard.appendChild(this.questMapCounterTextEl);
        mapBadge.appendChild(mapBadgeCard);

        const mapOrbImg = document.createElement('img');
        mapOrbImg.src = HUD_ASSETS.questMapOrb;
        mapOrbImg.alt = '';
        mapOrbImg.width = 42;
        mapOrbImg.height = 40;
        mapOrbImg.style.position = 'absolute';
        mapOrbImg.style.top = '0';
        mapOrbImg.style.left = '11px';
        mapOrbImg.style.width = '42px';
        mapOrbImg.style.height = '40px';
        mapOrbImg.style.objectFit = 'contain';
        mapBadge.appendChild(mapOrbImg);

        mapStage.appendChild(mapBadge);

        // 6 Interactive Circular Station Nodes along the S-curve
        this.questMapNodeImgs.clear();
        for (let i = 0; i < this.questMapStations.length; i++) {
            const st = this.questMapStations[i];

            const nodeBtn = document.createElement('button');
            nodeBtn.type = 'button';
            nodeBtn.style.position = 'absolute';
            nodeBtn.style.left = `${st.nodeLeft}px`;
            nodeBtn.style.top = `${st.nodeTop}px`;
            nodeBtn.style.width = '91px';
            nodeBtn.style.height = '99px';
            nodeBtn.style.padding = '0';
            nodeBtn.style.border = 'none';
            nodeBtn.style.background = 'transparent';
            nodeBtn.style.cursor = 'pointer';
            nodeBtn.style.outline = 'none';
            (nodeBtn.style as any).webkitTapHighlightColor = 'transparent';

            const nodeImg = document.createElement('img');
            nodeImg.src = HUD_ASSETS.questNodeDefault;
            nodeImg.alt = st.label;
            nodeImg.width = 91;
            nodeImg.height = 99;
            nodeImg.style.width = '91px';
            nodeImg.style.height = '99px';
            nodeImg.style.display = 'block';
            nodeImg.style.pointerEvents = 'none';
            nodeBtn.appendChild(nodeImg);

            const numSpan = document.createElement('span');
            numSpan.innerText = String(st.gameNumber);
            numSpan.style.position = 'absolute';
            numSpan.style.left = '50%';
            numSpan.style.top = '45%';
            numSpan.style.transform = 'translate(-50%, -50%)';
            numSpan.style.fontWeight = '900';
            numSpan.style.fontSize = '22px';
            numSpan.style.color = this.colors.brownText;
            numSpan.style.pointerEvents = 'none';
            nodeBtn.appendChild(numSpan);

            this.questMapNodeImgs.set(st.gameNumber, nodeImg);

            nodeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                // Allow jumping directly to playable mini-games from the Quest Map!
                const opt = this.findDropdownOption(st.gameNumber);
                if (opt && opt.enabled) {
                    this.closeQuestMap();
                    this.setVignetteVisible(false);
                    this.setActiveGameNumber(st.gameNumber);
                    this.onGameSelected?.(st.gameNumber);
                } else {
                    this.notify(`🚧 ${st.label} is coming soon!`, 'info');
                }
            });
            mapStage.appendChild(nodeBtn);

            const lbl = document.createElement('div');
            lbl.innerText = st.label;
            lbl.style.position = 'absolute';
            lbl.style.left = `${st.labelLeft}px`;
            lbl.style.top = `${st.labelTop}px`;
            lbl.style.transform = 'translateX(-50%)';
            lbl.style.fontWeight = '700';
            lbl.style.fontSize = '15px';
            lbl.style.color = this.colors.brownText;
            lbl.style.whiteSpace = 'nowrap';
            lbl.style.textAlign = 'center';
            lbl.style.pointerEvents = 'none';
            mapStage.appendChild(lbl);
        }

        mapStageOuter.appendChild(mapStage);
        this.questMapModalEl.appendChild(mapStageOuter);

        // Bottom Red 3D `CLOSE` Button (`92:282` — 110x42, #EB3D34, shadow #C40202)
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.innerText = 'CLOSE';
        closeBtn.style.width = '110px';
        closeBtn.style.height = '42px';
        closeBtn.style.background = this.colors.redAccent;
        closeBtn.style.color = '#ffffff';
        closeBtn.style.border = 'none';
        closeBtn.style.borderRadius = '26px';
        closeBtn.style.boxShadow = `0 4px 0 ${this.colors.redShadow}`;
        closeBtn.style.fontFamily = "'Zen Maru Gothic', system-ui, sans-serif";
        closeBtn.style.fontWeight = '700';
        closeBtn.style.fontSize = '16px';
        closeBtn.style.cursor = 'pointer';
        closeBtn.style.outline = 'none';
        closeBtn.style.flexShrink = '0';
        closeBtn.style.marginTop = '8px';
        (closeBtn.style as any).webkitTapHighlightColor = 'transparent';
        closeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.closeQuestMap();
        });
        this.questMapModalEl.appendChild(closeBtn);

        document.body.appendChild(this.questMapModalEl);
    }

    private findDropdownOption(gameNumber: number): GameDropdownOption | null {
        for (let i = 0; i < this.dropdownOptions.length; i++) {
            if (this.dropdownOptions[i].gameNumber === gameNumber) {
                return this.dropdownOptions[i];
            }
        }
        return null;
    }

    private refreshQuestMapVisuals(): void {
        if (this.questMapCounterTextEl) {
            this.questMapCounterTextEl.innerText = `${this.collectedCount} / ${this.totalItemsCount}`;
        }
        this.questMapNodeImgs.forEach((imgEl, gameNum) => {
            const isActive = this.activeGameNumber === gameNum;
            imgEl.src = isActive ? HUD_ASSETS.questNodeActive : HUD_ASSETS.questNodeDefault;
        });
    }
    // #endregion

    // #region PAUSE MENU, QUEST MAP & SPLASH TRANSITIONS
    public openPauseMenu(): void {
        if (!this.pauseModalEl) return;
        this.isPauseMenuOpen = true;
        this.ensureTopLayerOrder();
        this.pauseModalEl.style.display = 'flex';
        if (this.pauseBtnBgImg) {
            this.pauseBtnBgImg.src = HUD_ASSETS.pauseBtnBgActive;
        }
    }

    public closePauseMenu(): void {
        if (!this.pauseModalEl) return;
        this.isPauseMenuOpen = false;
        this.pauseModalEl.style.display = 'none';
        if (this.pauseBtnBgImg) {
            this.pauseBtnBgImg.src = HUD_ASSETS.pauseBtnBg;
        }
    }

    public openQuestMap(): void {
        if (!this.questMapModalEl) return;
        this.isQuestMapOpen = true;
        this.refreshQuestMapVisuals();
        this.ensureTopLayerOrder();
        this.questMapModalEl.style.display = 'flex';
    }

    public closeQuestMap(): void {
        if (!this.questMapModalEl) return;
        this.isQuestMapOpen = false;
        this.questMapModalEl.style.display = 'none';
    }

    private returnToSplashScreen(): void {
        if (typeof document === 'undefined') return;
        const splash = document.getElementById('fukutsuSplash') || (document.querySelector('.splash') as HTMLElement | null);
        if (splash) {
            splash.classList.add('splash-reopened');
        }
        if (this.container) {
            this.container.style.display = 'none';
        }
        this.isLaunched = false;
    }
    // #endregion

    // #region LAYER ORDER & PLACEMENT OBSERVER
    private ensureTopLayerOrder(): void {
        if (typeof document === 'undefined' || !document.body || !this.container) return;
        const lastEl = document.body.lastElementChild;
        if (lastEl !== this.pauseModalEl && lastEl !== this.container) {
            if (this.failVignette) document.body.appendChild(this.failVignette);
            document.body.appendChild(this.container);
            if (this.questMapModalEl) document.body.appendChild(this.questMapModalEl);
            if (this.pauseModalEl) document.body.appendChild(this.pauseModalEl);
        }
    }

    private setupPlacementObserver(): void {
        const updateVisibility = () => {
            if (!this.isLaunched) {
                const splash = document.querySelector('.splash') as HTMLElement | null;
                const isReopened = !!(splash && splash.classList.contains('splash-reopened'));
                if (isReopened) return;

                const isSplashHidden = !splash || splash.style.display === 'none' || window.getComputedStyle(splash).display === 'none';
                const hasLaunchedClass = document.body.classList.contains('zcomponent-launched');
                if (isSplashHidden || hasLaunchedClass) {
                    this.onLaunched();
                } else {
                    return;
                }
            }

            this.ensureTopLayerOrder();

            const placeCenterUI = document.querySelector('.zcomponent-zappar-three-place-ui-horizontal-center');
            const isPlacing = !!(placeCenterUI && window.getComputedStyle(placeCenterUI).display !== 'none');

            if (isPlacing) {
                if (this.isPlaced) {
                    this.setPlaced(false);
                }
                return;
            }

            const restartPlacementUI = document.querySelector('.zcomponent-zappar-three-place-ui-horizontal-left');
            const hasPlaced = !!restartPlacementUI;

            if (hasPlaced && !this.isPlaced) {
                this.setPlaced(true);
            }
        };

        if (typeof MutationObserver !== 'undefined' && document.body) {
            const observer = new MutationObserver(updateVisibility);
            observer.observe(document.body, { childList: true, subtree: true });
        }
        setInterval(updateVisibility, 250);
    }

    public onLaunched(): void {
        this.isLaunched = true;
        if (typeof document !== 'undefined') {
            const splash = document.getElementById('fukutsuSplash') || (document.querySelector('.splash') as HTMLElement | null);
            if (splash) {
                splash.classList.remove('splash-reopened');
            }
        }
        this.ensureTopLayerOrder();
        if (this.container) {
            this.container.style.display = 'flex';
        }
        if (this.activeGameNumber === null) {
            if (this.timerPill) this.timerPill.style.display = 'none';
            this.notify('🎮 Choose a Mini-Game from the menu above to begin!', 'info');
        } else if (!this.isPlaced) {
            if (this.timerPill) this.timerPill.style.display = 'none';
            this.notify('🎯 Aim at floor and tap ✓ to place game', 'info');
        } else {
            if (this.timerPill) this.timerPill.style.display = 'block';
        }
        this.refreshRestartButton();
    }

    public setPlaced(placed: boolean): void {
        const changed = this.isPlaced !== placed;
        this.isPlaced = placed;
        if (!placed) {
            this.isRestartAllowed = false;
            this.setVignetteVisible(false);
        }

        if (!this.isLaunched) {
            if (this.container) this.container.style.display = 'none';
            if (this.timerPill) this.timerPill.style.display = 'none';
            return;
        }

        this.ensureTopLayerOrder();

        if (this.container) {
            this.container.style.display = 'flex';
        }

        if (this.activeGameNumber === null) {
            if (this.timerPill) this.timerPill.style.display = 'none';
            this.notify('🎮 Choose a Mini-Game from the menu above to begin!', 'info');
        } else if (placed) {
            if (this.timerPill) this.timerPill.style.display = 'block';
        } else {
            if (this.timerPill) this.timerPill.style.display = 'none';
            this.notify('🎯 Aim at floor and tap ✓ to place game', 'info');
        }

        if (changed) {
            this.onPlacementChanged?.(placed);
        }

        this.refreshRestartButton();
    }

    public setGameOptions(options: GameDropdownOption[]): void {
        this.dropdownOptions = options;
        this.populateDropdownOptions();
    }

    private populateDropdownOptions(): void {
        if (!this.gameSelectEl) return;
        this.gameSelectEl.innerHTML = '';

        const placeholderOpt = document.createElement('option');
        placeholderOpt.value = '';
        placeholderOpt.innerText = '🎮 Select Mini-Game...';
        placeholderOpt.disabled = true;
        placeholderOpt.selected = this.activeGameNumber === null;
        placeholderOpt.style.background = this.colors.creamCard;
        placeholderOpt.style.color = this.colors.mutedText;
        this.gameSelectEl.appendChild(placeholderOpt);

        for (let i = 0; i < this.dropdownOptions.length; i++) {
            const opt = this.dropdownOptions[i];
            const optionEl = document.createElement('option');
            optionEl.value = String(opt.gameNumber);
            optionEl.innerText = opt.enabled ? opt.label : `${opt.label} (Soon)`;
            optionEl.disabled = !opt.enabled;
            optionEl.selected = this.activeGameNumber === opt.gameNumber;
            optionEl.style.background = this.colors.creamCard;
            optionEl.style.color = opt.enabled ? this.colors.darkText : '#a89f91';
            this.gameSelectEl.appendChild(optionEl);
        }
    }

    public setActiveGameNumber(gameNumber: number): void {
        this.activeGameNumber = gameNumber;
        if (this.gameSelectEl && this.gameSelectEl.value !== String(gameNumber)) {
            this.gameSelectEl.value = String(gameNumber);
        }
        this.refreshQuestMapVisuals();
        if (this.isLaunched) {
            if (this.isPlaced) {
                if (this.timerPill) this.timerPill.style.display = 'block';
            } else {
                if (this.timerPill) this.timerPill.style.display = 'none';
                this.notify('🎯 Aim at floor and tap ✓ to place game', 'info');
            }
        }
        this.refreshRestartButton();
    }

    public setRestartVisible(visible: boolean): void {
        this.isRestartAllowed = visible;
        this.refreshRestartButton();
    }

    private refreshRestartButton(): void {
        if (!this.pauseRestartBtn) return;
        const canRunRestart = this.activeGameNumber !== null && (this.isRestartAllowed || this.isPlaced);
        this.pauseRestartBtn.style.opacity = canRunRestart ? '1.0' : '0.5';
        this.pauseRestartBtn.disabled = !canRunRestart;
    }
    // #endregion

    // #region PUBLIC UPDATE & NOTIFICATION METHODS
    public updateStatus(collected: number, total: number, elapsedSeconds: number, _wallsCount?: number): void {
        this.collectedCount = collected;
        this.totalItemsCount = total;

        if (elapsedSeconds > 0 && !this.isRestartAllowed) {
            this.setRestartVisible(true);
        }

        const countLabel = `${collected} / ${total}`;
        if (this.orbCounterTextEl && this.orbCounterTextEl.innerText !== countLabel) {
            this.orbCounterTextEl.innerText = countLabel;
        }
        if (this.questMapCounterTextEl && this.questMapCounterTextEl.innerText !== countLabel) {
            this.questMapCounterTextEl.innerText = countLabel;
        }

        if (this.timerPill) {
            const mins = Math.floor(elapsedSeconds / 60);
            const secs = Math.floor(elapsedSeconds % 60);
            const mStr = mins < 10 ? '0' + mins : '' + mins;
            const sStr = secs < 10 ? '0' + secs : '' + secs;
            this.timerPill.innerText = `⏱️ ${mStr}:${sStr}`;
        }
    }

    public notify(message: string, type: NotificationType): void {
        if (!this.alertBanner) return;

        if (this.hideBannerTimer) {
            clearTimeout(this.hideBannerTimer);
            this.hideBannerTimer = null;
        }

        this.alertBanner.innerText = message;
        this.alertBanner.style.display = 'block';

        if (type === 'error') {
            this.alertBanner.style.background = this.colors.errorBg;
            this.alertBanner.style.color = '#ffffff';
            this.alertBanner.style.border = '1.5px solid rgba(254, 202, 202, 0.8)';
            this.alertBanner.style.boxShadow = '0 4px 20px rgba(235, 61, 52, 0.65)';
            this.setVignetteVisible(true);
        } else if (type === 'warning') {
            this.alertBanner.style.background = this.colors.warningBg;
            this.alertBanner.style.color = '#ffffff';
            this.alertBanner.style.border = '1.5px solid rgba(253, 186, 116, 0.8)';
            this.alertBanner.style.boxShadow = '0 4px 18px rgba(234, 88, 12, 0.55)';
            this.setVignetteOpacity(0.35);
        } else if (type === 'success') {
            this.alertBanner.style.background = this.colors.successBg;
            this.alertBanner.style.color = '#ffffff';
            this.alertBanner.style.border = '1.5px solid rgba(167, 243, 208, 0.8)';
            this.alertBanner.style.boxShadow = '0 4px 20px rgba(16, 185, 129, 0.55)';
            this.setVignetteVisible(false);
            this.hideBannerTimer = setTimeout(() => {
                if (this.alertBanner) this.alertBanner.style.display = 'none';
            }, 3500);
        } else {
            this.alertBanner.style.background = this.colors.infoBg;
            this.alertBanner.style.color = this.colors.darkText;
            this.alertBanner.style.border = `1.5px solid ${this.colors.creamBorder}`;
            this.alertBanner.style.boxShadow = `0 4px 0 ${this.colors.creamShadow}, 0 6px 16px rgba(43, 39, 36, 0.16)`;
            this.setVignetteVisible(false);
            this.hideBannerTimer = setTimeout(() => {
                if (this.alertBanner) this.alertBanner.style.display = 'none';
            }, 3500);
        }
    }

    public setVignetteVisible(visible: boolean): void {
        if (this.failVignette) {
            this.failVignette.style.opacity = visible ? '1' : '0';
        }
    }

    public setVignetteOpacity(opacity: number): void {
        if (this.failVignette) {
            this.failVignette.style.opacity = opacity.toString();
        }
    }
    // #endregion
}
