import { BellOff, Check, ExternalLink, Image as ImageIcon, Send } from "lucide-react";
import React, { useMemo, useState } from "react";
import sampleNewsCover from "../../assets/images/sample_news_cover_1796996450177.jpg";
import {
  DEFAULT_BOT_USERNAME,
  formatCaption,
  groupButtonsByRow,
  MESSENGER_META,
  safeTelegramUrl,
  type BotButtonItem,
  type ChannelConfig,
  type MenuScreenId,
  type MessengerKey,
  type StudioConfig,
  type WatermarkPosition,
} from "../../shared/studio";
import { SafeTelegramText } from "./SafeTelegramText";

interface TelegramPhoneProps {
  mode: "menu" | "post";
  botName: string;
  botUsername: string;
  // Menu mode props
  config?: StudioConfig;
  activeScreen?: MenuScreenId;
  onChangeScreen?: (next: MenuScreenId) => void;
  // Post mode props
  channel?: ChannelConfig | null;
  defaultSignature?: string;
  rawText?: string;
  messenger?: MessengerKey;
  onChangeMessenger?: (next: MessengerKey) => void;
  showPhotoToggle?: boolean;
  defaultShowPhoto?: boolean;
}

const WM_POSITION_CLASSES: Record<WatermarkPosition, string> = {
  "top-right": "top-3 right-3",
  "top-left": "top-3 left-3",
  center: "top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2",
  "bottom-right": "bottom-3 right-3",
  "bottom-left": "bottom-3 left-3",
};

const FONT_PRESET_CLASSES: Record<NonNullable<ChannelConfig["fontPreset"]>, string> = {
  default: "",
  vazirmatn_bold: "font-bold",
  vazirmatn_medium: "font-medium",
  mono: "font-mono text-[12px]",
};

const MESSENGERS: MessengerKey[] = ["telegram", "bale", "soroush", "rubika", "eitaa", "igap"];

