import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useBlocker, useNavigate, useSearchParams, type Blocker } from 'react-router';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  BENCH_SLOTS,
  computeOvr,
  evaluateSquad,
  Formation,
  slotRole,
  STARTER_SLOTS,
  type Card,
  type PlayerCard,
  type PlayerStats,
  type Squad,
  type SquadMember,
  type SquadSlot,
} from '@pitch/shared';
import { MAX_SUBS } from '@pitch/sim';
import { useCardCatalog } from '../../api/cards';
import { ApiClientError } from '../../api/client';
import { useEconomy, usePlayerCards } from '../../api/player-cards';
import { useSaveSquad, useSquad } from '../../api/squad';
import { CardDetail } from '../../components/card/CardDetail';
import { CardView } from '../../components/card/CardView';
import { CountUp } from '../../components/CountUp';
import { positionName } from '../../components/card/rarity';
import {
  errorMessageFor,
  formatMessage,
  getActiveLocale,
  type Locale,
  type TranslationKey,
} from '../../i18n/i18n';
import { useI18n } from '../../i18n/I18nContext';
import { OnboardingFlowBanner } from '../onboarding/OnboardingFlowBanner';
import { LineupPitch, SlotCell, WarnIcon } from './Lineup';
import {
  autoFillSquad,
  changeFormation,
  clearSlot,
  placeCard,
  sameSquad,
  slotOf,
  swapSlots,
  type SlotMap,
} from './squad';
import './squad.css';

interface Item {
  pc: PlayerCard;
  card: Card;
}

interface Draft {
  formation: Formation;
  slots: SlotMap;
}

const KHO = 'kho';
/** OVR hiệu lực của thẻ (đã tính cấp ép, chưa tính phạt vị trí). */
const ovrOf = (it: Item) => computeOvr(it.card.position, it.pc.effectiveStats);
const cardDragId = (pcId: string) => `card:${pcId}`;

export function saveErrorMessage(err: unknown, locale: Locale = getActiveLocale()): string {
  if (err instanceof ApiClientError) {
    if (err.code === 'not_found') return formatMessage(locale, 'squad.saveErrNotFound');
    if (err.code === 'invalid_squad') {
      return formatMessage(locale, 'squad.saveErrInvalid', {
        msg: errorMessageFor(err, locale, 'err.invalid_squad'),
      });
    }
    if (err.code === 'network_error') return formatMessage(locale, 'squad.saveErrNetwork');
    return errorMessageFor(err, locale, 'err.genericRetry');
  }
  return formatMessage(locale, 'err.genericRetry');
}

/** Xếp đội hình (DESIGN.md §6.5, PRD F6). */
export function SquadPage() {
  const { t } = useI18n();
  const squad = useSquad();
  const list = usePlayerCards({ sort: '-ovr' });
  const catalog = useCardCatalog();

  if (squad.isPending || list.isPending || catalog.isPending) {
    return (
      <div className="sq" aria-busy="true">
        <p className="sr-only">{t('squad.loading')}</p>
        <div className="skel sq-skel__head" />
        <div className="sq__body">
          <div className="skel sq-skel__pitch" />
          <div className="skel sq-skel__side" />
        </div>
      </div>
    );
  }
  if (squad.isLoadingError || list.isLoadingError || catalog.isLoadingError) {
    return (
      <div className="screen-msg" role="alert">
        <p>{t('squad.loadError')}</p>
        <button
          type="button"
          className="btn btn--secondary"
          onClick={() => {
            void squad.refetch();
            void list.refetch();
            void catalog.refetch();
          }}
        >
          {t('common.retry')}
        </button>
      </div>
    );
  }
  const items = new Map<string, Item>();
  for (const pc of list.data) {
    const card = catalog.data.get(pc.cardId);
    if (card) items.set(pc.id, { pc, card });
  }
  return <SquadEditor saved={squad.data} items={items} />;
}

