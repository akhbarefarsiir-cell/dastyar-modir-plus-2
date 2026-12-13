import { ExternalLink, FileText, ImagePlus, Pencil, Send, Trash2, Video, X } from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  formatCaption,
  MESSENGER_META,
  QUEUE_MODE_LABELS,
  resolveWatermarkPosition,
  safeExternalUrl,
  SIGNATURE_POSITION_LABELS,
  type ChannelConfig,
  type FixedWatermarkPosition,
  type MediaPosition,
  type MenuScreenId,
  type MessengerKey,
  type SignaturePosition,
  type StudioConfig,
} from "../../shared/studio";
import { authedFetch } from "../firebase";
import {
  createWorkspacePost,
  updateWorkspacePost,
  type PublishedPostDoc,
} from "../firestoreService";
import { TelegramPhone } from "./TelegramPhone";

const MAX_UPLOAD_BYTES = 14 * 1024 * 1024;

function loadImageElement(src: string, crossOrigin?: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image load failed"));
    img.src = src;
  });
}

function getCanvasCoords(
  pos: FixedWatermarkPosition,
  canvasW: number,
  canvasH: number,
  boxW: number,
  boxH: number,
  pad: number
): { x: number; y: number } {
  switch (pos) {
    case "top-left":
      return { x: pad, y: pad };
    case "top-right":
      return { x: canvasW - boxW - pad, y: pad };
    case "center":
      return { x: (canvasW - boxW) / 2, y: (canvasH - boxH) / 2 };
    case "bottom-left":
      return { x: pad, y: canvasH - boxH - pad };
    case "bottom-right":
    default:
      return { x: canvasW - boxW - pad, y: canvasH - boxH - pad };
  }
}

async function applyWatermarkToImageDataUrl(
  baseDataUrl: string,
  channel: ChannelConfig,
  seed: number
): Promise<{ dataUrl: string; applied: boolean }> {
  const wm = channel.watermark;
  if (!wm.enabled) return { dataUrl: baseDataUrl, applied: false };
  const hasImageWm = wm.mode === "image" && Boolean(wm.imageDataUrl?.trim());
  const hasTextWm = wm.mode !== "image" && Boolean(wm.text.trim());
  if (!hasImageWm && !hasTextWm) return { dataUrl: baseDataUrl, applied: false };

  try {
    const baseImg = await loadImageElement(baseDataUrl);
    const width = baseImg.naturalWidth || baseImg.width;
    const height = baseImg.naturalHeight || baseImg.height;
    if (!width || !height) return { dataUrl: baseDataUrl, applied: false };

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { dataUrl: baseDataUrl, applied: false };

    ctx.drawImage(baseImg, 0, 0, width, height);

    const pos = resolveWatermarkPosition(wm.position, seed);
    const opacity = Math.max(0.2, Math.min(1, (wm.opacity ?? 75) / 100));
    const scale = Math.max(0.5, Math.min(2, (wm.size ?? 100) / 100));
    const pad = Math.max(14, Math.round(Math.min(width, height) * 0.032));

    ctx.save();
    ctx.globalAlpha = opacity;

    if (hasImageWm && wm.imageDataUrl) {
      const logo = await loadImageElement(
        wm.imageDataUrl,
        wm.imageDataUrl.startsWith("http")
      );
      const targetHeight = Math.max(24, Math.round(height * 0.14 * scale));
      const ratio = logo.naturalWidth && logo.naturalHeight ? logo.naturalWidth / logo.naturalHeight : 1;
      const drawH = Math.min(targetHeight, height - pad * 2);
      const drawW = Math.min(Math.round(drawH * ratio), width * 0.72);
      const finalH = ratio > 0 ? Math.round(drawW / ratio) : drawH;
      const { x, y } = getCanvasCoords(pos, width, height, drawW, finalH, pad);
      ctx.drawImage(logo, x, y, drawW, finalH);
    } else if (hasTextWm) {
      const fontSize = Math.max(14, Math.round(Math.min(width, height) * 0.042 * scale));
      const text = wm.text.trim();
      const hasRtl = /[\u0600-\u06FF\u0750-\u077F]/.test(text);
      ctx.font = `700 ${fontSize}px sans-serif`;
      ctx.textBaseline = "top";
      ctx.direction = hasRtl ? "rtl" : "ltr";
      ctx.textAlign = "left";
      const metrics = ctx.measureText(text);
      const padX = Math.max(10, Math.round(fontSize * 0.65));
      const padY = Math.max(6, Math.round(fontSize * 0.35));
      const boxW = Math.ceil(metrics.width + padX * 2);
      const boxH = Math.ceil(fontSize * 1.25 + padY * 2);
      const { x, y } = getCanvasCoords(pos, width, height, boxW, boxH, pad);

      ctx.fillStyle = "rgba(15, 23, 42, 0.68)";
      const radius = Math.min(10, Math.round(boxH * 0.24));
      ctx.beginPath();
      ctx.roundRect(x, y, boxW, boxH, radius);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.fillText(text, x + padX, y + padY);
    }

    ctx.restore();
    return { dataUrl: canvas.toDataURL("image/jpeg", 0.92), applied: true };
  } catch {
    return { dataUrl: baseDataUrl, applied: false };
  }
}

