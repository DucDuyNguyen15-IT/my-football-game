import { useState, type CSSProperties } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { BENCH_SLOTS, slotRole, type Formation, type SquadSlot } from '@pitch/shared';
import { CardView } from '../../components/card/CardView';
import { positionName } from '../../components/card/rarity';
import { useI18n } from '../../i18n/I18nContext';
import { LineupPitch, SlotCell } from '../squad/Lineup';
import { canSwap, staminaLevel, type SubBenchOption, type SubOptions } from './hud';

/** Lệnh thay người đang chờ bóng chết. */
export interface PendingSubOrder {
  outId: string;
  benchSlot: SquadSlot;
}

export interface PauseSubs {
  /** Được chọn thay người (không luân lưu/chờ phạt đền/hết trận); bóng sống thì lệnh xếp chờ bóng chết. */
  allowed: boolean;
  /** Bóng đang chết: lệnh có hiệu lực ngay. */
  deadBall?: boolean;
  /** Đã có lệnh xếp chờ. */
  queued?: boolean;
  /** Đang chờ phạt đền / luân lưu: bóng chết nhưng vẫn không được thay. */
  penaltyPending?: boolean;
  left: number;
  formation: Formation;
  options: SubOptions;
  pending?: PendingSubOrder | null;
  onSubstitute: (outId: string, benchSlot: SquadSlot) => void;
  onCancel?: () => void;
}

type SubPlayer = SubBenchOption | SubOptions['onPitch'][number];

const dragId = (slot: SquadSlot) => `card:${slot}`;

