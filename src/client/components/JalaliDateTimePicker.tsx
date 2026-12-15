import { Calendar, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import {
  dateToJalali,
  formatJalaliDateTimeFa,
  getJalaliMonthDays,
  getJalaliMonthStartWeekday,
  jalaliToLocalDate,
  PERSIAN_MONTH_NAMES,
  PERSIAN_WEEKDAY_SHORT,
  toPersianDigits,
  type JalaliDate,
} from "../utils/jalali";

interface JalaliDateTimePickerProps {
  value: string;
  onChange: (nextIsoString: string) => void;
  label?: string;
}

export const JalaliDateTimePicker: React.FC<JalaliDateTimePickerProps> = ({
  value,
  onChange,
  label = "تاریخ و ساعت دقیق انتشار (تقویم شمسی):",
}) => {
  const initialDate = useMemo(() => {
    const parsed = value ? new Date(value) : null;
    if (parsed && !Number.isNaN(parsed.getTime())) return parsed;
    const def = new Date(Date.now() + 60 * 60 * 1000);
    def.setSeconds(0, 0);
    return def;
  }, [value]);

  const selectedJalali = useMemo(() => dateToJalali(initialDate), [initialDate]);
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(selectedJalali.jy);
  const [viewMonth, setViewMonth] = useState(selectedJalali.jm);

  useEffect(() => {
    setViewYear(selectedJalali.jy);
    setViewMonth(selectedJalali.jm);
  }, [selectedJalali.jy, selectedJalali.jm]);

  const todayJalali = useMemo(() => dateToJalali(new Date()), []);

  const currentHour = initialDate.getHours();
  const currentMinute = initialDate.getMinutes();

  const applySelection = (j: JalaliDate, hour = currentHour, minute = currentMinute) => {
    const localDate = jalaliToLocalDate(j.jy, j.jm, j.jd, hour, minute);
    onChange(localDate.toISOString());
  };

  const applyPresetOffsetMinutes = (minutesFromNow: number) => {
    const d = new Date(Date.now() + minutesFromNow * 60_000);
    d.setSeconds(0, 0);
    onChange(d.toISOString());
  };

  const applyTomorrowAt = (hour: number, minute: number) => {
    const tmr = new Date();
    tmr.setDate(tmr.getDate() + 1);
    tmr.setHours(hour, minute, 0, 0);
    onChange(tmr.toISOString());
  };

  const handlePrevMonth = () => {
    if (viewMonth === 1) {
      setViewYear((y) => y - 1);
      setViewMonth(12);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1);
      setViewMonth(1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const daysInMonth = getJalaliMonthDays(viewYear, viewMonth);
  const startOffset = getJalaliMonthStartWeekday(viewYear, viewMonth);

  const isBeforeToday = (jy: number, jm: number, jd: number): boolean => {
    if (jy !== todayJalali.jy) return jy < todayJalali.jy;
    if (jm !== todayJalali.jm) return jm < todayJalali.jm;
    return jd < todayJalali.jd;
  };

  const hasValidValue = Boolean(value && !Number.isNaN(Date.parse(value)));

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-700">{label}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => applyPresetOffsetMinutes(60)}
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-sky-500 hover:text-sky-800"
          >
            ۱ ساعت دیگر
          </button>
          <button
            type="button"
            onClick={() => applyPresetOffsetMinutes(180)}
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-sky-500 hover:text-sky-800"
          >
            ۳ ساعت دیگر
          </button>
          <button
            type="button"
            onClick={() => applyTomorrowAt(9, 0)}
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-sky-500 hover:text-sky-800"
          >
            فردا ۰۹:۰۰
          </button>
          <button
            type="button"
            onClick={() => applyTomorrowAt(20, 0)}
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-sky-500 hover:text-sky-800"
          >
            فردا ۲۰:۰۰
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={() => {
          if (!hasValidValue) {
            onChange(initialDate.toISOString());
          }
          setOpen((v) => !v);
        }}
        className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-right text-xs font-semibold text-slate-900 transition-colors hover:border-sky-500 focus:border-sky-600 focus:outline-none"
      >
        <span className="inline-flex items-center gap-2 tabular-nums">
          <Calendar className="h-4 w-4 text-sky-600" />
          <span>
            {hasValidValue
              ? formatJalaliDateTimeFa(initialDate)
              : "انتخاب تاریخ و ساعت شمسی (تقویم فارسی)"}
          </span>
        </span>
        <span className="text-[11px] text-sky-700">{open ? "بستن تقویم" : "تغییر"}</span>
      </button>

      {open && (
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          {/* Month / Year header */}
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="ماه قبل"
              className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 tabular-nums">
              <span>{PERSIAN_MONTH_NAMES[viewMonth - 1]}</span>
              <span>{toPersianDigits(viewYear)}</span>
            </div>
            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="ماه بعد"
              className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>

          {/* Weekday labels */}
          <div className="mb-1.5 grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-slate-500">
            {PERSIAN_WEEKDAY_SHORT.map((wd) => (
              <div key={wd} className="py-1">
                {wd}
              </div>
            ))}
          </div>

          {/* Days grid */}
          <div className="grid grid-cols-7 gap-1 text-center text-xs tabular-nums">
            {Array.from({ length: startOffset }).map((_, idx) => (
              <div key={`empty-${idx}`} />
            ))}
            {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
              const disabled = isBeforeToday(viewYear, viewMonth, day);
              const isSelected =
                selectedJalali.jy === viewYear &&
                selectedJalali.jm === viewMonth &&
                selectedJalali.jd === day;
              const isToday =
                todayJalali.jy === viewYear &&
                todayJalali.jm === viewMonth &&
                todayJalali.jd === day;

              return (
                <button
                  key={day}
                  type="button"
                  disabled={disabled}
                  onClick={() => applySelection({ jy: viewYear, jm: viewMonth, jd: day })}
                  className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                    disabled
                      ? "cursor-not-allowed text-slate-300"
                      : isSelected
                        ? "bg-sky-600 text-white"
                        : isToday
                          ? "border border-sky-400 bg-sky-50 text-sky-900 hover:bg-sky-100"
                          : "text-slate-800 hover:bg-slate-100"
                  }`}
                >
                  {toPersianDigits(day)}
                </button>
              );
            })}
          </div>

          {/* Time picker */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
              <Clock className="h-3.5 w-3.5 text-sky-600" />
              <span>ساعت دقیق انتشار:</span>
            </span>
            <div className="flex items-center gap-1.5" dir="ltr">
              <select
                aria-label="ساعت"
                value={currentHour}
                onChange={(e) => applySelection(selectedJalali, Number(e.target.value), currentMinute)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs font-semibold tabular-nums text-slate-900"
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>
                    {String(h).padStart(2, "0")}
                  </option>
                ))}
              </select>
              <span className="font-mono font-bold text-slate-500">:</span>
              <select
                aria-label="دقیقه"
                value={currentMinute}
                onChange={(e) => applySelection(selectedJalali, currentHour, Number(e.target.value))}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-mono text-xs font-semibold tabular-nums text-slate-900"
              >
                {Array.from({ length: 60 }, (_, m) => (
                  <option key={m} value={m}>
                    {String(m).padStart(2, "0")}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px]">
            <button
              type="button"
              onClick={() => {
                const nowPlus10 = new Date(Date.now() + 10 * 60_000);
                nowPlus10.setSeconds(0, 0);
                onChange(nowPlus10.toISOString());
              }}
              className="font-semibold text-sky-700 hover:underline"
            >
              تنظیم روی امروز (+۱۰ دقیقه)
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-md bg-slate-900 px-3 py-1 font-semibold text-white hover:bg-slate-800"
            >
              تأیید زمان
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
