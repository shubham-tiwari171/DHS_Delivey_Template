import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeftIcon, ChevronRightIcon } from "./UiIcons";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function pad2(n) {
  return String(n).padStart(2, "0");
}

function parseIsoDate(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || "").trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const d = new Date(year, month, day);
  if (d.getFullYear() !== year || d.getMonth() !== month || d.getDate() !== day) {
    return null;
  }
  return { year, month, day, dow: d.getDay() };
}

function toIsoDate(year, month, day) {
  return `${year}-${pad2(month + 1)}-${pad2(day)}`;
}

export function formatIsoToDisplay(str) {
  const parsed = parseIsoDate(str);
  if (!parsed) return String(str || "");
  return `${pad2(parsed.day)}-${pad2(parsed.month + 1)}-${parsed.year}`;
}

function formatReadableDate(parsed) {
  if (!parsed) return "No date selected";
  return `${WEEKDAYS_SHORT[parsed.dow]}, ${pad2(parsed.day)} ${MONTHS_SHORT[parsed.month]} ${parsed.year}`;
}

function getTodayParts() {
  const now = new Date();
  return {
    year: now.getFullYear(),
    month: now.getMonth(),
    day: now.getDate(),
  };
}

function buildCalendarCells(year, month) {
  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthDays = new Date(year, month, 0).getDate();

  const cells = [];

  for (let i = firstDow - 1; i >= 0; i--) {
    const d = new Date(year, month - 1, prevMonthDays - i);
    cells.push({
      year: d.getFullYear(),
      month: d.getMonth(),
      day: d.getDate(),
      dow: d.getDay(),
      iso: toIsoDate(d.getFullYear(), d.getMonth(), d.getDate()),
      inMonth: false,
    });
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const d = new Date(year, month, day);
    cells.push({
      year,
      month,
      day,
      dow: d.getDay(),
      iso: toIsoDate(year, month, day),
      inMonth: true,
    });
  }

  let nextDay = 1;
  while (cells.length < 42) {
    const d = new Date(year, month + 1, nextDay++);
    cells.push({
      year: d.getFullYear(),
      month: d.getMonth(),
      day: d.getDate(),
      dow: d.getDay(),
      iso: toIsoDate(d.getFullYear(), d.getMonth(), d.getDate()),
      inMonth: false,
    });
  }

  return cells;
}

function computeCalendarPos(triggerEl) {
  if (!triggerEl) return null;
  const rect = triggerEl.getBoundingClientRect();
  const headerEl = document.getElementById("dhsUnifiedHeader");
  const topBound = headerEl
    ? Math.max(8, headerEl.getBoundingClientRect().bottom + 6)
    : 8;
  const bottomBound = window.innerHeight - 10;

  const popupWidth = 296;
  const popupHeight = 368;
  const gap = 6;

  const spaceBelow = Math.max(0, bottomBound - rect.bottom);
  const spaceAbove = Math.max(0, rect.top - topBound);
  const openUp = spaceBelow < popupHeight && spaceAbove > spaceBelow;

  const left = Math.max(8, Math.min(rect.left, window.innerWidth - popupWidth - 8));
  const hidden = rect.bottom < topBound || rect.top > window.innerHeight;

  return {
    openUp,
    top: openUp ? undefined : Math.round(rect.bottom + gap),
    bottom: openUp ? Math.round(window.innerHeight - rect.top + gap) : undefined,
    left: Math.round(left),
    width: popupWidth,
    hidden,
  };
}