/** Thẻ + số áo + thể lực; không có dữ liệu thẻ thì hiện vị trí. */
function SubCard({ player }: { player: SubPlayer }) {
  const { t } = useI18n();
  const stamina = player.stamina ?? 100;
  return (
    <span className="sub-card">
      {player.card ? (
        <CardView card={player.card} size="sm" level={player.level ?? 0} stats={player.stats} />
      ) : (
        <span className="slot__empty">{player.position}</span>
      )}
      <span className="sub-card__meta">
        <span className="display num">#{player.number}</span>
        <span
          className={`bar sub-card__bar hud-stamina hud-stamina--${staminaLevel(stamina)}`}
          role="meter"
          aria-label={t('hud.stamina')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={stamina}
        >
          <span className="bar__fill" style={{ '--v': `${stamina}%` } as CSSProperties} />
        </span>
        <span className="num">{stamina}%</span>
      </span>
    </span>
  );
}

/**
 * Thay người trên sơ đồ đội hình (F12): chọn dự bị rồi bấm người trên sân, hoặc kéo thả. Người vào
 * đá đúng ô của người ra; lệnh chờ bóng chết hiện ngay trên ô đó và hủy được.
 */
export function SubstitutionPanel({ subs }: { subs: PauseSubs }) {
  const { locale, t } = useI18n();
  const [picked, setPicked] = useState<SquadSlot | null>(null);
  const [dragging, setDragging] = useState<SquadSlot | null>(null);
  const [mismatch, setMismatch] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const { onPitch, bench } = subs.options;
  const can = subs.left > 0;
  const nameOf = (p: SubPlayer) => p.name ?? positionName(p.position, locale);
  const benchAt = (slot: SquadSlot | null) => bench.find((b) => b.slot === slot);
  const pendingIn = benchAt(subs.pending?.benchSlot ?? null);
  const pickedIn = benchAt(picked);

  function order(benchSlot: SquadSlot, pitchSlot: SquadSlot) {
    const incoming = benchAt(benchSlot);
    const out = onPitch.find((p) => p.slot === pitchSlot);
    if (!can || !incoming || !out) return;
    if (!canSwap(out.position, incoming.position)) return setMismatch(true);
    setMismatch(false);
    setPicked(null);
    subs.onSubstitute(out.id, benchSlot);
  }

  function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    const from = String(e.active.id).replace(/^card:/, '') as SquadSlot;
    if (e.over) order(from, String(e.over.id).replace(/^slot:/, '') as SquadSlot);
  }

  const dragged = benchAt(dragging);

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={(e) => {
        setDragging(String(e.active.id).replace(/^card:/, '') as SquadSlot);
        setMismatch(false);
      }}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDragging(null)}
    >
      <h3 className="panel__title" id="pause-panel-title">
        {t('subs.title')} <span className="meta">{t('subs.leftTag', { left: subs.left })}</span>
      </h3>
      <p className="muted sublineup__hint" role="status">
        {pickedIn ? t('subs.hintPick', { name: nameOf(pickedIn) }) : t('subs.hintIdle')}
      </p>
      {mismatch && (
        <p className="subs__warn" role="alert">
          {t('subs.gkMismatch')}
        </p>
      )}
      <div
        className="sublineup"
        onKeyDown={(e) => {
          // Esc khi đang chọn chỉ bỏ chọn, không "Tiếp tục" trận.
          if (e.key !== 'Escape' || !picked) return;
          e.stopPropagation();
          setPicked(null);
          setMismatch(false);
        }}
      >
        <LineupPitch formation={subs.formation} label={t('subs.pitchAria')}>
          {(slot, style) => {
            const out = onPitch.find((p) => p.slot === slot);
            const role = slotRole(subs.formation, slot);
            const coming = out && subs.pending?.outId === out.id ? pendingIn : undefined;
            const shown = coming ?? out;
            const fits = !!out && !!pickedIn && canSwap(out.position, pickedIn.position);
            const label = !shown
              ? t('subs.emptySlotAria', { slot })
              : coming
                ? t('subs.pendingAria', { in: nameOf(coming), out: nameOf(out!) })
                : t('subs.pitchPlayerAria', {
                    slot,
                    name: nameOf(shown),
                    pos: positionName(shown.position, locale),
                    number: shown.number,
                    stamina: shown.stamina ?? 100,
                  });
            return (
              <SlotCell
                key={slot}
                slot={slot}
                role={role}
                label={label}
                disabled={!out || !can}
                style={style}
                onClick={() => picked && order(picked, slot)}
                extra={
                  coming && (
                    <span className="sub-pending">
                      <span className="sub-pending__text">{t('subs.pendingBadge')}</span>
                      {subs.onCancel && (
                        <button
                          type="button"
                          className="btn btn--secondary btn--sm"
                          aria-label={t('subs.cancelAria', {
                            in: nameOf(coming),
                            out: nameOf(out!),
                          })}
                          onClick={(e) => {
                            // Nút sắp mất: giữ focus ở ô đó.
                            (
                              e.currentTarget.closest('li')?.firstElementChild as HTMLElement
                            ).focus();
                            subs.onCancel!();
                          }}
                        >
                          {t('common.cancel')}
                        </button>
                      )}
                    </span>
                  )
                }
              >
                {shown && (
                  <span
                    className={`sub-slot${coming ? ' is-pending' : ''}${fits ? ' is-fit' : ''}`}
                  >
                    <SubCard player={shown} />
                  </span>
                )}
              </SlotCell>
            );
          }}
        </LineupPitch>
        <section className="sublineup__bench" aria-labelledby="sub-bench-title">
          <h4 className="label" id="sub-bench-title">
            {t('subs.inLegend')}
          </h4>
          {bench.length === 0 && <p className="muted">{t('subs.emptyBench')}</p>}
          <ul className="sq__bench">
            {BENCH_SLOTS.map((slot) => {
              const p = benchAt(slot);
              if (!p) return null;
              const waiting = subs.pending?.benchSlot === slot;
              return (
                <SlotCell
                  key={slot}
                  slot={slot}
                  role={undefined}
                  bench
                  dragId={can && !waiting ? dragId(slot) : undefined}
                  label={t(waiting ? 'subs.benchWaitingAria' : 'subs.benchPlayerAria', {
                    name: nameOf(p),
                    pos: positionName(p.position, locale),
                    number: p.number,
                  })}
                  selected={picked === slot}
                  disabled={!can || waiting}
                  onClick={() => {
                    setMismatch(false);
                    setPicked(picked === slot ? null : slot);
                  }}
                >
                  <span className={`sub-slot${waiting ? ' is-waiting' : ''}`}>
                    <SubCard player={p} />
                  </span>
                </SlotCell>
              );
            })}
          </ul>
        </section>
      </div>
      <DragOverlay>{dragged && <SubCard player={dragged} />}</DragOverlay>
    </DndContext>
  );
}
