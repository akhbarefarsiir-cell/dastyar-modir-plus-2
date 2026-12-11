import { ArrowLeft, Check, ExternalLink, Minus } from "lucide-react";
import React, { useState } from "react";
import sampleNewsCover from "../../assets/images/sample_news_cover_1796996450177.jpg";
import { safeTelegramUrl } from "../../shared/studio";
import type { PlanDoc, PlatformSettingsDoc } from "../firestoreService";

interface PublicLandingProps {
  platform: PlatformSettingsDoc;
  plans: PlanDoc[];
  relaysConfigured: Record<"rubika" | "bale" | "eitaa" | "soroush" | "igap", boolean>;
  botConfigured: boolean;
  signingIn: boolean;
  authError: string | null;
  onSignIn: (selectedPlanId?: string) => void;
}

const MESSENGER_MATRIX = [
  { key: "telegram", name: "تلگرام", text: true, formatting: "کامل (HTML)", media: "کامل", note: "درگاه اصلی و ویرایش/حذف پس از انتشار" },
  { key: "bale", name: "بله", text: true, formatting: "کامل (Bot API)", media: "کامل", note: "ارسال مستقیم با توکن پلتفرم" },
  { key: "soroush", name: "سروش پلاس", text: true, formatting: "کامل (Bot API)", media: "کامل", note: "ارسال مستقیم با توکن پلتفرم" },
  { key: "rubika", name: "روبیکا", text: true, formatting: "متن مستقل (Metadata)", media: "کپشن ساده", note: "از طریق ربات انتقال اختصاصی" },
  { key: "eitaa", name: "ایتا", text: true, formatting: "سازگار با ایتایار", media: "کامل", note: "از طریق ربات انتقال اختصاصی" },
  { key: "igap", name: "آیگپ", text: true, formatting: "TextSigns", media: "پروتکل Protobuf", note: "از طریق ربات انتقال اختصاصی" },
] as const;

function formatToman(value: number): string {
  if (value === 0) return "رایگان";
  return `${value.toLocaleString("fa-IR")} تومان`;
}

