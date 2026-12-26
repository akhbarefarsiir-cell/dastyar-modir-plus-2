import { Clock, ExternalLink, FileText, ImagePlus, Pause, Pencil, Play, Plus, RefreshCw, Send, Trash2, Video, X } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ContentToolsCard } from "../modules/ContentToolsCard";
import {
  collectChannelGroups,
  formatCaption,
  formatScheduleRecurrenceLabel,
  getChannelsForGroup,
  MESSENGER_META,
  PERSIAN_WEEKDAYS,
  QUEUE_MODE_LABELS,
  REPEAT_UNIT_LABELS,
  resolveWatermarkPosition,
  safeExternalUrl,
  SIGNATURE_POSITION_LABELS,
  type ChannelConfig,
  type ExtendedMessengerKey,
  type FixedWatermarkPosition,
  type MediaPosition,
  type MenuScreenId,
  type RepeatScheduleUnit,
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
import {
  formatJalaliDateShortFa,
  formatJalaliDateTimeFa,
  toPersianDigits,
} from "../utils/jalali";
import { JalaliDateTimePicker } from "./JalaliDateTimePicker";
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
  const [showContentTools, setShowContentTools] = useState(false);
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
  const [repeatUnit, setRepeatUnit] = useState<RepeatScheduleUnit>("hours");
  const [repeatEvery, setRepeatEvery] = useState(1);
  const [scheduledTime, setScheduledTime] = useState("09:00");
  const [scheduledWeekday, setScheduledWeekday] = useState(6);
  const [maxRuns, setMaxRuns] = useState("");
  const [scheduledJobs, setScheduledJobs] = useState<ScheduledPublishJobSummary[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);

  // Inline scheduler composer inside Queue section
  const schedFileInputRef = useRef<HTMLInputElement | null>(null);
  const [showSchedulerForm, setShowSchedulerForm] = useState(false);
  const [schedKind, setSchedKind] = useState<ScheduleKind>("recurring");
  const [schedChannelIds, setSchedChannelIds] = useState<string[]>(() =>
    activeChannel ? [activeChannel.id] : []
  );
  const [schedRawText, setSchedRawText] = useState("");
  const [schedDelayMinutes, setSchedDelayMinutes] = useState(15);
  const [schedRunAt, setSchedRunAt] = useState("");
  const [schedRepeatUnit, setSchedRepeatUnit] = useState<RepeatScheduleUnit>("hours");
  const [schedRepeatEvery, setSchedRepeatEvery] = useState(1);
  const [schedScheduledTime, setSchedScheduledTime] = useState("09:00");
  const [schedScheduledWeekday, setSchedScheduledWeekday] = useState(6);
  const [schedMaxRuns, setSchedMaxRuns] = useState("");
  const [schedBoldFirstLine, setSchedBoldFirstLine] = useState(true);
  const [schedMediaType, setSchedMediaType] = useState<"photo" | "video" | null>(null);
  const [schedMediaData, setSchedMediaData] = useState("");
  const [schedMediaName, setSchedMediaName] = useState("");
  const [schedMediaUrlInput, setSchedMediaUrlInput] = useState("");
  const [schedBusy, setSchedBusy] = useState(false);
  const [schedFeedback, setSchedFeedback] = useState<{ ok: boolean; text: string } | null>(null);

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
    setSchedChannelIds((prev) => {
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
    const exists = selectedChannelIds.includes(chId);
    if (exists) {
      if (selectedChannelIds.length === 1) return;
      const next = selectedChannelIds.filter((id) => id !== chId);
      setSelectedChannelIds(next);
      if (activeChannel?.id === chId && next[0]) {
        onSelectChannel(next[0]);
      }
      return;
    }
    const next = [...selectedChannelIds, chId];
    setSelectedChannelIds(next);
    onSelectChannel(chId);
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
  const editFileInputRef = useRef<HTMLInputElement | null>(null);
  const [editingPost, setEditingPost] = useState<PublishedPostDoc | null>(null);
  const [editText, setEditText] = useState("");
  const [editMediaType, setEditMediaType] = useState<"photo" | "video" | null>(null);
  const [editMediaData, setEditMediaData] = useState("");
  const [editMediaName, setEditMediaName] = useState("");
  const [editMediaUrlInput, setEditMediaUrlInput] = useState("");
  const [editMediaChanged, setEditMediaChanged] = useState(false);
  const [editMediaRemoved, setEditMediaRemoved] = useState(false);
  const [editApplyWatermark, setEditApplyWatermark] = useState(true);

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

  const schedEffectiveMediaUrl = useMemo(() => {
    if (schedMediaData) return schedMediaData;
    return safeExternalUrl(schedMediaUrlInput) || "";
  }, [schedMediaData, schedMediaUrlInput]);

  const schedEffectiveMediaType: "photo" | "video" | null = useMemo(() => {
    if (schedMediaType && schedMediaData) return schedMediaType;
    if (schedEffectiveMediaUrl) {
      return /\.(mp4|mov|webm)(\?|$)/i.test(schedEffectiveMediaUrl) ? "video" : "photo";
    }
    return null;
  }, [schedMediaType, schedMediaData, schedEffectiveMediaUrl]);

  const handleSelectSchedMediaFile = (file: File) => {
    setSchedFeedback(null);
    if (file.size > MAX_UPLOAD_BYTES) {
      setSchedFeedback({ ok: false, text: "حجم فایل رسانه نباید بیش از ۱۴ مگابایت باشد." });
      return;
    }
    const mime = file.type.toLowerCase();
    const isVideo = mime.startsWith("video/") || /\.(mp4|mov)$/i.test(file.name);
    const isImage = mime.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(file.name);
    if (!isVideo && !isImage) {
      setSchedFeedback({
        ok: false,
        text: "فقط فایل‌های عکس (PNG, JPG, WebP, GIF) یا ویدیو (MP4) مجاز هستند.",
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      if (!result) return;
      setSchedMediaData(result);
      setSchedMediaType(isVideo ? "video" : "photo");
      setSchedMediaName(file.name);
      setSchedMediaUrlInput("");
    };
    reader.readAsDataURL(file);
  };

  const handleCreateScheduledJobFromQueue = async (e: React.FormEvent) => {
    e.preventDefault();
    const hasSchedMedia = Boolean(schedEffectiveMediaUrl && schedEffectiveMediaType);
    if (!schedRawText.trim() && !hasSchedMedia) {
      setSchedFeedback({ ok: false, text: "متن پیام یا فایل عکس/ویدیو را وارد کنید." });
      return;
    }
    const chosenIds =
      schedChannelIds.length > 0
        ? schedChannelIds
        : activeChannel
          ? [activeChannel.id]
          : [];
    if (chosenIds.length === 0) {
      setSchedFeedback({ ok: false, text: "حداقل یک کانال مقصد انتخاب کنید." });
      return;
    }
    if (schedKind === "once") {
      const parsed = schedRunAt ? Date.parse(schedRunAt) : NaN;
      if (!Number.isFinite(parsed) || parsed <= Date.now()) {
        setSchedFeedback({ ok: false, text: "تاریخ و ساعت انتخاب‌شده باید در آینده باشد." });
        return;
      }
    }

    const maxRunsParsed = Number(schedMaxRuns);
    setSchedBusy(true);
    setSchedFeedback(null);
    try {
      const res = await authedFetch("/api/scheduler/jobs", {
        method: "POST",
        body: JSON.stringify({
          workspaceId,
          channelIds: chosenIds,
          rawText: schedRawText.trim(),
          mediaType: hasSchedMedia ? schedEffectiveMediaType : undefined,
          mediaUrl: hasSchedMedia ? schedEffectiveMediaUrl : undefined,
          boldFirstLine: schedBoldFirstLine,
          kind: schedKind,
          delayMinutes: schedKind === "delay" ? schedDelayMinutes : undefined,
          runAt:
            schedKind === "once" && schedRunAt ? new Date(schedRunAt).toISOString() : undefined,
          repeatUnit: schedKind === "recurring" ? schedRepeatUnit : undefined,
          repeatEvery: schedKind === "recurring" ? schedRepeatEvery : undefined,
          repeatIntervalMinutes:
            schedKind === "recurring" && schedRepeatUnit === "minutes"
              ? schedRepeatEvery
              : undefined,
          scheduledTime: schedKind === "recurring" ? schedScheduledTime : undefined,
          scheduledWeekday: schedKind === "recurring" ? schedScheduledWeekday : undefined,
          timezoneOffsetMinutes: -new Date().getTimezoneOffset(),
          maxRuns:
            schedKind === "recurring" && Number.isFinite(maxRunsParsed) && maxRunsParsed > 0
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
        setSchedFeedback({ ok: false, text: data.error || "ثبت در صف زمان‌بندی ناموفق بود." });
        return;
      }
      setScheduledJobs((prev) => [data.job!, ...prev]);
      setSchedRawText("");
      setSchedMediaData("");
      setSchedMediaType(null);
      setSchedMediaName("");
      setSchedMediaUrlInput("");
      setSchedMaxRuns("");
      setShowSchedulerForm(false);
      setSchedFeedback({
        ok: true,
        text:
          schedKind === "recurring"
            ? `ارسال تکرارشونده (${formatScheduleRecurrenceLabel(data.job)}) در صف ثبت شد — اجرای بعدی: ${formatJalaliDateTimeFa(data.job.nextRunAt)}.`
            : `پیام در صف زمان‌بندی ثبت شد (${formatJalaliDateTimeFa(data.job.nextRunAt)}).`,
      });
    } finally {
      setSchedBusy(false);
    }
  };

  const editPreviewMediaUrl = useMemo(() => {
    if (editMediaRemoved) return "";
    if (editMediaData) return editMediaData;
    return safeExternalUrl(editMediaUrlInput) || "";
  }, [editMediaRemoved, editMediaData, editMediaUrlInput]);

  const effectiveEditMediaType: "photo" | "video" | null = useMemo(() => {
    if (editMediaRemoved) return null;
    if (editMediaType && editMediaData) return editMediaType;
    if (editPreviewMediaUrl) {
      return /\.(mp4|mov|webm)(\?|$)/i.test(editPreviewMediaUrl) ? "video" : "photo";
    }
    return null;
  }, [editMediaRemoved, editMediaType, editMediaData, editPreviewMediaUrl]);

  const hasEditMedia = Boolean(editPreviewMediaUrl && effectiveEditMediaType);

  const handleSelectEditMediaFile = (file: File) => {
    setFeedback(null);
    if (file.size > MAX_UPLOAD_BYTES) {
      setFeedback({ ok: false, text: "حجم فایل رسانه نباید بیش از ۱۴ مگابایت باشد." });
      return;
    }
    const mime = file.type.toLowerCase();
    const isVideo = mime.startsWith("video/") || /\.(mp4|mov)$/i.test(file.name);
    const isImage = mime.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(file.name);
    if (!isVideo && !isImage) {
      setFeedback({
        ok: false,
        text: "فقط فایل‌های عکس (PNG, JPG, WebP, GIF) یا ویدیو (MP4) مجاز هستند.",
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      if (!result) return;
      setEditMediaData(result);
      setEditMediaType(isVideo ? "video" : "photo");
      setEditMediaName(file.name);
      setEditMediaUrlInput("");
      setEditMediaRemoved(false);
      setEditMediaChanged(true);
    };
    reader.readAsDataURL(file);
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
        let draftMediaUrl = "";
        let draftMediaType: "" | "photo" | "video" = "";
        if (hasAttachedMedia && effectiveMediaType) {
          draftMediaType = effectiveMediaType;
          if (effectiveMediaUrl.startsWith("data:")) {
            const upRes = await authedFetch("/api/media/upload", {
              method: "POST",
              body: JSON.stringify({
                mediaType: effectiveMediaType,
                mediaData: effectiveMediaUrl,
              }),
            });
            const upData = (await upRes.json()) as { ok?: boolean; mediaUrl?: string };
            if (upRes.ok && upData.ok && upData.mediaUrl) {
              draftMediaUrl = upData.mediaUrl;
            }
          } else {
            draftMediaUrl = effectiveMediaUrl;
          }
        }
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
              mediaType: draftMediaType,
              mediaUrl: draftMediaUrl,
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
            repeatUnit: sendMode === "recurring" ? repeatUnit : undefined,
            repeatEvery: sendMode === "recurring" ? repeatEvery : undefined,
            repeatIntervalMinutes:
              sendMode === "recurring" && repeatUnit === "minutes" ? repeatEvery : undefined,
            scheduledTime: sendMode === "recurring" ? scheduledTime : undefined,
            scheduledWeekday: sendMode === "recurring" ? scheduledWeekday : undefined,
            timezoneOffsetMinutes: -new Date().getTimezoneOffset(),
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
              ? `ارسال دوره‌ای برای ${data.job.channelNames.join("، ")} (${formatScheduleRecurrenceLabel(data.job)}) ثبت شد — اجرای بعدی: ${formatJalaliDateTimeFa(data.job.nextRunAt)}.`
              : `پیام در صف زمان‌بندی ثبت شد (${formatJalaliDateTimeFa(data.job.nextRunAt)}).`,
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
          mediaType?: "" | "photo" | "video";
          mediaUrl?: string;
          error?: string;
          relays?: Array<{ messenger: string; ok: boolean; detail: string }>;
        };

        const storeFormatted =
          single.cleanOut ||
          (effectiveMediaType === "video" ? "[ویدیوی ارسالی]" : "[تصویر ارسالی]");
        const savedMediaType =
          data.mediaType === "photo" || data.mediaType === "video"
            ? data.mediaType
            : hasAttachedMedia && effectiveMediaType
              ? effectiveMediaType
              : "";
        const savedMediaUrl =
          typeof data.mediaUrl === "string" && data.mediaUrl
            ? data.mediaUrl
            : hasAttachedMedia && !effectiveMediaUrl.startsWith("data:")
              ? effectiveMediaUrl
              : "";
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
          mediaType: savedMediaType,
          mediaUrl: savedMediaUrl,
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
        mediaType?: "" | "photo" | "video";
        mediaUrl?: string;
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

      const batchSavedType =
        data.mediaType === "photo" || data.mediaType === "video"
          ? data.mediaType
          : hasAttachedMedia && effectiveMediaType
            ? effectiveMediaType
            : "";
      const batchSavedUrl =
        typeof data.mediaUrl === "string" && data.mediaUrl
          ? data.mediaUrl
          : hasAttachedMedia && !effectiveMediaUrl.startsWith("data:")
            ? effectiveMediaUrl
            : "";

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
            mediaType: batchSavedType,
            mediaUrl: batchSavedUrl,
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
      const ch = channels.find((c) => c.id === post.channelId);
      const hasPostMedia =
        (post.mediaType === "photo" || post.mediaType === "video") && Boolean(post.mediaUrl);
      const cleanDraftText =
        hasPostMedia && (post.formattedText === "[تصویر ارسالی]" || post.formattedText === "[ویدیوی ارسالی]")
          ? ""
          : post.formattedText;

      const res = await authedFetch("/api/telegram/publish", {
        method: "POST",
        body: JSON.stringify({
          chatId: post.chatId,
          channelId: post.channelId,
          text: cleanDraftText,
          rawText: post.rawText || cleanDraftText,
          parseMode: "HTML",
          mediaType: hasPostMedia ? post.mediaType : undefined,
          mediaData: hasPostMedia ? post.mediaUrl : undefined,
          mediaPosition: ch?.mediaPosition ?? "top",
          applyWatermark: hasPostMedia && Boolean(ch?.watermark.enabled),
          watermark: ch?.watermark,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        messageId?: number;
        mediaType?: "" | "photo" | "video";
        mediaUrl?: string;
        error?: string;
      };
      if (res.ok && data.ok) {
        const nextMediaType =
          data.mediaType === "photo" || data.mediaType === "video"
            ? data.mediaType
            : post.mediaType || "";
        const nextMediaUrl = data.mediaUrl || post.mediaUrl || "";
        await updateWorkspacePost(workspaceId, post.id, {
          status: "PUBLISHED",
          telegramMessageId: data.messageId || 0,
          errorMessage: "",
          mediaType: nextMediaType,
          mediaUrl: nextMediaUrl,
        });
        onPostsChange(
          posts.map((p) =>
            p.id === post.id
              ? {
                  ...p,
                  status: "PUBLISHED",
                  telegramMessageId: data.messageId || 0,
                  errorMessage: "",
                  mediaType: nextMediaType,
                  mediaUrl: nextMediaUrl,
                }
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

  const handleSaveEdit = async (publishDraftAfter = false) => {
    if (!editingPost) return;
    const nextText = editText.trim();
    if (!nextText && !hasEditMedia) return;
    setBusy(true);
    setFeedback(null);
    try {
      const ch = channels.find((c) => c.id === editingPost.channelId);
      const prevType =
        editingPost.mediaType === "photo" || editingPost.mediaType === "video"
          ? editingPost.mediaType
          : null;
      let nextType: "" | "photo" | "video" =
        !editMediaRemoved && effectiveEditMediaType ? effectiveEditMediaType : "";
      let nextUrl = !editMediaRemoved ? editPreviewMediaUrl : "";

      // Draft post (not yet published to Telegram)
      if (editingPost.telegramMessageId <= 0) {
        if (nextType && nextUrl.startsWith("data:")) {
          const upRes = await authedFetch("/api/media/upload", {
            method: "POST",
            body: JSON.stringify({ mediaType: nextType, mediaData: nextUrl }),
          });
          const upData = (await upRes.json()) as { ok?: boolean; mediaUrl?: string; error?: string };
          if (!upRes.ok || !upData.ok || !upData.mediaUrl) {
            setFeedback({ ok: false, text: upData.error || "بارگذاری فایل رسانه ناموفق بود." });
            return;
          }
          nextUrl = upData.mediaUrl;
        }
        const storedText =
          nextText || (nextType === "video" ? "[ویدیوی ارسالی]" : "[تصویر ارسالی]");

        if (publishDraftAfter && botConfigured) {
          const pubRes = await authedFetch("/api/telegram/publish", {
            method: "POST",
            body: JSON.stringify({
              chatId: editingPost.chatId,
              channelId: editingPost.channelId,
              text: nextText,
              rawText: nextText,
              parseMode: "HTML",
              mediaType: nextType || undefined,
              mediaData: nextUrl || undefined,
              mediaPosition: ch?.mediaPosition ?? "top",
              applyWatermark: Boolean(nextType && editApplyWatermark && ch?.watermark.enabled),
              watermark: ch?.watermark,
            }),
          });
          const pubData = (await pubRes.json()) as {
            ok?: boolean;
            messageId?: number;
            mediaType?: "" | "photo" | "video";
            mediaUrl?: string;
            error?: string;
          };
          if (!pubRes.ok || !pubData.ok) {
            setFeedback({ ok: false, text: pubData.error || "انتشار پیام در تلگرام ناموفق بود." });
            return;
          }
          const finalType =
            pubData.mediaType === "photo" || pubData.mediaType === "video" ? pubData.mediaType : nextType;
          const finalUrl = pubData.mediaUrl || nextUrl;
          await updateWorkspacePost(workspaceId, editingPost.id, {
            formattedText: storedText,
            status: "PUBLISHED",
            telegramMessageId: pubData.messageId || 0,
            errorMessage: "",
            mediaType: finalType,
            mediaUrl: finalUrl,
          });
          onPostsChange(
            posts.map((p) =>
              p.id === editingPost.id
                ? {
                    ...p,
                    formattedText: storedText,
                    status: "PUBLISHED",
                    telegramMessageId: pubData.messageId || 0,
                    errorMessage: "",
                    mediaType: finalType,
                    mediaUrl: finalUrl,
                  }
                : p
            )
          );
          setEditingPost(null);
          setFeedback({ ok: true, text: `پیام در ${editingPost.channelName} منتشر شد.` });
          return;
        }

        await updateWorkspacePost(workspaceId, editingPost.id, {
          formattedText: storedText,
          status: "DRAFT",
          mediaType: nextType,
          mediaUrl: nextUrl,
        });
        onPostsChange(
          posts.map((p) =>
            p.id === editingPost.id
              ? { ...p, formattedText: storedText, status: "DRAFT", mediaType: nextType, mediaUrl: nextUrl }
              : p
          )
        );
        setEditingPost(null);
        setFeedback({ ok: true, text: "پیش‌نویس با موفقیت ویرایش شد." });
        return;
      }

      // Already published on Telegram: edit text, caption, or media
      const res = await authedFetch("/api/telegram/edit-message", {
        method: "POST",
        body: JSON.stringify({
          chatId: editingPost.chatId,
          channelId: editingPost.channelId,
          messageId: editingPost.telegramMessageId,
          text: nextText,
          previousMediaType: prevType,
          mediaType: nextType || null,
          mediaData: editMediaChanged && !editMediaRemoved ? nextUrl : "",
          mediaChanged: editMediaChanged,
          removeMedia: editMediaRemoved,
          mediaPosition: ch?.mediaPosition ?? "top",
          applyWatermark: editApplyWatermark,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        messageId?: number;
        mediaType?: "" | "photo" | "video";
        mediaUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setFeedback({ ok: false, text: data.error || "ویرایش پیام در تلگرام ناموفق بود." });
        return;
      }

      const finalMsgId = data.messageId || editingPost.telegramMessageId;
      const finalType: "" | "photo" | "video" =
        editMediaRemoved
          ? ""
          : data.mediaType === "photo" || data.mediaType === "video"
            ? data.mediaType
            : nextType || prevType || "";
      const finalUrl = editMediaRemoved
        ? ""
        : data.mediaUrl !== undefined
          ? data.mediaUrl
          : nextUrl || editingPost.mediaUrl || "";
      const storedText =
        nextText || (finalType === "video" ? "[ویدیوی ارسالی]" : "[تصویر ارسالی]");

      await updateWorkspacePost(workspaceId, editingPost.id, {
        formattedText: storedText,
        status: "EDITED",
        telegramMessageId: finalMsgId,
        mediaType: finalType,
        mediaUrl: finalUrl,
      });
      onPostsChange(
        posts.map((p) =>
          p.id === editingPost.id
            ? {
                ...p,
                formattedText: storedText,
                status: "EDITED",
                telegramMessageId: finalMsgId,
                mediaType: finalType,
                mediaUrl: finalUrl,
              }
            : p
        )
      );
      setEditingPost(null);
      setFeedback({ ok: true, text: "پیام و رسانه با موفقیت در تلگرام بروزرسانی شد." });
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
              <JalaliDateTimePicker
                value={scheduledRunAt}
                onChange={setScheduledRunAt}
                label="تاریخ و ساعت دقیق انتشار (تقویم شمسی):"
              />
            )}

            {sendMode === "recurring" && (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block font-semibold text-slate-700">
                    <span>الگوی تکرار</span>
                    <select
                      value={repeatUnit}
                      onChange={(e) => setRepeatUnit(e.target.value as RepeatScheduleUnit)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900"
                    >
                      {(Object.keys(REPEAT_UNIT_LABELS) as RepeatScheduleUnit[]).map((u) => (
                        <option key={u} value={u}>
                          {REPEAT_UNIT_LABELS[u]}
                        </option>
                      ))}
                    </select>
                  </label>

                  {(repeatUnit === "minutes" ||
                    repeatUnit === "hours" ||
                    repeatUnit === "days" ||
                    repeatUnit === "weeks") && (
                    <label className="block font-semibold text-slate-700">
                      <span>
                        {repeatUnit === "minutes"
                          ? "هر چند دقیقه؟"
                          : repeatUnit === "hours"
                            ? "هر چند ساعت؟"
                            : repeatUnit === "days"
                              ? "هر چند روز؟"
                              : "هر چند هفته؟"}
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={
                          repeatUnit === "minutes"
                            ? 43200
                            : repeatUnit === "hours"
                              ? 720
                              : repeatUnit === "days"
                                ? 365
                                : 52
                        }
                        value={repeatEvery}
                        onChange={(e) => setRepeatEvery(Math.max(1, Number(e.target.value) || 1))}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs tabular-nums"
                      />
                    </label>
                  )}

                  {repeatUnit === "daily_time" && (
                    <label className="block font-semibold text-slate-700">
                      <span>ساعت انتشار روزانه</span>
                      <input
                        type="time"
                        dir="ltr"
                        value={scheduledTime}
                        onChange={(e) => setScheduledTime(e.target.value || "09:00")}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs tabular-nums"
                      />
                    </label>
                  )}

                  {repeatUnit === "weekly_time" && (
                    <label className="block font-semibold text-slate-700">
                      <span>روز هفته (شمسی)</span>
                      <select
                        value={scheduledWeekday}
                        onChange={(e) => setScheduledWeekday(Number(e.target.value))}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900"
                      >
                        {PERSIAN_WEEKDAYS.map((wd) => (
                          <option key={wd.value} value={wd.value}>
                            {wd.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {(repeatUnit === "weekly_time" || repeatUnit === "days" || repeatUnit === "weeks") && (
                    <label className="block font-semibold text-slate-700">
                      <span>{repeatUnit === "weekly_time" ? "ساعت انتشار هفتگی" : "ساعت انتشار"}</span>
                      <input
                        type="time"
                        dir="ltr"
                        value={scheduledTime}
                        onChange={(e) => setScheduledTime(e.target.value || "09:00")}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs tabular-nums"
                      />
                    </label>
                  )}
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
              </div>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy || (!botConfigured && sendMode === "immediate") || (!rawText.trim() && !hasAttachedMedia)}
              onClick={() => void handlePublish(false)}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {sendMode === "immediate" ? <Send className="h-4 w-4" /> : <Clock className="h-4 w-4" />}
              <span>
                {busy
                  ? "در حال ثبت..."
                  : sendMode === "delay"
                    ? `ارسال با ${toPersianDigits(delayMinutes)} دقیقه تاخیر`
                    : sendMode === "once"
                      ? "ثبت انتشار زمان‌دار"
                      : sendMode === "recurring"
                        ? `ثبت ارسال تکرارشونده (${formatScheduleRecurrenceLabel({
                            kind: "recurring",
                            repeatUnit,
                            repeatEvery,
                            scheduledTime,
                            scheduledWeekday,
                          })})`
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
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowSchedulerForm((prev) => !prev);
                setSchedFeedback(null);
              }}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-700"
            >
              {showSchedulerForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              <span>{showSchedulerForm ? "بستن فرم افزودن" : "افزودن پیام زمان‌بندی‌شده"}</span>
            </button>
            <button
              type="button"
              disabled={jobsLoading}
              onClick={() => void loadScheduledJobs()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${jobsLoading ? "animate-spin" : ""}`} />
              <span>بروزرسانی صف</span>
            </button>
          </div>
        </div>

        {schedFeedback && (
          <p
            className={`mb-4 text-xs font-semibold ${
              schedFeedback.ok ? "text-emerald-700" : "text-red-600"
            }`}
          >
            {schedFeedback.text}
          </p>
        )}

        {showSchedulerForm && (
          <form
            onSubmit={handleCreateScheduledJobFromQueue}
            className="mb-5 space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900">
                درج پیام جدید در صف زمان‌بندی و ارسال تکرارشونده
              </span>
              <div className="inline-flex flex-wrap rounded-lg bg-slate-200/75 p-0.5 text-[11px] font-semibold">
                {(
                  [
                    { id: "delay", label: "با تاخیر" },
                    { id: "once", label: "زمان مشخص" },
                    { id: "recurring", label: "تکرارشونده" },
                  ] as Array<{ id: ScheduleKind; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSchedKind(opt.id)}
                    className={`rounded-md px-2.5 py-1 transition-colors ${
                      schedKind === opt.id
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Target Channels */}
            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-slate-700">
                  کانال‌های مقصد ({schedChannelIds.length} از {channels.length})
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {topicGroups.map((grp) => (
                    <button
                      key={grp.name}
                      type="button"
                      onClick={() => setSchedChannelIds(grp.channelIds)}
                      className="rounded border border-slate-200 bg-white px-2 py-0.5 font-semibold text-slate-700 hover:border-sky-500"
                    >
                      گروه {grp.name}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setSchedChannelIds(channels.map((c) => c.id))}
                    className="rounded border border-slate-200 bg-white px-2 py-0.5 font-semibold text-slate-700 hover:border-slate-400"
                  >
                    همه
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {channels.map((ch) => {
                  const checked = schedChannelIds.includes(ch.id);
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() =>
                        setSchedChannelIds((prev) =>
                          prev.includes(ch.id)
                            ? prev.length > 1
                              ? prev.filter((id) => id !== ch.id)
                              : prev
                            : [...prev, ch.id]
                        )
                      }
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                        checked
                          ? "border-sky-600 bg-white text-slate-900"
                          : "border-slate-200 bg-slate-100 text-slate-500"
                      }`}
                    >
                      <span className={checked ? "text-sky-600" : "text-slate-400"}>
                        {checked ? "✓" : "+"}
                      </span>
                      <span>{ch.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Timing fields */}
            {schedKind === "delay" && (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="flex items-center gap-2 font-semibold text-slate-700">
                  <span>تاخیر قبل از انتشار (دقیقه):</span>
                  <input
                    type="number"
                    min={1}
                    max={43200}
                    value={schedDelayMinutes}
                    onChange={(e) => setSchedDelayMinutes(Math.max(1, Number(e.target.value) || 1))}
                    className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums"
                  />
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {[5, 15, 30, 60, 180].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setSchedDelayMinutes(m)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-semibold ${
                        schedDelayMinutes === m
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

            {schedKind === "once" && (
              <JalaliDateTimePicker
                value={schedRunAt}
                onChange={setSchedRunAt}
                label="تاریخ و ساعت دقیق انتشار (تقویم شمسی):"
              />
            )}

            {schedKind === "recurring" && (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block font-semibold text-slate-700">
                    <span>الگوی تکرار</span>
                    <select
                      value={schedRepeatUnit}
                      onChange={(e) => setSchedRepeatUnit(e.target.value as RepeatScheduleUnit)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900"
                    >
                      {(Object.keys(REPEAT_UNIT_LABELS) as RepeatScheduleUnit[]).map((u) => (
                        <option key={u} value={u}>
                          {REPEAT_UNIT_LABELS[u]}
                        </option>
                      ))}
                    </select>
                  </label>

                  {(schedRepeatUnit === "minutes" ||
                    schedRepeatUnit === "hours" ||
                    schedRepeatUnit === "days" ||
                    schedRepeatUnit === "weeks") && (
                    <label className="block font-semibold text-slate-700">
                      <span>
                        {schedRepeatUnit === "minutes"
                          ? "هر چند دقیقه؟"
                          : schedRepeatUnit === "hours"
                            ? "هر چند ساعت؟"
                            : schedRepeatUnit === "days"
                              ? "هر چند روز؟"
                              : "هر چند هفته؟"}
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={
                          schedRepeatUnit === "minutes"
                            ? 43200
                            : schedRepeatUnit === "hours"
                              ? 720
                              : schedRepeatUnit === "days"
                                ? 365
                                : 52
                        }
                        value={schedRepeatEvery}
                        onChange={(e) =>
                          setSchedRepeatEvery(Math.max(1, Number(e.target.value) || 1))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs tabular-nums"
                      />
                    </label>
                  )}

                  {schedRepeatUnit === "daily_time" && (
                    <label className="block font-semibold text-slate-700">
                      <span>ساعت انتشار روزانه</span>
                      <input
                        type="time"
                        dir="ltr"
                        value={schedScheduledTime}
                        onChange={(e) => setSchedScheduledTime(e.target.value || "09:00")}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs tabular-nums"
                      />
                    </label>
                  )}

                  {schedRepeatUnit === "weekly_time" && (
                    <label className="block font-semibold text-slate-700">
                      <span>روز هفته (شمسی)</span>
                      <select
                        value={schedScheduledWeekday}
                        onChange={(e) => setSchedScheduledWeekday(Number(e.target.value))}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900"
                      >
                        {PERSIAN_WEEKDAYS.map((wd) => (
                          <option key={wd.value} value={wd.value}>
                            {wd.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {(schedRepeatUnit === "weekly_time" ||
                    schedRepeatUnit === "days" ||
                    schedRepeatUnit === "weeks") && (
                    <label className="block font-semibold text-slate-700">
                      <span>
                        {schedRepeatUnit === "weekly_time" ? "ساعت انتشار هفتگی" : "ساعت انتشار"}
                      </span>
                      <input
                        type="time"
                        dir="ltr"
                        value={schedScheduledTime}
                        onChange={(e) => setSchedScheduledTime(e.target.value || "09:00")}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs tabular-nums"
                      />
                    </label>
                  )}
                  <label className="block font-semibold text-slate-700">
                    <span>سقف دفعات تکرار (خالی = نامحدود)</span>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={schedMaxRuns}
                      onChange={(e) => setSchedMaxRuns(e.target.value)}
                      placeholder="مثلاً 10"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs tabular-nums"
                    />
                  </label>
                </div>
              </div>
            )}

            <textarea
              rows={4}
              maxLength={4096}
              value={schedRawText}
              onChange={(e) => setSchedRawText(e.target.value)}
              placeholder="متن پیام یا کپشن را بنویسید (خط اول به‌عنوان تیتر بولد می‌شود و قواعد کانال خودکار اعمال می‌گردند)..."
              className="w-full rounded-lg border border-slate-300 bg-white p-3 text-xs leading-6 text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
            />

            {/* Optional Media for Scheduled Post */}
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={schedFileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/quicktime"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleSelectSchedMediaFile(file);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => schedFileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ImagePlus className="h-3.5 w-3.5 text-sky-600" />
                <span>ضمیمه عکس یا فیلم</span>
              </button>
              {schedMediaData ? (
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs">
                  <span className="truncate font-semibold text-slate-800">
                    {schedMediaName || (schedMediaType === "video" ? "ویدیو" : "تصویر")}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSchedMediaData("");
                      setSchedMediaType(null);
                      setSchedMediaName("");
                    }}
                    className="text-red-600 hover:text-red-700"
                    title="حذف ضمیمه"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <input
                  type="url"
                  dir="ltr"
                  value={schedMediaUrlInput}
                  onChange={(e) => setSchedMediaUrlInput(e.target.value)}
                  placeholder="یا نشانی مستقیم عکس/ویدیو (https://...)"
                  className="min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-800 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={schedBoldFirstLine}
                  onChange={(e) => setSchedBoldFirstLine(e.target.checked)}
                  className="h-4 w-4 accent-sky-600"
                />
                <span>بولد کردن خودکار خط اول (تیتر)</span>
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowSchedulerForm(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={schedBusy || (!schedRawText.trim() && !schedEffectiveMediaUrl)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  <Clock className="h-3.5 w-3.5" />
                  <span>{schedBusy ? "در حال ثبت..." : "ثبت در صف زمان‌بندی"}</span>
                </button>
              </div>
            </div>
          </form>
        )}

        {scheduledJobs.length === 0 ? (
          <div className="py-6 text-center">
            <p className="text-xs text-slate-500">
              هیچ پیام زمان‌بندی‌شده یا تکرارشونده‌ای در صف نیست.
            </p>
            {!showSchedulerForm && (
              <button
                type="button"
                onClick={() => setShowSchedulerForm(true)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-4 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>درج اولین پیام زمان‌بندی‌شده / تکرارشونده</span>
              </button>
            )}
          </div>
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
                      {formatScheduleRecurrenceLabel(job)}
                      <div className="font-mono text-[11px] tabular-nums text-slate-400">
                        اجرا: {toPersianDigits(job.runCount)}
                        {job.maxRuns ? ` / ${toPersianDigits(job.maxRuns)}` : ""}
                      </div>
                    </td>
                    <td className="py-3 pr-3 tabular-nums text-slate-700">
                      {formatJalaliDateShortFa(job.nextRunAt)}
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

      {/* Collapsible Exclusive Content, Hijri Morning Date & Story Card Studio */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <button
          type="button"
          onClick={() => setShowContentTools((prev) => !prev)}
          className="flex w-full items-center justify-between px-6 py-4 text-right"
        >
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              ابزارهای محتوای اختصاصی و استوری خبری
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              قالب‌بندی ۴حالته خبر، سرخط تاریخ هجری صبحگاهی و ساخت کارت استوری بدون نیاز به AI
            </p>
          </div>
          <span className="text-xs font-semibold text-sky-700">
            {showContentTools ? "بستن ابزارها" : "باز کردن ابزارها"}
          </span>
        </button>
        {showContentTools && (
          <div className="border-t border-slate-100 p-4">
            <ContentToolsCard
              workspaceName={activeChannel?.name || botName}
              defaultSignature={defaultSignature}
            />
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
                        <div className="flex items-center gap-2.5">
                          {post.mediaType === "photo" && post.mediaUrl ? (
                            <img
                              src={post.mediaUrl}
                              alt="پیش‌نمایش تصویر"
                              referrerPolicy="no-referrer"
                              className="h-9 w-12 shrink-0 rounded border border-slate-200 object-cover"
                            />
                          ) : post.mediaType === "video" ? (
                            <div className="flex h-9 w-12 shrink-0 items-center justify-center rounded border border-slate-200 bg-slate-100 text-slate-600">
                              <Video className="h-4 w-4" />
                            </div>
                          ) : null}
                          <div className="min-w-0">
                            <p className="truncate text-slate-700">
                              {post.mediaType === "photo" ? "عکس · " : post.mediaType === "video" ? "ویدیو · " : ""}
                              {post.formattedText}
                            </p>
                            {post.errorMessage && (
                              <p className="mt-0.5 truncate text-xs text-red-600">{post.errorMessage}</p>
                            )}
                          </div>
                        </div>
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
                                const initType =
                                  post.mediaType === "photo" || post.mediaType === "video"
                                    ? post.mediaType
                                    : null;
                                const initUrl = post.mediaUrl || "";
                                setEditingPost(post);
                                setEditText(
                                  post.formattedText === "[تصویر ارسالی]" ||
                                    post.formattedText === "[ویدیوی ارسالی]"
                                    ? ""
                                    : post.formattedText
                                );
                                setEditMediaType(initType);
                                setEditMediaData(initUrl);
                                setEditMediaUrlInput("");
                                setEditMediaName("");
                                setEditMediaChanged(false);
                                setEditMediaRemoved(false);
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

      {/* Edit post modal (with photo/video preview & media editing) */}
      {editingPost && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center overflow-y-auto bg-slate-950/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="my-auto w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6">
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

            {/* Media Preview & Editor */}
            <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  محتوای عکس یا ویدیو پیام
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={editFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/quicktime"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleSelectEditMediaFile(file);
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => editFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <ImagePlus className="h-3.5 w-3.5 text-sky-600" />
                    <span>{hasEditMedia ? "تغییر عکس یا فیلم" : "افزودن عکس یا فیلم"}</span>
                  </button>
                  {hasEditMedia && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditMediaRemoved(true);
                        setEditMediaChanged(true);
                        setEditMediaData("");
                        setEditMediaUrlInput("");
                        setEditMediaType(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>حذف رسانه</span>
                    </button>
                  )}
                  {(editMediaRemoved || editMediaChanged) && editingPost.mediaUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditMediaRemoved(false);
                        setEditMediaChanged(false);
                        setEditMediaData(editingPost.mediaUrl || "");
                        setEditMediaType(
                          editingPost.mediaType === "photo" || editingPost.mediaType === "video"
                            ? editingPost.mediaType
                            : null
                        );
                        setEditMediaUrlInput("");
                        setEditMediaName("");
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      بازگردانی رسانه قبلی
                    </button>
                  )}
                </div>
              </div>

              {!editMediaData && (
                <input
                  type="url"
                  dir="ltr"
                  value={editMediaUrlInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setEditMediaUrlInput(val);
                    setEditMediaRemoved(false);
                    setEditMediaChanged(Boolean(val.trim()));
                  }}
                  placeholder="یا نشانی مستقیم عکس/ویدیو جدید (https://...)"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-800 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
                />
              )}

              {hasEditMedia && editPreviewMediaUrl && (
                <div className="overflow-hidden rounded-lg border border-slate-200 bg-white p-2">
                  {effectiveEditMediaType === "video" ? (
                    <video
                      src={editPreviewMediaUrl}
                      controls
                      className="max-h-56 w-full rounded bg-slate-950 object-contain"
                    />
                  ) : (
                    <img
                      src={editPreviewMediaUrl}
                      alt="پیش‌نمایش عکس پیام"
                      referrerPolicy="no-referrer"
                      className="max-h-56 w-full rounded bg-slate-100 object-contain"
                    />
                  )}
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>
                      {effectiveEditMediaType === "video" ? "ویدیو" : "تصویر"}
                      {editMediaName ? ` · ${editMediaName}` : ""}
                    </span>
                    {editMediaChanged && (
                      <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          checked={editApplyWatermark}
                          onChange={(e) => setEditApplyWatermark(e.target.checked)}
                          className="h-3.5 w-3.5 accent-sky-600"
                        />
                        <span>اعمال واترمارک کانال</span>
                      </label>
                    )}
                  </div>
                </div>
              )}
            </div>

            <textarea
              rows={6}
              maxLength={hasEditMedia ? 1024 : 4096}
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              placeholder={
                hasEditMedia
                  ? "کپشن پیام (حداکثر ۱۰۲۴ کاراکتر در تلگرام)..."
                  : "متن پیام را ویرایش کنید..."
              }
              className="mt-3 w-full rounded-lg border border-slate-300 p-3 text-sm leading-7 focus:border-sky-600 focus:outline-none"
            />
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
              <span>
                {hasEditMedia
                  ? "کپشن همراه با عکس/ویدیو در تلگرام تا ۱۰۲۴ کاراکتر پشتیبانی می‌شود."
                  : "تگ‌های HTML تلگرام (<b>، <i>، <a>) پشتیبانی می‌شوند."}
              </span>
              <span className="font-mono tabular-nums">
                {editText.length} / {hasEditMedia ? 1024 : 4096}
              </span>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingPost(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                انصراف
              </button>
              {editingPost.status === "DRAFT" ? (
                <>
                  <button
                    type="button"
                    disabled={busy || (!editText.trim() && !hasEditMedia)}
                    onClick={() => void handleSaveEdit(false)}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                  >
                    {busy ? "در حال ذخیره..." : "ذخیره پیش‌نویس"}
                  </button>
                  {botConfigured && (
                    <button
                      type="button"
                      disabled={busy || (!editText.trim() && !hasEditMedia)}
                      onClick={() => void handleSaveEdit(true)}
                      className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                    >
                      {busy ? "در حال ارسال..." : "ذخیره و انتشار در تلگرام"}
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  disabled={busy || (!editText.trim() && !hasEditMedia)}
                  onClick={() => void handleSaveEdit(false)}
                  className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  {busy ? "در حال بروزرسانی..." : "ذخیره و بروزرسانی در تلگرام"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
