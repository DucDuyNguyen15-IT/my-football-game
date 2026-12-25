import type { CSSProperties, ReactNode } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { STARTER_SLOTS, type Formation, type Position, type SquadSlot } from '@pitch/shared';
import { ChalkPitch } from '../../components/ChalkPitch';
import { slotLayout } from './squad';
import './squad.css';

/** Sa bàn sân + 7 ô đá chính theo sơ đồ (màn Đội hình và màn thay người trong trận). */
export function LineupPitch({
  formation,
  label,
  children,
}: {
  formation: Formation;
  label: string;
  children: (slot: SquadSlot, style: CSSProperties) => ReactNode;
}) {
  const layout = slotLayout(formation);
  return (
    <section className="sq__pitch-wrap" aria-label={label}>
      <ChalkPitch />
      <ul className="sq__pitch">
        {STARTER_SLOTS.map((slot) =>
          children(slot, { left: `${layout[slot].x}%`, top: `${layout[slot].y}%` }),
        )}
      </ul>
    </section>
  );
}

interface SlotCellProps {
  slot: SquadSlot;
  /** Vị trí của ô; dự bị không có. */
  role: Position | undefined;
  /** Có thì kéo được ô này đi. */
  dragId?: string | undefined;
  label: string;
  selected?: boolean;
  warn?: boolean;
  disabled?: boolean;
  bench?: boolean;
  style?: CSSProperties;
  onClick: () => void;
  /** Nội dung ô (thẻ); không có thì hiện ô trống. */
  children?: ReactNode;
  /** Nằm cạnh nút của ô (kính lúp, lệnh chờ…). */
  extra?: ReactNode;
}

/** Một ô cầu thủ: vừa bấm, vừa là chỗ thả, vừa kéo được. Phải nằm trong `DndContext`. */
export function SlotCell({
  slot,
  role,
  dragId,
  label,
  selected,
  warn,
  disabled,
  bench,
  style,
  onClick,
  children,
  extra,
}: SlotCellProps) {
  const drop = useDroppable({ id: `slot:${slot}` });
  const drag = useDraggable({ id: dragId ?? `card:empty-${slot}`, disabled: !dragId });
  return (
    <li
      className={`slot sq-slot${selected ? ' is-selected' : ''}${warn ? ' is-wrong' : ''}${
        drop.isOver ? ' is-over' : ''
      }${drag.isDragging ? ' is-dragging' : ''}`}
      style={style}
    >
      <button
        ref={(el) => {
          // Droppable gắn vào nút, không vào <li>: dnd-kit đo ô bỏ qua `transform` của chính nó.
          drop.setNodeRef(el);
          drag.setNodeRef(el);
        }}
        type="button"
        className="sq-slot__btn"
        aria-pressed={selected}
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        {...drag.listeners}
      >
        {children || (
          <span className={`slot__empty${selected ? ' is-selected' : ''}`}>
            {bench ? '+' : role}
          </span>
        )}
      </button>
      {!bench &&
        (warn ? (
          <span className="slot__penalty" aria-hidden="true">
            <WarnIcon /> {role} −15%
          </span>
        ) : (
          <span className="slot__role" aria-hidden="true">
            {role}
          </span>
        ))}
      {extra}
    </li>
  );
}

export const WarnIcon = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    aria-hidden="true"
  >
    <path d="M8 2l6.5 12h-13z" />
    <path d="M8 7v3M8 12v.5" />
  </svg>
);