export const TelegramPhone: React.FC<TelegramPhoneProps> = ({
  mode,
  botName,
  botUsername,
  config,
  activeScreen = "main_panel",
  onChangeScreen,
  channel,
  defaultSignature = "",
  rawText = "",
  messenger = "telegram",
  onChangeMessenger,
  showPhotoToggle = true,
  defaultShowPhoto = false,
}) => {
  const [toast, setToast] = useState<string | null>(null);
  const [workspaceInput, setWorkspaceInput] = useState("");
  const [includePhoto, setIncludePhoto] = useState(defaultShowPhoto);

  const cleanUsername = (botUsername || DEFAULT_BOT_USERNAME).replace(/^@/, "");
  const screen = config?.screens[activeScreen];

  const groupedButtons = useMemo(() => {
    if (!config || !screen) return [];
    const visible = screen.buttons.filter(
      (b) => b.enabled && (!b.moduleGate || config.modules[b.moduleGate])
    );
    return groupButtonsByRow(visible);
  }, [config, screen]);

  const formattedPost = useMemo(() => {
    if (mode !== "post" || !channel) return null;
    return formatCaption({
      rawText,
      channel,
      defaultChannelSignature: defaultSignature,
      messenger,
      hasMedia: includePhoto,
    });
  }, [mode, channel, rawText, defaultSignature, messenger, includePhoto]);

  const handleButtonClick = (btn: BotButtonItem) => {
    setToast(null);
    if (!config) return;

    if (btn.callback === "fsub:check") {
      const enabled = config.forceSubChannels.filter((c) => c.enabled);
      const missing = enabled.filter((c) => !c.simulatedJoined);
      if (config.forceSubscriptionEnabled && missing.length > 0) {
        setToast(`هنوز در همه کانال‌ها عضو نشده‌اید: ${missing.map((m) => m.title).join("، ")}`);
        return;
      }
      setToast("عضویت تأیید شد — انتقال به مرحله نام‌گذاری فضای کاری");
      onChangeScreen?.("workspace_naming");
      return;
    }

    if (btn.urlKind === "support") {
      const url = safeTelegramUrl(config.supportUsername);
      setToast(url ? `باز کردن لینک پشتیبانی: ${url}` : "آی‌دی پشتیبانی تنظیم نشده است.");
      return;
    }

    if (btn.urlKind === "announcement") {
      const url = safeTelegramUrl(config.announcementChannelUsername);
      setToast(url ? `باز کردن کانال اطلاع‌رسانی: ${url}` : "کانال اطلاع‌رسانی تنظیم نشده است.");
      return;
    }

    if (btn.targetScreen && onChangeScreen) {
      onChangeScreen(btn.targetScreen);
      setToast(`انتقال به «${config.screens[btn.targetScreen].title}»`);
      return;
    }

    setToast(`Callback: ${btn.callback}`);
  };

  const handleWorkspaceSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const val = workspaceInput.trim();
    if (!val) return;
    setToast(`فضای کاری «${val}» ثبت شد — انتقال به منوی پیش از اشتراک`);
    setWorkspaceInput("");
    onChangeScreen?.("pre_sub");
  };

  const watermarkOpacity = Math.max(20, Math.min(100, channel?.watermark.opacity ?? 75)) / 100;
  const fontClass = FONT_PRESET_CLASSES[channel?.fontPreset || "default"];

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-300 bg-[#DCE8F2]">
      {/* Authentic Telegram header */}
      <div className="flex items-center justify-between gap-2 bg-[#517DA2] px-4 py-3 text-white">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20 text-sm font-bold">
            {(mode === "post" && channel ? channel.name : botName).slice(0, 1)}
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-bold leading-tight">
              {mode === "post" && channel ? channel.name : botName}
            </div>
            <div className="truncate font-mono text-[11px] text-white/80" dir="ltr">
              {mode === "post" && channel ? channel.chatId : `@${cleanUsername} · bot`}
            </div>
          </div>
        </div>
        {mode === "post" && showPhotoToggle && (
          <button
            type="button"
            onClick={() => setIncludePhoto((p) => !p)}
            className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
              includePhoto ? "bg-white text-[#3A6488]" : "bg-white/15 text-white hover:bg-white/25"
            }`}
          >
            <ImageIcon className="h-3.5 w-3.5" />
            <span>{includePhoto ? "با عکس" : "فقط متن"}</span>
          </button>
        )}
      </div>

      {/* Messenger switcher strip for post preview */}
      {mode === "post" && onChangeMessenger && (
        <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-300/80 bg-white/90 px-3 py-1.5">
          {MESSENGERS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onChangeMessenger(m)}
              className={`shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-semibold ${
                messenger === m
                  ? "bg-sky-600 text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {MESSENGER_META[m].nameFa}
            </button>
          ))}
        </div>
      )}

      {/* Chat canvas */}
      <div className="min-h-[340px] space-y-2.5 p-3.5">
        {mode === "menu" && config && screen && (
          <>
            <div className="flex justify-start">
              <div className="rounded-xl rounded-tr-sm bg-[#EFFDDE] px-3 py-1.5 font-mono text-xs text-slate-800 shadow-xs" dir="ltr">
                {activeScreen === "platform_admin" ? "/admin" : "/start"}
              </div>
            </div>

            <div className="max-w-[95%] space-y-1.5">
              <div className="rounded-xl rounded-tl-sm bg-white p-3.5 text-slate-900 shadow-xs">
                <SafeTelegramText text={screen.message} parseMode="HTML" />
                <div className="mt-1.5 text-left font-mono text-[10px] text-slate-400" dir="ltr">
                  12:00
                </div>
              </div>

              {/* Force-sub join rows */}
              {activeScreen === "force_sub" && config.forceSubscriptionEnabled && (
                <div className="space-y-1">
                  {config.forceSubChannels
                    .filter((c) => c.enabled)
                    .map((fsub) => (
                      <div
                        key={fsub.id}
                        className="flex items-center justify-center gap-1.5 rounded-lg bg-[#4A6B82]/85 px-3 py-2 text-center text-xs font-semibold text-white"
                      >
                        <span>
                          {fsub.title} — {fsub.simulatedJoined ? "عضو شده" : "عضویت"}
                        </span>
                        {fsub.simulatedJoined ? (
                          <Check className="h-3.5 w-3.5 text-emerald-300" />
                        ) : (
                          <ExternalLink className="h-3 w-3 opacity-80" />
                        )}
                      </div>
                    ))}
                </div>
              )}

              {/* Inline glass keyboard */}
              {groupedButtons.length > 0 && (
                <div className="space-y-1">
                  {groupedButtons.map((row, rowIdx) => (
                    <div
                      key={rowIdx}
                      className="grid gap-1"
                      style={{ gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))` }}
                    >
                      {row.map((btn) => (
                        <button
                          key={btn.id}
                          type="button"
                          onClick={() => handleButtonClick(btn)}
                          className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#4A6B82]/85 px-2.5 py-2 text-center text-[11.5px] font-semibold text-white transition-colors hover:bg-[#3A5A70]"
                        >
                          <span className="truncate">{btn.label}</span>
                          {btn.urlKind && <ExternalLink className="h-3 w-3 shrink-0 opacity-75" />}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {toast && (
              <div className="rounded-lg bg-slate-900/80 px-3 py-2 text-[11px] leading-5 text-white">
                {toast}
              </div>
            )}
          </>
        )}

        {mode === "post" && channel && formattedPost && (
          <div className="max-w-[96%] overflow-hidden rounded-xl bg-white shadow-xs">
            {includePhoto && (
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-900">
                <img
                  src={sampleNewsCover}
                  alt="پیش‌نمایش تصویر با واترمارک کانال"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
                {channel.watermark.enabled && channel.watermark.text.trim() && (
                  <span
                    className={`pointer-events-none absolute rounded bg-slate-950/60 px-2.5 py-1 text-xs font-bold text-white ${WM_POSITION_CLASSES[channel.watermark.position]}`}
                    style={{ opacity: watermarkOpacity }}
                  >
                    {channel.watermark.text}
                  </span>
                )}
              </div>
            )}
            <div className={`p-3.5 text-slate-900 ${fontClass}`}>
              {formattedPost.output.trim() ? (
                <SafeTelegramText text={formattedPost.output} parseMode={formattedPost.parseMode} />
              ) : (
                <p className="text-xs text-slate-400">
                  متن پیام را بنویسید تا خروجی پاکسازی‌شده و امضای کانال اینجا زنده نمایش داده شود.
                </p>
              )}
              <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
                <span className="inline-flex items-center gap-1">
                  {channel.silentMode && <BellOff className="h-3 w-3" />}
                  {MESSENGER_META[messenger].nameFa}
                </span>
                <span className="font-mono tabular-nums" dir="ltr">
                  {formattedPost.output.length} ch
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom bar */}
      {mode === "menu" && activeScreen === "workspace_naming" ? (
        <form
          onSubmit={handleWorkspaceSubmit}
          className="flex items-center gap-2 border-t border-slate-300/80 bg-white px-3 py-2"
        >
          <input
            type="text"
            value={workspaceInput}
            onChange={(e) => setWorkspaceInput(e.target.value)}
            placeholder="نام فضای کاری را برای تست بنویسید..."
            className="flex-1 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-md bg-sky-600 p-1.5 text-white hover:bg-sky-700"
            aria-label="ارسال تست"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </form>
      ) : (
        <div className="flex items-center justify-between border-t border-slate-300/80 bg-white/95 px-3.5 py-2 text-[11px] text-slate-500">
          <span>
            {mode === "menu"
              ? "پیش‌نمایش زنده · روی دکمه‌ها کلیک کنید"
              : formattedPost?.appliedRules.length
                ? `قواعد اعمال‌شده: ${formattedPost.appliedRules.join("، ")}`
                : "پیش‌نمایش زنده خروجی پیام"}
          </span>
          {mode === "menu" && (
            <button
              type="button"
              onClick={() => {
                setToast(null);
                onChangeScreen?.("force_sub");
              }}
              className="font-mono text-[11px] font-semibold text-sky-700 hover:underline"
              dir="ltr"
            >
              /start
            </button>
          )}
        </div>
      )}
    </div>
  );
};
