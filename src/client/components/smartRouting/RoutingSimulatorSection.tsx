/**
 * @file src/client/components/smartRouting/RoutingSimulatorSection.tsx
 * @summary بخش آزمایش و اجرای زنده هدایت هوشمند پیام‌ها (تفکیک‌شده از `SmartRoutingPanel.tsx`).
 */
import { Play } from "lucide-react";
import React from "react";
import { TOPIC_ROUTING_SAMPLE_TEXTS, type ChannelConfig } from "../../../shared/studio";

export interface RoutingSimulatorPreview {
  match: {
    source: string;
    matchedGroups: string[];
    matchedKeywords: string[];
  };
  effectiveTargets: ChannelConfig[];
}

export interface RoutingSimulatorSectionProps {
  routingTestText: string;
  onChangeText: (text: string) => void;
  onClearFeedback: () => void;
  liveRoutingPreview: RoutingSimulatorPreview;
  routingTestBusy: boolean;
  botConfigured: boolean;
  onExecute: () => void;
  routingTestFeedback: { ok: boolean; text: string } | null;
}

export const RoutingSimulatorSection: React.FC<RoutingSimulatorSectionProps> = ({
  routingTestText,
  onChangeText,
  onClearFeedback,
  liveRoutingPreview,
  routingTestBusy,
  botConfigured,
  onExecute,
  routingTestFeedback,
}) => {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900">آزمایش و اجرای زنده هدایت هوشمند</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            یک متن نمونه بنویسید یا انتخاب کنید تا ببینید ربات همین لحظه آن را به کدام کانال‌ها می‌فرستد و در صورت تمایل تست ارسال بگیرید.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {TOPIC_ROUTING_SAMPLE_TEXTS.map((sample) => (
            <button
              key={sample.label}
              type="button"
              onClick={() => {
                onChangeText(sample.text);
                onClearFeedback();
              }}
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-sky-500 hover:text-sky-800"
            >
              {sample.label}
            </button>
          ))}
        </div>
      </div>

      <textarea
        rows={3}
        value={routingTestText}
        onChange={(e) => onChangeText(e.target.value)}
        placeholder="متن خبر آزمایشی را بنویسید (مثلاً همراه با #سیاسی، #بین‌الملل یا یکی از کلیدواژه‌ها)..."
        className="mt-3 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-6 focus:border-sky-600 focus:outline-none"
      />

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs">
        <div className="space-y-1">
          <div className="font-semibold text-slate-900">
            مسیر تشخیص‌داده‌شده:{" "}
            <span className="text-sky-700">
              {liveRoutingPreview.match.source === "explicit_tag"
                ? `تگ موضوعی (${liveRoutingPreview.match.matchedGroups.join("، ")})`
                : liveRoutingPreview.match.source === "keyword"
                  ? `کلیدواژه خودکار (${liveRoutingPreview.match.matchedKeywords.join("، ")})`
                  : "ارسال به کانال‌های پیش‌فرض (تگ یا کلیدواژه‌ای مطابقت نداشت)"}
            </span>
          </div>
          <div className="text-[11px] text-slate-600">
            کانال‌های مقصد ({liveRoutingPreview.effectiveTargets.length}):{" "}
            <span className="font-semibold text-slate-900">
              {liveRoutingPreview.effectiveTargets.length > 0
                ? liveRoutingPreview.effectiveTargets
                    .map((c) => `${c.name} (${c.chatId})`)
                    .join("، ")
                : "کانالی تعریف نشده است"}
            </span>
          </div>
        </div>

        <button
          type="button"
          disabled={
            routingTestBusy ||
            !botConfigured ||
            !routingTestText.trim() ||
            liveRoutingPreview.effectiveTargets.length === 0
          }
          onClick={onExecute}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <Play className="h-3.5 w-3.5" />
          <span>
            {routingTestBusy ? "در حال ارسال..." : "اجرا و ارسال به کانال‌های شناسایی‌شده"}
          </span>
        </button>
      </div>

      {routingTestFeedback && (
        <p
          className={`mt-2.5 text-xs font-semibold ${
            routingTestFeedback.ok ? "text-emerald-700" : "text-red-600"
          }`}
        >
          {routingTestFeedback.text}
        </p>
      )}
    </section>
  );
};
