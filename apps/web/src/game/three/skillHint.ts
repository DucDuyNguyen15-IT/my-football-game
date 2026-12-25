/** Dòng "Cần x★" trên đầu cầu thủ khi bấm động tác kỹ thuật mà thiếu sao (F21). Tự tắt sau ~1,2 s. */
import { t } from '../../i18n/i18n';

const SHOW_MS = 1200;

export class SkillHintView {
  playerId: string | null = null;
  private el: HTMLDivElement | null = null;
  private until = 0;

  constructor(private readonly parent: HTMLElement) {}

  start(stars: number, playerId: string | null): void {
    this.playerId = playerId;
    this.until = performance.now() + SHOW_MS;
    if (!this.el) {
      this.el = document.createElement('div');
      this.el.className = 'hud-panel';
      this.el.setAttribute('role', 'status');
      Object.assign(this.el.style, {
        position: 'absolute',
        left: '0',
        top: '0',
        padding: '2px 10px',
        pointerEvents: 'none',
        whiteSpace: 'nowrap',
        zIndex: '8',
      });
      this.parent.appendChild(this.el);
    }
    this.el.textContent = t('hud.needStars', { n: stars });
  }

  /** `x`, `y`: px trong khung trận, điểm ngay trên đầu. */
  place(x: number, y: number): void {
    if (performance.now() > this.until) return this.hide();
    if (this.el)
      this.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
  }

  hide(): void {
    this.el?.remove();
    this.el = null;
    this.playerId = null;
  }

  dispose(): void {
    this.hide();
  }
}
