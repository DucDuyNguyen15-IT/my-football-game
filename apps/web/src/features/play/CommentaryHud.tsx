/**
 * Giao diện bình luận viên: dòng chữ góc dưới-phải trên HUD + panel cài đặt (bật/tắt chữ, giọng, âm lượng).
 */
import { useI18n } from '../../i18n/I18nContext';
import type { ActiveCommentary } from './commentary';
import type { CommentarySettings } from './commentarySettings';
import './commentary.css';

export function CommentaryBanner({
  active,
  textEnabled,
}: {
  active: ActiveCommentary | null;
  textEnabled: boolean;
}) {
  const { t } = useI18n();
  const shown = textEnabled && active !== null ? active : null;
  const announceText = shown
    ? shown.subject
      ? `${shown.subject}: ${shown.text}`
      : shown.text
    : '';

  return (
    <>
      <div
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        aria-label={t('commentary.ariaRegion')}
      >
        {announceText}
      </div>
      {shown && (
        <div
          key={shown.id}
          className={`hud-panel hud-commentary hud-commentary--${shown.category}`}
          aria-hidden="true"
        >
          {shown.subject && <span className="label hud-commentary__subject">{shown.subject}</span>}
          <span className="hud-commentary__text">{shown.text}</span>
        </div>
      )}
    </>
  );
}

export function CommentarySettingsPanel({
  settings,
  onChange,
}: {
  settings: CommentarySettings;
  onChange: (next: CommentarySettings) => void;
}) {
  const { locale, t } = useI18n();
  const voiceSupported = locale === 'vi';
  const volumePct = Math.round(settings.volume * 100);
  const volumeDisabled = !voiceSupported || !settings.voiceEnabled;

  return (
    <>
      <h3 className="panel__title" id="pause-panel-title">
        {t('commentary.title')}
      </h3>
      <div className="pause-switches">
        <label className={`switch${settings.textEnabled ? ' is-on' : ''}`}>
          <span className="pause-switch__text">
            <span>{t('commentary.textToggle')}</span>
          </span>
          <input
            type="checkbox"
            className="sr-only"
            checked={settings.textEnabled}
            onChange={(e) => onChange({ ...settings, textEnabled: e.target.checked })}
          />
          <span className="switch__track" aria-hidden="true" />
        </label>

        <label
          className={`switch${settings.voiceEnabled && voiceSupported ? ' is-on' : ''}${
            voiceSupported ? '' : ' is-blocked'
          }`}
        >
          <span className="pause-switch__text">
            <span>{t('commentary.voiceToggle')}</span>
            {!voiceSupported && <span className="muted">{t('commentary.voiceViOnly')}</span>}
          </span>
          <input
            type="checkbox"
            className="sr-only"
            checked={settings.voiceEnabled}
            disabled={!voiceSupported}
            onChange={(e) => onChange({ ...settings, voiceEnabled: e.target.checked })}
          />
          <span className="switch__track" aria-hidden="true" />
        </label>
      </div>

      <div className="pause-row commentary-volume">
        <label htmlFor="commentary-volume-slider">{t('commentary.volume')}</label>
        <div className="commentary-volume__ctrl">
          <input
            id="commentary-volume-slider"
            type="range"
            min={0}
            max={100}
            step={5}
            value={volumePct}
            disabled={volumeDisabled}
            aria-label={t('commentary.volume')}
            onChange={(e) => onChange({ ...settings, volume: Number(e.target.value) / 100 })}
          />
          <span className="num commentary-volume__val">{volumePct}%</span>
        </div>
      </div>
    </>
  );
}