/** Mô tả sơ đồ (PRD §5: 2-3-1 cân bằng, 3-2-1 phòng ngự, 2-2-2 tấn công). */
const FORMATION_HINT: Record<Formation, TranslationKey> = {
  '2-3-1': 'squad.formation.2-3-1',
  '3-2-1': 'squad.formation.3-2-1',
  '2-2-2': 'squad.formation.2-2-2',
};

type Filter = 'all' | 'role' | 'other';

interface Notice {
  tone: 'success' | 'warn';
  title: string;
  body?: string;
}

/** Số ô (kể cả sơ đồ) khác giữa bản nháp và bản đã lưu. */
function changeCount(a: Draft, b: Draft): number {
  let n = a.formation === b.formation ? 0 : 1;
  for (const s of [...STARTER_SLOTS, ...BENCH_SLOTS]) if (a.slots[s] !== b.slots[s]) n += 1;
  return n;
}

function SquadEditor({ saved, items }: { saved: Squad; items: ReadonlyMap<string, Item> }) {
  const { locale, t } = useI18n();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const isOnboarding = searchParams.get('onboarding') === '1';
  const [draft, setDraft] = useState<Draft>(() => ({
    formation: saved.formation,
    slots: { ...saved.slots },
  }));
  const [selected, setSelected] = useState<SquadSlot | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  // Kính lúp (F9): `peek` là ô đang hiện nút, `inspect` là thẻ đang mở chi tiết.
  const [peek, setPeek] = useState<SquadSlot | null>(null);
  const [inspect, setInspect] = useState<string | null>(null);
  const maxLevel = useEconomy().data?.upgrade.maxLevel;
  // Bấm ra ngoài các ô cầu thủ thì ẩn kính lúp (không đụng ô đang chọn).
  useEffect(() => {
    if (!peek) return;
    const hide = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.sq-slot, .sq-detail')) setPeek(null);
    };
    document.addEventListener('pointerdown', hide);
    return () => document.removeEventListener('pointerdown', hide);
  }, [peek]);
  const [notice, setNotice] = useState<Notice | null>(null);
  // Thông báo thành công nổi ở góc nên tự tắt; cảnh báo/lỗi giữ đến thao tác kế.
  useEffect(() => {
    if (notice?.tone !== 'success') return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);
  const [filter, setFilter] = useState<Filter>('role');
  const [showAllWarns, setShowAllWarns] = useState(false);
  const saver = useSaveSquad();
  const skipLeaveGuardRef = useRef(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const dirty = !sameSquad(draft, saved);
  const blocker = useLeaveGuard(dirty, skipLeaveGuardRef);

  const members: Partial<Record<SquadSlot, SquadMember>> = {};
  for (const [slot, id] of Object.entries(draft.slots) as [SquadSlot, string | null][]) {
    const it = id ? items.get(id) : undefined;
    if (it) {
      members[slot] = {
        id: it.pc.id,
        position: it.card.position,
        stats: it.card.stats,
        level: it.pc.level,
      };
    }
  }
  const evaluation = evaluateSquad(draft.formation, members);
  const itemAt = (slot: SquadSlot) => {
    const id = draft.slots[slot];
    return id ? items.get(id) : undefined;
  };
  const selectedRole = selected ? slotRole(draft.formation, selected) : undefined;
  const pool = [...items.values()].filter((it) => !slotOf(draft.slots, it.pc.id));
  const shown = !selectedRole
    ? pool
    : filter === 'role'
      ? pool.filter((it) => it.card.position === selectedRole)
      : filter === 'other'
        ? pool.filter((it) => it.card.position !== selectedRole)
        : pool;
  const benchUsed = BENCH_SLOTS.filter((s) => draft.slots[s]).length;
  const selectedItem = selected ? itemAt(selected) : undefined;

  const update = (slots: SlotMap) => {
    setDraft((d) => ({ ...d, slots }));
    setNotice(null);
    saver.reset();
  };

  function pickFromPool(pcId: string) {
    const it = items.get(pcId);
    if (!it) return;
    let target = selected;
    if (!target) {
      // Không chọn ô: xếp vào ô trống đúng vị trí, hết thì xuống dự bị.
      target =
        STARTER_SLOTS.find(
          (s) => !draft.slots[s] && slotRole(draft.formation, s) === it.card.position,
        ) ??
        BENCH_SLOTS.find((s) => !draft.slots[s]) ??
        null;
      if (!target) {
        setNotice({
          tone: 'warn',
          title: t('squad.noEmptyTitle'),
          body: t('squad.noEmptyBody'),
        });
        return;
      }
    }
    update(placeCard(draft.slots, target, pcId));
    setSelected(null);
  }

  function clickSlot(slot: SquadSlot) {
    setPeek(null);
    if (selected === slot) return setSelected(null);
    if (selected && (draft.slots[slot] || draft.slots[selected])) {
      update(swapSlots(draft.slots, selected, slot));
      return setSelected(null);
    }
    setPeek(slot);
    setSelected(slot);
    setFilter('role');
  }

  function pickFormation(f: Formation) {
    if (f === draft.formation) return;
    const r = changeFormation(draft.slots, f, (id) => items.get(id)?.card.position);
    setDraft({ formation: f, slots: r.slots });
    setSelected(null);
    saver.reset();
    const names = (ids: string[]) => ids.map((id) => items.get(id)?.card.name ?? '?').join(', ');
    const moved = r.toBench.length + r.toCollection.length;
    const parts = [
      r.toBench.length > 0 && t('squad.toBench', { names: names(r.toBench) }),
      r.toCollection.length > 0 && t('squad.toCollection', { names: names(r.toCollection) }),
    ].filter(Boolean);
    setNotice(
      moved > 0
        ? {
            tone: 'warn',
            title: t('squad.formationMovedTitle', { count: moved, formation: f }),
            body: `${parts.join('; ')}.`,
          }
        : null,
    );
  }

  function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    const pcId = String(e.active.id).replace(/^card:/, '');
    const over = e.over ? String(e.over.id) : null;
    if (!over) return;
    if (over === KHO) {
      const from = slotOf(draft.slots, pcId);
      if (from) update(clearSlot(draft.slots, from));
    } else {
      update(placeCard(draft.slots, over.replace(/^slot:/, '') as SquadSlot, pcId));
    }
    setSelected(null);
  }

  // Thẻ đã bán ở nơi khác (kho làm mới sau lỗi `not_found`) thì bỏ khỏi ô trước khi gửi.
  const buildPayload = () => ({
    formation: draft.formation,
    slots: Object.fromEntries(
      Object.entries(draft.slots).map(([s, id]) => [s, id && items.has(id) ? id : null]),
    ) as SlotMap,
  });

  const save = (after?: () => void) =>
    saver.mutate(buildPayload(), {
      onSuccess: () => {
        setNotice({
          tone: 'success',
          title: t('squad.savedTitle'),
          body: t('squad.savedBody', {
            rating: evaluation.teamRating,
            formation: draft.formation,
          }),
        });
        after?.();
      },
    });

  const misplaced = new Set(
    evaluation.warnings
      .filter((w) => w.code === 'misposition' || w.code === 'gk_not_keeper')
      .map((w) => w.slot),
  );
  const missing = evaluation.warnings.filter((w) => w.code !== 'misposition');
  const starterCount = STARTER_SLOTS.filter((s) => !!members[s]).length;
  const missingText = missing
    .map((w) => {
      if (w.code === 'missing_gk') return t('squad.warn.missing_gk');
      if (w.code === 'gk_not_keeper') return t('squad.warn.gk_not_keeper');
      if (w.code === 'missing_starters') {
        return t('squad.warn.missing_starters', {
          count: starterCount,
          total: STARTER_SLOTS.length,
        });
      }
      return w.message;
    })
    .join(' · ');
  // Server từ chối lưu đội hình có ô GK không phải thủ môn.
  const gkInvalid = evaluation.warnings.some((w) => w.code === 'gk_not_keeper');
  const mispositioned = evaluation.warnings.filter((w) => w.code === 'misposition' && w.slot);
  const visibleMispositioned = showAllWarns ? mispositioned : mispositioned.slice(0, 2);
  const dragItem = dragging ? items.get(dragging) : undefined;

  function autoFillBest() {
    const candidates = [...items.values()].map((it) => ({
      id: it.pc.id,
      position: it.card.position,
      ovr: ovrOf(it),
      level: it.pc.level,
    }));
    const filled = autoFillSquad(draft.formation, candidates);
    setDraft((d) => ({ ...d, slots: filled }));
    setSelected(null);
    saver.reset();
    setNotice({
      tone: 'success',
      title: t('squad.autoFilledTitle'),
      body: isOnboarding ? t('squad.autoFilledOnboarding') : t('squad.autoFilledNormal'),
    });
  }

  function playEasyNow() {
    if (missing.length > 0 || saver.isPending) return;
    // Chỉ luồng tân thủ mới gắn onboarding=1 (B4-14).
    const dest = isOnboarding ? '/play?difficulty=easy&onboarding=1' : '/play?difficulty=easy';
    if (!dirty) {
      void navigate(dest);
      return;
    }
    saver.mutate(buildPayload(), {
      onSuccess: () => {
        skipLeaveGuardRef.current = true;
        void navigate(dest);
      },
    });
  }

  const slotProps = (slot: SquadSlot) => {
    const role = slotRole(draft.formation, slot);
    const item = itemAt(slot);
    const warn = misplaced.has(slot);
    return {
      slot,
      role,
      dragId: item && cardDragId(item.pc.id),
      label: t('squad.slotAria', {
        slot,
        rolePart: role ? ` (${positionName(role, locale)})` : t('squad.slotRoleBench'),
        cardPart: item ? `: ${item.card.name}` : t('squad.slotEmpty'),
        warnPart: warn ? t('squad.slotWarn') : '',
      }),
      selected: selected === slot,
      warn,
      onClick: () => clickSlot(slot),
      children: item && (
        <CardView
          card={item.card}
          size="sm"
          level={item.pc.level}
          stats={evaluation.effective[slot]}
          selected={selected === slot}
        />
      ),
      extra: item && peek === slot && (
        <button
          type="button"
          className="sq-slot__zoom"
          aria-label={t('squad.inspectAria', { name: item.card.name })}
          aria-haspopup="dialog"
          onClick={() => setInspect(item.pc.id)}
          onKeyDown={(e) => {
            // Kính lúp sắp ẩn: trả focus về thẻ trước khi Esc bỏ chọn.
            if (e.key === 'Escape') {
              (e.currentTarget.parentElement?.firstElementChild as HTMLElement | null)?.focus();
            }
          }}
        >
          <ZoomIcon />
        </button>
      ),
    };
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={(e) => {
        setDragging(String(e.active.id).replace(/^card:/, ''));
        setPeek(null);
      }}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDragging(null)}
    >
      <div
        className="sq"
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          setSelected(null);
          setPeek(null);
        }}
      >
        {isOnboarding && (
          <OnboardingFlowBanner
            currentStep={3}
            onStepSelect={(step, e) => {
              if (step === 4) {
                e.preventDefault();
                playEasyNow();
              }
            }}
            action={
              <button
                type="button"
                className="btn btn--primary btn--lg"
                disabled={missing.length > 0 || saver.isPending}
                aria-busy={saver.isPending}
                onClick={playEasyNow}
              >
                {saver.isPending && <span className="spinner" aria-hidden="true" />}
                {t('squad.playEasyArrow')}
              </button>
            }
          />
        )}
        <header className="sq__head">
          <h1 className="h1">{t('squad.title')}</h1>
          <div className="seg" role="group" aria-label={t('squad.formationAria')}>
            {Formation.options.map((f) => (
              <button
                key={f}
                type="button"
                className={`seg__opt${draft.formation === f ? ' is-on' : ''}`}
                aria-pressed={draft.formation === f}
                onClick={() => pickFormation(f)}
              >
                {f}
              </button>
            ))}
          </div>
          <span className="muted sq__formation">{t(FORMATION_HINT[draft.formation])}</span>
          <button type="button" className="btn btn--secondary" onClick={autoFillBest}>
            {t('squad.autoFill')}
          </button>
          <span className="sq__rating">
            <span className="label">{t('squad.teamOvr')}</span>
            <span className="display num sq__ovr" aria-live="polite">
              <CountUp value={evaluation.teamRating} durationMs={260} />
            </span>
          </span>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!dirty || gkInvalid || missing.length > 0 || saver.isPending}
            title={missing.length > 0 ? missingText : undefined}
            aria-busy={saver.isPending}
            onClick={() => save()}
          >
            {saver.isPending && <span className="spinner" aria-hidden="true" />}
            {t('common.save')}
            {dirty && <span className="sq__dirty" role="img" aria-label={t('squad.dirtyAria')} />}
          </button>
          {!isOnboarding && (
            <button
              type="button"
              className="btn btn--secondary"
              disabled={missing.length > 0 || saver.isPending}
              aria-busy={saver.isPending || undefined}
              onClick={playEasyNow}
            >
              {saver.isPending && <span className="spinner" aria-hidden="true" />}
              {t('squad.playEasy')}
            </button>
          )}
        </header>

        <div className="sq__body">
          <LineupPitch formation={draft.formation} label={t('squad.pitchAria')}>
            {(slot, style) => <SlotCell key={slot} {...slotProps(slot)} style={style} />}
          </LineupPitch>

          <div className="sq__side">
            {missing.length > 0 && (
              <div className="banner banner--danger" role="alert">
                <WarnIcon />
                <span>
                  <b>{missingText}.</b> {t('squad.needStarters', { count: STARTER_SLOTS.length })}
                </span>
              </div>
            )}
            {visibleMispositioned.map((w) => (
              <MispositionBanner
                key={w.slot}
                item={itemAt(w.slot!)}
                role={slotRole(draft.formation, w.slot!)}
                base={itemAt(w.slot!)?.pc.effectiveStats}
                stats={evaluation.effective[w.slot!]}
                fallback={w.message}
              />
            ))}
            {mispositioned.length > 2 && (
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                style={{ justifySelf: 'start' }}
                aria-expanded={showAllWarns}
                onClick={() => setShowAllWarns((v) => !v)}
              >
                {showAllWarns
                  ? t('squad.collapseWarns')
                  : t('squad.moreWarns', { count: mispositioned.length - 2 })}
              </button>
            )}
            {notice && (
              <div className={`toast toast--${notice.tone} sq__toast`} role="status">
                <span className="toast__icon" aria-hidden="true">
                  {notice.tone === 'success' ? '✓' : '!'}
                </span>
                <div>
                  <b>{notice.title}</b>
                  {notice.body && <span>{notice.body}</span>}
                </div>
              </div>
            )}
            {saver.error && (
              <p className="banner banner--danger" role="alert">
                {saveErrorMessage(saver.error, locale)}
              </p>
            )}

            <section className="panel sq__panel" aria-labelledby="sq-bench-title">
              <h2 className="panel__title" id="sq-bench-title">
                {t('squad.benchTitle')}{' '}
                <span className="meta">
                  {t('squad.benchMeta', {
                    used: benchUsed,
                    total: BENCH_SLOTS.length,
                    maxSubs: MAX_SUBS,
                  })}
                </span>
              </h2>
              <ul className="sq__bench">
                {BENCH_SLOTS.map((slot) => (
                  <SlotCell key={slot} {...slotProps(slot)} bench />
                ))}
              </ul>
            </section>

            <PoolPanel
              items={shown}
              total={pool.length}
              selected={selected}
              role={selectedRole}
              filter={filter}
              onFilter={setFilter}
              compareOvr={selectedItem ? ovrOf(selectedItem) : undefined}
              onPick={pickFromPool}
              onClearSlot={
                selected && draft.slots[selected]
                  ? () => {
                      update(clearSlot(draft.slots, selected));
                      setSelected(null);
                    }
                  : undefined
              }
            />
            <p className="muted sq__hint">
              {selected ? t('squad.hintSelected', { slot: selected }) : t('squad.hintIdle')}
            </p>
          </div>
        </div>
      </div>
      <DragOverlay>
        {dragItem && <CardView card={dragItem.card} size="sm" level={dragItem.pc.level} />}
      </DragOverlay>
      {/* Ngoài `.sq`: Esc đóng hộp thoại không lan tới chỗ bỏ chọn ô. */}
      {inspect && maxLevel !== undefined && items.has(inspect) && (
        <CardDetailDialog
          item={items.get(inspect)!}
          maxLevel={maxLevel}
          onClose={() => setInspect(null)}
        />
      )}
      {blocker.state === 'blocked' && (
        <LeaveDialog
          changes={changeCount(draft, { formation: saved.formation, slots: saved.slots })}
          saving={saver.isPending}
          canSave={!gkInvalid && missing.length === 0}
          onDiscard={() => blocker.proceed()}
          onSave={() => save(() => blocker.proceed?.())}
          onStay={() => blocker.reset()}
        />
      )}
    </DndContext>
  );
}

