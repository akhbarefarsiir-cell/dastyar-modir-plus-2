import { CheckCircle2, ChevronDown, ChevronUp, Info, Wrench } from "lucide-react";
import React, { useState } from "react";
import {
  DOMESTIC_MESSENGER_GUIDES,
  type ChannelConfig,
  type DomesticMessengerKey,
} from "../../shared/studio";

interface DomesticMessengerGuideProps {
  relaysConfigured: Record<DomesticMessengerKey, boolean>;
  modules: Record<DomesticMessengerKey | "transfer_bots", boolean>;
  onToggleModule?: (key: DomesticMessengerKey | "transfer_bots", next: boolean) => void;
  channels?: ChannelConfig[];
  onGoToChannels?: () => void;
  title?: string;
  subtitle?: string;
}

export const DomesticMessengerGuide: React.FC<DomesticMessengerGuideProps> = ({
  relaysConfigured,
  modules,
  onToggleModule,
  channels = [],
  onGoToChannels,
  title = "راهنمای فعال‌سازی و اتصال پیام‌رسان‌های داخلی",
  subtitle = "در این بخش وضعیت واقعی درگاه سرور و مراحل دقیق فعال‌سازی هر ۵ پیام‌رسان داخلی (همسان با دستور /messengers در ربات تلگرام) نمایش داده شده است.",
}) => {
  const [expandedKey, setExpandedKey] = useState<DomesticMessengerKey | null>("bale");

  const getStatusDisplay = (key: DomesticMessengerKey, mode: "direct_api" | "transfer_bot") => {
    if (!modules[key]) {
      return { text: "غیرفعال در فضای کاری", cls: "text-slate-400", kind: "off" as const };
    }
    if (mode === "direct_api") {
      if (relaysConfigured[key]) {
        return { text: "آماده ارسال مستقیم", cls: "text-emerald-700", kind: "ready" as const };
      }
      return { text: "نیازمند تنظیم توکن سرور", cls: "text-amber-700", kind: "token" as const };
    }
    return {
      text: relaysConfigured[key]
        ? "توکن ثبت‌شده · نیازمند سرویس انتقال"
        : "نیازمند ربات انتقال اختصاصی",
      cls: "text-slate-600",
      kind: "relay" as const,
    };
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 p-6">
        <div>
          <h2 className="text-base font-bold text-slate-900">{title}</h2>
          <p className="mt-1 text-xs leading-6 text-slate-500">{subtitle}</p>
        </div>
        {onGoToChannels && (
          <button
            type="button"
            onClick={onGoToChannels}
            className="whitespace-nowrap rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            ثبت آی‌دی مقصد در کانال‌ها
          </button>
        )}
      </div>

      {/* Clear 2-path summary */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 border-b border-slate-200 bg-slate-50/70 text-xs sm:grid-cols-2 sm:divide-x sm:divide-x-reverse sm:divide-y-0">
        <div className="flex items-start gap-2.5 p-4">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <div>
            <div className="font-bold text-slate-900">اتصال مستقیم (بله و سروش پلاس)</div>
            <p className="mt-0.5 leading-5 text-slate-600">
              به‌دلیل سازگاری با Bot API، کافی است مدیر کل توکن را در Secrets قرار دهد و شما ربات
              را در کانال مقصد ادمین کرده و آی‌دی آن را در تب «کانال‌ها» وارد کنید.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-2.5 p-4">
          <Wrench className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
          <div>
            <div className="font-bold text-slate-900">ربات انتقال (ایتا، روبیکا و آیگپ)</div>
            <p className="mt-0.5 leading-5 text-slate-600">
              این پیام‌رسان‌ها پروتکل اختصاصی دارند و برای ارسال خودکار نیازمند ثبت توکن و اتصال
              سرویس انتقال (Worker) هستند. شکست ارسال هر پیام‌رسان، مانع انتشار در تلگرام نمی‌شود.
            </p>
          </div>
        </div>
      </div>

      {/* Accordion rows for each domestic messenger */}
      <div className="divide-y divide-slate-200">
        {DOMESTIC_MESSENGER_GUIDES.map((guide) => {
          const open = expandedKey === guide.key;
          const status = getStatusDisplay(guide.key, guide.mode);
          const connectedCount = channels.filter(
            (c) => c.relays[guide.key]?.enabled && c.relays[guide.key].target.trim()
          ).length;

          return (
            <div key={guide.key}>
              <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
                <button
                  type="button"
                  onClick={() => setExpandedKey(open ? null : guide.key)}
                  className="flex flex-1 items-center gap-3 text-right"
                >
                  <span className="text-lg leading-none" aria-hidden="true">
                    {guide.emoji}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="text-sm font-bold text-slate-900">{guide.nameFa}</span>
                      <span className="text-xs text-slate-500">{guide.modeLabel}</span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs">
                      <span className={`font-semibold ${status.cls}`}>{status.text}</span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-500">
                        {connectedCount} کانال متصل
                      </span>
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-4">
                  {onToggleModule && (
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={modules[guide.key]}
                        onChange={(e) => onToggleModule(guide.key, e.target.checked)}
                        className="h-4 w-4 rounded accent-sky-600"
                      />
                      <span>فعال</span>
                    </label>
                  )}
                  <button
                    type="button"
                    onClick={() => setExpandedKey(open ? null : guide.key)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-800"
                  >
                    <span>{open ? "بستن مراحل" : "مراحل فعال‌سازی"}</span>
                    {open ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {open && (
                <div className="border-t border-slate-100 bg-slate-50/50 px-6 py-4 text-xs">
                  <ol className="space-y-2 leading-6 text-slate-700">
                    {guide.steps.map((step, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-900 font-mono text-[11px] font-bold text-white">
                          {idx + 1}
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>

                  <dl className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-200/80 pt-3 text-[11px] sm:grid-cols-3">
                    <div>
                      <dt className="text-slate-500">نام متغیر سرور (Secret)</dt>
                      <dd className="mt-0.5 font-mono font-semibold text-slate-900" dir="ltr">
                        {guide.envName}{" "}
                        <span
                          className={
                            relaysConfigured[guide.key] ? "text-emerald-700" : "text-amber-700"
                          }
                        >
                          ({relaysConfigured[guide.key] ? "ثبت‌شده" : "ثبت‌نشده"})
                        </span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">محل ساخت ربات</dt>
                      <dd className="mt-0.5 font-semibold text-slate-800">
                        {guide.botCreatorHint}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">حفظ فرمت متن</dt>
                      <dd className="mt-0.5 text-slate-700">{guide.formattingSummary}</dd>
                    </div>
                  </dl>
                </div>
              )}
            </div>
          );
        })}

        {onToggleModule && (
          <div className="flex items-center justify-between px-6 py-3.5 text-xs">
            <div className="flex items-center gap-2 text-slate-600">
              <Info className="h-4 w-4 text-slate-400" />
              <span className="font-semibold text-slate-800">نمایش دکمه «ربات‌های انتقال» در منوها</span>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={modules.transfer_bots}
                onChange={(e) => onToggleModule("transfer_bots", e.target.checked)}
                className="h-4 w-4 rounded accent-sky-600"
              />
              <span>فعال</span>
            </label>
          </div>
        )}
      </div>
    </section>
  );
};
