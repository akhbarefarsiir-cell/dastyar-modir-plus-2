import { Check, CheckCircle2, ExternalLink, HelpCircle, X } from "lucide-react";
import React, { useEffect, useState } from "react";

interface QuickStartGuideProps {
  userId: string;
  botUsername: string;
  channelCount: number;
  hasPublishedPost: boolean;
  activeTab: "publish" | "channels" | "routing" | "reports" | "bot" | "subscription";
  onGoToChannels: () => void;
  onGoToPublish: () => void;
  onGoToBot: () => void;
}

export const QuickStartGuide: React.FC<QuickStartGuideProps> = ({
  userId,
  botUsername,
  channelCount,
  hasPublishedPost,
  activeTab,
  onGoToChannels,
  onGoToPublish,
  onGoToBot,
}) => {
  const cleanUsername = (botUsername || "ai_modir_bot").replace(/^@/, "");
  const step1Key = `dastyar_onb_bot_started_${userId}`;
  const dismissKey = `dastyar_onb_dismissed_${userId}`;

  const [botStarted, setBotStarted] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    try {
      setBotStarted(window.localStorage.getItem(step1Key) === "1");
      setDismissed(window.localStorage.getItem(dismissKey) === "1");
    } catch {
      // Ignore storage access failures in restricted browsing contexts.
    }
  }, [step1Key, dismissKey]);

  const markBotStarted = (value: boolean) => {
    setBotStarted(value);
    try {
      if (value) {
        window.localStorage.setItem(step1Key, "1");
      } else {
        window.localStorage.removeItem(step1Key);
      }
    } catch {
      // Ignore storage errors.
    }
  };

  const toggleDismissed = (value: boolean) => {
    setDismissed(value);
    try {
      if (value) {
        window.localStorage.setItem(dismissKey, "1");
      } else {
        window.localStorage.removeItem(dismissKey);
      }
    } catch {
      // Ignore storage errors.
    }
  };

  const step1Done = botStarted || channelCount > 0;
  const step2Done = channelCount > 0;
  const step3Done = hasPublishedPost;
  const completedCount = Number(step1Done) + Number(step2Done) + Number(step3Done);
  const allDone = completedCount === 3;

  if (dismissed || allDone) {
    if (allDone) return null;
    return (
      <div className="mb-4 flex justify-end">
        <button
          type="button"
          onClick={() => toggleDismissed(false)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:text-sky-800 hover:underline"
        >
          <HelpCircle className="h-3.5 w-3.5" />
          <span>نمایش راهنمای سریع راه‌اندازی ({completedCount} از ۳)</span>
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label="راهنمای سریع راه‌اندازی"
      className="mb-6 rounded-xl border border-slate-200 bg-white"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h2 className="text-sm font-bold text-slate-900">راهنمای سریع راه‌اندازی</h2>
          <span className="text-xs text-slate-500">
            با انجام این ۳ قدم کوتاه، ربات و پنل وب آمادهٔ انتشار پیام در کانال شما هستند.
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs font-semibold tabular-nums text-sky-700">
            {completedCount} / ۳ تکمیل‌شده
          </span>
          <button
            type="button"
            onClick={() => toggleDismissed(true)}
            aria-label="بستن راهنمای سریع"
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-400 hover:text-slate-700"
          >
            <span>بستن</span>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <ol className="grid grid-cols-1 divide-y divide-slate-200 md:grid-cols-3 md:divide-x md:divide-x-reverse md:divide-y-0">
        {/* Step 1 */}
        <li className="flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center gap-2">
              {step1Done ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-sky-600 font-mono text-[11px] font-bold text-white">
                  ۱
                </span>
              )}
              <h3 className="text-sm font-bold text-slate-900">
                شروع و ادمین‌کردن{" "}
                <span className="font-mono" dir="ltr">
                  @{cleanUsername}
                </span>
              </h3>
            </div>
            <p className="mt-2 text-xs leading-6 text-slate-600">
              ربات را در تلگرام باز کنید، دکمهٔ <span className="font-mono font-semibold">Start</span>{" "}
              را بزنید و سپس آن را با دسترسی ارسال، ویرایش و حذف پیام در کانال خود ادمین کنید.
            </p>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <a
              href={`https://t.me/${encodeURIComponent(cleanUsername)}?start=web`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => markBotStarted(true)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                !step1Done
                  ? "bg-sky-600 text-white hover:bg-sky-700"
                  : "border border-slate-300 text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span>باز کردن ربات در تلگرام</span>
              <ExternalLink className="h-3 w-3" />
            </a>
            {!step1Done ? (
              <button
                type="button"
                onClick={() => markBotStarted(true)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
              >
                <Check className="h-3.5 w-3.5" />
                <span>انجام دادم</span>
              </button>
            ) : activeTab !== "bot" ? (
              <button
                type="button"
                onClick={onGoToBot}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 hover:underline"
              >
                وضعیت اتصال ربات
              </button>
            ) : null}
          </div>
        </li>

        {/* Step 2 */}
        <li className="flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center gap-2">
              {step2Done ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-bold ${
                    step1Done ? "bg-sky-600 text-white" : "bg-slate-200 text-slate-600"
                  }`}
                >
                  ۲
                </span>
              )}
              <h3 className="text-sm font-bold text-slate-900">ثبت و تأیید کانال تلگرام</h3>
            </div>
            <p className="mt-2 text-xs leading-6 text-slate-600">
              آی‌دی کانال (مثل <span className="font-mono" dir="ltr">@mychannel</span>) یا شناسه عددی
              آن را وارد کنید و با دکمهٔ بررسی زنده، ادمین‌بودن ربات، امضا و قواعد پاکسازی را ذخیره
              نمایید.
            </p>
          </div>
          <div className="mt-4 flex items-center gap-3">
            {step2Done ? (
              <span className="text-xs font-semibold text-emerald-700">
                {channelCount} کانال متصل شده است
              </span>
            ) : (
              <button
                type="button"
                onClick={onGoToChannels}
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  step1Done
                    ? "bg-sky-600 text-white hover:bg-sky-700"
                    : "border border-slate-300 text-slate-700 hover:bg-slate-50"
                }`}
              >
                {activeTab === "channels" ? "همین‌جا کانال را اضافه کنید" : "رفتن به بخش کانال‌ها"}
              </button>
            )}
          </div>
        </li>

        {/* Step 3 */}
        <li className="flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center gap-2">
              {step3Done ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-bold ${
                    step2Done ? "bg-sky-600 text-white" : "bg-slate-200 text-slate-600"
                  }`}
                >
                  ۳
                </span>
              )}
              <h3 className="text-sm font-bold text-slate-900">ارسال اولین پست</h3>
            </div>
            <p className="mt-2 text-xs leading-6 text-slate-600">
              متن خود را در بخش «انتشار و پست‌ها» بنویسید و پیش‌نمایش آن را ببینید، یا مستقیم برای{" "}
              <span className="font-mono" dir="ltr">
                @{cleanUsername}
              </span>{" "}
              در تلگرام بفرستید تا با امضای کانال منتشر شود.
            </p>
          </div>
          <div className="mt-4">
            <button
              type="button"
              onClick={step2Done ? onGoToPublish : onGoToChannels}
              className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                step2Done
                  ? "bg-sky-600 text-white hover:bg-sky-700"
                  : "border border-slate-300 text-slate-700 hover:bg-slate-50"
              }`}
            >
              {step2Done
                ? activeTab === "publish"
                  ? "آمادهٔ ارسال اولین پیام"
                  : "رفتن به انتشار و پست‌ها"
                : "ابتدا قدم ۲ را انجام دهید"}
            </button>
          </div>
        </li>
      </ol>
    </section>
  );
};
