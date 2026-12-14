import { Clock, ExternalLink, FileText, ImagePlus, Pause, Pencil, Play, RefreshCw, Send, Trash2, Video, X } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  collectChannelGroups,
  formatCaption,
  getChannelsForGroup,
  MESSENGER_META,
  QUEUE_MODE_LABELS,
  resolveWatermarkPosition,
  safeExternalUrl,
  SIGNATURE_POSITION_LABELS,
  type ChannelConfig,
  type ExtendedMessengerKey,
  type FixedWatermarkPosition,
  type MediaPosition,
  type MenuScreenId,
  type ScheduleKind,
  type ScheduledPublishJobSummary,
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
  const [previewMessenger, setPreviewMessenger] = useState<ExtendedMessengerKey>("telegram");
  const [selectedChannelIds, setSelectedChannelIds] = useState<string[]>(() =>
    activeChannel ? [activeChannel.id] : []
  );
  const [overrideNoPreview, setOverrideNoPreview] = useState<boolean | null>(null);
  const [overrideSilentMode, setOverrideSilentMode] = useState<boolean | null>(null);
  const [overrideBoldFirstLine, setOverrideBoldFirstLine] = useState<boolean | null>(null);
  const [overrideMediaPosition, setOverrideMediaPosition] = useState<MediaPosition | null>(null);
  const [overrideSignaturePosition, setOverrideSignaturePosition] =
    useState<SignaturePosition | null>(null);

  const disablePreview = overrideNoPreview ?? Boolean(activeChannel?.disableWebPagePreview);
  const silentMode = overrideSilentMode ?? Boolean(activeChannel?.silentMode);
  const boldFirstLine = overrideBoldFirstLine ?? (activeChannel?.boldFirstLine !== false);
  const mediaPosition: MediaPosition =
    overrideMediaPosition ?? activeChannel?.mediaPosition ?? "top";
  const signaturePosition: SignaturePosition =
    overrideSignaturePosition ?? activeChannel?.signaturePosition ?? "end";

  // Delay / scheduled / recurring controls
  const [sendMode, setSendMode] = useState<"immediate" | ScheduleKind>("immediate");
  const [delayMinutes, setDelayMinutes] = useState(15);
  const [scheduledRunAt, setScheduledRunAt] = useState("");
  const [repeatIntervalMinutes, setRepeatIntervalMinutes] = useState(60);
  const [maxRuns, setMaxRuns] = useState("");
  const [scheduledJobs, setScheduledJobs] = useState<ScheduledPublishJobSummary[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);

  const [mediaType, setMediaType] = useState<"photo" | "video" | null>(null);
  const [mediaData, setMediaData] = useState<string>("");
  const [mediaName, setMediaName] = useState<string>("");
  const [mediaUrlInput, setMediaUrlInput] = useState<string>("");
  const [burnWatermarkOnUpload, setBurnWatermarkOnUpload] = useState(true);
  const [randomWatermarkSeed, setRandomWatermarkSeed] = useState(0);
  const [busy, setBusy] = useState(false);

  const loadScheduledJobs = useCallback(async () => {
    setJobsLoading(true);
    try {
      const res = await authedFetch("/api/scheduler/jobs");
      if (!res.ok) return;
      const data = (await res.json()) as { ok?: boolean; jobs?: ScheduledPublishJobSummary[] };
      if (data.ok && Array.isArray(data.jobs)) {
        setScheduledJobs(data.jobs);
      }
    } catch {
      // Ignore transient errors while refreshing scheduler queue.
    } finally {
      setJobsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadScheduledJobs();
  }, [loadScheduledJobs]);

  useEffect(() => {
    const validIds = new Set(channels.map((c) => c.id));
    setSelectedChannelIds((prev) => {
      const kept = prev.filter((id) => validIds.has(id));
      if (kept.length > 0) return kept;
      if (activeChannel && validIds.has(activeChannel.id)) return [activeChannel.id];
      return channels[0] ? [channels[0].id] : [];
    });
  }, [channels, activeChannel]);

  const topicGroups = useMemo(() => collectChannelGroups(channels), [channels]);

  const targetChannels = useMemo(() => {
    const picked = channels.filter((c) => selectedChannelIds.includes(c.id));
    if (picked.length > 0) return picked;
    return activeChannel ? [activeChannel] : [];
  }, [channels, selectedChannelIds, activeChannel]);

  const toggleChannelSelection = (chId: string) => {
    setSelectedChannelIds((prev) => {
      const exists = prev.includes(chId);
      if (exists) {
        if (prev.length === 1) return prev;
        const next = prev.filter((id) => id !== chId);
        if (activeChannel?.id === chId && next[0]) {
          onSelectChannel(next[0]);
        }
        return next;
      }
      onSelectChannel(chId);
      return [...prev, chId];
    });
  };

  const selectChannelGroupPreset = (groupName: string) => {
    const matched = getChannelsForGroup(channels, groupName);
    if (matched.length === 0) return;
    setSelectedChannelIds(matched.map((c) => c.id));
    onSelectChannel(matched[0].id);
  };

  const selectDefaultChannelsPreset = () => {
    const defaults = channels.filter((c) => c.isDefault);
    const list = defaults.length > 0 ? defaults : channels.slice(0, 1);
    if (list.length === 0) return;
    setSelectedChannelIds(list.map((c) => c.id));
    onSelectChannel(list[0].id);
  };

  const selectAllChannelsPreset = () => {
    if (channels.length === 0) return;
    setSelectedChannelIds(channels.map((c) => c.id));
    if (!selectedChannelIds.includes(activeChannel?.id ?? "") && channels[0]) {
      onSelectChannel(channels[0].id);
    }
  };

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
      boldFirstLine,
      mediaPosition,
      signaturePosition,
    };
  }, [activeChannel, silentMode, disablePreview, boldFirstLine, mediaPosition, signaturePosition]);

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
      boldFirstLine,
    });
  }, [rawText, effectiveChannel, defaultSignature, previewMessenger, hasAttachedMedia, boldFirstLine]);

  const telegramFormatted = useMemo(() => {
    if (!effectiveChannel) return null;
    return formatCaption({
      rawText,
      channel: effectiveChannel,
      defaultChannelSignature: defaultSignature,
      messenger: "telegram",
      hasMedia: hasAttachedMedia,
      boldFirstLine,
    });
  }, [rawText, effectiveChannel, defaultSignature, hasAttachedMedia, boldFirstLine]);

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
    if (targetChannels.length === 0 || !effectiveChannel || !telegramFormatted) return;
    const cleanRaw = rawText.trim();
    if (!cleanRaw && !hasAttachedMedia) {
      setFeedback({ ok: false, text: "متن پیام نمی‌تواند خالی باشد یا باید یک عکس/ویدیو ضمیمه کنید." });
      return;
    }

    const perTarget = targetChannels.map((ch) => {
      const chSilent = overrideSilentMode ?? Boolean(ch.silentMode);
      const chNoPreview = overrideNoPreview ?? Boolean(ch.disableWebPagePreview);
      const chBoldFirst = overrideBoldFirstLine ?? (ch.boldFirstLine !== false);
      const chMediaPos: MediaPosition = overrideMediaPosition ?? ch.mediaPosition ?? "top";
      const chSigPos: SignaturePosition = overrideSignaturePosition ?? ch.signaturePosition ?? "end";
      const fmt = formatCaption({
        rawText,
        channel: {
          ...ch,
          silentMode: chSilent,
          disableWebPagePreview: chNoPreview,
          boldFirstLine: chBoldFirst,
          mediaPosition: chMediaPos,
          signaturePosition: chSigPos,
        },
        defaultChannelSignature: defaultSignature,
        messenger: "telegram",
        hasMedia: hasAttachedMedia,
        boldFirstLine: chBoldFirst,
      });
      return {
        channel: ch,
        silent: chSilent,
        noPreview: chNoPreview,
        boldFirst: chBoldFirst,
        mediaPos: chMediaPos,
        fmt,
        cleanOut: fmt.output.trim(),
      };
    });

    const validTargets = hasAttachedMedia
      ? perTarget
      : perTarget.filter((t) => t.cleanOut.length > 0);

    if (validTargets.length === 0) {
      setFeedback({ ok: false, text: "پس از پاکسازی متنی برای ارسال باقی نماند." });
      return;
    }

    const storeRawText =
      cleanRaw || (effectiveMediaType === "video" ? "[ویدیوی بدون کپشن]" : "[تصویر بدون کپشن]");

    setBusy(true);
    setFeedback(null);
    try {
      if (asDraft) {
        const createdDrafts = await Promise.all(
          validTargets.map((item) =>
            createWorkspacePost({
              workspaceId,
              ownerId,
              channelId: item.channel.id,
              channelName: item.channel.name,
              chatId: item.channel.chatId,
              rawText: storeRawText,
              formattedText:
                item.cleanOut ||
                (effectiveMediaType === "video" ? "[ویدیوی ارسالی]" : "[تصویر ارسالی]"),
              status: "DRAFT",
              telegramMessageId: 0,
              errorMessage: "",
            })
          )
        );
        onPostsChange([...createdDrafts, ...posts]);
        setRawText("");
        clearAttachedMedia();
        setFeedback({
          ok: true,
          text:
            createdDrafts.length > 1
              ? `${createdDrafts.length} پیش‌نویس برای کانال‌های انتخاب‌شده ذخیره شد.`
              : "پیش‌نویس در فضای کاری شما ذخیره شد.",
        });
        return;
      }

      if (sendMode !== "immediate") {
        if (sendMode === "once") {
          const parsed = scheduledRunAt ? Date.parse(scheduledRunAt) : NaN;
          if (!Number.isFinite(parsed) || parsed <= Date.now()) {
            setFeedback({ ok: false, text: "تاریخ و ساعت انتخاب‌شده باید در آینده باشد." });
            return;
          }
        }
        const maxRunsParsed = Number(maxRuns);
        const res = await authedFetch("/api/scheduler/jobs", {
          method: "POST",
          body: JSON.stringify({
            workspaceId,
            channelIds: validTargets.map((t) => t.channel.id),
            rawText: cleanRaw,
            mediaType: hasAttachedMedia ? effectiveMediaType : undefined,
            mediaUrl: hasAttachedMedia ? effectiveMediaUrl : undefined,
            boldFirstLine,
            kind: sendMode,
            delayMinutes: sendMode === "delay" ? delayMinutes : undefined,
            runAt: sendMode === "once" && scheduledRunAt ? new Date(scheduledRunAt).toISOString() : undefined,
            repeatIntervalMinutes: sendMode === "recurring" ? repeatIntervalMinutes : undefined,
            maxRuns:
              sendMode === "recurring" && Number.isFinite(maxRunsParsed) && maxRunsParsed > 0
                ? maxRunsParsed
                : null,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          job?: ScheduledPublishJobSummary;
        };
        if (!res.ok || !data.ok || !data.job) {
          setFeedback({ ok: false, text: data.error || "ثبت پیام در صف زمان‌بندی ناموفق بود." });
          return;
        }
        setScheduledJobs((prev) => [data.job!, ...prev]);
        setRawText("");
        clearAttachedMedia();
        setSendMode("immediate");
        setFeedback({
          ok: true,
          text:
            sendMode === "recurring"
              ? `ارسال دوره‌ای برای ${data.job.channelNames.join("، ")} هر ${repeatIntervalMinutes} دقیقه ثبت شد.`
              : `پیام در صف زمان‌بندی ثبت شد (${new Date(data.job.nextRunAt).toLocaleString("fa-IR")}).`,
        });
        return;
      }

      if (validTargets.length === 1) {
        const single = validTargets[0];
        let outboundMediaData = effectiveMediaUrl;
        let watermarkAppliedOnClient = false;
        if (
          hasAttachedMedia &&
          effectiveMediaType === "photo" &&
          burnWatermarkOnUpload &&
          single.channel.watermark.enabled &&
          mediaData.startsWith("data:")
        ) {
          const wmRes = await applyWatermarkToImageDataUrl(
            mediaData,
            single.channel,
            randomWatermarkSeed
          );
          outboundMediaData = wmRes.dataUrl;
          watermarkAppliedOnClient = wmRes.applied;
        }

        const res = await authedFetch("/api/telegram/publish", {
          method: "POST",
          body: JSON.stringify({
            chatId: single.channel.chatId,
            text: single.cleanOut,
            parseMode: single.fmt.parseMode,
            disableNotification: single.silent,
            disableWebPagePreview: single.noPreview,
            boldFirstLine: single.boldFirst,
            channelId: single.channel.id,
            rawText: cleanRaw,
            mediaType: hasAttachedMedia ? effectiveMediaType : undefined,
            mediaData: hasAttachedMedia ? outboundMediaData : undefined,
            mediaPosition: single.mediaPos,
            applyWatermark:
              hasAttachedMedia && burnWatermarkOnUpload && single.channel.watermark.enabled,
            watermarkApplied: watermarkAppliedOnClient,
            watermarkSeed: randomWatermarkSeed,
            watermark: single.channel.watermark,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          messageId?: number;
          error?: string;
          relays?: Array<{ messenger: string; ok: boolean; detail: string }>;
        };

        const storeFormatted =
          single.cleanOut ||
          (effectiveMediaType === "video" ? "[ویدیوی ارسالی]" : "[تصویر ارسالی]");
        const created = await createWorkspacePost({
          workspaceId,
          ownerId,
          channelId: single.channel.id,
          channelName: single.channel.name,
          chatId: single.channel.chatId,
          rawText: storeRawText,
          formattedText: storeFormatted,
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
            text: `پیام با موفقیت در ${single.channel.name} منتشر شد.${relaySummary}`,
          });
        } else {
          setFeedback({ ok: false, text: data.error || "انتشار پیام در تلگرام ناموفق بود." });
        }
        return;
      }

      // Batch publish to multiple selected channels (media uploaded once, per-channel watermark & cleanup applied on server)
      const res = await authedFetch("/api/telegram/publish-batch", {
        method: "POST",
        body: JSON.stringify({
          mediaType: hasAttachedMedia ? effectiveMediaType : undefined,
          mediaData: hasAttachedMedia ? effectiveMediaUrl : undefined,
          applyWatermark: hasAttachedMedia && burnWatermarkOnUpload,
          watermarkSeed: randomWatermarkSeed,
          targets: validTargets.map((item) => ({
            channelId: item.channel.id,
            chatId: item.channel.chatId,
            text: item.cleanOut,
            rawText: cleanRaw,
            parseMode: item.fmt.parseMode,
            mediaPosition: item.mediaPos,
            boldFirstLine: item.boldFirst,
            disableNotification: item.silent,
            disableWebPagePreview: item.noPreview,
            watermark: item.channel.watermark,
          })),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        results?: Array<{
          channelId: string;
          chatId: string;
          ok: boolean;
          messageId: number;
          chatLabel: string;
          error: string;
        }>;
      };

      const batchResults = data.results ?? [];
      if (batchResults.length === 0) {
        setFeedback({ ok: false, text: data.error || "انتشار گروهی ناموفق بود." });
        return;
      }

      const createdRecords = await Promise.all(
        batchResults.map((r, idx) => {
          const target = validTargets[idx];
          const formattedFallback =
            target?.cleanOut ||
            (effectiveMediaType === "video" ? "[ویدیوی ارسالی]" : "[تصویر ارسالی]");
          return createWorkspacePost({
            workspaceId,
            ownerId,
            channelId: target?.channel.id || r.channelId,
            channelName: target?.channel.name || r.chatLabel || r.chatId,
            chatId: r.chatId,
            rawText: storeRawText,
            formattedText: formattedFallback,
            status: r.ok ? "PUBLISHED" : "FAILED",
            telegramMessageId: r.ok ? r.messageId : 0,
            errorMessage: r.ok ? "" : (r.error || "خطا در ارسال به تلگرام").slice(0, 300),
          });
        })
      );
      onPostsChange([...createdRecords, ...posts]);

      const succeeded = batchResults.filter((r) => r.ok);
      const failed = batchResults.filter((r) => !r.ok);
      if (succeeded.length > 0) {
        setRawText("");
        clearAttachedMedia();
      }
      if (failed.length === 0) {
        setFeedback({
          ok: true,
          text: `پیام هم‌زمان در ${succeeded.length} کانال منتشر شد: ${succeeded
            .map((r, i) => validTargets[i]?.channel.name || r.chatLabel)
            .join("، ")}`,
        });
      } else if (succeeded.length > 0) {
        setFeedback({
          ok: true,
          text: `در ${succeeded.length} از ${batchResults.length} کانال منتشر شد. خطا در: ${failed
            .map((r) => `${r.chatLabel} (${r.error})`)
            .join("، ")}`,
        });
      } else {
        setFeedback({
          ok: false,
          text: `ارسال به کانال‌ها ناموفق بود: ${failed.map((r) => `${r.chatLabel} (${r.error})`).join("، ")}`,
        });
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
          <div className="mb-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-lg font-bold text-slate-900">انتشار مستقیم پیام</h1>
                <p className="mt-0.5 text-xs text-slate-500">
                  {targetChannels.length > 1
                    ? `انتشار هم‌زمان در ${targetChannels.length} کانال انتخاب‌شده با اعمال قواعد و واترمارک اختصاصی هر کانال · پیش‌نمایش: ${activeChannel.name}`
                    : `قواعد پاکسازی و امضای اختصاصی «${activeChannel.name}» به‌طور خودکار اعمال می‌شوند.`}
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <span>پیش‌نمایش:</span>
                <select
                  value={activeChannel.id}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    onSelectChannel(nextId);
                    if (!selectedChannelIds.includes(nextId)) {
                      setSelectedChannelIds((prev) => [...prev, nextId]);
                    }
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
                >
                  {channels.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.name} ({ch.chatId})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Topic Group Presets & Multi-Channel Selector */}
            {channels.length > 1 && (
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    انتخاب کانال‌ها یا گروه موضوعی مقصد ({targetChannels.length} از {channels.length})
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={selectDefaultChannelsPreset}
                      className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-sky-500 hover:text-sky-800"
                    >
                      پیش‌فرض‌ها
                    </button>
                    {topicGroups.map((grp) => {
                      const isGroupSelected =
                        grp.channelIds.length === selectedChannelIds.length &&
                        grp.channelIds.every((id) => selectedChannelIds.includes(id));
                      return (
                        <button
                          key={grp.name}
                          type="button"
                          onClick={() => selectChannelGroupPreset(grp.name)}
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                            isGroupSelected
                              ? "border-sky-600 bg-sky-50 text-sky-800"
                              : "border-slate-200 bg-white text-slate-700 hover:border-sky-500"
                          }`}
                        >
                          گروه {grp.name} ({grp.count})
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={selectAllChannelsPreset}
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        selectedChannelIds.length === channels.length
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-400"
                      }`}
                    >
                      همه ({channels.length})
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {channels.map((ch) => {
                    const checked = selectedChannelIds.includes(ch.id);
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => toggleChannelSelection(ch.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                          checked
                            ? "border-sky-600 bg-white text-slate-900"
                            : "border-slate-200 bg-slate-100/70 text-slate-500 hover:bg-white hover:text-slate-800"
                        }`}
                      >
                        <span className={checked ? "text-sky-600" : "text-slate-400"}>
                          {checked ? "✓" : "+"}
                        </span>
                        <span>{ch.name}</span>
                        {ch.topicGroups && ch.topicGroups.length > 0 && (
                          <span className="text-[11px] font-normal text-slate-400">
                            · {ch.topicGroups[0]}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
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
                      onClick={() => setOverrideMediaPosition(pos)}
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
                      onClick={() => setOverrideSignaturePosition(pos)}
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
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={boldFirstLine}
                  onChange={(e) => setOverrideBoldFirstLine(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                />
                <span>بولد کردن خودکار خط اول (تیتر)</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={disablePreview}
                  onChange={(e) => setOverrideNoPreview(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                />
                <span>بدون پیش‌نمایش لینک</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={silentMode}
                  onChange={(e) => setOverrideSilentMode(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                />
                <span>ارسال بی‌صدا</span>
              </label>
            </div>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {rawText.length} / 4096 · {QUEUE_MODE_LABELS[activeChannel.queueMode]}
            </span>
          </div>

          {/* Timing / Delay / Recurring Mode */}
          <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Clock className="h-3.5 w-3.5 text-sky-600" />
                <span>زمان‌بندی، تاخیر یا ارسال تکرارشونده</span>
              </span>
              <div className="inline-flex flex-wrap rounded-lg bg-slate-200/75 p-0.5 text-[11px] font-semibold">
                {(
                  [
                    { id: "immediate", label: "فوری" },
                    { id: "delay", label: "با تاخیر" },
                    { id: "once", label: "زمان مشخص" },
                    { id: "recurring", label: "تکرارشونده" },
                  ] as Array<{ id: "immediate" | ScheduleKind; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSendMode(opt.id)}
                    className={`rounded-md px-2.5 py-1 transition-colors ${
                      sendMode === opt.id
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {sendMode === "delay" && (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="flex items-center gap-2 font-semibold text-slate-700">
                  <span>تاخیر قبل از انتشار (دقیقه):</span>
                  <input
                    type="number"
                    min={1}
                    max={43200}
                    value={delayMinutes}
                    onChange={(e) => setDelayMinutes(Math.max(1, Number(e.target.value) || 1))}
                    className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums"
                  />
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {[5, 15, 30, 60, 180].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setDelayMinutes(m)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-semibold ${
                        delayMinutes === m
                          ? "border-sky-600 bg-sky-50 text-sky-800"
                          : "border-slate-200 bg-white text-slate-600"
                      }`}
                    >
                      {m} دقیقه
                    </button>
                  ))}
                </div>
              </div>
            )}

            {sendMode === "once" && (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="flex flex-wrap items-center gap-2 font-semibold text-slate-700">
                  <span>تاریخ و ساعت دقیق انتشار:</span>
                  <input
                    type="datetime-local"
                    dir="ltr"
                    value={scheduledRunAt}
                    onChange={(e) => setScheduledRunAt(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs"
                  />
                </label>
              </div>
            )}

            {sendMode === "recurring" && (
              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <label className="block font-semibold text-slate-700">
                  <span>فاصله بین هر تکرار (دقیقه)</span>
                  <input
                    type="number"
                    min={1}
                    max={43200}
                    value={repeatIntervalMinutes}
                    onChange={(e) =>
                      setRepeatIntervalMinutes(Math.max(1, Number(e.target.value) || 1))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs tabular-nums"
                  />
                </label>
                <label className="block font-semibold text-slate-700">
                  <span>سقف دفعات تکرار (خالی = نامحدود)</span>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={maxRuns}
                    onChange={(e) => setMaxRuns(e.target.value)}
                    placeholder="مثلاً 10"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs tabular-nums"
                  />
                </label>
              </div>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy || !botConfigured || (!rawText.trim() && !hasAttachedMedia)}
              onClick={() => void handlePublish(false)}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {sendMode === "immediate" ? <Send className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
              <span>
                {busy
                  ? "در حال ثبت..."
                  : sendMode === "delay"
                    ? `ارسال با ${delayMinutes} دقیقه تاخیر`
                    : sendMode === "once"
                      ? "ثبت انتشار زمان‌دار"
                      : sendMode === "recurring"
                        ? `ثبت ارسال تکرارشونده (هر ${repeatIntervalMinutes} دقیقه)`
                        : targetChannels.length > 1
                          ? `انتشار هم‌زمان در ${targetChannels.length} کانال`
                          : "انتشار واقعی در تلگرام"}
              </span>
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
            boldFirstLineOverride={boldFirstLine}
          />
          {formatted?.messengerNote && (
            <p className="px-1 text-xs leading-6 text-slate-500">
              {MESSENGER_META[previewMessenger].nameFa}: {formatted.messengerNote}
            </p>
          )}
        </aside>
      </div>

      {/* Delayed, Scheduled & Recurring Queue */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">صف زمان‌بندی و ارسال‌های تکرارشونده</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              پست‌های تاخیری، زمان‌دار و دوره‌ای روی سرور ذخیره می‌شوند و سر ساعت مشخص به تلگرام، پیام‌رسان‌های داخلی و شبکه‌های اجتماعی منتشر می‌شوند.
            </p>
          </div>
          <button
            type="button"
            disabled={jobsLoading}
            onClick={() => void loadScheduledJobs()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${jobsLoading ? "animate-spin" : ""}`} />
            <span>بروزرسانی صف</span>
          </button>
        </div>

        {scheduledJobs.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-500">
            هیچ پیام زمان‌بندی‌شده یا تکرارشونده‌ای در صف نیست.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 font-semibold text-slate-500">
                  <th className="py-2">مقصدها</th>
                  <th className="py-2 pr-3">خلاصه پیام</th>
                  <th className="py-2 pr-3">نوع / اجرا</th>
                  <th className="py-2 pr-3">اجرای بعدی</th>
                  <th className="py-2 pr-3">وضعیت</th>
                  <th className="w-32 py-2 pr-3 text-left">مدیریت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {scheduledJobs.map((job) => (
                  <tr key={job.id} className="hover:bg-slate-50/60">
                    <td className="py-3 font-semibold text-slate-900">
                      {job.channelNames.join("، ")}
                    </td>
                    <td className="max-w-xs py-3 pr-3">
                      <p className="truncate text-slate-700">
                        {job.rawText || (job.mediaType === "video" ? "[ویدیو]" : "[تصویر]")}
                      </p>
                    </td>
                    <td className="py-3 pr-3 text-slate-600">
                      {job.kind === "recurring"
                        ? `تکرار هر ${job.repeatIntervalMinutes} دقیقه`
                        : job.kind === "delay"
                          ? `با تاخیر ${job.delayMinutes} دقیقه`
                          : "زمان مشخص"}
                      <div className="font-mono text-[11px] tabular-nums text-slate-400">
                        اجرا: {job.runCount}
                        {job.maxRuns ? ` / ${job.maxRuns}` : ""}
                      </div>
                    </td>
                    <td className="py-3 pr-3 tabular-nums text-slate-700">
                      {new Date(job.nextRunAt).toLocaleString("fa-IR", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                    <td className="py-3 pr-3">
                      <span
                        className={`font-semibold ${
                          job.paused ? "text-slate-500" : "text-emerald-700"
                        }`}
                      >
                        {job.paused ? `متوقف (${job.lastStatus || "تکمیل"})` : "فعال در صف"}
                      </span>
                    </td>
                    <td className="py-3 pr-3 text-left">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          title="اجرای فوری"
                          onClick={async () => {
                            const res = await authedFetch(`/api/scheduler/jobs/${job.id}/run`, {
                              method: "POST",
                            });
                            const data = (await res.json()) as { job?: ScheduledPublishJobSummary };
                            if (res.ok && data.job) {
                              setScheduledJobs((prev) =>
                                prev.map((j) => (j.id === job.id ? data.job! : j))
                              );
                            }
                          }}
                          className="rounded p-1.5 text-sky-700 hover:bg-sky-50"
                        >
                          <Send className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title={job.paused ? "ادامه" : "توقف"}
                          onClick={async () => {
                            const res = await authedFetch(`/api/scheduler/jobs/${job.id}`, {
                              method: "PATCH",
                              body: JSON.stringify({ paused: !job.paused }),
                            });
                            const data = (await res.json()) as { job?: ScheduledPublishJobSummary };
                            if (res.ok && data.job) {
                              setScheduledJobs((prev) =>
                                prev.map((j) => (j.id === job.id ? data.job! : j))
                              );
                            }
                          }}
                          className="rounded p-1.5 text-slate-600 hover:bg-slate-100"
                        >
                          {job.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          title="حذف از صف"
                          onClick={async () => {
                            const res = await authedFetch(`/api/scheduler/jobs/${job.id}`, {
                              method: "DELETE",
                            });
                            if (res.ok) {
                              setScheduledJobs((prev) => prev.filter((j) => j.id !== job.id));
                            }
                          }}
                          className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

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
