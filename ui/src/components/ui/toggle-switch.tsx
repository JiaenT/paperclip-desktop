import * as React from "react";
import { drawTrack, scaleOptics } from "@/components/liquid-glass/controls/glass/draw";
import {
  PRESS,
  pressedLens,
  saturate,
  sliderOptics,
  stepSpring,
  type Spring,
} from "@/components/liquid-glass/controls/glass/physics";
import { useGlassCanvas } from "@/components/liquid-glass/controls/glass/useGlassCanvas";
import { cn } from "@/lib/utils";

export interface ToggleSwitchProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onChange"> {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  size?: "default" | "lg";
}

// Liquid Glass switch proportions tuned to Paperclip's compact capsule dimensions
const TRACK = { w: 137, h: 60 };
const KNOB = { w: 81, h: 51 };
const PAD = (TRACK.h - KNOB.h) / 2;
const MARGIN = { x: 24, top: 20, bottom: 32 };
const FLICK = { speed: 0.11, window: 80 };
const ACTIVE_GREEN = "#22c55e";

function setRef<T>(ref: React.ForwardedRef<T>, value: T | null) {
  if (typeof ref === "function") ref(value);
  else if (ref) ref.current = value;
}

/*
 * Preserves Paperclip's exact ToggleSwitch API (button role="switch",
 * checked/onCheckedChange, size default/lg, status-green on-state, and CSS
 * fallback for headless/non-WebGL2 environments) while layering Bilal Gursen's
 * Liquid Glass physics and WebGL2 refractive lens on top.
 */
export const ToggleSwitch = React.forwardRef<
  HTMLButtonElement,
  ToggleSwitchProps