interface PublishCenterProps {
  botName: string;
  botUsername: string;
  workspaceId: string;
  ownerId: string;
  channels: Array<ChannelConfig & { verifiedTitle: string }>;
  activeChannel: (ChannelConfig & { verifiedTitle: string }) | null;
  onSelectChannel: (id: string) => void;
  defaultSignature: string;
  modules: StudioConfig["modules"];
  menuPreviewConfig: StudioConfig;
  botConfigured: boolean;
  posts: PublishedPostDoc[];
  onPostsChange: (next: PublishedPostDoc[]) => void;
  onGoToChannels: () => void;
  onGoToBotSetup: () => void;
}

const STATUS_LABELS: Record<PublishedPostDoc["status"], { text: string; cls: string }> = {
  PUBLISHED: { text: "منتشرشده", cls: "text-emerald-700" },
  EDITED: { text: "ویرایش‌شده", cls: "text-sky-700" },
  DRAFT: { text: "پیش‌نویس", cls: "text-slate-600" },
  DELETED: { text: "حذف‌شده", cls: "text-slate-400" },
  FAILED: { text: "ناموفق", cls: "text-red-600" },
};

export const PublishCenter: React.FC<PublishCenterProps> = ({
  botName,
  botUsername,
  workspaceId,
  ownerId,
  channels,
  activeChannel,
  onSelectChannel,
  defaultSignature,
  menuPreviewConfig,
  botConfigured,
  posts,
  onPostsChange,
  onGoToChannels,
  onGoToBotSetup,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rawText, setRawText] = useState("");
  const [previewScreen, setPreviewScreen] = useState<MenuScreenId>("main_panel");
  const [previewMessenger, setPreviewMessenger] = useState<MessengerKey>("telegram");
  const [disablePreview, setDisablePreview] = useState(Boolean(activeChannel?.disableWebPagePreview));
  const [silentMode, setSilentMode] = useState(Boolean(activeChannel?.silentMode));
  const [mediaPosition, setMediaPosition] = useState<MediaPosition>(
    activeChannel?.mediaPosition || "top"
  );
  const [signaturePosition, setSignaturePosition] = useState<SignaturePosition>(
    activeChannel?.signaturePosition || "end"
  );
  const [mediaType, setMediaType] = useState<"photo" | "video" | null>(null);
  const [mediaData, setMediaData] = useState<string>("");
  const [mediaName, setMediaName] = useState<string>("");
  const [mediaUrlInput, setMediaUrlInput] = useState<string>("");
  const [burnWatermarkOnUpload, setBurnWatermarkOnUpload] = useState(true);
  const [randomWatermarkSeed, setRandomWatermarkSeed] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDisablePreview(Boolean(activeChannel?.disableWebPagePreview));
    setSilentMode(Boolean(activeChannel?.silentMode));
    setMediaPosition(activeChannel?.mediaPosition || "top");
    setSignaturePosition(activeChannel?.signaturePosition || "end");
  }, [
    activeChannel?.id,
    activeChannel?.disableWebPagePreview,
    activeChannel?.silentMode,
    activeChannel?.mediaPosition,
    activeChannel?.signaturePosition,
  ]);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [filterStatus, setFilterStatus] = useState<"ALL" | PublishedPostDoc["status"]>("ALL");
  const [editingPost, setEditingPost] = useState<PublishedPostDoc | null>(null);
  const [editText, setEditText] = useState("");

  const effectiveChannel = useMemo(() => {
    if (!activeChannel) return null;
    return {
      ...activeChannel,
      silentMode,
      disableWebPagePreview: disablePreview,
      mediaPosition,
      signaturePosition,
    };
  }, [activeChannel, silentMode, disablePreview, mediaPosition, signaturePosition]);

  const effectiveMediaUrl = useMemo(() => {
    if (mediaData) return mediaData;
    const cleanUrl = safeExternalUrl(mediaUrlInput);
    return cleanUrl || "";
  }, [mediaData, mediaUrlInput]);

  const effectiveMediaType: "photo" | "video" | null = useMemo(() => {
    if (mediaType && mediaData) return mediaType;
    if (effectiveMediaUrl) {
      return /\.(mp4|mov|webm)(\?|$)/i.test(effectiveMediaUrl) ? "video" : "photo";
    }
    return null;
  }, [mediaType, mediaData, effectiveMediaUrl]);

  const hasAttachedMedia = Boolean(effectiveMediaUrl && effectiveMediaType);

  const formatted = useMemo(() => {
    if (!effectiveChannel) return null;
    return formatCaption({
      rawText,
      channel: effectiveChannel,
      defaultChannelSignature: defaultSignature,
      messenger: previewMessenger,
      hasMedia: hasAttachedMedia,
    });
  }, [rawText, effectiveChannel, defaultSignature, previewMessenger, hasAttachedMedia]);

  const telegramFormatted = useMemo(() => {
    if (!effectiveChannel) return null;
    return formatCaption({
      rawText,
      channel: effectiveChannel,
      defaultChannelSignature: defaultSignature,
      messenger: "telegram",
      hasMedia: hasAttachedMedia,
    });
  }, [rawText, effectiveChannel, defaultSignature, hasAttachedMedia]);

  const filteredPosts = useMemo(
    () => (filterStatus === "ALL" ? posts : posts.filter((p) => p.status === filterStatus)),
    [posts, filterStatus]
  );

  const handleSelectMediaFile = (file: File) => {
    setFeedback(null);
    if (file.size > MAX_UPLOAD_BYTES) {
      setFeedback({ ok: false, text: "حجم فایل رسانه نباید بیش از ۱۴ مگابایت باشد." });
      return;
    }
    const mime = file.type.toLowerCase();
    const isVideo = mime.startsWith("video/") || /\.(mp4|mov)$/i.test(file.name);
    const isImage = mime.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(file.name);
    if (!isVideo && !isImage) {
      setFeedback({ ok: false, text: "فقط فایل‌های عکس (PNG, JPG, WebP, GIF) یا ویدیو (MP4) مجاز هستند." });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      if (!result) {
        setFeedback({ ok: false, text: "خواندن فایل انتخاب‌شده ناموفق بود." });
        return;
      }
      setMediaData(result);
      setMediaType(isVideo ? "video" : "photo");
      setMediaName(file.name);
      setMediaUrlInput("");
    };
    reader.readAsDataURL(file);
  };

  const clearAttachedMedia = () => {
    setMediaData("");
    setMediaType(null);
    setMediaName("");
    setMediaUrlInput("");
  };

  const handlePublish = async (asDraft: boolean) => {
    if (!effectiveChannel || !telegramFormatted) return;
    const cleanRaw = rawText.trim();
    const cleanOut = telegramFormatted.output.trim();
    if (!cleanRaw && !hasAttachedMedia) {
      setFeedback({ ok: false, text: "متن پیام نمی‌تواند خالی باشد یا باید یک عکس/ویدیو ضمیمه کنید." });
      return;
    }
    if (!cleanOut && !hasAttachedMedia) {
      setFeedback({ ok: false, text: "پس از پاکسازی متنی باقی نماند." });
      return;
    }

    const storeRawText = cleanRaw || (effectiveMediaType === "video" ? "[ویدیوی بدون کپشن]" : "[تصویر بدون کپشن]");
    const storeFormattedText =
      cleanOut || (effectiveMediaType === "video" ? "[ویدیوی ارسالی]" : "[تصویر ارسالی]");

    setBusy(true);
    setFeedback(null);
    try {
      if (asDraft) {
        const created = await createWorkspacePost({
          workspaceId,
          ownerId,
          channelId: effectiveChannel.id,
          channelName: effectiveChannel.name,
          chatId: effectiveChannel.chatId,
          rawText: storeRawText,
          formattedText: storeFormattedText,
          status: "DRAFT",
          telegramMessageId: 0,
          errorMessage: "",
        });
        onPostsChange([created, ...posts]);
        setRawText("");
        clearAttachedMedia();
        setFeedback({ ok: true, text: "پیش‌نویس در فضای کاری شما ذخیره شد." });
        return;
      }

      let outboundMediaData = effectiveMediaUrl;
      let watermarkAppliedOnClient = false;
      if (
        hasAttachedMedia &&
        effectiveMediaType === "photo" &&
        burnWatermarkOnUpload &&
        effectiveChannel.watermark.enabled &&
        mediaData.startsWith("data:")
      ) {
        const wmRes = await applyWatermarkToImageDataUrl(
          mediaData,
          effectiveChannel,
          randomWatermarkSeed
        );
        outboundMediaData = wmRes.dataUrl;
        watermarkAppliedOnClient = wmRes.applied;
      }

      const res = await authedFetch("/api/telegram/publish", {
        method: "POST",
        body: JSON.stringify({
          chatId: effectiveChannel.chatId,
          text: cleanOut,
          parseMode: telegramFormatted.parseMode,
          disableNotification: silentMode,
          disableWebPagePreview: disablePreview,
          channelId: effectiveChannel.id,
          rawText: cleanRaw,
          mediaType: hasAttachedMedia ? effectiveMediaType : undefined,
          mediaData: hasAttachedMedia ? outboundMediaData : undefined,
          mediaPosition,
          applyWatermark:
            hasAttachedMedia && burnWatermarkOnUpload && effectiveChannel.watermark.enabled,
          watermarkApplied: watermarkAppliedOnClient,
          watermarkSeed: randomWatermarkSeed,
          watermark: effectiveChannel.watermark,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        messageId?: number;
        error?: string;
        relays?: Array<{ messenger: string; ok: boolean; detail: string }>;
      };

      const created = await createWorkspacePost({
        workspaceId,
        ownerId,
        channelId: effectiveChannel.id,
        channelName: effectiveChannel.name,
        chatId: effectiveChannel.chatId,
        rawText: storeRawText,
        formattedText: storeFormattedText,
        status: res.ok && data.ok ? "PUBLISHED" : "FAILED",
        telegramMessageId: res.ok && data.ok ? data.messageId || 0 : 0,
        errorMessage: res.ok && data.ok ? "" : (data.error || "خطا در ارسال به تلگرام").slice(0, 300),
      });
      onPostsChange([created, ...posts]);

      if (res.ok && data.ok) {
        const relaySummary =
          data.relays && data.relays.length > 0
            ? ` · پیام‌رسان‌های داخلی: ${data.relays.map((r) => `${r.messenger} (${r.detail})`).join("، ")}`
            : "";
        setRawText("");
        clearAttachedMedia();
        setFeedback({
          ok: true,
          text: `پیام با موفقیت در ${effectiveChannel.name} منتشر شد (شماره پیام ${data.messageId}).${relaySummary}`,
        });
      } else {
        setFeedback({ ok: false, text: data.error || "انتشار پیام در تلگرام ناموفق بود." });
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePublishDraft = async (post: PublishedPostDoc) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authedFetch("/api/telegram/publish", {
        method: "POST",
        body: JSON.stringify({
          chatId: post.chatId,
          text: post.formattedText,
          parseMode: "HTML",
        }),
      });
      const data = (await res.json()) as { ok?: boolean; messageId?: number; error?: string };
      if (res.ok && data.ok) {
        await updateWorkspacePost(workspaceId, post.id, {
          status: "PUBLISHED",
          telegramMessageId: data.messageId || 0,
          errorMessage: "",
        });
        onPostsChange(
          posts.map((p) =>
            p.id === post.id
              ? { ...p, status: "PUBLISHED", telegramMessageId: data.messageId || 0, errorMessage: "" }
              : p
          )
        );
        setFeedback({ ok: true, text: `پیش‌نویس در ${post.channelName} منتشر شد.` });
      } else {
        setFeedback({ ok: false, text: data.error || "انتشار پیش‌نویس ناموفق بود." });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingPost) return;
    const nextText = editText.trim();
    if (!nextText) return;
    setBusy(true);
    setFeedback(null);
    try {
      if (editingPost.telegramMessageId > 0) {
        const res = await authedFetch("/api/telegram/edit-message", {
          method: "POST",
          body: JSON.stringify({
            chatId: editingPost.chatId,
            messageId: editingPost.telegramMessageId,
            text: nextText,
          }),
        });
        const data = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok || !data.ok) {
          setFeedback({ ok: false, text: data.error || "ویرایش پیام در تلگرام ناموفق بود." });
          return;
        }
      }

      const nextStatus = editingPost.status === "DRAFT" ? "DRAFT" : "EDITED";
      await updateWorkspacePost(workspaceId, editingPost.id, {
        formattedText: nextText,
        status: nextStatus,
      });
      onPostsChange(
        posts.map((p) =>
          p.id === editingPost.id ? { ...p, formattedText: nextText, status: nextStatus } : p
        )
      );
      setEditingPost(null);
      setFeedback({ ok: true, text: "پیام با موفقیت ویرایش شد." });
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePost = async (post: PublishedPostDoc) => {
    setBusy(true);
    setFeedback(null);
    try {
      if (post.telegramMessageId > 0) {
        const res = await authedFetch("/api/telegram/delete-message", {
          method: "POST",
          body: JSON.stringify({
            chatId: post.chatId,
            messageId: post.telegramMessageId,
          }),
        });
        const data = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok || !data.ok) {
          setFeedback({ ok: false, text: data.error || "حذف پیام در تلگرام ناموفق بود." });
          return;
        }
      }
      await updateWorkspacePost(workspaceId, post.id, { status: "DELETED" });
      onPostsChange(posts.map((p) => (p.id === post.id ? { ...p, status: "DELETED" } : p)));
      setFeedback({ ok: true, text: "پیام از تلگرام حذف و در تاریخچه به‌روزرسانی شد." });
    } finally {
      setBusy(false);
    }
  };

  if (channels.length === 0 || !activeChannel) {
    const cleanBot = (botUsername || "ai_modir_bot").replace(/^@/, "");
    return (
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-7 lg:col-span-7">
          <h1 className="text-lg font-bold text-slate-900">
            برای شروع انتشار، اولین کانال خود را متصل کنید
          </h1>
          <p className="mt-2 text-sm leading-7 text-slate-600">
            می‌توانید کانال‌های تلگرام خود را هم از داخل همین وب‌اپلیکیشن و هم مستقیم در چت با ربات{" "}
            <span className="font-mono font-semibold text-slate-900" dir="ltr">
              @{cleanBot}
            </span>{" "}
            مدیریت کنید. در سمت مقابل، منوی واقعی ربات قابل کلیک و تست است.
          </p>

          <dl className="mt-6 space-y-3 border-t border-slate-100 pt-5 text-sm">
            <div>
              <dt className="font-bold text-slate-900">انتشار از وب‌اپلیکیشن</dt>
              <dd className="mt-0.5 text-xs leading-6 text-slate-600">
                متن را بنویسید، پیش‌نمایش پاکسازی و امضا را در ۶ پیام‌رسان ببینید، منتشر کنید و بعداً
                درجا ویرایش یا حذف نمایید.
              </dd>
            </div>
            <div>
              <dt className="font-bold text-slate-900">انتشار سریع از داخل تلگرام</dt>
              <dd className="mt-0.5 text-xs leading-6 text-slate-600">
                پس از اجرای <span className="font-mono font-semibold">/start</span> در{" "}
                <span className="font-mono font-semibold" dir="ltr">
                  @{cleanBot}
                </span>
                ، هر متنی که برای ربات بفرستید با قواعد و امضای کانال پیش‌فرض ارسال می‌شود.
              </dd>
            </div>
          </dl>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onGoToChannels}
              className="rounded-lg bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-sky-700"
            >
              افزودن اولین کانال
            </button>
            <a
              href={`https://t.me/${encodeURIComponent(cleanBot)}?start=web`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
            >
              <span>باز کردن @{cleanBot} در تلگرام</span>
              <ExternalLink className="h-4 w-4" />
            </a>
          </div>
        </section>

        <aside className="lg:col-span-5">
          <TelegramPhone
            mode="menu"
            botName={botName}
            botUsername={cleanBot}
            config={menuPreviewConfig}
            activeScreen={previewScreen}
            onChangeScreen={setPreviewScreen}
          />
        </aside>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {!botConfigured && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-5 py-3.5 text-sm text-amber-950">
          <span>
            ربات تلگرام هنوز روی سرور پیکربندی نشده است؛ می‌توانید پیش‌نویس ذخیره کنید یا راهنمای
            اتصال را ببینید.
          </span>
          <button
            type="button"
            onClick={onGoToBotSetup}
            className="whitespace-nowrap text-xs font-bold text-amber-900 underline underline-offset-4"
          >
            مشاهده وضعیت اتصال
          </button>
        </div>
      )}

      {/* Composer + Live Formatted Output */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-bold text-slate-900">انتشار مستقیم پیام</h1>
              <p className="mt-0.5 text-xs text-slate-500">
                قواعد پاکسازی و امضای اختصاصی کانال انتخاب‌شده به‌طور خودکار اعمال می‌شوند.
              </p>
            </div>
            <select
              value={activeChannel.id}
              onChange={(e) => onSelectChannel(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
            >
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.name} ({ch.chatId})
                </option>
              ))}
            </select>
          </div>

          <textarea
            rows={7}
            maxLength={4096}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="متن پیام یا کپشن را بنویسید (تگ‌های HTML تلگرام مانند <b>بولد</b>، <i>ایتالیک</i>، <u>زیرخط</u>، <code>کد</code> و <a href='...'>لینک</a> پشتیبانی می‌شوند)..."
            className="w-full rounded-lg border border-slate-300 bg-slate-50/50 p-3.5 text-sm leading-7 text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:bg-white focus:outline-none"
          />

          {/* Multimedia Attachment & Layout Controls */}
          <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">ضمیمه چندرسانه‌ای (عکس یا ویدیو)</span>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/quicktime"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleSelectMediaFile(file);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ImagePlus className="h-3.5 w-3.5 text-sky-600" />
                  <span>انتخاب عکس یا فیلم</span>
                </button>
                {hasAttachedMedia && (
                  <button
                    type="button"
                    onClick={clearAttachedMedia}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>حذف ضمیمه</span>
                  </button>
                )}
              </div>
            </div>

            {mediaData ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-2.5 text-xs">
                <div className="flex min-w-0 items-center gap-2.5">
                  {mediaType === "video" ? (
                    <Video className="h-5 w-5 shrink-0 text-sky-600" />
                  ) : (
                    <img
                      src={mediaData}
                      alt="پیش‌نمایش فایل ضمیمه"
                      className="h-10 w-14 shrink-0 rounded object-cover"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-900">{mediaName || "فایل انتخاب‌شده"}</div>
                    <div className="text-[11px] text-slate-500">
                      {mediaType === "video" ? "ویدیو آماده ارسال" : "تصویر آماده ارسال"}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <input
                type="url"
                dir="ltr"
                value={mediaUrlInput}
                onChange={(e) => setMediaUrlInput(e.target.value)}
                placeholder="یا نشانی مستقیم عکس/ویدیو (https://...)"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-800 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
              />
            )}

            {hasAttachedMedia && activeChannel.watermark.enabled && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-3 py-2 text-[11px]">
                <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={burnWatermarkOnUpload}
                    onChange={(e) => setBurnWatermarkOnUpload(e.target.checked)}
                    className="h-3.5 w-3.5 accent-sky-600"
                  />
                  <span>درج خودکار واترمارک (متن/PNG) روی عکس و ویدیو</span>
                </label>
                {effectiveMediaType === "video" && (
                  <span className="text-slate-500">واترمارک ویدیو روی سرور هنگام ارسال اعمال می‌شود</span>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 border-t border-slate-200/80 pt-3 sm:grid-cols-2">
              <div>
                <div className="mb-1.5 text-[11px] font-semibold text-slate-600">
                  جایگاه عکس/ویدیو نسبت به متن
                </div>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-200/70 p-1">
                  {(["top", "bottom"] as const).map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => setMediaPosition(pos)}
                      className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                        mediaPosition === pos
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {pos === "top" ? "بالای متن" : "پایین متن"}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-semibold text-slate-600">
                  جایگاه امضا در کپشن
                </div>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-200/70 p-1">
                  {(["start", "middle", "end"] as const).map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => setSignaturePosition(pos)}
                      className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                        signaturePosition === pos
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {SIGNATURE_POSITION_LABELS[pos]}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={disablePreview}
                  onChange={(e) => setDisablePreview(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                />
                <span>بدون پیش‌نمایش لینک</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={silentMode}
                  onChange={(e) => setSilentMode(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                />
                <span>ارسال بی‌صدا</span>
              </label>
            </div>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {rawText.length} / 4096 · {QUEUE_MODE_LABELS[activeChannel.queueMode]}
            </span>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy || !botConfigured || (!rawText.trim() && !hasAttachedMedia)}
              onClick={() => void handlePublish(false)}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              <Send className="h-4 w-4" />
              <span>{busy ? "در حال ارسال..." : "انتشار واقعی در تلگرام"}</span>
            </button>
            <button
              type="button"
              disabled={busy || (!rawText.trim() && !hasAttachedMedia)}
              onClick={() => void handlePublish(true)}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FileText className="h-4 w-4" />
              <span>ذخیره پیش‌نویس</span>
            </button>
          </div>

          {feedback && (
            <p
              className={`mt-4 text-sm font-semibold ${
                feedback.ok ? "text-emerald-700" : "text-red-600"
              }`}
            >
              {feedback.text}
            </p>
          )}
        </section>

        {/* Live Telegram phone preview with watermark & multi-messenger tabs */}
        <aside className="space-y-2.5 lg:sticky lg:top-20 lg:col-span-5">
          <TelegramPhone
            mode="post"
            botName={botName}
            botUsername={botUsername}
            channel={effectiveChannel}
            defaultSignature={defaultSignature}
            rawText={rawText}
            messenger={previewMessenger}
            onChangeMessenger={setPreviewMessenger}
            showPhotoToggle={!hasAttachedMedia}
            defaultShowPhoto={false}
            randomSeed={randomWatermarkSeed}
            onRerollRandomWatermark={() => setRandomWatermarkSeed((s) => s + 1)}
            customMediaUrl={hasAttachedMedia ? effectiveMediaUrl : null}
            customMediaType={hasAttachedMedia ? effectiveMediaType : null}
            mediaPositionOverride={mediaPosition}
          />
          {formatted?.messengerNote && (
            <p className="px-1 text-xs leading-6 text-slate-500">
              {MESSENGER_META[previewMessenger].nameFa}: {formatted.messengerNote}
            </p>
          )}
        </aside>
      </div>

      {/* Real Published Posts History */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">گزارش و مدیریت پیام‌های منتشرشده</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              ویرایش یا حذف روی پیام‌های منتشرشده، مستقیماً در کانال تلگرام نیز اعمال می‌شود.
            </p>
          </div>
          <div className="inline-flex rounded-lg bg-slate-100 p-1">
            {(["ALL", "PUBLISHED", "DRAFT", "EDITED", "FAILED"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilterStatus(st)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold ${
                  filterStatus === st
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {st === "ALL" ? "همه" : STATUS_LABELS[st].text}
              </button>
            ))}
          </div>
        </div>

        {filteredPosts.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            هیچ پیامی در این بخش ثبت نشده است.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-2">کانال</th>
                  <th className="py-2 pr-3">خلاصه پیام</th>
                  <th className="py-2 pr-3">شماره تلگرام</th>
                  <th className="py-2 pr-3">وضعیت</th>
                  <th className="w-36 py-2 pr-3 text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPosts.map((post) => {
                  const st = STATUS_LABELS[post.status];
                  return (
                    <tr key={post.id} className="hover:bg-slate-50/60">
                      <td className="py-3">
                        <div className="font-semibold text-slate-900">{post.channelName}</div>
                        <div className="font-mono text-xs text-slate-500" dir="ltr">
                          {post.chatId}
                        </div>
                      </td>
                      <td className="max-w-md py-3 pr-3">
                        <p className="truncate text-slate-700">{post.formattedText}</p>
                        {post.errorMessage && (
                          <p className="mt-0.5 truncate text-xs text-red-600">{post.errorMessage}</p>
                        )}
                      </td>
                      <td className="py-3 pr-3 font-mono text-xs tabular-nums text-slate-500">
                        {post.telegramMessageId > 0 ? `#${post.telegramMessageId}` : "—"}
                      </td>
                      <td className={`py-3 pr-3 text-xs font-semibold ${st.cls}`}>{st.text}</td>
                      <td className="py-3 pr-3 text-left">
                        {post.status !== "DELETED" && (
                          <div className="inline-flex items-center gap-1">
                            {post.status === "DRAFT" && botConfigured && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handlePublishDraft(post)}
                                title="انتشار در تلگرام"
                                className="rounded p-1.5 text-sky-700 hover:bg-sky-50"
                              >
                                <Send className="h-4 w-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setEditingPost(post);
                                setEditText(post.formattedText);
                              }}
                              title="ویرایش پیام"
                              className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDeletePost(post)}
                              title="حذف از تلگرام"
                              className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Edit post modal */}
      {editingPost && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                ویرایش پیام در {editingPost.channelName}
              </h3>
              <button
                type="button"
                onClick={() => setEditingPost(null)}
                className="rounded p-1 text-slate-400 hover:text-slate-700"
                aria-label="بستن"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              rows={7}
              maxLength={4096}
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              className="mt-4 w-full rounded-lg border border-slate-300 p-3 text-sm leading-7 focus:border-sky-600 focus:outline-none"
            />
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingPost(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={busy || !editText.trim()}
                onClick={() => void handleSaveEdit()}
                className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {busy ? "در حال ذخیره..." : "ذخیره و بروزرسانی در تلگرام"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