const ZoomIcon = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    aria-hidden="true"
  >
    <circle cx="7" cy="7" r="4.5" />
    <path d="M10.5 10.5L14 14" />
  </svg>
);

/** Chi tiết thẻ (cùng nội dung Kho thẻ, không có ép / bán) trong hộp thoại; Esc đóng, trả focus. */
function CardDetailDialog({
  item,
  maxLevel,
  onClose,
}: {
  item: Item;
  maxLevel: number;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog sq-detail"
      aria-label={t('coll.detailAria')}
      onClose={onClose}
    >
      <CardDetail item={item} maxLevel={maxLevel} onClose={() => ref.current?.close()} />
    </dialog>
  );
}

function MispositionBanner({
  item,
  role,
  base,
  stats,
  fallback,
}: {
  item: Item | undefined;
  role: SquadMember['position'] | undefined;
  base: PlayerStats | undefined;
  stats: PlayerStats | undefined;
  fallback: string;
}) {
  const { locale, t } = useI18n();
  if (!item || !role) {
    return (
      <div className="banner banner--danger" role="alert">
        <WarnIcon />
        <span>{fallback}</span>
      </div>
    );
  }
  const after = stats ? computeOvr(item.card.position, stats) : undefined;
  return (
    <div className="banner banner--danger" role="alert">
      <WarnIcon />
      <span>
        <b>{t('squad.misposLead', { name: item.card.name, pos: item.card.position, role })}</b>{' '}
        {t('squad.misposBody')}
        {base && after !== undefined && ` (OVR ${ovrOf(item)} → ${after})`}.{' '}
        {t('squad.misposFix', { roleName: positionName(role, locale).toLowerCase() })}
      </span>
    </div>
  );
}