export const PublicLanding: React.FC<PublicLandingProps> = ({
  platform,
  plans,
  relaysConfigured,
  botConfigured,
  signingIn,
  authError,
  onSignIn,
}) => {
  const [imgErr, setImgErr] = useState(false);
  const botUsername = (platform.botUsername || "Ai_modir_bot").replace(/^@/, "");
  const botUrl = safeTelegramUrl(botUsername);
  const supportUrl = safeTelegramUrl(platform.supportUsername);
  const announcementUrl = safeTelegramUrl(platform.announcementUsername);

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-slate-900">
      {/* Strict 3-zone top bar */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-15 max-w-[1200px] items-center justify-between gap-8 px-5 sm:px-8">
          <a
            href="#top"
            className="shrink-0 whitespace-nowrap text-base font-bold tracking-tight text-slate-900"
          >
            {platform.botName}
          </a>

          <nav className="hidden items-center gap-7 text-sm font-semibold text-slate-600 md:flex">
            <a href="#features" className="whitespace-nowrap hover:text-slate-900">
              امکانات
            </a>
            <a href="#messengers" className="whitespace-nowrap hover:text-slate-900">
              پیام‌رسان‌ها
            </a>
            <a href="#plans" className="whitespace-nowrap hover:text-slate-900">
              تعرفه‌ها
            </a>
            <a href="#setup" className="whitespace-nowrap hover:text-slate-900">
              شروع کار
            </a>
          </nav>

          <button
            type="button"
            disabled={signingIn}
            onClick={() => onSignIn()}
            className="shrink-0 whitespace-nowrap rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-700 disabled:opacity-60"
          >
            {signingIn ? "در حال ورود..." : "ورود با گوگل"}
          </button>
        </div>
      </header>

      <main id="top" className="mx-auto max-w-[1200px] px-5 sm:px-8">
        {authError && (
          <div className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
            {authError}
          </div>
        )}

        {/* Hero Split */}
        <section className="grid grid-cols-1 items-stretch gap-10 py-14 lg:grid-cols-12 lg:py-20">
          <div className="flex flex-col justify-center lg:col-span-6">
            <h1 className="max-w-xl text-balance text-3xl font-bold leading-[1.3] tracking-tight text-slate-950 sm:text-4xl">
              {platform.panelSubtitle ||
                "مدیریت یکپارچهٔ کانال‌های تلگرام و پیام‌رسان‌های داخلی از یک پنل وب"}
            </h1>
            <p className="mt-5 max-w-lg text-[15.5px] leading-8 text-slate-600">
              فضای کاری اختصاصی بسازید، کانال‌های تلگرام خود را متصل و تأیید کنید، قواعد پاکسازی
              متن، امضای خودکار و واترمارک هر کانال را جداگانه تنظیم نمایید و محتوای خود را مستقیم
              از همین پنل یا از طریق خود ربات واقعی در تلگرام منتشر، ویرایش و مدیریت کنید.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                disabled={signingIn}
                onClick={() => onSignIn()}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-sky-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-sky-700 disabled:opacity-60"
              >
                <span>{signingIn ? "در حال اتصال به گوگل..." : "شروع رایگان با حساب گوگل"}</span>
                <ArrowLeft className="h-4 w-4" />
              </button>
              {botUrl && (
                <a
                  href={`${botUrl}?start=web`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50"
                >
                  <span>باز کردن ربات</span>
                  <span className="font-mono text-xs text-sky-700" dir="ltr">
                    @{botUsername}
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
                </a>
              )}
              <a
                href="#plans"
                className="whitespace-nowrap px-1 text-sm font-semibold text-slate-600 underline decoration-slate-300 underline-offset-4 hover:text-slate-950"
              >
                مشاهده تعرفه‌ها
              </a>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
              {botUrl && (
                <>
                  <a
                    href={botUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-mono font-semibold text-sky-700 hover:underline"
                    dir="ltr"
                  >
                    @{botUsername}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span>اشتراک آزمایشی ۳ روزه رایگان</span>
              <span aria-hidden="true">·</span>
              <span>تنظیمات مستقل برای هر کانال</span>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-full min-h-[300px] overflow-hidden rounded-xl border border-slate-200 bg-slate-900">
              {imgErr ? (
                <div className="flex h-full min-h-[320px] items-center justify-center bg-gradient-to-br from-slate-800 to-slate-950 text-sm text-slate-300">
                  {platform.botName}
                </div>
              ) : (
                <img
                  src={sampleNewsCover}
                  alt="نمای افق تهران — پیش‌نمایش تحریریه و انتشار کانال"
                  referrerPolicy="no-referrer"
                  onError={() => setImgErr(true)}
                  className="h-full w-full object-cover"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/25 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-6 text-white">
                <p className="text-xs text-white/75">
                  یک ربات واحد · بدون نیاز به ساخت ربات جداگانه برای هر کانال
                </p>
                <p className="mt-1 text-base font-bold leading-snug">
                  ارسال مستقیم به تلگرام، هم‌گام با قواعد پاکسازی، امضا و پیام‌رسان‌های داخلی
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Core Capabilities */}
        <section id="features" className="border-t border-slate-200 py-14">
          <div className="max-w-xl">
            <h2 className="text-2xl font-bold text-slate-950">امکانات اصلی پلتفرم</h2>
            <p className="mt-2 text-sm leading-7 text-slate-600">
              طراحی‌شده برای مدیران کانال‌های خبری، آموزشی و تجاری که روزانه محتوای پرتعداد مدیریت
              می‌کنند.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-8 md:grid-cols-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">۰۱. اتصال واقعی به تلگرام</h3>
              <p className="mt-2 text-sm leading-7 text-slate-600">
                وضعیت ربات و Webhook را زنده بررسی کنید، دسترسی ادمین ربات را در هر کانال بسنجید،
                پست جدید منتشر کنید و پیام‌های ارسال‌شده را مستقیم ویرایش یا حذف نمایید.
              </p>
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                ۰۲. پاکسازی و امضای اختصاصی هر کانال
              </h3>
              <p className="mt-2 text-sm leading-7 text-slate-600">
                حذف آیدی‌های تلگرام، هشتگ‌ها، لینک‌ها و هایپرلینک‌های داخلی/خارجی (در سطح کل خط یا
                فقط عبارت)، حذف خطوط «منبع:» و «ادامه مطلب» و افزودن امضای مجزا برای هر مقصد.
              </p>
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                ۰۳. پنل چندمستأجری و مدیریت منوها
              </h3>
              <p className="mt-2 text-sm leading-7 text-slate-600">
                هر کاربر فضای کاری کاملاً ایزوله دارد و مدیر پلتفرم می‌تواند منوهای زندهٔ ربات،
                دروازهٔ عضویت اجباری، کاربران، پلن‌ها و درخواست‌های اشتراک را یکجا کنترل کند.
              </p>
            </div>
          </div>
        </section>

        {/* Messengers Support Matrix */}
        <section id="messengers" className="border-t border-slate-200 py-14">
          <div className="max-w-xl">
            <h2 className="text-2xl font-bold text-slate-950">پشتیبانی از پیام‌رسان‌ها</h2>
            <p className="mt-2 text-sm leading-7 text-slate-600">
              شکست ارسال به یک پیام‌رسان داخلی هرگز مانع انتشار پیام روی کانال اصلی تلگرام نمی‌شود.
            </p>
          </div>

          <div className="mt-8 overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[640px] text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                  <th className="px-5 py-3">پیام‌رسان</th>
                  <th className="px-5 py-3">حفظ فرمت متن</th>
                  <th className="px-5 py-3">رسانه (عکس/ویدیو)</th>
                  <th className="px-5 py-3">وضعیت درگاه سرور</th>
                  <th className="px-5 py-3">توضیح</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {MESSENGER_MATRIX.map((row) => {
                  const ready =
                    row.key === "telegram"
                      ? botConfigured
                      : relaysConfigured[row.key];
                  return (
                    <tr key={row.key} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5 font-semibold text-slate-900">{row.name}</td>
                      <td className="px-5 py-3.5 text-slate-600">{row.formatting}</td>
                      <td className="px-5 py-3.5 text-slate-600">{row.media}</td>
                      <td className="px-5 py-3.5 text-xs font-semibold">
                        {ready ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <Check className="h-3.5 w-3.5" />
                            متصل روی سرور
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            <Minus className="h-3.5 w-3.5" />
                            نیازمند تنظیم توکن سرور
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-500">{row.note}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Pricing */}
        <section id="plans" className="border-t border-slate-200 py-14">
          <div className="max-w-xl">
            <h2 className="text-2xl font-bold text-slate-950">تعرفه‌ها و پلن‌های اشتراک</h2>
            <p className="mt-2 text-sm leading-7 text-slate-600">
              با حساب گوگل وارد شوید تا اشتراک آزمایشی ۳ روزه به‌صورت خودکار برای فضای کاری شما فعال
              شود.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
            {plans.map((plan) => (
              <div
                key={plan.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6"
              >
                <div>
                  <h3 className="text-base font-bold text-slate-950">{plan.name}</h3>
                  <p className="mt-1 text-xs text-slate-500">{plan.subtitle}</p>
                  <div className="mt-5 flex items-baseline gap-1.5 tabular-nums">
                    <span className="text-2xl font-bold text-slate-950">
                      {formatToman(plan.priceToman)}
                    </span>
                    <span className="text-xs text-slate-500">/ {plan.durationDays} روز</span>
                  </div>
                  <p className="mt-1 text-xs tabular-nums text-slate-500">
                    سقف {plan.maxChannels} کانال تلگرام
                  </p>
                  <ul className="mt-5 space-y-2.5 border-t border-slate-100 pt-5 text-sm text-slate-700">
                    {plan.features.map((feat, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <Check className="mt-1 h-4 w-4 shrink-0 text-sky-600" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => onSignIn(plan.id)}
                  className={`mt-6 w-full rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors ${
                    plan.id === "pro"
                      ? "bg-sky-600 text-white hover:bg-sky-700"
                      : "border border-slate-300 bg-white text-slate-900 hover:bg-slate-50"
                  }`}
                >
                  {plan.priceToman === 0 ? "شروع رایگان" : "انتخاب این پلن"}
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* 3-Step Setup */}
        <section id="setup" className="border-t border-slate-200 py-14">
          <h2 className="text-2xl font-bold text-slate-950">مراحل شروع کار</h2>
          <div className="mt-8 grid grid-cols-1 gap-8 md:grid-cols-3">
            <div>
              <div className="font-mono text-xs font-medium text-sky-700">۰۱</div>
              <h3 className="mt-1 text-sm font-bold text-slate-900">ورود و ساخت فضای کاری</h3>
              <p className="mt-1.5 text-sm leading-7 text-slate-600">
                با حساب گوگل وارد شوید؛ فضای کاری شخصی شما و اشتراک آزمایشی بلافاصله ساخته می‌شود.
              </p>
            </div>
            <div>
              <div className="font-mono text-xs font-medium text-sky-700">۰۲</div>
              <h3 className="mt-1 text-sm font-bold text-slate-900">ادمین‌کردن ربات و تأیید کانال</h3>
              <p className="mt-1.5 text-sm leading-7 text-slate-600">
                ربات{" "}
                <span className="font-mono font-semibold text-slate-900" dir="ltr">
                  @{botUsername}
                </span>{" "}
                را در کانال تلگرام خود ادمین کنید و در تب «کانال‌ها» با یک کلیک دسترسی آن را زنده
                تأیید نمایید.
              </p>
            </div>
            <div>
              <div className="font-mono text-xs font-medium text-sky-700">۰۳</div>
              <h3 className="mt-1 text-sm font-bold text-slate-900">انتشار و مدیریت زنده</h3>
              <p className="mt-1.5 text-sm leading-7 text-slate-600">
                پیام‌های خود را از داخل پنل وب یا مستقیم از داخل چت تلگرام با ربات ارسال کنید تا
                با فرمت و امضای دلخواه منتشر شوند.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-6">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-5 text-xs text-slate-500 sm:px-8">
          <span>{platform.botName}</span>
          <div className="flex items-center gap-5">
            {botUrl && (
              <a
                href={botUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-mono hover:text-slate-900"
                dir="ltr"
              >
                <span>@{botUsername}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
            {supportUrl && (
              <a
                href={supportUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:text-slate-900"
              >
                <span>پشتیبانی تلگرام</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
            {announcementUrl && (
              <a
                href={announcementUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:text-slate-900"
              >
                <span>کانال اطلاع‌رسانی</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
};
