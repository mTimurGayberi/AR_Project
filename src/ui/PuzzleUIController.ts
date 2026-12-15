import { GameHUD } from './GameHUD';

/**
 * PuzzleUIController
 * 
 * Dedicated 2D UI Controller for all Column 3 (PUZZLE) games:
 * - Game 3: Spot the Differences Paintings (`FindDifferenceGame`)
 * - Game 6: Boxes (`BoxesGame`)
 * - Game 9: Puzzle III (`PuzzleGame`)
 * 
 * Separates all HTML/CSS DOM creation (countdown timer badge, found/goal counter,
 * and penalty alerts) from the 3D Three.js puzzle gameplay scripts.
 */
export class PuzzleUIController {
    private hud: GameHUD;
    private badgeEl: HTMLElement | null = null;

    constructor(hud: GameHUD) {
        this.hud = hud;
        if (typeof document !== 'undefined') {
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', () => this.buildDOM());
            } else {
                this.buildDOM();
            }
        }
    }

    private buildDOM(): void {
        if (typeof document === 'undefined' || this.badgeEl) return;

        this.badgeEl = document.createElement('div');
        this.badgeEl.id = 'puzzle-ui-progress-badge';
        this.badgeEl.style.position = 'fixed';
        this.badgeEl.style.top = '78%';
        this.badgeEl.style.left = '50%';
        this.badgeEl.style.transform = 'translate3d(-50%, -50%, 0)';
        (this.badgeEl.style as any).webkitTransform = 'translate3d(-50%, -50%, 0)';
        this.badgeEl.style.zIndex = '999994';
        this.badgeEl.style.pointerEvents = 'none';
        this.badgeEl.style.display = 'none';
        this.badgeEl.style.fontFamily = 'system-ui, -apple-system, sans-serif';
        this.badgeEl.style.background = 'rgba(15, 23, 42, 0.94)';
        this.badgeEl.style.color = '#f8fafc';
        this.badgeEl.style.border = '1.5px solid rgba(168, 85, 247, 0.65)';
        this.badgeEl.style.borderRadius = '18px';
        this.badgeEl.style.padding = '7px 18px';
        this.badgeEl.style.fontSize = '13.5px';
        this.badgeEl.style.fontWeight = '700';
        this.badgeEl.style.boxShadow = '0 4px 16px rgba(0,0,0,0.55)';
        this.badgeEl.style.whiteSpace = 'nowrap';
        document.body.appendChild(this.badgeEl);
    }

    public setVisible(visible: boolean): void {
        if (!this.badgeEl) return;
        this.badgeEl.style.display = visible ? 'block' : 'none';
    }

    public updatePuzzleStatus(
        remainingSeconds: number,
        solvedCount: number,
        totalGoals: number,
        goalLabel: string = 'Differences'
    ): void {
        if (!this.badgeEl) return;

        const clamped = Math.max(0, Math.ceil(remainingSeconds));
        const mins = Math.floor(clamped / 60);
        const secs = clamped % 60;
        const timeStr = `${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}`;

        const timeColor = clamped <= 15 ? '#ef4444' : (clamped <= 30 ? '#fbbf24' : '#38bdf8');
        this.badgeEl.style.borderColor = clamped <= 15 ? 'rgba(239, 68, 68, 0.85)' : 'rgba(168, 85, 247, 0.65)';

        this.badgeEl.innerHTML =
            `⏱️ Time Left: <b style="color:${timeColor}">${timeStr}</b> &nbsp;|&nbsp; 🔍 ${goalLabel}: <b>${solvedCount} / ${totalGoals}</b>`;
    }

    // #region CENTRALIZED PUZZLE NOTIFICATIONS
    public showFindDifferenceStart(totalDifferences: number, timeLimitSec: number, penaltySec: number): void {
        this.hud.notify(
            `🖼️ Spot the ${totalDifferences} Differences in ${timeLimitSec}s! Tap the differences on the painting (Wrong tap: -${penaltySec}s)`,
            'info'
        );
    }

    public showBoxesStart(totalBoxes: number, timeLimitSec: number): void {
        this.hud.notify(
            `📦 Boxes Puzzle: Tap the ${totalBoxes} boxes to rotate them 90° and complete the picture in ${timeLimitSec}s!`,
            'info'
        );
    }

    public showPuzzleGoalFound(solvedCount: number, totalGoals: number, goalLabel: string = 'Differences'): void {
        this.hud.notify(`✅ Found! (${solvedCount}/${totalGoals} ${goalLabel})`, 'success');
    }

    public showWrongTapPenalty(penaltySeconds: number, remainingSeconds: number): void {
        const left = Math.max(0, Math.ceil(remainingSeconds));
        this.hud.notify(`❌ Wrong spot! -${penaltySeconds}s penalty! (${left}s remaining)`, 'error');
    }

    public showPuzzleTimeUp(solvedCount: number, totalGoals: number, goalLabel: string = 'Differences'): void {
        if (this.badgeEl) {
            this.badgeEl.style.borderColor = 'rgba(239, 68, 68, 0.9)';
            this.badgeEl.innerHTML = `⏰ <b>TIME'S UP! (00:00)</b> &nbsp;|&nbsp; 🧩 ${goalLabel}: <b>${solvedCount} / ${totalGoals}</b>`;
        }
        this.hud.notify(
            `⏰ TIME'S UP! Puzzle powered off (${solvedCount}/${totalGoals} ${goalLabel}). Tap 🔄 Restart in the Pause Menu to try again!`,
            'error'
        );
    }

    public showAllPuzzleGoalsSolved(totalGoals: number, goalLabel: string = 'Differences'): void {
        if (this.badgeEl) {
            this.badgeEl.style.borderColor = 'rgba(16, 185, 129, 0.85)';
            this.badgeEl.innerHTML = `🌟 All ${totalGoals} ${goalLabel} Solved! &nbsp;|&nbsp; 🔮 Collect Gem`;
        }
        this.hud.notify(
            `🌟 Puzzle Complete! (${totalGoals}/${totalGoals} ${goalLabel}) Tap or walk up to the golden Gem to collect it!`,
            'success'
        );
    }

    public showPuzzleVictory(gameTitle: string = 'Paintings Puzzle'): void {
        this.setVisible(false);
        this.hud.notify(`🎉 VICTORY! You solved the ${gameTitle} and claimed the Puzzle Gem!`, 'success');
    }
    // #endregion
}