interface PoolPanelProps {
  items: Item[];
  total: number;
  selected: SquadSlot | null;
  role: SquadMember['position'] | undefined;
  filter: Filter;
  onFilter: (f: Filter) => void;
  /** OVR thẻ đang ở ô được chọn — để hiện "+N OVR" nếu thẻ trong kho mạnh hơn. */
  compareOvr: number | undefined;
  onPick: (pcId: string) => void;
  onClearSlot?: () => void;
}

function PoolPanel({
  items,
  total,
  selected,
  role,
  filter,
  onFilter,
  compareOvr,
  onPick,
  onClearSlot,
}: PoolPanelProps) {
  const { t } = useI18n();
  const { setNodeRef, isOver } = useDroppable({ id: KHO });
  const chips: [Filter, string][] = role
    ? [
        ['all', t('coll.filterAll')],
        ['role', role],
        ['other', t('squad.poolOther')],
      ]
    : [];
  return (
    <section
      ref={setNodeRef}
      className={`panel sq__panel sq__pool${isOver ? ' is-over' : ''}`}
      aria-labelledby="sq-pool-title"
    >
      <h2 className="panel__title" id="sq-pool-title">
        {t('squad.poolTitle')}{' '}
        <span className="meta">
          {selected && role
            ? t('squad.poolPicking', { slot: selected, role })
            : t('common.cardsCount', { count: total })}
        </span>
      </h2>
      {(chips.length > 0 || onClearSlot) && (
        <div className="chips">
          {chips.map(([f, text]) => (
            <button
              key={f}
              type="button"
              className={`chip${filter === f ? ' is-on' : ''}`}
              aria-pressed={filter === f}
              onClick={() => onFilter(f)}
            >
              {text}
            </button>
          ))}
          {onClearSlot && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={onClearSlot}>
              {t('squad.poolClearSlot', { slot: selected ?? '' })}
            </button>
          )}
        </div>
      )}
      {items.length === 0 ? (
        <p className="muted">
          {role && filter === 'role' ? t('squad.poolEmptyRole', { role }) : t('squad.poolEmptyAll')}
        </p>
      ) : (
        <ul className="sq__pool-grid">
          {items.map((it) => {
            const penalty = !!role && it.card.position !== role;
            const gain = !penalty && compareOvr !== undefined ? ovrOf(it) - compareOvr : 0;
            return (
              <PoolCard
                key={it.pc.id}
                item={it}
                tag={
                  penalty ? (
                    <span className="tag tag--warn">−15%</span>
                  ) : gain > 0 ? (
                    <span className="tag tag--success">+{gain} OVR</span>
                  ) : null
                }
                onPick={() => onPick(it.pc.id)}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

interface PoolCardProps {
  item: Item;
  tag: ReactNode;
  onPick: () => void;
}

function PoolCard({ item, tag, onPick }: PoolCardProps) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: cardDragId(item.pc.id) });
  return (
    <li className={`sq-pool__item${isDragging ? ' is-dragging' : ''}`}>
      <button
        ref={setNodeRef}
        type="button"
        className="sq-pool__card"
        onClick={onPick}
        {...listeners}
      >
        <CardView card={item.card} size="sm" level={item.pc.level} stats={item.pc.effectiveStats} />
      </button>
      {tag}
    </li>
  );
}

function LeaveDialog({
  changes,
  saving,
  canSave,
  onDiscard,
  onSave,
  onStay,
}: {
  changes: number;
  saving: boolean;
  canSave: boolean;
  onDiscard: () => void;
  onSave: () => void;
  onStay: () => void;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog sq-leave"
      aria-labelledby="sq-leave-title"
      onCancel={(e) => {
        e.preventDefault();
        onStay();
      }}
    >
      <h2 className="dialog__title" id="sq-leave-title">
        {t('squad.leaveTitle')}
      </h2>
      <p className="dialog__body">{t('squad.leaveBody', { count: changes })}</p>
      <div className="dialog__actions">
        <button type="button" className="btn btn--ghost" onClick={onStay}>
          {t('squad.leaveStay')}
        </button>
        <button type="button" className="btn btn--secondary" onClick={onDiscard}>
          {t('squad.leaveDiscard')}
        </button>
        <button
          type="button"
          className="btn btn--primary"
          autoFocus
          disabled={saving || !canSave}
          aria-busy={saving}
          onClick={onSave}
        >
          {saving && <span className="spinner" aria-hidden="true" />}
          {t('squad.leaveSave')}
        </button>
      </div>
    </dialog>
  );
}

/** Còn thay đổi chưa lưu → hỏi trước khi rời trang (đổi route: hộp thoại; đóng tab: trình duyệt). */
function useLeaveGuard(dirty: boolean, bypassRef: { current: boolean }): Blocker {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && !bypassRef.current && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [dirty]);
  return blocker;
}
