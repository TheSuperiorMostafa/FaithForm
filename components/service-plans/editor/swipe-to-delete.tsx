"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

/** How far a row slides open to show Delete. */
const REVEAL_PX = 104;
/** Movement before a press counts as a swipe rather than a tap or scroll. */
const SLOP_PX = 8;
/** Past this share of the row, letting go deletes without a second tap. */
const FULL_SWIPE_SHARE = 0.6;

type Gesture = {
  pointerId: number;
  startX: number;
  startY: number;
  base: number;
  axis: "x" | "y" | null;
  width: number;
};

/**
 * A row that slides left to show a labelled Delete button, like a phone list.
 * Swiping all the way across deletes straight away. The caller's delete must
 * offer undo, since neither path asks first.
 */
export function SwipeToDelete({
  open,
  onOpenChange,
  onDelete,
  label,
  disabled = false,
  className,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDelete: () => void;
  /** What the row is, for the Delete button's name. */
  label: string;
  /** While the row is being reordered. */
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const swallowClick = useRef(false);
  const [dragX, setDragX] = useState<number | null>(null);

  // Tapping anywhere else closes an open row.
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onOpenChange(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open, onOpenChange]);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || (event.pointerType === "mouse" && event.button !== 0)) return;
    const target = event.target as HTMLElement;
    // The reorder handle and text fields keep their own pointer handling.
    if (target.closest("[data-row-handle], input, textarea, [data-swipe-action]")) return;
    gesture.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      base: open ? -REVEAL_PX : 0,
      axis: null,
      width: event.currentTarget.getBoundingClientRect().width,
    };
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || g.pointerId !== event.pointerId) return;
    const dx = event.clientX - g.startX;
    const dy = event.clientY - g.startY;
    if (g.axis === null) {
      if (Math.abs(dx) < SLOP_PX && Math.abs(dy) < SLOP_PX) return;
      g.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (g.axis === "y") {
        gesture.current = null;
        return;
      }
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    setDragX(Math.max(-g.width, Math.min(0, g.base + dx)));
  };

  const onPointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    gesture.current = null;
    if (!g || g.pointerId !== event.pointerId || g.axis !== "x") return;
    swallowClick.current = true;
    const x = Math.max(-g.width, Math.min(0, g.base + (event.clientX - g.startX)));
    setDragX(null);
    if (event.type !== "pointercancel" && x <= -g.width * FULL_SWIPE_SHARE) {
      onOpenChange(false);
      onDelete();
      return;
    }
    onOpenChange(x <= -REVEAL_PX / 2);
  };

  const onClickCapture = (event: React.MouseEvent) => {
    if (swallowClick.current) {
      swallowClick.current = false;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    // A tap on an open row closes it rather than opening the item.
    if (open && !(event.target as HTMLElement).closest("[data-swipe-action]")) {
      event.preventDefault();
      event.stopPropagation();
      onOpenChange(false);
    }
  };

  const offset = dragX ?? (open ? -REVEAL_PX : 0);

  return (
    <div ref={rootRef} className="relative overflow-hidden">
      <button
        type="button"
        data-swipe-action
        tabIndex={open ? 0 : -1}
        aria-hidden={!open}
        onClick={() => {
          onOpenChange(false);
          onDelete();
        }}
        style={{ width: Math.max(REVEAL_PX, -offset) }}
        className={cn(
          // Hidden while closed, or its edges show through at subpixel row heights.
          offset === 0 && "invisible",
          "absolute inset-y-0 right-0 flex flex-col items-center justify-center gap-0.5 bg-destructive text-[15px] font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white",
        )}
        aria-label={`Delete ${label}`}
      >
        <Trash2 aria-hidden className="size-5" />
        Delete
      </button>
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClickCapture={onClickCapture}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) onOpenChange(false);
        }}
        style={{ transform: offset ? `translateX(${offset}px)` : undefined }}
        className={cn(
          "relative touch-pan-y",
          dragX === null && "transition-transform duration-200 motion-reduce:transition-none",
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}
