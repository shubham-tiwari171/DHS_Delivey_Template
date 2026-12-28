import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

function parseIsoDate(isoStr) {
  if (!isoStr || typeof isoStr !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoStr.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const dt = new Date(y, mo, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo || dt.getDate() !== d) return null;
  return dt;
}

function toIsoDate(dt) {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatIsoToDisplay(isoStr) {
  const dt = parseIsoDate(isoStr);
  if (!dt) return "";
  return dt.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function DatePicker({
  value = "",
  onChange,
  disabled = false,
  placeholder = "Select date",
}) {
  const selectedDt = useMemo(() => parseIsoDate(value), [value]);
  const todayDt = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const closeTimerRef = useRef(null);
  const [pos, setPos] = useState(null);
  const [viewYear, setViewYear] = useState(() =>
    selectedDt ? selectedDt.getFullYear() : todayDt.getFullYear()
  );
  const [viewMonth, setViewMonth] = useState(() =>
    selectedDt ? selectedDt.getMonth() : todayDt.getMonth()
  );
  const [monthMenuOpen, setMonthMenuOpen] = useState(false);

  const btnRef = useRef(null);
  const popRef = useRef(null);

  const computePos = () => {
    const el = btnRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const headerEl = document.getElementById("dhsUnifiedHeader");
    const headerBottom = headerEl ? Math.max(8, headerEl.getBoundingClientRect().bottom + 6) : 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const popW = Math.min(324, vw - 16);
    const popH = 386;

    const left = Math.max(8, Math.min(rect.left, vw - popW - 8));

    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - headerBottom - 6;
    let top;
    if (spaceBelow >= popH) {
      top = rect.bottom + 6;
    } else if (spaceAbove >= popH) {
      top = rect.top - popH - 6;
    } else if (spaceAbove > spaceBelow) {
      top = headerBottom;
    } else {
      top = Math.max(headerBottom, vh - popH - 12);
    }
    top = Math.max(headerBottom, Math.min(top, vh - Math.min(popH, vh - headerBottom - 12) - 8));

    return {
      top: Math.round(top),
      left: Math.round(left),
      width: Math.round(popW),
    };
  };

  const triggerClose = () => {
    if (!open || closing) return;
    setMonthMenuOpen(false);
    setClosing(true);
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      setOpen(false);
      setClosing(false);
      closeTimerRef.current = null;
    }, 160);
  };

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (btnRef.current?.contains(e.target)) return;
      if (popRef.current?.contains(e.target)) return;
      triggerClose();
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        if (monthMenuOpen) setMonthMenuOpen(false);
        else triggerClose();
      }
    };
    const closeImmediately = () => {
      setMonthMenuOpen(false);
      setClosing(false);
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setOpen(false);
    };
    const onScrollOrDrag = (e) => {
      // Allow scrolling inside the month dropdown list itself
      if (e?.target && popRef.current?.contains(e.target)) return;
      closeImmediately();
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("scroll", onScrollOrDrag, true);
    window.addEventListener("scroll", onScrollOrDrag, true);
    window.addEventListener("wheel", onScrollOrDrag, { passive: true, capture: true });
    window.addEventListener("touchmove", onScrollOrDrag, { passive: true, capture: true });
    window.addEventListener("resize", closeImmediately);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("scroll", onScrollOrDrag, true);
      window.removeEventListener("scroll", onScrollOrDrag, true);
      window.removeEventListener("wheel", onScrollOrDrag, { capture: true });
      window.removeEventListener("touchmove", onScrollOrDrag, { capture: true });
      window.removeEventListener("resize", closeImmediately);
    };
  }, [open, closing, monthMenuOpen]);

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startDow = firstOfMonth.getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrev = new Date(viewYear, viewMonth, 0).getDate();

    const cells = [];
    for (let i = startDow - 1; i >= 0; i--) {
      const day = daysInPrev - i;
      const dt = new Date(viewYear, viewMonth - 1, day);
      cells.push({ day, dt, outside: true });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const dt = new Date(viewYear, viewMonth, day);
      cells.push({ day, dt, outside: false });
    }
    let nextDay = 1;
    while (cells.length < 42) {
      const dt = new Date(viewYear, viewMonth + 1, nextDay);
      cells.push({ day: nextDay, dt, outside: true });
      nextDay++;
    }
    return cells;
  }, [viewYear, viewMonth]);

  const selectDate = (dt) => {
    if (onChange) onChange(toIsoDate(dt));
    triggerClose();
  };

  const shiftMonth = (delta) => {
    const dt = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(dt.getFullYear());
    setViewMonth(dt.getMonth());
  };

  return (
    <div className="relative inline-flex w-full max-w-[260px]">
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          if (!open || closing) {
            if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
            setClosing(false);
            const base = selectedDt || todayDt;
            setViewYear(base.getFullYear());
            setViewMonth(base.getMonth());
            setPos(computePos());
            setOpen(true);
          } else {
            triggerClose();
          }
        }}
        className={`ctl-input flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-left text-[13px] font-semibold outline-none transition ${
          disabled
            ? "cursor-not-allowed border-slate-200 bg-[#f3f0ef] text-slate-500"
            : open
            ? "cursor-pointer border-dhs-red bg-white text-slate-900 ring-2 ring-dhs-red/15"
            : "cursor-pointer border-[#d9d2d0] bg-white text-slate-800 hover:border-slate-400"
        }`}
      >
        <span className={`truncate ${selectedDt ? "text-slate-900" : "text-slate-400 font-medium"}`}>
          {selectedDt ? formatIsoToDisplay(value) : placeholder}
        </span>
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-dhs-red text-white">
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
        </span>
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={popRef}
            className="nocap overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-[0_20px_48px_rgba(15,23,42,0.28)]"
            style={{
              position: "fixed",
              top: pos.top,
              left: pos.left,
              width: pos.width,
              maxHeight: "calc(100vh - 16px)",
              zIndex: 10120,
              opacity: closing ? 0 : 1,
              transform: closing ? "translateY(-6px) scale(0.97)" : "translateY(0) scale(1)",
              transformOrigin: "top left",
              transition: "opacity 160ms cubic-bezier(0.19, 1, 0.22, 1), transform 180ms cubic-bezier(0.19, 1, 0.22, 1)",
            }}
          >
            {/* Dark header */}
            <div className="border-b-2 border-dhs-red bg-[#0e1320] px-3.5 py-3 text-white">
              <div className="flex items-center justify-between gap-2">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setMonthMenuOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-xs font-extrabold text-amber-300 hover:bg-white/15"
                  >
                    <span>{MONTHS[viewMonth]} {viewYear}</span>
                    <span className="text-[10px]">▾</span>
                  </button>
                  {monthMenuOpen && (
                    <div className="absolute left-0 top-9 z-20 grid max-h-48 w-44 grid-cols-2 gap-1 overflow-y-auto rounded-xl border border-slate-700 bg-[#151b2b] p-1.5 shadow-xl">
                      {MONTHS.map((mName, idx) => (
                        <button
                          key={mName}
                          type="button"
                          onClick={() => {
                            setViewMonth(idx);
                            setMonthMenuOpen(false);
                          }}
                          className={`rounded-lg px-2 py-1 text-left text-[11px] font-bold ${
                            idx === viewMonth
                              ? "bg-dhs-red text-white"
                              : "text-slate-200 hover:bg-white/10"
                          }`}
                        >
                          {mName.slice(0, 3)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Previous month"
                    onClick={() => shiftMonth(-1)}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-sm text-white hover:bg-white/15"
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    aria-label="Next month"
                    onClick={() => shiftMonth(1)}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-sm text-white hover:bg-white/15"
                  >
                    ›
                  </button>
                </div>
              </div>
              <div className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                <span className={`h-1.5 w-1.5 rounded-full ${selectedDt ? "bg-emerald-400" : "bg-slate-400"}`} />
                <span>{selectedDt ? formatIsoToDisplay(value) : "No date selected"}</span>
              </div>
            </div>

            {/* Weekdays */}
            <div className="grid grid-cols-7 px-2.5 pt-2.5 pb-1 text-center text-[10.5px] font-extrabold tracking-wider">
              {WEEKDAYS.map((w, i) => (
                <div
                  key={w}
                  className={i === 0 || i === 6 ? "text-rose-500" : "text-slate-400"}
                >
                  {w}
                </div>
              ))}
            </div>

            {/* Days grid */}
            <div className="grid grid-cols-7 gap-0.5 px-2.5 pb-2.5">
              {calendarCells.map(({ day, dt, outside }, idx) => {
                const isSelected =
                  selectedDt &&
                  dt.getFullYear() === selectedDt.getFullYear() &&
                  dt.getMonth() === selectedDt.getMonth() &&
                  dt.getDate() === selectedDt.getDate();
                const isToday =
                  dt.getFullYear() === todayDt.getFullYear() &&
                  dt.getMonth() === todayDt.getMonth() &&
                  dt.getDate() === todayDt.getDate();
                const isWeekend = dt.getDay() === 0 || dt.getDay() === 6;

                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => selectDate(dt)}
                    className={`relative flex h-8 w-full flex-col items-center justify-center rounded-full text-xs font-bold transition ${
                      isSelected
                        ? "bg-dhs-red text-white shadow-sm"
                        : isToday
                        ? "border border-dhs-red/70 bg-rose-50 text-dhs-red"
                        : outside
                        ? "text-slate-300 hover:bg-slate-100"
                        : isWeekend
                        ? "text-rose-600 hover:bg-rose-50"
                        : "text-slate-800 hover:bg-slate-100"
                    }`}
                  >
                    <span>{day}</span>
                    {isToday && !isSelected && (
                      <span className="absolute bottom-1 h-1 w-1 rounded-full bg-dhs-red" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3.5 py-2">
              <button
                type="button"
                onClick={() => {
                  if (onChange) onChange("");
                  triggerClose();
                }}
                className="rounded-lg px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-200/70"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => selectDate(todayDt)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0e1320] px-3 py-1 text-xs font-extrabold text-white hover:bg-black"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                <span>Today</span>
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