export default function DatePicker({
  value = "",
  onChange,
  disabled = false,
  placeholder = "dd-mm-yyyy",
  className = "",
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const [pickerMode, setPickerMode] = useState("days"); // "days" | "months" | "years"
  const wrapRef = useRef(null);
  const btnRef = useRef(null);
  const panelRef = useRef(null);

  const today = useMemo(() => getTodayParts(), []);
  const todayIso = toIsoDate(today.year, today.month, today.day);
  const parsedVal = useMemo(() => parseIsoDate(value), [value]);

  const [viewYear, setViewYear] = useState(() => parsedVal?.year ?? today.year);
  const [viewMonth, setViewMonth] = useState(() => parsedVal?.month ?? today.month);
  const [yearDecadeStart, setYearDecadeStart] = useState(
    () => Math.floor((parsedVal?.year ?? today.year) / 12) * 12
  );

  useEffect(() => {
    if (open) {
      const target = parsedVal || getTodayParts();
      setViewYear(target.year);
      setViewMonth(target.month);
      setYearDecadeStart(Math.floor(target.year / 12) * 12);
      setPickerMode("days");
    }
  }, [open, parsedVal]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const reposition = () => {
      const next = computeCalendarPos(btnRef.current);
      if (next) setPos(next);
    };
    const onPointerDown = (e) => {
      const inTrigger = wrapRef.current && wrapRef.current.contains(e.target);
      const inPanel = panelRef.current && panelRef.current.contains(e.target);
      if (!inTrigger && !inPanel) close();
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
    };
  }, [open]);

  const cells = useMemo(
    () => buildCalendarCells(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const shiftMonth = (delta) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  const selectIso = (iso) => {
    if (onChange) onChange(iso);
    setOpen(false);
  };

  const displayLabel = parsedVal ? formatIsoToDisplay(value) : "";

  return (
    <div ref={wrapRef} className="ctl-input relative inline-block">
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          if (open) {
            setOpen(false);
          } else {
            setPos(computeCalendarPos(btnRef.current));
            setOpen(true);
          }
        }}
        className={`group inline-flex min-w-[178px] items-center justify-between gap-2.5 rounded-xl border px-2.5 py-1.5 text-[13px] font-medium transition outline-none ${
          disabled
            ? "cursor-not-allowed border-dhs-border bg-[#f3f0ef] text-[#7a7371]"
            : open
            ? "border-dhs-red bg-white text-dhs-dark shadow-[0_0_0_3px_rgba(217,48,37,0.12)]"
            : "border-[#d8d0cd] bg-white text-dhs-dark shadow-2xs hover:border-slate-400 hover:bg-[#fffdfc] focus:border-dhs-red"
        } ${className}`}
      >
        <span
          className={`tabular-nums ${
            displayLabel
              ? "font-bold tracking-[0.02em] text-dhs-dark"
              : "font-medium tracking-wide text-slate-400"
          }`}
        >
          {displayLabel || placeholder}
        </span>
        <span
          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg transition-colors ${
            disabled
              ? "bg-black/[0.04] text-slate-400"
              : open
              ? "bg-dhs-red text-white shadow-2xs"
              : "bg-slate-100 text-slate-600 group-hover:bg-rose-50 group-hover:text-dhs-red"
          }`}
        >
          <svg
            className="h-3.5 w-3.5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="4" width="18" height="18" rx="2.5" />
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
            ref={panelRef}
            data-dhs-dropdown-panel="true"
            style={{
              position: "fixed",
              ...(pos.openUp ? { bottom: pos.bottom } : { top: pos.top }),
              left: pos.left,
              width: pos.width,
              zIndex: 10095,
              transformOrigin: pos.openUp ? "bottom left" : "top left",
              ...(pos.hidden ? { visibility: "hidden", pointerEvents: "none" } : {}),
            }}
            className="dhs-menu-anim nocap overflow-hidden rounded-2xl border border-slate-200/95 bg-white shadow-[0_22px_50px_rgba(15,23,42,0.28)] select-none"
          >
            {/* Premium DHS Obsidian Header */}
            <div className="border-b-[2px] border-dhs-red bg-gradient-to-r from-[#12141e] via-[#1c2030] to-[#12141e] px-3.5 py-2.5 text-white">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setPickerMode((m) =>
                      m === "days" ? "months" : m === "months" ? "years" : "days"
                    )
                  }
                  title="Switch Month / Year view"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.08] px-2.5 py-1 text-xs font-extrabold tracking-wide text-white transition hover:border-amber-300/40 hover:bg-white/[0.15]"
                >
                  <span>
                    {pickerMode === "years"
                      ? `${yearDecadeStart} – ${yearDecadeStart + 11}`
                      : `${MONTHS[viewMonth]} ${viewYear}`}
                  </span>
                  <svg
                    className={`h-3.5 w-3.5 text-amber-300 transition-transform duration-150 ${
                      pickerMode !== "days" ? "rotate-180" : ""
                    }`}
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path
                      fillRule="evenodd"
                      d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                      clipRule="evenodd"
                    />
                  </svg>
                </button>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Previous"
                    onClick={() => {
                      if (pickerMode === "years") setYearDecadeStart((y) => y - 12);
                      else if (pickerMode === "months") setViewYear((y) => y - 1);
                      else shiftMonth(-1);
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.06] text-gray-200 transition hover:border-white/25 hover:bg-white/20 hover:text-white"
                  >
                    <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor">
                      <path
                        fillRule="evenodd"
                        d="M12.79 5.23a.75.75 0 01-.02 1.06L8.832 10l3.938 3.71a.75.75 0 11-1.04 1.08l-4.5-4.25a.75.75 0 010-1.08l4.5-4.25a.75.75 0 011.06.02z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </button>
                  <button
                    type="button"
                    aria-label="Next"
                    onClick={() => {
                      if (pickerMode === "years") setYearDecadeStart((y) => y + 12);
                      else if (pickerMode === "months") setViewYear((y) => y + 1);
                      else shiftMonth(1);
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.06] text-gray-200 transition hover:border-white/25 hover:bg-white/20 hover:text-white"
                  >
                    <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor">
                      <path
                        fillRule="evenodd"
                        d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </button>
                </div>
              </div>

              {/* Live Selected Date Sub-Bar */}
              <div className="mt-2 flex items-center justify-between text-[10.5px]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-gray-300">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      parsedVal
                        ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]"
                        : "bg-slate-500"
                    }`}
                  />
                  <span>{formatReadableDate(parsedVal)}</span>
                </span>
                {pickerMode !== "days" && (
                  <button
                    type="button"
                    onClick={() => setPickerMode("days")}
                    className="font-bold text-amber-300 hover:text-amber-200"
                  >
                    Back
                  </button>
                )}
              </div>
            </div>

            {pickerMode === "years" ? (
              <div className="p-3">
                <div className="grid grid-cols-3 gap-1.5">
                  {Array.from({ length: 12 }, (_, idx) => yearDecadeStart + idx).map((yr) => {
                    const isCurrent = yr === viewYear;
                    return (
                      <button
                        key={yr}
                        type="button"
                        onClick={() => {
                          setViewYear(yr);
                          setPickerMode("months");
                        }}
                        className={`rounded-xl py-2.5 text-xs font-bold tabular-nums transition ${
                          isCurrent
                            ? "bg-gradient-to-br from-dhs-red to-[#b32400] text-white shadow-sm"
                            : "bg-slate-50 text-slate-700 hover:bg-rose-50 hover:text-dhs-red"
                        }`}
                      >
                        {yr}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : pickerMode === "months" ? (
              <div className="p-3">
                <div className="mb-2.5 flex items-center justify-between rounded-xl bg-[#f6f1f0] px-2.5 py-1.5">
                  <button
                    type="button"
                    onClick={() => setViewYear((y) => y - 1)}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-extrabold leading-none text-dhs-dark transition hover:bg-white"
                  >
                    <ChevronLeftIcon className="h-3.5 w-3.5" />
                    <span>{viewYear - 1}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setYearDecadeStart(Math.floor(viewYear / 12) * 12);
                      setPickerMode("years");
                    }}
                    className="rounded-lg px-2.5 py-0.5 text-xs font-black text-dhs-dark transition hover:bg-white hover:text-dhs-red"
                    title="Select year"
                  >
                    {viewYear} ▾
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewYear((y) => y + 1)}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-extrabold leading-none text-dhs-dark transition hover:bg-white"
                  >
                    <span>{viewYear + 1}</span>
                    <ChevronRightIcon className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {MONTHS_SHORT.map((mLabel, mIdx) => {
                    const isCurrent = mIdx === viewMonth;
                    return (
                      <button
                        key={mLabel}
                        type="button"
                        onClick={() => {
                          setViewMonth(mIdx);
                          setPickerMode("days");
                        }}
                        className={`rounded-xl py-2 text-xs font-bold transition ${
                          isCurrent
                            ? "bg-dhs-dark text-white shadow-xs"
                            : "bg-slate-50 text-slate-700 hover:bg-rose-50 hover:text-dhs-red"
                        }`}
                      >
                        {mLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="p-3">
                {/* Weekday Header */}
                <div className="mb-1.5 grid grid-cols-7 text-center">
                  {WEEKDAYS.map((wd, idx) => (
                    <div
                      key={wd}
                      className={`py-1 text-[10.5px] font-extrabold uppercase tracking-wider ${
                        idx === 0 || idx === 6 ? "text-rose-500/80" : "text-slate-400"
                      }`}
                    >
                      {wd}
                    </div>
                  ))}
                </div>

                {/* 6x7 Days Grid */}
                <div className="grid grid-cols-7 gap-y-1 text-center">
                  {cells.map((cell) => {
                    const isSelected = Boolean(value) && cell.iso === value;
                    const isToday = cell.iso === todayIso;
                    const isWeekend = cell.dow === 0 || cell.dow === 6;
                    return (
                      <button
                        key={cell.iso}
                        type="button"
                        onClick={() => selectIso(cell.iso)}
                        className={`relative mx-auto flex h-8 w-8 items-center justify-center rounded-xl text-xs leading-none tabular-nums transition ${
                          isSelected
                            ? "bg-gradient-to-br from-dhs-red to-[#b32400] font-extrabold text-white shadow-[0_4px_12px_rgba(217,48,37,0.38)]"
                            : isToday
                            ? "border border-dhs-red/60 bg-rose-50 font-extrabold text-dhs-red hover:bg-rose-100"
                            : cell.inMonth
                            ? isWeekend
                              ? "font-semibold text-rose-700/85 hover:bg-rose-50 hover:text-dhs-red"
                              : "font-semibold text-slate-800 hover:bg-slate-100 hover:text-dhs-dark"
                            : "font-medium text-slate-300 hover:bg-slate-50 hover:text-slate-500"
                        }`}
                      >
                        <span>{cell.day}</span>
                        {isToday && !isSelected && (
                          <span className="absolute bottom-1 h-1 w-1 rounded-full bg-dhs-red" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Footer Bar: Clear & Today */}
            <div className="flex items-center justify-between border-t border-[#eee7e5] bg-[#faf8f7] px-3.5 py-2">
              <button
                type="button"
                onClick={() => selectIso("")}
                className="rounded-lg px-2.5 py-1 text-[11.5px] font-bold text-slate-500 transition hover:bg-rose-50 hover:text-rose-600"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => {
                  const t = getTodayParts();
                  setViewYear(t.year);
                  setViewMonth(t.month);
                  selectIso(toIsoDate(t.year, t.month, t.day));
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-dhs-dark px-3 py-1 text-[11.5px] font-extrabold text-white shadow-2xs transition hover:bg-dhs-red"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-amber-300" />
                <span>Today</span>
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