>(
  (
    {
      checked,
      onCheckedChange,
      size = "default",
      className,
      disabled,
      onClick,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      style,
      ...props
    },
    ref,
  ) => {
    const isLg = size === "lg";
    const heightPx = isLg ? 24 : 20;
    const unit = heightPx / TRACK.h;
    const widthPx = TRACK.w * unit;
    const travel = TRACK.w - KNOB.w - PAD * 2;

    const buttonElRef = React.useRef<HTMLButtonElement | null>(null);
    const ignoreNextClickRef = React.useRef(false);
    const sim = React.useRef({
      pos: { x: checked ? 1 : 0, v: 0 } as Spring,
      press: { x: 0, v: 0 } as Spring,
      pressed: false,
      dragPos: null as number | null,
    });
    const drag = React.useRef<{
      id: number;
      startX: number;
      startPos: number;
      moved: boolean;
      trail: { x: number; t: number }[];
    } | null>(null);

    const { canvasRef, invalidate } = useGlassCanvas({
      width: (TRACK.w + MARGIN.x * 2) * unit,
      height: (TRACK.h + MARGIN.top + MARGIN.bottom) * unit,
      unit,
      cursorLight: true,
      step(dt, reduced) {
        const s = sim.current;
        const target = s.dragPos ?? (checked ? 1 : 0);
        if (reduced) {
          s.pos = { x: target, v: 0 };
          s.press = { x: s.pressed ? 1 : 0, v: 0 };
          return false;
        }
        const travelling = s.dragPos === null && Math.abs(s.pos.x - target) > 0.08;
        const posMoving =
          s.dragPos !== null
            ? stepSpring(s.pos, target, 40, 1, dt)
            : stepSpring(s.pos, target, 15, 0.7, dt);
        const pressMoving = stepSpring(
          s.press,
          s.pressed || travelling ? 1 : 0,
          PRESS.omega,
          PRESS.zeta,
          dt,
        );
        return posMoving || pressMoving;
      },
      draw(bg, _fg, tokens) {
        buttonElRef.current?.setAttribute("data-glass-ready", "true");
        const s = sim.current;
        drawTrack(bg, {
          x: MARGIN.x * unit,
          y: (MARGIN.top + TRACK.h / 2) * unit,
          length: widthPx,
          height: heightPx,
          fillEnd: (MARGIN.x + TRACK.w) * unit,
          track: tokens.track,
          accent: ACTIVE_GREEN,
          fillOpacity: saturate(s.pos.x),
        });
        const k = (KNOB.h * 1.45) / 120;
        const optics = { ...scaleOptics(sliderOptics, k), refraction: 24, cornerRadius: 999 };
        const lens = pressedLens(
          s.press.x,
          KNOB,
          { w: KNOB.w * 1.45, h: KNOB.h * 1.45 },
          1,
          optics,
        );
        return {
          ...lens,
          x: MARGIN.x + PAD + KNOB.w / 2 + s.pos.x * travel,
          y: MARGIN.top + TRACK.h / 2,
          stretchX: 1,
          stretchY: 1,
          shiftX: 0,
          frostCenter: "#ffffff",
          frostEdge: "#e9ebef",
        };
      },
    });

    React.useEffect(() => {
      invalidate();
    }, [checked, disabled, isLg, invalidate]);

    const localX = (e: React.PointerEvent<HTMLButtonElement>) =>
      e.clientX - e.currentTarget.getBoundingClientRect().left;

    const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
      onPointerDown?.(e);
      if (disabled || e.button !== 0 || drag.current) return;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic events in tests may not map to an active pointer.
      }
      sim.current.pressed = true;
      drag.current = {
        id: e.pointerId,
        startX: localX(e),
        startPos: checked ? 1 : 0,
        moved: false,
        trail: [{ x: localX(e), t: e.timeStamp }],
      };
      invalidate();
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
      onPointerMove?.(e);
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      d.trail.push({ x: localX(e), t: e.timeStamp });
      while (d.trail.length > 2 && e.timeStamp - d.trail[0].t > FLICK.window) {
        d.trail.shift();
      }
      const dx = localX(e) - d.startX;
      if (!d.moved && Math.abs(dx) < 3) return;
      d.moved = true;
      sim.current.dragPos = saturate(d.startPos + dx / (travel * unit));
      invalidate();
    };

    const finishPointer = (e: React.PointerEvent<HTMLButtonElement>, cancelled: boolean) => {
      const d = drag.current;
      if (d && e.pointerId !== d.id) return;
      drag.current = null;
      const s = sim.current;
      s.pressed = false;
      if (!d) return;
      if (cancelled) {
        s.dragPos = null;
        invalidate();
        return;
      }
      if (d.moved) {
        const first = d.trail[0];
        const span = e.timeStamp - first.t;
        const speed = span > 0 && span <= FLICK.window * 2 ? (localX(e) - first.x) / span : 0;
        const next = Math.abs(speed) >= FLICK.speed ? speed > 0 : (s.dragPos ?? 0) > 0.5;
        s.dragPos = null;
        ignoreNextClickRef.current = true;
        window.setTimeout(() => {
          ignoreNextClickRef.current = false;
        }, 0);
        if (next !== checked) {
          onCheckedChange(next);
        }
      } else {
        s.dragPos = null;
      }
      invalidate();
    };

    return (
      <button
        ref={(node) => {
          buttonElRef.current = node;
          setRef(ref, node);
        }}
        type="button"
        role="switch"
        aria-checked={checked}
        data-slot="toggle"
        disabled={disabled}
        style={{ ...style, width: widthPx, height: heightPx }}
        className={cn(
          "relative inline-flex shrink-0 touch-none items-center rounded-full p-0.5 transition-all outline-none",
          "focus-visible:ring-3 focus-visible:ring-ring/30",
          "disabled:cursor-not-allowed disabled:opacity-50",
          "data-[glass-ready=true]:bg-transparent",
          checked ? "bg-(--status-task-done)" : "bg-input/90",
          className,
        )}
        {...props}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => {
          onPointerUp?.(e);
          finishPointer(e, false);
        }}
        onPointerCancel={(e) => {
          onPointerCancel?.(e);
          finishPointer(e, true);
        }}
        onClick={(event) => {
          onClick?.(event);
          if (ignoreNextClickRef.current) {
            ignoreNextClickRef.current = false;
            return;
          }
          onCheckedChange(!checked);
        }}
      >
        <span
          data-slot="toggle-thumb"
          className={cn(
            "pointer-events-none inline-block rounded-full bg-background shadow-sm transition-transform not-dark:bg-clip-padding dark:bg-foreground",
            "[[data-glass-ready=true]_&]:opacity-0",
            isLg ? "h-5 w-7" : "h-4 w-6",
            checked ? "translate-x-4" : "translate-x-0",
          )}
        />
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute z-10 max-w-none"
          style={{
            left: -MARGIN.x * unit,
            top: -MARGIN.top * unit,
            width: (TRACK.w + MARGIN.x * 2) * unit,
            height: (TRACK.h + MARGIN.top + MARGIN.bottom) * unit,
          }}
        />
      </button>
    );
  },
);

ToggleSwitch.displayName = "ToggleSwitch";
