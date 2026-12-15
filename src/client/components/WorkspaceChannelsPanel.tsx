import {
  AlertTriangle,
  CheckCircle2,
  Link2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Shuffle,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import {
  CHANNEL_FONT_LABELS,
  collectChannelGroups,
  DEFAULT_SAMPLE_CAPTION,
  DEFAULT_TOPIC_GROUP_PRESETS,
  DOMESTIC_GUIDE_MAP,
  DOMESTIC_MESSENGERS,
  formatCaption,
  getChannelsForGroup,
  isValidTelegramChatId,
  isValidWatermarkImageUrl,
  matchTopicRouting,
  MEDIA_POSITION_LABELS,
  MESSENGER_META,
  NAMED_RULE_META,
  normalizeRoutingKeywordList,
  normalizeTopicGroupList,
  normalizeTopicGroupName,
  QUEUE_MODE_LABELS,
  SIGNATURE_POSITION_LABELS,
  SOCIAL_GUIDE_MAP,
  SOCIAL_PLATFORMS,
  TOPIC_GROUP_KEYWORD_PRESETS,
  TOPIC_ROUTING_MODE_LABELS,
  TOPIC_ROUTING_SAMPLE_TEXTS,
  WATERMARK_POSITION_LABELS,
  type ChannelConfig,
  type ChannelFontPreset,
  type DomesticMessengerKey,
  type ExtendedMessengerKey,
  type ForumTopicBinding,
  type ForumTopicTargetType,
  type MediaPosition,
  type NamedRuleKey,
  type QueueMode,
  type RemovalScope,
  type SignaturePosition,
  type SocialPlatformKey,
  type TopicRoutingMode,
  type WatermarkMode,
  type WatermarkPosition,
} from "../../shared/studio";
import { authedFetch } from "../firebase";
import {
  createWorkspaceChannel,
  deleteWorkspaceChannel,
  saveWorkspaceChannel,
} from "../firestoreService";
import { TelegramPhone } from "./TelegramPhone";

type StoredChannel = ChannelConfig & { verifiedTitle: string };

interface WorkspaceChannelsPanelProps {
  botName: string;
  botUsername: string;
  isAdmin: boolean;
  workspaceId: string;
  ownerId: string;
  maxChannels: number;
  channels: StoredChannel[];
  activeChannel: StoredChannel | null;
  onSelectChannel: (id: string) => void;
  onChannelsChange: (next: StoredChannel[]) => void | Promise<boolean>;
  defaultSignature: string;
  botConfigured: boolean;
  relaysConfigured: Record<DomesticMessengerKey, boolean>;
  socialConfigured?: Record<SocialPlatformKey, boolean>;
  onGoToMessengerGuide: () => void;
  platformModules: Record<"rubika" | "bale" | "eitaa" | "soroush" | "igap" | "transfer_bots", boolean>;
  socialModules?: Record<SocialPlatformKey, boolean>;
  topicForumBindings: ForumTopicBinding[];
  onForumBindingsChange: (next: ForumTopicBinding[]) => Promise<boolean> | void;
  defaultRoutingMode?: TopicRoutingMode;
  onDefaultRoutingModeChange?: (mode: TopicRoutingMode) => Promise<void> | void;
}

const RULE_KEYS: NamedRuleKey[] = [
  "telegramIds",
  "hashtags",
  "internalLinks",
  "externalLinks",
  "internalHyperlinks",
  "externalHyperlinks",
];

const QUEUE_MODES: QueueMode[] = ["IMMEDIATE", "SCHEDULED", "RECURRING", "DRAFT"];
const WM_POSITIONS: WatermarkPosition[] = [
  "top-right",
  "top-left",
  "center",
  "bottom-right",
  "bottom-left",
  "random",
];

const FONT_PRESETS: ChannelFontPreset[] = ["default", "vazirmatn_bold", "vazirmatn_medium", "mono"];

async function compressWatermarkImageFile(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("فقط فایل تصویری (ترجیحاً PNG شفاف) مجاز است.");
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error("حجم فایل انتخاب‌شده نباید بیشتر از ۸ مگابایت باشد.");
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("خواندن فایل تصویر ناموفق بود."));
      el.src = objectUrl;
    });

    const maxSizes = [280, 210, 160, 120, 88];
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("مرورگر امکان پردازش تصویر را ندارد.");
    }

    for (const maxSide of maxSizes) {
      const ratio = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
      const width = Math.max(1, Math.round((img.width || maxSide) * ratio));
      const height = Math.max(1, Math.round((img.height || maxSide) * ratio));
      canvas.width = width;
      canvas.height = height;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      const pngUrl = canvas.toDataURL("image/png");
      if (pngUrl.length <= 75_000) {
        return pngUrl;
      }
      const webpUrl = canvas.toDataURL("image/webp", 0.82);
      if (webpUrl.startsWith("data:image/webp;base64,") && webpUrl.length <= 75_000) {
        return webpUrl;
      }
    }
    throw new Error("حجم تصویر واترمارک پس از فشرده‌سازی هنوز بالاست؛ لطفاً PNG سبک‌تری انتخاب کنید.");
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const WorkspaceChannelsPanel: React.FC<WorkspaceChannelsPanelProps> = ({
  botName,
  botUsername,
  isAdmin,
  workspaceId,
  ownerId,
  maxChannels,
  channels,
  activeChannel,
  onSelectChannel,
  onChannelsChange,
  defaultSignature,
  botConfigured,
  relaysConfigured,
  socialConfigured,
  onGoToMessengerGuide,
  platformModules,
  socialModules,
  topicForumBindings,
  onForumBindingsChange,
  defaultRoutingMode = "auto",
  onDefaultRoutingModeChange,
}) => {
  const [newName, setNewName] = useState("");
  const [newChatId, setNewChatId] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [verifiedInfo, setVerifiedInfo] = useState<{
    title: string;
    isAdmin: boolean;
    botStatus: string;
  } | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState<StoredChannel | null>(activeChannel);
  const [previewMessenger, setPreviewMessenger] = useState<ExtendedMessengerKey>("telegram");
  const [watermarkError, setWatermarkError] = useState<string | null>(null);
  const [watermarkRandomSeed, setWatermarkRandomSeed] = useState(0);
  const [customGroupInput, setCustomGroupInput] = useState("");
  const [keywordsInput, setKeywordsInput] = useState(
    (activeChannel?.routingKeywords ?? []).join("، ")
  );
  const [matrixGroupEdits, setMatrixGroupEdits] = useState<Record<string, string[]>>({});
  const [matrixSaving, setMatrixSaving] = useState(false);
  const [matrixNotice, setMatrixNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [routingModeSaving, setRoutingModeSaving] = useState(false);

  const [forumGroupChatId, setForumGroupChatId] = useState(() => topicForumBindings[0]?.chatId ?? "");
  const [forumOnlyMissing, setForumOnlyMissing] = useState(true);
  const [forumSetupBusy, setForumSetupBusy] = useState(false);
  const [forumSetupResult, setForumSetupResult] = useState<{
    ok: boolean;
    message: string;
    steps?: string[];
    summaryLines?: string[];
  } | null>(null);

  const [inspectBusy, setInspectBusy] = useState(false);
  const [inspectResult, setInspectResult] = useState<{
    ok: boolean;
    error?: string;
    chatId?: string;
    chatTitle?: string;
    isForum?: boolean;
    botUsername?: string;
    canReadAllGroupMessages?: boolean;
    botStatus?: string;
    isAdmin?: boolean;
    canManageTopics?: boolean;
    warnings?: string[];
  } | null>(null);

  const [reportTestBusy, setReportTestBusy] = useState(false);
  const [reportTestNotice, setReportTestNotice] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  const [singleCreateOpen, setSingleCreateOpen] = useState(false);
  const [singleCreateTitle, setSingleCreateTitle] = useState("");
  const [singleCreateType, setSingleCreateType] = useState<ForumTopicTargetType>("group");
  const [singleCreateGroup, setSingleCreateGroup] = useState("سیاسی");
  const [singleCreateChannelId, setSingleCreateChannelId] = useState(() => channels[0]?.id ?? "");
  const [singleCreateBusy, setSingleCreateBusy] = useState(false);
  const [singleCreateNotice, setSingleCreateNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // Manual & Edit Forum Topic Binding state
  const [showManualBindForm, setShowManualBindForm] = useState(false);
  const [manualBindChatId, setManualBindChatId] = useState(
    () => topicForumBindings[0]?.chatId ?? ""
  );
  const [manualBindChatTitle, setManualBindChatTitle] = useState(
    () => topicForumBindings[0]?.chatTitle ?? ""
  );
  const [manualBindThreadId, setManualBindThreadId] = useState("0");
  const [manualBindTopicTitle, setManualBindTopicTitle] = useState("");
  const [manualBindTargetType, setManualBindTargetType] = useState<ForumTopicTargetType>("group");
  const [manualBindGroupName, setManualBindGroupName] = useState("سیاسی");
  const [manualBindChannelId, setManualBindChannelId] = useState(() => channels[0]?.id ?? "");
  const [manualBindNotice, setManualBindNotice] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [manualBindSaving, setManualBindSaving] = useState(false);
  const [testingBindingId, setTestingBindingId] = useState<string | null>(null);

  const [editingBindingId, setEditingBindingId] = useState<string | null>(null);
  const [editBindDraft, setEditBindDraft] = useState<{
    chatId: string;
    chatTitle: string;
    threadId: string;
    topicTitle: string;
    targetType: ForumTopicTargetType;
    groupName: string;
    targetChannelId: string;
    renameInTelegram: boolean;
  } | null>(null);

  // Live Smart Routing Simulator & Test Dispatch state
  const [routingTestText, setRoutingTestText] = useState(
    TOPIC_ROUTING_SAMPLE_TEXTS[0]?.text ?? ""
  );
  const [routingTestBusy, setRoutingTestBusy] = useState(false);
  const [routingTestFeedback, setRoutingTestFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // Custom rule creator state
  const [newRuleLabel, setNewRuleLabel] = useState("");
  const [newRulePattern, setNewRulePattern] = useState("");
  const [newRuleScope, setNewRuleScope] = useState<RemovalScope>("line");
  const [newRuleRegex, setNewRuleRegex] = useState(false);

  useEffect(() => {
    setDraft(activeChannel);
    setKeywordsInput((activeChannel?.routingKeywords ?? []).join("، "));
    setCustomGroupInput("");
    setSaveNotice(null);
    setWatermarkError(null);
  }, [activeChannel]);

  useEffect(() => {
    if (topicForumBindings.length > 0) {
      if (!forumGroupChatId.trim()) {
        setForumGroupChatId(topicForumBindings[0].chatId);
      }
      if (!manualBindChatId.trim()) {
        setManualBindChatId(topicForumBindings[0].chatId);
        setManualBindChatTitle(topicForumBindings[0].chatTitle);
      }
    }
  }, [topicForumBindings, forumGroupChatId, manualBindChatId]);

  useEffect(() => {
    if (!manualBindChannelId && channels[0]?.id) {
      setManualBindChannelId(channels[0].id);
    }
    if (!singleCreateChannelId && channels[0]?.id) {
      setSingleCreateChannelId(channels[0].id);
    }
  }, [channels, manualBindChannelId, singleCreateChannelId]);

  useEffect(() => {
    const initial: Record<string, string[]> = {};
    for (const ch of channels) {
      initial[ch.id] = normalizeTopicGroupList(ch.topicGroups);
    }
    setMatrixGroupEdits(initial);
  }, [channels]);

  const availableGroupOptions = useMemo(() => {
    const set = new Map<string, string>();
    for (const preset of DEFAULT_TOPIC_GROUP_PRESETS) {
      set.set(preset.toLowerCase(), preset);
    }
    for (const summary of collectChannelGroups(channels)) {
      set.set(summary.name.toLowerCase(), summary.name);
    }
    for (const grp of normalizeTopicGroupList(draft?.topicGroups)) {
      set.set(grp.toLowerCase(), grp);
    }
    return Array.from(set.values());
  }, [channels, draft?.topicGroups]);

  // Live channels snapshot including unsaved draft edits so routing simulator reflects changes immediately
  const liveChannelsSnapshot = useMemo(() => {
    if (!draft) return channels;
    return channels.map((c) => (c.id === draft.id ? draft : c));
  }, [channels, draft]);

  const liveGroupSummaries = useMemo(
    () => collectChannelGroups(liveChannelsSnapshot),
    [liveChannelsSnapshot]
  );

  const liveRoutingPreview = useMemo(() => {
    const clean = routingTestText.trim();
    const matched = matchTopicRouting({
      rawText: clean,
      channels: liveChannelsSnapshot,
    });
    const fallbackDefaults = liveChannelsSnapshot.filter((c) => c.isDefault);
    const effectiveTargets =
      matched.channels.length > 0
        ? matched.channels
        : fallbackDefaults.length > 0
          ? fallbackDefaults
          : liveChannelsSnapshot.slice(0, 1);
    return {
      match: matched,
      effectiveTargets,
      usedFallbackDefaults: matched.channels.length === 0,
    };
  }, [routingTestText, liveChannelsSnapshot]);

  const toggleDraftGroup = (groupName: string) => {
    if (!draft) return;
    const clean = normalizeTopicGroupName(groupName);
    if (!clean) return;
    const current = normalizeTopicGroupList(draft.topicGroups);
    const exists = current.some((g) => g.toLowerCase() === clean.toLowerCase());
    const next = exists
      ? current.filter((g) => g.toLowerCase() !== clean.toLowerCase())
      : normalizeTopicGroupList([...current, clean]);
    setDraft({ ...draft, topicGroups: next });
  };

  const handleAddCustomGroup = () => {
    if (!draft) return;
    const clean = normalizeTopicGroupName(customGroupInput);
    if (!clean) return;
    const next = normalizeTopicGroupList([...(draft.topicGroups ?? []), clean]);
    setDraft({ ...draft, topicGroups: next });
    setCustomGroupInput("");
  };

  const handleAddCustomRule = () => {
    if (!draft) return;
    const pattern = newRulePattern.trim().slice(0, 160);
    if (!pattern) return;
    if (draft.cleanup.customRules.length >= 20) return;
    setDraft({
      ...draft,
      cleanup: {
        ...draft.cleanup,
        customRules: [
          ...draft.cleanup.customRules,
          {
            id: `cr-${Date.now().toString(36)}`,
            label: newRuleLabel.trim().slice(0, 60) || pattern.slice(0, 30),
            pattern,
            isRegex: newRuleRegex,
            scope: newRuleScope,
            enabled: true,
          },
        ],
      },
    });
    setNewRuleLabel("");
    setNewRulePattern("");
    setNewRuleRegex(false);
  };

  const handleVerifyNewChat = async () => {
    setAddError(null);
    setVerifiedInfo(null);
    const clean = newChatId.trim();
    if (!isValidTelegramChatId(clean)) {
      setAddError("شناسه کانال معتبر نیست. مثال: @my_channel یا -1001234567890");
      return;
    }
    setVerifying(true);
    try {
      const res = await authedFetch("/api/telegram/verify-chat", {
        method: "POST",
        body: JSON.stringify({ chatId: clean }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        chat?: { title: string; isAdmin: boolean; botStatus: string };
        error?: string;
      };
      if (res.ok && data.ok && data.chat) {
        setVerifiedInfo(data.chat);
        if (!newName.trim()) {
          setNewName(data.chat.title.slice(0, 100));
        }
      } else {
        setAddError(data.error || "بررسی کانال در تلگرام ناموفق بود.");
      }
    } finally {
      setVerifying(false);
    }
  };

  const handleAddChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    if (channels.length >= maxChannels) {
      setAddError(`سقف پلن فعلی شما ${maxChannels} کانال است. برای افزودن بیشتر پلن را ارتقا دهید.`);
      return;
    }
    const cleanName = newName.trim();
    const cleanChatId = newChatId.trim();
    if (!cleanName) {
      setAddError("نام کانال را وارد کنید.");
      return;
    }
    if (!isValidTelegramChatId(cleanChatId)) {
      setAddError("شناسه کانال باید با @ (حداقل ۵ کاراکتر) یا عدد شناسه تلگرام (-100...) باشد.");
      return;
    }

    setSaving(true);
    try {
      const created = await createWorkspaceChannel(workspaceId, ownerId, {
        name: cleanName,
        chatId: cleanChatId,
        isDefault: channels.length === 0,
        verifiedTitle: verifiedInfo?.isAdmin ? verifiedInfo.title : "",
      });
      const next = [...channels, created];
      onChannelsChange(next);
      onSelectChannel(created.id);
      setNewName("");
      setNewChatId("");
      setVerifiedInfo(null);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!draft) return;
    if (!isValidTelegramChatId(draft.chatId)) {
      setSaveNotice("شناسه چت کانال نامعتبر است.");
      return;
    }
    setSaving(true);
    setSaveNotice(null);
    try {
      await saveWorkspaceChannel(workspaceId, draft);
      const synced = await onChannelsChange(channels.map((c) => (c.id === draft.id ? draft : c)));
      setSaveNotice(
        isAdmin && synced
          ? "تنظیمات کانال ذخیره و با ربات زنده همگام شد."
          : "تنظیمات کانال با موفقیت در فضای کاری ذخیره شد."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (ch: StoredChannel) => {
    setSaving(true);
    try {
      await deleteWorkspaceChannel(workspaceId, ch.id);
      const remaining = channels.filter((c) => c.id !== ch.id);
      onChannelsChange(remaining);
      if (activeChannel?.id === ch.id) {
        onSelectChannel(remaining[0]?.id ?? "");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAutoSetupForumTopics = async (e: React.FormEvent) => {
    e.preventDefault();
    setForumSetupResult(null);
    const cleanChatId = forumGroupChatId.trim();
    if (!isValidTelegramChatId(cleanChatId)) {
      setForumSetupResult({
        ok: false,
        message: "شناسه گروه تلگرام معتبر نیست. مثال: -1001234567890 یا @group_username",
      });
      return;
    }

    setForumSetupBusy(true);
    try {
      const res = await authedFetch("/api/telegram/forum/setup-topics", {
        method: "POST",
        body: JSON.stringify({ chatId: cleanChatId, onlyMissing: forumOnlyMissing }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        steps?: string[];
        chatTitle?: string;
        createdCount?: number;
        skippedCount?: number;
        summaryLines?: string[];
        bindings?: ForumTopicBinding[];
      };

      if (!res.ok || !data.ok) {
        setForumSetupResult({
          ok: false,
          message: data.error || "ساخت خودکار تاپیک‌ها انجام نشد.",
          steps: data.steps,
        });
        return;
      }

      if (Array.isArray(data.bindings)) {
        await onForumBindingsChange(data.bindings);
      }
      setForumSetupResult({
        ok: true,
        message: `گروه «${data.chatTitle || cleanChatId}» آماده شد: ${data.createdCount ?? 0} تاپیک ساخته شد (${data.skippedCount ?? 0} مورد از قبل متصل بود).`,
        summaryLines: data.summaryLines,
      });
    } catch {
      setForumSetupResult({
        ok: false,
        message: "ارتباط با سرور برای ساخت تاپیک‌ها برقرار نشد.",
      });
    } finally {
      setForumSetupBusy(false);
    }
  };

  const handleSaveManualBinding = async (e: React.FormEvent) => {
    e.preventDefault();
    setManualBindNotice(null);
    const cleanChatId = (manualBindChatId || forumGroupChatId).trim();
    if (!isValidTelegramChatId(cleanChatId)) {
      setManualBindNotice({
        ok: false,
        text: "شناسه گروه تلگرام معتبر نیست. مثال: -1001234567890",
      });
      return;
    }
    const parsedThread = Number.parseInt(manualBindThreadId.trim() || "0", 10);
    const threadId = Number.isFinite(parsedThread) && parsedThread >= 0 ? parsedThread : 0;

    let groupName = normalizeTopicGroupName(manualBindGroupName);
    let targetChannelId: string | undefined;
    if (manualBindTargetType === "reports") {
      groupName = "گزارشات ربات";
    } else if (manualBindTargetType === "channel") {
      const targetCh = channels.find((c) => c.id === manualBindChannelId);
      if (!targetCh) {
        setManualBindNotice({ ok: false, text: "لطفاً کانال مقصد را انتخاب کنید." });
        return;
      }
      groupName = targetCh.name.slice(0, 40);
      targetChannelId = targetCh.id;
    } else if (!groupName) {
      setManualBindNotice({ ok: false, text: "نام دسته موضوعی را وارد کنید." });
      return;
    }

    const topicTitle =
      manualBindTopicTitle.trim() ||
      (threadId > 0
        ? manualBindTargetType === "channel"
          ? `📣 ${groupName}`
          : manualBindTargetType === "reports"
            ? "🩺 گزارشات و باگ‌های ربات"
            : `📡 ارسال به کانال‌های ${groupName}`
        : "گفت‌وگوی عمومی گروه");

    const newItem: ForumTopicBinding = {
      id: `ft-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      chatId: cleanChatId,
      chatTitle: (manualBindChatTitle.trim() || cleanChatId).slice(0, 100),
      threadId,
      topicTitle: topicTitle.slice(0, 80),
      groupName,
      targetType: manualBindTargetType,
      ...(targetChannelId ? { targetChannelId } : {}),
    };

    const filtered = topicForumBindings.filter(
      (b) => !(b.chatId.trim() === cleanChatId && Number(b.threadId || 0) === threadId)
    );
    setManualBindSaving(true);
    try {
      await onForumBindingsChange([...filtered, newItem].slice(0, 80));
      setManualBindNotice({
        ok: true,
        text: `تاپیک «${topicTitle}» (#${threadId}) ذخیره و متصل شد.`,
      });
      setManualBindTopicTitle("");
      setShowManualBindForm(false);
    } finally {
      setManualBindSaving(false);
    }
  };

  const handleToggleMatrixGroup = (channelId: string, grp: string) => {
    const clean = normalizeTopicGroupName(grp);
    if (!clean) return;
    setMatrixNotice(null);
    setMatrixGroupEdits((prev) => {
      const curr = prev[channelId] ?? [];
      const exists = curr.some((g) => g.toLowerCase() === clean.toLowerCase());
      const next = exists
        ? curr.filter((g) => g.toLowerCase() !== clean.toLowerCase())
        : normalizeTopicGroupList([...curr, clean]);
      if (draft?.id === channelId) {
        setDraft({ ...draft, topicGroups: next });
      }
      return { ...prev, [channelId]: next };
    });
  };

  const handleSaveAllChannelCategories = async () => {
    setMatrixSaving(true);
    setMatrixNotice(null);
    try {
      const updatedList: StoredChannel[] = [];
      let changedCount = 0;
      for (const ch of channels) {
        const targetGroups = matrixGroupEdits[ch.id] ?? normalizeTopicGroupList(ch.topicGroups);
        const origGroups = normalizeTopicGroupList(ch.topicGroups);
        const changed =
          targetGroups.length !== origGroups.length ||
          targetGroups.some((g, idx) => g !== origGroups[idx]);
        if (changed) {
          const updatedCh: StoredChannel = { ...ch, topicGroups: targetGroups };
          await saveWorkspaceChannel(workspaceId, updatedCh);
          updatedList.push(updatedCh);
          changedCount += 1;
          if (draft?.id === ch.id) {
            setDraft(updatedCh);
          }
        } else {
          updatedList.push(ch);
        }
      }
      if (changedCount > 0) {
        await onChannelsChange(updatedList);
      }
      setMatrixNotice({
        ok: true,
        text:
          changedCount > 0
            ? `دسته‌بندی موضوعی ${changedCount} کانال ذخیره و با ربات همگام‌سازی شد.`
            : "همه دسته‌بندی‌ها از قبل به‌روز بودند.",
      });
    } catch {
      setMatrixNotice({ ok: false, text: "خطا هنگام ذخیره دسته‌بندی کانال‌ها." });
    } finally {
      setMatrixSaving(false);
    }
  };

  const handleInspectForumGroup = async () => {
    setInspectResult(null);
    const cleanChatId = forumGroupChatId.trim();
    if (!isValidTelegramChatId(cleanChatId)) {
      setInspectResult({
        ok: false,
        error: "شناسه گروه تلگرام معتبر نیست. مثال: -1001234567890 یا @group_username",
      });
      return;
    }
    setInspectBusy(true);
    try {
      const res = await authedFetch("/api/telegram/forum/inspect-group", {
        method: "POST",
        body: JSON.stringify({ chatId: cleanChatId }),
      });
      const data = (await res.json()) as NonNullable<typeof inspectResult>;
      setInspectResult(data);
      if (data.ok && data.chatId && !manualBindChatId.trim()) {
        setManualBindChatId(data.chatId);
        setManualBindChatTitle(data.chatTitle || data.chatId);
      }
    } catch {
      setInspectResult({ ok: false, error: "ارتباط با سرور برای بررسی گروه برقرار نشد." });
    } finally {
      setInspectBusy(false);
    }
  };

  const handleTestReportsTopic = async () => {
    setReportTestBusy(true);
    setReportTestNotice(null);
    try {
      const res = await authedFetch("/api/telegram/forum/test-report", {
        method: "POST",
      });
      const data = (await res.json()) as {
        ok?: boolean;
        targets?: number;
        sentCount?: number;
        errors?: string[];
      };
      if (res.ok && data.ok) {
        setReportTestNotice({
          ok: true,
          text: `پیام آزمایشی با موفقیت به ${data.sentCount ?? 1} تاپیک گزارشات ارسال شد.`,
        });
      } else {
        setReportTestNotice({
          ok: false,
          text:
            data.errors && data.errors.length > 0
              ? data.errors.join(" | ")
              : "ارسال به تاپیک گزارشات ناموفق بود.",
        });
      }
    } catch {
      setReportTestNotice({ ok: false, text: "خطا در تست تاپیک گزارشات." });
    } finally {
      setReportTestBusy(false);
    }
  };

  const handleCreateSingleForumTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    setSingleCreateNotice(null);
    const cleanChatId = forumGroupChatId.trim();
    if (!isValidTelegramChatId(cleanChatId)) {
      setSingleCreateNotice({
        ok: false,
        text: "ابتدا شناسه گروه (-100...) را در کادر بالا وارد کنید.",
      });
      return;
    }
    setSingleCreateBusy(true);
    try {
      const res = await authedFetch("/api/telegram/forum/create-topic", {
        method: "POST",
        body: JSON.stringify({
          chatId: cleanChatId,
          topicTitle: singleCreateTitle.trim(),
          targetType: singleCreateType,
          groupName: singleCreateGroup,
          targetChannelId: singleCreateType === "channel" ? singleCreateChannelId : undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        binding?: ForumTopicBinding;
        bindings?: ForumTopicBinding[];
      };
      if (!res.ok || !data.ok) {
        setSingleCreateNotice({ ok: false, text: data.error || "ساخت تاپیک ناموفق بود." });
        return;
      }
      if (Array.isArray(data.bindings)) {
        await onForumBindingsChange(data.bindings);
      }
      setSingleCreateTitle("");
      setSingleCreateNotice({
        ok: true,
        text: `تاپیک «${data.binding?.topicTitle || "جدید"}» (#${data.binding?.threadId ?? 0}) در تلگرام ساخته و متصل شد.`,
      });
    } catch {
      setSingleCreateNotice({ ok: false, text: "ارتباط با سرور برقرار نشد." });
    } finally {
      setSingleCreateBusy(false);
    }
  };

  const handleTestSingleTopicRow = async (b: ForumTopicBinding) => {
    setTestingBindingId(b.id);
    setManualBindNotice(null);
    try {
      const res = await authedFetch("/api/telegram/forum/test-topic", {
        method: "POST",
        body: JSON.stringify({ chatId: b.chatId, threadId: b.threadId }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; messageId?: number };
      if (res.ok && data.ok) {
        setManualBindNotice({
          ok: true,
          text: `پیام تست با موفقیت در تاپیک «${b.topicTitle}» (#${b.threadId}) ارسال شد.`,
        });
      } else {
        setManualBindNotice({
          ok: false,
          text: `خطای تاپیک «${b.topicTitle}» (#${b.threadId}): ${data.error || "ارسال ناموفق"}`,
        });
      }
    } catch {
      setManualBindNotice({ ok: false, text: "خطا در برقراری ارتباط با سرور برای تست تاپیک." });
    } finally {
      setTestingBindingId(null);
    }
  };

  const handleStartEditBinding = (b: ForumTopicBinding) => {
    setEditingBindingId(b.id);
    setEditBindDraft({
      chatId: b.chatId,
      chatTitle: b.chatTitle,
      threadId: String(b.threadId ?? 0),
      topicTitle: b.topicTitle,
      targetType: b.targetType || "group",
      groupName: b.groupName,
      targetChannelId: b.targetChannelId || channels[0]?.id || "",
      renameInTelegram: true,
    });
  };

  const handleSaveEditBinding = async (bindingId: string) => {
    if (!editBindDraft) return;
    const cleanChatId = editBindDraft.chatId.trim();
    if (!isValidTelegramChatId(cleanChatId)) {
      setManualBindNotice({ ok: false, text: "شناسه گروه تلگرام معتبر نیست." });
      return;
    }
    const parsedThread = Number.parseInt(editBindDraft.threadId.trim() || "0", 10);
    const threadId = Number.isFinite(parsedThread) && parsedThread >= 0 ? parsedThread : 0;

    let groupName = normalizeTopicGroupName(editBindDraft.groupName);
    let targetChannelId: string | undefined;
    if (editBindDraft.targetType === "reports") {
      groupName = "گزارشات ربات";
    } else if (editBindDraft.targetType === "channel") {
      const targetCh = channels.find((c) => c.id === editBindDraft.targetChannelId);
      if (!targetCh) {
        setManualBindNotice({ ok: false, text: "کانال مقصد را انتخاب کنید." });
        return;
      }
      groupName = targetCh.name.slice(0, 40);
      targetChannelId = targetCh.id;
    } else if (!groupName) {
      setManualBindNotice({ ok: false, text: "نام دسته موضوعی را وارد کنید." });
      return;
    }

    const updated: ForumTopicBinding = {
      id: bindingId,
      chatId: cleanChatId,
      chatTitle: (editBindDraft.chatTitle.trim() || cleanChatId).slice(0, 100),
      threadId,
      topicTitle: (editBindDraft.topicTitle.trim() || `تاپیک #${threadId}`).slice(0, 80),
      groupName,
      targetType: editBindDraft.targetType,
      ...(targetChannelId ? { targetChannelId } : {}),
    };

    setManualBindSaving(true);
    setManualBindNotice(null);
    try {
      if (isAdmin && botConfigured) {
        const res = await authedFetch("/api/telegram/forum/edit-topic", {
          method: "POST",
          body: JSON.stringify({
            bindingId,
            chatId: updated.chatId,
            chatTitle: updated.chatTitle,
            threadId: updated.threadId,
            topicTitle: updated.topicTitle,
            targetType: updated.targetType,
            groupName: updated.groupName,
            targetChannelId: updated.targetChannelId,
            renameInTelegram: editBindDraft.renameInTelegram && updated.threadId > 0,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          error?: string;
          warning?: string;
          bindings?: ForumTopicBinding[];
        };
        if (res.ok && data.ok && Array.isArray(data.bindings)) {
          await onForumBindingsChange(data.bindings);
          setEditingBindingId(null);
          setEditBindDraft(null);
          setManualBindNotice({
            ok: true,
            text: data.warning
              ? `اتصال «${updated.topicTitle}» ذخیره شد (${data.warning}).`
              : `اتصال «${updated.topicTitle}» ذخیره و در تلگرام/ربات اعمال شد.`,
          });
          return;
        }
      }

      const nextList = topicForumBindings
        .filter(
          (item) =>
            item.id === bindingId ||
            !(item.chatId.trim() === cleanChatId && Number(item.threadId || 0) === threadId)
        )
        .map((item) => (item.id === bindingId ? updated : item));

      await onForumBindingsChange(nextList);
      setEditingBindingId(null);
      setEditBindDraft(null);
      setManualBindNotice({
        ok: true,
        text: `تغییرات اتصال «${updated.topicTitle}» ذخیره شد.`,
      });
    } finally {
      setManualBindSaving(false);
    }
  };

  const handleApplyKeywordPreset = (presetGroup: string) => {
    if (!draft) return;
    const presetWords = TOPIC_GROUP_KEYWORD_PRESETS[presetGroup] ?? [];
    if (presetWords.length === 0) return;
    const merged = normalizeRoutingKeywordList([
      ...(draft.routingKeywords ?? []),
      ...presetWords,
    ]);
    setDraft({ ...draft, routingKeywords: merged });
    setKeywordsInput(merged.join("، "));
  };

  const handleRemoveKeywordChip = (kw: string) => {
    if (!draft) return;
    const next = (draft.routingKeywords ?? []).filter((k) => k !== kw);
    setDraft({ ...draft, routingKeywords: next });
    setKeywordsInput(next.join("، "));
  };

  const handleExecuteSmartRoutingTest = async () => {
    const clean = routingTestText.trim();
    if (!clean) {
      setRoutingTestFeedback({ ok: false, text: "ابتدا یک متن نمونه وارد کنید." });
      return;
    }
    if (!botConfigured) {
      setRoutingTestFeedback({
        ok: false,
        text: "توکن ربات تلگرام (TELEGRAM_BOT_TOKEN) هنوز روی سرور تنظیم نشده است.",
      });
      return;
    }
    const targets = liveRoutingPreview.effectiveTargets;
    if (targets.length === 0) {
      setRoutingTestFeedback({ ok: false, text: "هیچ کانالی برای ارسال یافت نشد." });
      return;
    }

    setRoutingTestBusy(true);
    setRoutingTestFeedback(null);
    try {
      const effectiveRaw = liveRoutingPreview.match.cleanedText.trim() || clean;
      const payloadTargets = targets.map((ch) => {
        const fmt = formatCaption({
          rawText: effectiveRaw,
          channel: ch,
          defaultChannelSignature: defaultSignature,
          messenger: "telegram",
          hasMedia: false,
        });
        return {
          channelId: ch.id,
          chatId: ch.chatId,
          text: fmt.output.trim() || effectiveRaw,
          rawText: effectiveRaw,
          parseMode: fmt.parseMode,
          mediaPosition: ch.mediaPosition || "top",
          boldFirstLine: ch.boldFirstLine !== false,
          disableNotification: Boolean(ch.silentMode),
          disableWebPagePreview: Boolean(ch.disableWebPagePreview),
        };
      });

      const res = await authedFetch("/api/telegram/publish-batch", {
        method: "POST",
        body: JSON.stringify({ targets: payloadTargets }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        results?: Array<{ chatLabel: string; ok: boolean; error: string }>;
      };
      const results = data.results ?? [];
      if (!res.ok || results.length === 0) {
        setRoutingTestFeedback({
          ok: false,
          text: data.error || "اجرای ارسال هوشمند ناموفق بود.",
        });
        return;
      }
      const okCount = results.filter((r) => r.ok).length;
      const failList = results.filter((r) => !r.ok).map((r) => `${r.chatLabel}: ${r.error}`);
      setRoutingTestFeedback({
        ok: okCount > 0 && failList.length === 0,
        text:
          failList.length === 0
            ? `پیام آزمایشی با هدایت هوشمند هم‌زمان در ${okCount} کانال منتشر شد.`
            : `ارسال موفق در ${okCount} کانال · خطا در: ${failList.join(" | ")}`,
      });
    } catch {
      setRoutingTestFeedback({ ok: false, text: "خطا در ارتباط با سرور برای ارسال آزمایشی." });
    } finally {
      setRoutingTestBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Add & list channels */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-bold text-slate-900">کانال‌های تلگرام</h1>
            <p className="mt-0.5 text-xs text-slate-500">
              ربات{" "}
              <span className="font-mono font-semibold text-slate-800" dir="ltr">
                @{botUsername.replace(/^@/, "")}
              </span>{" "}
              را در کانال خود ادمین کنید، دسترسی را بررسی نمایید و تمام قواعد هر کانال را جداگانه
              تنظیم و در پیش‌نمایش زنده ببینید.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {channels.length} / {maxChannels} کانال
          </span>
        </div>

        <form onSubmit={handleAddChannel} className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-12">
          <input
            type="text"
            dir="ltr"
            maxLength={64}
            value={newChatId}
            onChange={(e) => {
              setNewChatId(e.target.value);
              setVerifiedInfo(null);
            }}
            placeholder="@channel_username یا -100..."
            className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm focus:border-sky-600 focus:outline-none sm:col-span-4"
          />
          <input
            type="text"
            maxLength={100}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="نام نمایشی کانال"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-sky-600 focus:outline-none sm:col-span-4"
          />
          <button
            type="button"
            disabled={verifying || !botConfigured || !newChatId.trim()}
            onClick={() => void handleVerifyNewChat()}
            className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 sm:col-span-2"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>{verifying ? "در حال بررسی..." : "تأیید در تلگرام"}</span>
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-sky-600 px-3 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50 sm:col-span-2"
          >
            <Plus className="h-4 w-4" />
            <span>افزودن</span>
          </button>
        </form>

        {verifiedInfo && (
          <p
            className={`mt-2.5 flex items-center gap-1.5 text-xs font-semibold ${
              verifiedInfo.isAdmin ? "text-emerald-700" : "text-amber-700"
            }`}
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>
              کانال «{verifiedInfo.title}» پیدا شد · وضعیت ربات:{" "}
              {verifiedInfo.isAdmin ? "ادمین (آماده انتشار)" : verifiedInfo.botStatus}
            </span>
          </p>
        )}
        {addError && <p className="mt-2.5 text-xs font-semibold text-red-600">{addError}</p>}

        {channels.length > 0 && (
          <div className="mt-5 overflow-x-auto border-t border-slate-100 pt-3">
            <table className="w-full min-w-[540px] text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-2">کانال</th>
                  <th className="py-2 pr-3">شناسه</th>
                  <th className="py-2 pr-3">صف انتشار</th>
                  <th className="py-2 pr-3">وضعیت</th>
                  <th className="w-10 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {channels.map((ch) => {
                  const selected = ch.id === draft?.id;
                  return (
                    <tr key={ch.id} className={selected ? "bg-sky-50/50" : "hover:bg-slate-50"}>
                      <td className="py-2.5">
                        <button
                          type="button"
                          onClick={() => onSelectChannel(ch.id)}
                          className="font-semibold text-slate-900 hover:text-sky-700"
                        >
                          {ch.name}
                        </button>
                        {ch.isDefault && (
                          <span className="mr-2 text-xs text-sky-700">· پیش‌فرض</span>
                        )}
                        {ch.topicGroups && ch.topicGroups.length > 0 && (
                          <span className="mr-2 text-xs text-slate-500">
                            · {ch.topicGroups.join("، ")}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs text-slate-600" dir="ltr">
                        {ch.chatId}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-slate-600">
                        {QUEUE_MODE_LABELS[ch.queueMode]}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-slate-500">
                        {ch.verifiedTitle ? (
                          <span className="font-semibold text-emerald-700">تأییدشده در تلگرام</span>
                        ) : (
                          "ثبت دستی"
                        )}
                      </td>
                      <td className="py-2.5 text-left">
                        <button
                          type="button"
                          disabled={saving}
                          aria-label={`حذف ${ch.name}`}
                          onClick={() => void handleDelete(ch)}
                          className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Per-channel detailed settings + Sticky live preview */}
      {draft && (
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        <section className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 p-6">
            <div>
              <h2 className="text-base font-bold text-slate-900">تنظیمات اختصاصی «{draft.name}»</h2>
              <p className="mt-0.5 font-mono text-xs text-slate-500" dir="ltr">
                {draft.chatId}
              </p>
            </div>
            <div className="flex items-center gap-3">
              {saveNotice && (
                <span className="text-xs font-semibold text-emerald-700">{saveNotice}</span>
              )}
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveDraft()}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{saving ? "در حال ذخیره..." : "ذخیره تنظیمات کانال"}</span>
              </button>
            </div>
          </div>

          <div className="space-y-4 p-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <label className="block text-xs font-semibold text-slate-700">
                <span>نام کانال</span>
                <input
                  type="text"
                  maxLength={100}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                <span>حالت صف انتشار</span>
                <select
                  value={draft.queueMode}
                  onChange={(e) => setDraft({ ...draft, queueMode: e.target.value as QueueMode })}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
                >
                  {QUEUE_MODES.map((m) => (
                    <option key={m} value={m}>
                      {QUEUE_MODE_LABELS[m]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-semibold text-slate-700">
                <span>فونت نمایشی کانال</span>
                <select
                  value={draft.fontPreset || "default"}
                  onChange={(e) =>
                    setDraft({ ...draft, fontPreset: e.target.value as ChannelFontPreset })
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
                >
                  {FONT_PRESETS.map((f) => (
                    <option key={f} value={f}>
                      {CHANNEL_FONT_LABELS[f]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-6 pt-1 text-xs font-semibold text-slate-800">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={draft.isDefault}
                  onChange={(e) => setDraft({ ...draft, isDefault: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                />
                <span>مقصد پیش‌فرض پیام‌ها</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(draft.silentMode)}
                  onChange={(e) => setDraft({ ...draft, silentMode: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                />
                <span>ارسال بی‌صدا (بدون اعلان)</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(draft.disableWebPagePreview)}
                  onChange={(e) => setDraft({ ...draft, disableWebPagePreview: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                />
                <span>غیرفعال‌سازی پیش‌نمایش لینک</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={draft.boldFirstLine !== false}
                  onChange={(e) => setDraft({ ...draft, boldFirstLine: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                />
                <span>تیتر بولد خودکار خط اول (تیتر خبری)</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
              <span className="text-xs font-semibold text-slate-700">
                چیدمان عکس / رسانه نسبت به متن:
              </span>
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                {(["top", "bottom"] as MediaPosition[]).map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => setDraft({ ...draft, mediaPosition: pos })}
                    className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                      (draft.mediaPosition || "top") === pos
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {MEDIA_POSITION_LABELS[pos]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Topic Groups & Auto-Routing Keywords */}
          <div className="space-y-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  دسته‌بندی موضوعی و کلیدواژه‌های هدایت هوشمند
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  مشخص کنید این کانال عضو کدام دسته‌های موضوعی است و با چه کلیدواژه‌هایی خبرهای ورودی
                  خودکار به این کانال و سایر کانال‌های هم‌دسته ارسال شوند.
                </p>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500">
                {(draft.topicGroups ?? []).length} / 10 گروه · {(draft.routingKeywords ?? []).length} / 20 کلیدواژه
              </span>
            </div>

            {/* Clear 3-Method Explanation */}
            <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-[11px] leading-5 text-slate-700 md:grid-cols-3">
              <div>
                <div className="font-bold text-slate-900">۱. از طریق تاپیک گروه تلگرام</div>
                <p className="mt-0.5 text-slate-600">
                  در گروه موضوع‌دار، هر خبری در تاپیک یک دسته (مثلاً «ورزشی») بفرستید، مستقیم به همه
                  کانال‌های عضو آن دسته ارسال می‌شود.
                </p>
              </div>
              <div>
                <div className="font-bold text-slate-900">۲. تگ یا دستور در متن (# یا !)</div>
                <p className="mt-0.5 text-slate-600">
                  اگر در متن خبر <code className="font-mono text-sky-800" dir="ltr">#سیاسی</code> یا{" "}
                  <code className="font-mono text-sky-800" dir="ltr">!ورزشی</code> بنویسید، به همه
                  کانال‌های آن دسته می‌رود (نشانهٔ <code className="font-mono" dir="ltr">!</code> پاک می‌شود).
                </p>
              </div>
              <div>
                <div className="font-bold text-slate-900">۳. تشخیص خودکار کلیدواژه</div>
                <p className="mt-0.5 text-slate-600">
                  در حالت «تشخیص خودکار» ربات، وجود هر یک از کلیدواژه‌های زیر در متن، پیام را خودکار
                  به این کانال و کانال‌های هم‌دسته می‌فرستد.
                </p>
              </div>
            </div>

            {/* Category membership buttons */}
            <div>
              <div className="mb-1.5 text-xs font-semibold text-slate-700">
                عضویت «{draft.name}» در دسته‌های موضوعی:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {availableGroupOptions.map((grp) => {
                  const active = (draft.topicGroups ?? []).some(
                    (g) => g.toLowerCase() === grp.toLowerCase()
                  );
                  return (
                    <button
                      key={grp}
                      type="button"
                      onClick={() => toggleDraftGroup(grp)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
                        active
                          ? "border-sky-600 bg-sky-50 text-sky-800"
                          : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
                      }`}
                    >
                      {active ? `✓ ${grp}` : grp}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom group + Keyword editor */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="flex gap-2 sm:col-span-5">
                <input
                  type="text"
                  maxLength={40}
                  value={customGroupInput}
                  onChange={(e) => setCustomGroupInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddCustomGroup();
                    }
                  }}
                  placeholder="نام گروه دلخواه (مثلاً حوادث)..."
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-sky-600 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!customGroupInput.trim() || (draft.topicGroups ?? []).length >= 10}
                  onClick={handleAddCustomGroup}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>افزودن</span>
                </button>
              </div>
              <label className="block sm:col-span-7">
                <input
                  type="text"
                  maxLength={400}
                  value={keywordsInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setKeywordsInput(val);
                    const parsed = normalizeRoutingKeywordList(val.split(/[،,\n]+/));
                    setDraft({ ...draft, routingKeywords: parsed });
                  }}
                  placeholder="کلیدواژه‌های تشخیص خودکار (با کاما جدا کنید: مجلس، انتخابات، دولت)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-sky-600 focus:outline-none"
                />
              </label>
            </div>

            {/* Quick-add keyword presets & active keyword chips */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500">افزودن بسته کلیدواژه آماده:</span>
                {Object.keys(TOPIC_GROUP_KEYWORD_PRESETS).map((presetKey) => (
                  <button
                    key={presetKey}
                    type="button"
                    onClick={() => handleApplyKeywordPreset(presetKey)}
                    className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:border-sky-500 hover:text-sky-800"
                  >
                    + کلیدواژه‌های {presetKey}
                  </button>
                ))}
              </div>
              {(draft.routingKeywords ?? []).length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {(draft.routingKeywords ?? []).map((kw) => (
                    <button
                      key={kw}
                      type="button"
                      onClick={() => handleRemoveKeywordChip(kw)}
                      title="حذف کلیدواژه"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                    >
                      <span>{kw}</span>
                      <X className="h-3 w-3" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Global Smart Routing Mode Selector */}
            {onDefaultRoutingModeChange && (
              <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      حالت پیش‌فرض هدایت پیام‌های مستقیم در ربات تلگرام
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      وقتی پیامی را مستقیم به ربات می‌فرستید، ربات بر این اساس مقصد را تشخیص می‌دهد:
                    </p>
                  </div>
                  <div className="inline-flex flex-wrap rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
                    {(["auto", "ask", "defaults"] as TopicRoutingMode[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        disabled={!isAdmin || routingModeSaving}
                        onClick={async () => {
                          setRoutingModeSaving(true);
                          try {
                            await onDefaultRoutingModeChange(m);
                          } finally {
                            setRoutingModeSaving(false);
                          }
                        }}
                        className={`rounded-md px-2.5 py-1 transition-colors ${
                          defaultRoutingMode === m
                            ? "bg-white text-sky-800 shadow-xs"
                            : "text-slate-600 hover:text-slate-900"
                        } disabled:opacity-60`}
                      >
                        {TOPIC_ROUTING_MODE_LABELS[m]}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Multi-Channel Category Assignment Matrix */}
            {channels.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold text-slate-900">
                      تخصیص سریع دسته‌بندی برای همه کانال‌ها هم‌زمان
                    </span>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      به‌جای ویرایش تک‌تک کانال‌ها، اینجا می‌توانید هم‌زمان مثلاً کانال‌های ۱ تا ۳ را عضو «سیاسی» و ۴ تا ۶ را عضو «ورزشی» کنید.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={matrixSaving}
                    onClick={() => void handleSaveAllChannelCategories()}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{matrixSaving ? "در حال ذخیره..." : "ذخیره دسته‌بندی همه کانال‌ها"}</span>
                  </button>
                </div>

                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[540px] text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                        <th className="py-1.5">کانال</th>
                        <th className="py-1.5 pr-3">دسته‌های موضوعی عضو</th>
                        <th className="py-1.5 pr-3">کلیدواژه</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {channels.map((ch) => {
                        const chGroups = matrixGroupEdits[ch.id] ?? normalizeTopicGroupList(ch.topicGroups);
                        return (
                          <tr key={ch.id}>
                            <td className="py-2 font-semibold text-slate-900">
                              <button
                                type="button"
                                onClick={() => onSelectChannel(ch.id)}
                                className="hover:text-sky-700"
                              >
                                {ch.name}
                              </button>
                              <div className="font-mono text-[10px] font-normal text-slate-400" dir="ltr">
                                {ch.chatId}
                              </div>
                            </td>
                            <td className="py-2 pr-3">
                              <div className="flex flex-wrap gap-1">
                                {availableGroupOptions.map((grp) => {
                                  const on = chGroups.some(
                                    (g) => g.toLowerCase() === grp.toLowerCase()
                                  );
                                  return (
                                    <button
                                      key={grp}
                                      type="button"
                                      onClick={() => handleToggleMatrixGroup(ch.id, grp)}
                                      className={`rounded border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                                        on
                                          ? "border-sky-600 bg-sky-50 text-sky-800"
                                          : "border-slate-200 bg-white text-slate-500 hover:border-slate-300"
                                      }`}
                                    >
                                      {on ? `✓ ${grp}` : grp}
                                    </button>
                                  );
                                })}
                              </div>
                            </td>
                            <td className="py-2 pr-3 text-[11px] tabular-nums text-slate-500">
                              {(ch.routingKeywords ?? []).length > 0
                                ? `${(ch.routingKeywords ?? []).length} کلیدواژه`
                                : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {matrixNotice && (
                  <p
                    className={`mt-2.5 text-xs font-semibold ${
                      matrixNotice.ok ? "text-emerald-700" : "text-red-600"
                    }`}
                  >
                    {matrixNotice.text}
                  </p>
                )}
              </div>
            )}

            {/* Workspace-wide Group -> Channels Routing Table */}
            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  نقشه توزیع کانال‌ها در همه دسته‌های موضوعی فضای کاری
                </span>
                <span className="text-[11px] text-slate-500">
                  تغییرات بالا پس از کلیک روی «ذخیره تنظیمات کانال» یا «ذخیره دسته‌بندی همه کانال‌ها» در ربات زنده اعمال می‌شوند.
                </span>
              </div>
              {liveGroupSummaries.length > 0 ? (
                <div className="mt-2.5 overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                        <th className="py-1.5">دسته موضوعی</th>
                        <th className="py-1.5 pr-3">کانال‌های متصل</th>
                        <th className="py-1.5 pr-3">تگ‌های فراخوانی</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {liveGroupSummaries.map((grp) => {
                        const grpChannels = getChannelsForGroup(liveChannelsSnapshot, grp.name);
                        return (
                          <tr key={grp.name}>
                            <td className="py-1.5 font-semibold text-slate-900">{grp.name}</td>
                            <td className="py-1.5 pr-3 text-slate-700">
                              <span className="font-mono text-[11px] tabular-nums text-slate-500">
                                ({grpChannels.length})
                              </span>{" "}
                              {grpChannels.map((c) => c.name).join("، ")}
                            </td>
                            <td className="py-1.5 pr-3 font-mono text-[11px] text-sky-800" dir="ltr">
                              #{grp.name.replace(/\s+/g, "_")} · !{grp.name.replace(/\s+/g, "_")}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-2 text-[11px] text-amber-700">
                  هنوز هیچ کانالی عضو دسته‌های موضوعی نیست؛ از دکمه‌های بالا حداقل یک دسته برای کانال
                  انتخاب کنید.
                </p>
              )}
            </div>

            {/* Interactive Executable Smart Routing Simulator */}
            <div className="space-y-3 rounded-xl border border-sky-200/80 bg-sky-50/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-slate-900">
                    آزمایش و اجرای زنده هدایت هوشمند
                  </h4>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    یک متن نمونه بنویسید یا انتخاب کنید تا ببینید ربات همین لحظه آن را به کدام کانال‌ها
                    می‌فرستد (یا مستقیماً ارسال آزمایشی بزنید).
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {TOPIC_ROUTING_SAMPLE_TEXTS.map((sample) => (
                    <button
                      key={sample.label}
                      type="button"
                      onClick={() => {
                        setRoutingTestText(sample.text);
                        setRoutingTestFeedback(null);
                      }}
                      className="rounded-md border border-sky-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-50"
                    >
                      {sample.label}
                    </button>
                  ))}
                </div>
              </div>

              <textarea
                rows={2}
                value={routingTestText}
                onChange={(e) => setRoutingTestText(e.target.value)}
                placeholder="متن خبر آزمایشی را بنویسید (مثلاً همراه با #سیاسی یا یکی از کلیدواژه‌ها)..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs leading-5 focus:border-sky-600 focus:outline-none"
              />

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs">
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
                  onClick={() => void handleExecuteSmartRoutingTest()}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>
                    {routingTestBusy ? "در حال ارسال..." : "اجرا و ارسال به کانال‌های شناسایی‌شده"}
                  </span>
                </button>
              </div>

              {routingTestFeedback && (
                <p
                  className={`text-xs font-semibold ${
                    routingTestFeedback.ok ? "text-emerald-700" : "text-red-600"
                  }`}
                >
                  {routingTestFeedback.text}
                </p>
              )}
            </div>
          </div>

          {/* Cleanup rules */}
          <div className="p-6">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">قواعد پاکسازی پیش‌فرض متن</h3>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={draft.cleanup.generalBundle}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      cleanup: { ...draft.cleanup, generalBundle: e.target.checked },
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                />
                <span>بسته عمومی (منبع / ادامه مطلب / لینک انتهایی)</span>
              </label>
            </div>

            <div className="divide-y divide-slate-100 border-t border-slate-100">
              {RULE_KEYS.map((key) => {
                const rule = draft.cleanup.rules[key];
                const mode = !rule.enabled ? "off" : rule.scope;
                return (
                  <div key={key} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        {NAMED_RULE_META[key].label}
                      </div>
                      <div className="text-xs text-slate-500">{NAMED_RULE_META[key].description}</div>
                    </div>
                    <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                      {(["off", "line", "match"] as const).map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              cleanup: {
                                ...draft.cleanup,
                                rules: {
                                  ...draft.cleanup.rules,
                                  [key]:
                                    opt === "off"
                                      ? { enabled: false, scope: "line" }
                                      : { enabled: true, scope: opt },
                                },
                              },
                            })
                          }
                          className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold ${
                            mode === opt
                              ? "bg-white text-slate-900 shadow-xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          {opt === "off" ? "خاموش" : opt === "line" ? "کل خط" : "فقط متن"}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Custom Cleanup Rules */}
          <div className="p-6">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">قواعد پاکسازی سفارشی متن</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  کلمات، جملات تبلیغاتی یا الگوهای Regex دلخواه را تعریف کنید تا پیش از انتشار حذف
                  شوند.
                </p>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500">
                {draft.cleanup.customRules.length} / 20
              </span>
            </div>

            {draft.cleanup.customRules.length > 0 && (
              <ul className="mb-3 divide-y divide-slate-100 border-t border-b border-slate-100">
                {draft.cleanup.customRules.map((rule) => (
                  <li key={rule.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            cleanup: {
                              ...draft.cleanup,
                              customRules: draft.cleanup.customRules.map((r) =>
                                r.id === rule.id ? { ...r, enabled: e.target.checked } : r
                              ),
                            },
                          })
                        }
                        className="h-4 w-4 shrink-0 accent-sky-600"
                      />
                      <span className="truncate font-semibold text-slate-900">{rule.label}</span>
                      <code className="truncate rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600" dir="ltr">
                        {rule.pattern}
                      </code>
                    </label>
                    <div className="flex items-center gap-2 text-slate-500">
                      <span>{rule.scope === "line" ? "کل خط" : "فقط متن"}</span>
                      {rule.isRegex && <span className="font-mono text-sky-700">Regex</span>}
                      <button
                        type="button"
                        aria-label={`حذف ${rule.label}`}
                        onClick={() =>
                          setDraft({
                            ...draft,
                            cleanup: {
                              ...draft.cleanup,
                              customRules: draft.cleanup.customRules.filter((r) => r.id !== rule.id),
                            },
                          })
                        }
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <input
                type="text"
                maxLength={60}
                value={newRuleLabel}
                onChange={(e) => setNewRuleLabel(e.target.value)}
                placeholder="عنوان (اختیاری)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs sm:col-span-3"
              />
              <input
                type="text"
                maxLength={160}
                value={newRulePattern}
                onChange={(e) => setNewRulePattern(e.target.value)}
                placeholder="عبارت یا الگوی حذفی..."
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs sm:col-span-4"
              />
              <select
                value={newRuleScope}
                onChange={(e) => setNewRuleScope(e.target.value as RemovalScope)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs sm:col-span-2"
              >
                <option value="line">کل خط</option>
                <option value="match">فقط متن</option>
              </select>
              <label className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-lg border border-slate-200 px-2 py-2 text-xs text-slate-700 sm:col-span-1">
                <input
                  type="checkbox"
                  checked={newRuleRegex}
                  onChange={(e) => setNewRuleRegex(e.target.checked)}
                  className="h-3.5 w-3.5 accent-sky-600"
                />
                <span className="font-mono text-[11px]">.*</span>
              </label>
              <button
                type="button"
                disabled={!newRulePattern.trim() || draft.cleanup.customRules.length >= 20}
                onClick={handleAddCustomRule}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 sm:col-span-2"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>افزودن</span>
              </button>
            </div>
          </div>

          {/* Signature + Watermark */}
          <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-2">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">امضای پیام</h3>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={draft.useDefaultSignature}
                    onChange={(e) =>
                      setDraft({ ...draft, useDefaultSignature: e.target.checked })
                    }
                    className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                  />
                  <span>استفاده از امضای پیش‌فرض فضای کاری</span>
                </label>
              </div>
              <textarea
                rows={3}
                maxLength={600}
                disabled={draft.useDefaultSignature}
                value={draft.useDefaultSignature ? defaultSignature : draft.signature}
                onChange={(e) => setDraft({ ...draft, signature: e.target.value })}
                className="w-full rounded-lg border border-slate-300 p-3 text-sm disabled:bg-slate-50 disabled:text-slate-500"
              />
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                  محل قرارگیری امضا در متن:
                </span>
                <div className="inline-flex w-full rounded-lg bg-slate-100 p-0.5">
                  {(["start", "middle", "end"] as SignaturePosition[]).map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => setDraft({ ...draft, signaturePosition: pos })}
                      className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        (draft.signaturePosition || "end") === pos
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

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">واترمارک (متن یا تصویر PNG)</h3>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={draft.watermark.enabled}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        watermark: { ...draft.watermark, enabled: e.target.checked },
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                  />
                  <span>فعال</span>
                </label>
              </div>

              {/* Watermark mode switch: text vs image/PNG */}
              <div className="inline-flex w-full rounded-lg bg-slate-100 p-0.5">
                {(
                  [
                    { id: "text", label: "واترمارک متنی" },
                    { id: "image", label: "تصویر / لوگو (PNG)" },
                  ] as Array<{ id: WatermarkMode; label: string }>
                ).map((item) => {
                  const activeMode = draft.watermark.mode === "image" ? "image" : "text";
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setWatermarkError(null);
                        setDraft({
                          ...draft,
                          watermark: { ...draft.watermark, mode: item.id },
                        });
                      }}
                      className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                        activeMode === item.id
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {(draft.watermark.mode === "image" ? "image" : "text") === "text" ? (
                <div className="space-y-1">
                  <input
                    type="text"
                    maxLength={80}
                    dir="ltr"
                    value={draft.watermark.text}
                    onChange={(e) =>
                      setDraft({ ...draft, watermark: { ...draft.watermark, text: e.target.value } })
                    }
                    placeholder="@my_channel"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-left font-mono text-sm"
                  />
                  <p className="text-[11px] text-slate-500">
                    متن‌های انگلیسی و شناسه‌هایی مانند <span className="font-mono" dir="ltr">@live_farsi</span> به‌صورت چپ‌چین (LTR) روی تصویر قرار می‌گیرند.
                  </p>
                </div>
              ) : (
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800">
                      <Upload className="h-3.5 w-3.5" />
                      <span>آپلود فایل PNG یا تصویر</span>
                      <input
                        type="file"
                        accept=".png,image/png,image/webp,image/jpeg"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file) return;
                          setWatermarkError(null);
                          void compressWatermarkImageFile(file)
                            .then((dataUrl) => {
                              setDraft((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      watermark: {
                                        ...prev.watermark,
                                        enabled: true,
                                        mode: "image",
                                        imageDataUrl: dataUrl,
                                      },
                                    }
                                  : prev
                              );
                            })
                            .catch((err: unknown) => {
                              setWatermarkError(
                                err instanceof Error
                                  ? err.message
                                  : "بارگذاری فایل واترمارک ناموفق بود."
                              );
                            });
                        }}
                      />
                    </label>
                    {draft.watermark.imageDataUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setWatermarkError(null);
                          setDraft({
                            ...draft,
                            watermark: { ...draft.watermark, imageDataUrl: "" },
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-600 hover:bg-red-50"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>حذف تصویر</span>
                      </button>
                    )}
                  </div>

                  {draft.watermark.imageDataUrl ? (
                    <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-2">
                      <div className="flex h-12 w-20 shrink-0 items-center justify-center rounded border border-dashed border-slate-200 bg-slate-100 p-1">
                        <img
                          src={draft.watermark.imageDataUrl}
                          alt="پیش‌نمایش واترمارک"
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                      <p className="text-[11px] leading-5 text-slate-600">
                        لوگوی تصویری آماده است و روی پیش‌نمایش پست با شفافیت تنظیم‌شده نمایش داده
                        می‌شود.
                      </p>
                    </div>
                  ) : (
                    <p className="text-[11px] leading-5 text-slate-500">
                      فایل PNG (ترجیحاً با پس‌زمینه شفاف) را انتخاب کنید؛ تصویر به‌صورت خودکار برای
                      ذخیره‌سازی سریع بهینه می‌شود.
                    </p>
                  )}

                  <input
                    type="url"
                    dir="ltr"
                    maxLength={800}
                    value={
                      draft.watermark.imageDataUrl?.startsWith("https://")
                        ? draft.watermark.imageDataUrl
                        : ""
                    }
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      if (!val || isValidWatermarkImageUrl(val)) {
                        setWatermarkError(null);
                      } else {
                        setWatermarkError("لینک تصویر باید با https:// شروع شود.");
                      }
                      setDraft({
                        ...draft,
                        watermark: {
                          ...draft.watermark,
                          mode: "image",
                          imageDataUrl: val,
                        },
                      });
                    }}
                    placeholder="یا نشانی مستقیم https://.../logo.png"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                  />

                  {watermarkError && (
                    <p className="text-xs font-semibold text-red-600">{watermarkError}</p>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                {WM_POSITIONS.map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => {
                      if (pos === "random") {
                        setWatermarkRandomSeed((s) => s + 1);
                      }
                      setDraft({ ...draft, watermark: { ...draft.watermark, position: pos } });
                    }}
                    className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${
                      draft.watermark.position === pos
                        ? "border-sky-600 bg-sky-50 text-sky-800"
                        : "border-slate-200 text-slate-600"
                    }`}
                  >
                    {WATERMARK_POSITION_LABELS[pos]}
                  </button>
                ))}
              </div>
              {draft.watermark.position === "random" && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-sky-50 px-3 py-2 text-[11px] text-sky-800">
                  <span>در حالت رندم، جایگاه واترمارک در هر انتشار به‌صورت تصادفی انتخاب می‌شود.</span>
                  <button
                    type="button"
                    onClick={() => setWatermarkRandomSeed((s) => s + 1)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-white px-2 py-1 font-semibold text-sky-700 shadow-xs hover:bg-sky-100"
                  >
                    <Shuffle className="h-3 w-3" />
                    <span>تغییر جایگاه</span>
                  </button>
                </div>
              )}
              <label className="block pt-1 text-xs text-slate-600">
                <div className="flex items-center justify-between">
                  <span>شفافیت واترمارک</span>
                  <span className="font-mono tabular-nums text-slate-800">
                    {draft.watermark.opacity}%
                  </span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={100}
                  value={draft.watermark.opacity}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      watermark: { ...draft.watermark, opacity: Number(e.target.value) },
                    })
                  }
                  className="mt-1 w-full accent-sky-600"
                />
              </label>

              <div className="space-y-1.5 pt-1 text-xs text-slate-600">
                <div className="flex items-center justify-between">
                  <span>اندازه / سایز واترمارک</span>
                  <span className="font-mono tabular-nums text-slate-800">
                    {draft.watermark.size ?? 100}%
                  </span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={200}
                  step={5}
                  value={draft.watermark.size ?? 100}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      watermark: { ...draft.watermark, size: Number(e.target.value) },
                    })
                  }
                  className="w-full accent-sky-600"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { val: 75, label: "کوچک (۷۵٪)" },
                    { val: 100, label: "متوسط (۱۰۰٪)" },
                    { val: 140, label: "بزرگ (۱۴۰٪)" },
                    { val: 180, label: "خیلی بزرگ (۱۸۰٪)" },
                  ].map((preset) => (
                    <button
                      key={preset.val}
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          watermark: { ...draft.watermark, size: preset.val },
                        })
                      }
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                        (draft.watermark.size ?? 100) === preset.val
                          ? "border-sky-600 bg-sky-50 text-sky-800"
                          : "border-slate-200 text-slate-600"
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Domestic relays for this channel */}
          <div className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">مقصدهای پیام‌رسان‌های داخلی این کانال</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  پس از ذخیره، این مقصدها هم هنگام ارسال از وب و هم هنگام ارسال از ربات تلگرام فعال هستند.
                </p>
              </div>
              <button
                type="button"
                onClick={onGoToMessengerGuide}
                className="whitespace-nowrap text-xs font-semibold text-sky-700 hover:underline"
              >
                مشاهده مراحل فعال‌سازی
              </button>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {DOMESTIC_MESSENGERS.filter((m) => platformModules[m]).map((key) => {
                const rel = draft.relays[key];
                const guide = DOMESTIC_GUIDE_MAP[key];
                const ready = guide.mode === "direct_api" && relaysConfigured[key];
                return (
                  <label key={key} className="block text-xs font-semibold text-slate-700">
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        {guide.emoji} {MESSENGER_META[key].nameFa}
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          ready
                            ? "text-emerald-700"
                            : guide.mode === "direct_api"
                              ? "text-amber-700"
                              : "text-slate-500"
                        }`}
                      >
                        {ready
                          ? "آماده ارسال مستقیم"
                          : guide.mode === "direct_api"
                            ? `نیازمند ${guide.envName}`
                            : "سرویس انتقال"}
                      </span>
                    </div>
                    <input
                      type="text"
                      dir="ltr"
                      maxLength={100}
                      value={rel.target}
                      onChange={(e) => {
                        const target = e.target.value;
                        setDraft({
                          ...draft,
                          relays: {
                            ...draft.relays,
                            [key]: { enabled: target.trim().length > 0, target },
                          },
                        });
                      }}
                      placeholder={guide.targetPlaceholder}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs font-normal"
                    />
                  </label>
                );
              })}
            </div>
          </div>

          {/* Social & Video platforms for this channel */}
          <div className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  مقصدهای شبکه‌های اجتماعی و ویدیویی این کانال
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  علاوه بر پیام‌رسان‌های داخلی، پست‌های واجد شرایط (مطابق محدودیت عکس/ویدیوی هر شبکه) به پلتفرم‌های انتخاب‌شده ارسال می‌شوند.
                </p>
              </div>
              <button
                type="button"
                onClick={onGoToMessengerGuide}
                className="whitespace-nowrap text-xs font-semibold text-sky-700 hover:underline"
              >
                تنظیم توکن و راهنمای شبکه‌ها
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {SOCIAL_PLATFORMS.filter((key) => socialModules?.[key] !== false).map((key) => {
                const currentSocial = draft.socialRelays?.[key] ?? { enabled: false, target: "" };
                const guide = SOCIAL_GUIDE_MAP[key];
                const ready = Boolean(socialConfigured?.[key]);
                return (
                  <label key={key} className="block text-xs font-semibold text-slate-700">
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        {guide.emoji} {MESSENGER_META[key].nameFa}
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          ready ? "text-emerald-700" : "text-amber-700"
                        }`}
                      >
                        {ready ? "توکن متصل" : `نیازمند ${guide.envName}`}
                      </span>
                    </div>
                    <input
                      type="text"
                      dir="ltr"
                      maxLength={140}
                      value={currentSocial.target}
                      onChange={(e) => {
                        const target = e.target.value;
                        const prevRelays = draft.socialRelays ?? {
                          instagram: { enabled: false, target: "" },
                          youtube: { enabled: false, target: "" },
                          aparat: { enabled: false, target: "" },
                          tiktok: { enabled: false, target: "" },
                          twitter: { enabled: false, target: "" },
                          virasty: { enabled: false, target: "" },
                        };
                        setDraft({
                          ...draft,
                          socialRelays: {
                            ...prevRelays,
                            [key]: { enabled: target.trim().length > 0, target },
                          },
                        });
                      }}
                      placeholder={guide.targetPlaceholder}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs font-normal"
                    />
                    <span className="mt-1 block text-[11px] font-normal text-slate-500">
                      {guide.mediaRequirementLabel}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </section>

        <aside className="xl:sticky xl:top-20 xl:col-span-4">
          <TelegramPhone
            mode="post"
            botName={botName}
            botUsername={botUsername}
            channel={draft}
            defaultSignature={defaultSignature}
            rawText={DEFAULT_SAMPLE_CAPTION}
            messenger={previewMessenger}
            onChangeMessenger={setPreviewMessenger}
            showPhotoToggle
            defaultShowPhoto
            randomSeed={watermarkRandomSeed}
            onRerollRandomWatermark={() => setWatermarkRandomSeed((s) => s + 1)}
          />
        </aside>
        </div>
      )}

      {/* Telegram Forum Topics bindings guide & live overview */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              اتصال گروه تلگرامی موضوع‌دار (Forum Topics) به کانال‌ها
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              می‌توانید یک سوپرگروه تلگرامی با قابلیت Topics بسازید و هر تاپیک را به یک گروه موضوعی متصل
              کنید؛ هر خبر یا فورواردی که ادمین در آن تاپیک بفرستد خودکار در کانال‌های آن موضوع منتشر
              می‌شود.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {topicForumBindings.length} اتصال فعال
          </span>
        </div>

        <ol className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 text-xs text-slate-700 md:grid-cols-3">
          <li className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <span className="font-bold text-slate-900">۱. ساخت گروه و روشن کردن Topics</span>
            <p className="mt-1 leading-5 text-slate-600">
              یک گروه تلگرامی بسازید و در تنظیمات گروه گزینه Topics (موضوعات) را یک‌بار روشن (ON) کنید
              (تلگرام به ربات اجازه تغییر تنظیمات پایه گروه را نمی‌دهد).
            </p>
          </li>
          <li className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <span className="font-bold text-slate-900">۲. افزودن ربات به عنوان ادمین</span>
            <p className="mt-1 leading-5 text-slate-600">
              ربات{" "}
              <span className="font-mono font-semibold text-slate-900" dir="ltr">
                @{botUsername.replace(/^@/, "")}
              </span>{" "}
              را به گروه اضافه کرده و دسترسی ادمین شامل{" "}
              <span className="font-semibold text-slate-900">Manage Topics</span> بدهید.
            </p>
          </li>
          <li className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <span className="font-bold text-slate-900">۳. ساخت خودکار همه تاپیک‌ها</span>
            <p className="mt-1 leading-5 text-slate-600">
              در فرم زیر شناسه گروه را بزنید یا داخل خود گروه دستور{" "}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-sky-800" dir="ltr">
                /setupgroup
              </code>{" "}
              را بفرستید تا ۶ دسته موضوعی، همه کانال‌های شما و تاپیک گزارش خطا خودکار ساخته شوند.
            </p>
          </li>
        </ol>

        {/* Automated Forum Topics Builder & Group Diagnostics */}
        <form
          onSubmit={(e) => void handleAutoSetupForumTopics(e)}
          className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-slate-900">
                ساخت، عیب‌یابی و اتصال خودکار همه تاپیک‌ها در گروه تلگرام
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500">
                شامل دسته‌های عمومی، سیاسی، ورزشی، اقتصادی، فناوری، فرهنگی + تاپیک اختصاصی برای تک‌تک{" "}
                {channels.length} کانال شما + تاپیک گزارشات و باگ‌های ربات.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={inspectBusy || !botConfigured || !forumGroupChatId.trim()}
                onClick={() => void handleInspectForumGroup()}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-45"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-sky-600" />
                <span>{inspectBusy ? "در حال بررسی..." : "بررسی گروه و دسترسی ربات"}</span>
              </button>
              <button
                type="button"
                disabled={reportTestBusy || !isAdmin || !botConfigured}
                onClick={() => void handleTestReportsTopic()}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-45"
              >
                <Send className="h-3.5 w-3.5 text-emerald-600" />
                <span>{reportTestBusy ? "در حال ارسال..." : "تست تاپیک گزارشات"}</span>
              </button>
              <button
                type="button"
                disabled={!isAdmin || !botConfigured}
                onClick={() => {
                  setSingleCreateOpen((v) => !v);
                  setSingleCreateNotice(null);
                }}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-45"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{singleCreateOpen ? "بستن ساخت تک‌تاپیک" : "ساخت تک‌تاپیک جدید"}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-center">
            <input
              type="text"
              dir="ltr"
              maxLength={64}
              value={forumGroupChatId}
              onChange={(e) => setForumGroupChatId(e.target.value)}
              placeholder="-1001234567890 یا @group_username"
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs sm:col-span-5"
            />
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 sm:col-span-3">
              <input
                type="checkbox"
                checked={forumOnlyMissing}
                onChange={(e) => setForumOnlyMissing(e.target.checked)}
                className="h-4 w-4 rounded accent-sky-600"
              />
              <span>فقط تاپیک‌های جدید ساخته شوند</span>
            </label>
            <button
              type="submit"
              disabled={forumSetupBusy || !isAdmin || !botConfigured || !forumGroupChatId.trim()}
              className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-45 sm:col-span-4"
            >
              <span>
                {forumSetupBusy
                  ? "در حال ساخت تاپیک‌ها در تلگرام..."
                  : "ساخت و اتصال خودکار همه تاپیک‌ها"}
              </span>
            </button>
          </div>

          {!isAdmin && (
            <p className="text-[11px] font-semibold text-amber-700">
              برای اجرای ساخت و تست مستقیم از پنل، دسترسی مدیر کل لازم است (یا داخل گروه /setupgroup بفرستید).
            </p>
          )}

          {reportTestNotice && (
            <p
              className={`text-xs font-semibold ${
                reportTestNotice.ok ? "text-emerald-700" : "text-red-600"
              }`}
            >
              {reportTestNotice.text}
            </p>
          )}

          {inspectResult && (
            <div
              className={`rounded-lg border p-3 text-xs ${
                inspectResult.ok && (inspectResult.warnings?.length ?? 0) === 0
                  ? "border-emerald-200 bg-emerald-50/70 text-emerald-950"
                  : "border-amber-200 bg-amber-50/80 text-amber-950"
              }`}
            >
              {!inspectResult.ok ? (
                <p className="font-bold text-red-700">{inspectResult.error}</p>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-3 font-bold">
                    <span>گروه: {inspectResult.chatTitle}</span>
                    <span className="font-mono text-[11px] font-normal" dir="ltr">
                      {inspectResult.chatId}
                    </span>
                    <span>· Topics: {inspectResult.isForum ? "روشن ✓" : "خاموش ✕"}</span>
                    <span>· ادمین ربات: {inspectResult.isAdmin ? "بله ✓" : "خیر ✕"}</span>
                    <span>
                      · Manage Topics: {inspectResult.canManageTopics ? "بله ✓" : "خیر ✕"}
                    </span>
                  </div>
                  {inspectResult.warnings && inspectResult.warnings.length > 0 ? (
                    <ul className="list-inside list-disc space-y-0.5 text-[11px] text-amber-900">
                      {inspectResult.warnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[11px] text-emerald-800">
                      همه دسترسی‌های گروه سالم است و ربات پیام‌های داخل تاپیک‌ها را دریافت می‌کند. (اطمینان حاصل کنید Polling یا Webhook در تب «اتصال ربات» فعال باشد.)
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {forumSetupResult && (
            <div
              className={`rounded-lg border p-3 text-xs ${
                forumSetupResult.ok
                  ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                  : "border-amber-200 bg-amber-50/80 text-amber-950"
              }`}
            >
              <p className="font-bold">{forumSetupResult.message}</p>
              {forumSetupResult.steps && forumSetupResult.steps.length > 0 && (
                <ol className="mt-2 list-inside list-decimal space-y-1 text-[11px] leading-5">
                  {forumSetupResult.steps.map((s, idx) => (
                    <li key={idx}>{s}</li>
                  ))}
                </ol>
              )}
              {forumSetupResult.summaryLines && forumSetupResult.summaryLines.length > 0 && (
                <div className="mt-2 max-h-40 overflow-y-auto border-t border-emerald-200/70 pt-2 text-[11px] leading-5">
                  {forumSetupResult.summaryLines.map((line, idx) => (
                    <div key={idx}>{line}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </form>

        {/* Create Single Forum Topic + Bind directly */}
        {singleCreateOpen && (
          <form
            onSubmit={(e) => void handleCreateSingleForumTopic(e)}
            className="mt-3 grid grid-cols-1 gap-2.5 rounded-xl border border-sky-200 bg-sky-50/40 p-4 sm:grid-cols-12 sm:items-end"
          >
            <div className="sm:col-span-12">
              <div className="text-xs font-bold text-slate-900">
                ساخت یک تاپیک جدید در گروه و اتصال مستقیم آن به کانال یا دسته
              </div>
            </div>
            <label className="block text-[11px] font-semibold text-slate-700 sm:col-span-4">
              عنوان تاپیک جدید در تلگرام
              <input
                type="text"
                maxLength={80}
                value={singleCreateTitle}
                onChange={(e) => setSingleCreateTitle(e.target.value)}
                placeholder="مثلاً: 📣 لایو فارسی یا اخبار فوری"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-normal"
              />
            </label>
            <label className="block text-[11px] font-semibold text-slate-700 sm:col-span-3">
              نوع مقصد
              <select
                value={singleCreateType}
                onChange={(e) => setSingleCreateType(e.target.value as ForumTopicTargetType)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-normal"
              >
                <option value="group">دسته موضوعی (چند کانال هم‌زمان)</option>
                <option value="channel">کانال مستقیم</option>
                <option value="reports">گزارشات و باگ‌های ربات</option>
              </select>
            </label>
            <div className="sm:col-span-3">
              {singleCreateType === "group" ? (
                <label className="block text-[11px] font-semibold text-slate-700">
                  دسته مقصد
                  <select
                    value={singleCreateGroup}
                    onChange={(e) => setSingleCreateGroup(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-normal"
                  >
                    {availableGroupOptions.map((g) => (
                      <option key={g} value={g}>
                        {g} ({getChannelsForGroup(channels, g).length} کانال)
                      </option>
                    ))}
                  </select>
                </label>
              ) : singleCreateType === "channel" ? (
                <label className="block text-[11px] font-semibold text-slate-700">
                  کانال مقصد
                  <select
                    value={singleCreateChannelId}
                    onChange={(e) => setSingleCreateChannelId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-normal"
                  >
                    {channels.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.name} ({ch.chatId})
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <div className="pb-1.5 text-[11px] text-slate-600">گزارش خودکار خطاهای ربات</div>
              )}
            </div>
            <button
              type="submit"
              disabled={singleCreateBusy || !forumGroupChatId.trim()}
              className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-45 sm:col-span-2"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{singleCreateBusy ? "در حال ساخت..." : "ساخت و اتصال"}</span>
            </button>
            {singleCreateNotice && (
              <p
                className={`text-xs font-semibold sm:col-span-12 ${
                  singleCreateNotice.ok ? "text-emerald-700" : "text-red-600"
                }`}
              >
                {singleCreateNotice.text}
              </p>
            )}
          </form>
        )}

        {/* Manual / Custom Topic-to-Channel Binding Bar & Form */}
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-slate-900">
                اتصال دستی یا ویرایش تاپیک به کانال یا دسته موضوعی
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500">
                اگر قبلاً تاپیکی در گروه ساخته‌اید، با شماره تاپیک (Thread ID) آن را مستقیم به یک
                کانال، دسته موضوعی یا بخش گزارشات متصل کنید (برای دیدن شماره تاپیک داخل همان تاپیک{" "}
                <code className="font-mono text-slate-700" dir="ltr">
                  /myid
                </code>{" "}
                بفرستید).
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowManualBindForm((v) => !v);
                setManualBindNotice(null);
              }}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>{showManualBindForm ? "بستن فرم اتصال دستی" : "افزودن / اتصال دستی تاپیک"}</span>
            </button>
          </div>

          {manualBindNotice && (
            <p
              className={`mt-2.5 text-xs font-semibold ${
                manualBindNotice.ok ? "text-emerald-700" : "text-red-600"
              }`}
            >
              {manualBindNotice.text}
            </p>
          )}

          {showManualBindForm && (
            <form
              onSubmit={(e) => void handleSaveManualBinding(e)}
              className="mt-3 grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-3 sm:grid-cols-12 sm:items-end"
            >
              <label className="block text-[11px] font-semibold text-slate-700 sm:col-span-3">
                شناسه گروه (-100...)
                <input
                  type="text"
                  dir="ltr"
                  maxLength={64}
                  value={manualBindChatId}
                  onChange={(e) => setManualBindChatId(e.target.value)}
                  placeholder="-1001234567890"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs font-normal"
                />
              </label>

              <label className="block text-[11px] font-semibold text-slate-700 sm:col-span-2">
                شماره تاپیک (Thread)
                <input
                  type="number"
                  min={0}
                  dir="ltr"
                  value={manualBindThreadId}
                  onChange={(e) => setManualBindThreadId(e.target.value)}
                  placeholder="مثلاً 19 (عمومی: 0)"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs font-normal"
                />
              </label>

              <label className="block text-[11px] font-semibold text-slate-700 sm:col-span-2">
                عنوان تاپیک
                <input
                  type="text"
                  maxLength={80}
                  value={manualBindTopicTitle}
                  onChange={(e) => setManualBindTopicTitle(e.target.value)}
                  placeholder="مثلاً اخبار سیاسی"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-normal"
                />
              </label>

              <label className="block text-[11px] font-semibold text-slate-700 sm:col-span-2">
                نوع مقصد
                <select
                  value={manualBindTargetType}
                  onChange={(e) =>
                    setManualBindTargetType(e.target.value as ForumTopicTargetType)
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-normal"
                >
                  <option value="group">دسته موضوعی</option>
                  <option value="channel">کانال مستقیم</option>
                  <option value="reports">گزارشات ربات</option>
                </select>
              </label>

              <div className="sm:col-span-2">
                {manualBindTargetType === "group" ? (
                  <label className="block text-[11px] font-semibold text-slate-700">
                    نام دسته
                    <select
                      value={
                        availableGroupOptions.includes(manualBindGroupName)
                          ? manualBindGroupName
                          : "__custom__"
                      }
                      onChange={(e) => {
                        if (e.target.value !== "__custom__") {
                          setManualBindGroupName(e.target.value);
                        }
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-normal"
                    >
                      {availableGroupOptions.map((g) => (
                        <option key={g} value={g}>
                          {g} ({getChannelsForGroup(channels, g).length} کانال)
                        </option>
                      ))}
                    </select>
                  </label>
                ) : manualBindTargetType === "channel" ? (
                  <label className="block text-[11px] font-semibold text-slate-700">
                    کانال مقصد
                    <select
                      value={manualBindChannelId}
                      onChange={(e) => setManualBindChannelId(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-normal"
                    >
                      {channels.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          {ch.name} ({ch.chatId})
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <div className="pb-1.5 text-[11px] text-slate-500">ارسال خودکار خطاهای ربات</div>
                )}
              </div>

              <button
                type="submit"
                disabled={manualBindSaving}
                className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45 sm:col-span-1"
              >
                <Save className="h-3.5 w-3.5" />
                <span>ثبت</span>
              </button>
            </form>
          )}
        </div>

        {topicForumBindings.length > 0 ? (
          <div className="mt-4 overflow-x-auto border-t border-slate-100 pt-3">
            <table className="w-full min-w-[740px] text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 font-semibold text-slate-500">
                  <th className="py-2">گروه تلگرام</th>
                  <th className="py-2 pr-3">تاپیک</th>
                  <th className="py-2 pr-3">نوع اتصال</th>
                  <th className="py-2 pr-3">مقصد</th>
                  <th className="w-32 py-2 text-left">مدیریت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {topicForumBindings.map((b) => {
                  const isEditing = editingBindingId === b.id && editBindDraft !== null;
                  const tType = b.targetType || "group";
                  const exactChannel =
                    tType === "channel" && b.targetChannelId
                      ? channels.find((c) => c.id === b.targetChannelId)
                      : undefined;
                  const fallbackChannel =
                    tType === "channel" && !exactChannel
                      ? channels.find(
                          (c) =>
                            c.name.trim().toLowerCase() === b.groupName.trim().toLowerCase() ||
                            c.chatId.trim().toLowerCase() === b.groupName.trim().toLowerCase()
                        )
                      : undefined;
                  const targetChannel = exactChannel ?? fallbackChannel;
                  const matchedCount = getChannelsForGroup(channels, b.groupName).length;

                  if (isEditing && editBindDraft) {
                    return (
                      <tr key={b.id} className="bg-sky-50/40">
                        <td className="py-2.5">
                          <input
                            type="text"
                            maxLength={100}
                            value={editBindDraft.chatTitle}
                            onChange={(e) =>
                              setEditBindDraft({ ...editBindDraft, chatTitle: e.target.value })
                            }
                            placeholder="نام گروه"
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          />
                          <input
                            type="text"
                            dir="ltr"
                            maxLength={64}
                            value={editBindDraft.chatId}
                            onChange={(e) =>
                              setEditBindDraft({ ...editBindDraft, chatId: e.target.value })
                            }
                            className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                          />
                        </td>
                        <td className="py-2.5 pr-3">
                          <input
                            type="text"
                            maxLength={80}
                            value={editBindDraft.topicTitle}
                            onChange={(e) =>
                              setEditBindDraft({ ...editBindDraft, topicTitle: e.target.value })
                            }
                            placeholder="عنوان تاپیک"
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          />
                          <div className="mt-1 flex items-center gap-2">
                            <input
                              type="number"
                              min={0}
                              dir="ltr"
                              value={editBindDraft.threadId}
                              onChange={(e) =>
                                setEditBindDraft({ ...editBindDraft, threadId: e.target.value })
                              }
                              className="w-20 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px]"
                            />
                            <label className="inline-flex cursor-pointer items-center gap-1 text-[10px] text-slate-600">
                              <input
                                type="checkbox"
                                checked={editBindDraft.renameInTelegram}
                                onChange={(e) =>
                                  setEditBindDraft({
                                    ...editBindDraft,
                                    renameInTelegram: e.target.checked,
                                  })
                                }
                                className="h-3.5 w-3.5 accent-sky-600"
                              />
                              <span>تغییر نام در تلگرام</span>
                            </label>
                          </div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <select
                            value={editBindDraft.targetType}
                            onChange={(e) =>
                              setEditBindDraft({
                                ...editBindDraft,
                                targetType: e.target.value as ForumTopicTargetType,
                              })
                            }
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          >
                            <option value="group">دسته موضوعی</option>
                            <option value="channel">کانال مستقیم</option>
                            <option value="reports">گزارشات ربات</option>
                          </select>
                        </td>
                        <td className="py-2.5 pr-3">
                          {editBindDraft.targetType === "group" ? (
                            <div className="space-y-1">
                              <select
                                value={
                                  availableGroupOptions.includes(editBindDraft.groupName)
                                    ? editBindDraft.groupName
                                    : "__custom__"
                                }
                                onChange={(e) => {
                                  if (e.target.value !== "__custom__") {
                                    setEditBindDraft({
                                      ...editBindDraft,
                                      groupName: e.target.value,
                                    });
                                  }
                                }}
                                className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                              >
                                {availableGroupOptions.map((g) => (
                                  <option key={g} value={g}>
                                    {g}
                                  </option>
                                ))}
                                {!availableGroupOptions.includes(editBindDraft.groupName) && (
                                  <option value="__custom__">{editBindDraft.groupName}</option>
                                )}
                              </select>
                              <input
                                type="text"
                                maxLength={40}
                                value={editBindDraft.groupName}
                                onChange={(e) =>
                                  setEditBindDraft({ ...editBindDraft, groupName: e.target.value })
                                }
                                placeholder="یا نام دسته دلخواه"
                                className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                              />
                            </div>
                          ) : editBindDraft.targetType === "channel" ? (
                            <select
                              value={editBindDraft.targetChannelId}
                              onChange={(e) =>
                                setEditBindDraft({
                                  ...editBindDraft,
                                  targetChannelId: e.target.value,
                                })
                              }
                              className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                            >
                              {channels.map((ch) => (
                                <option key={ch.id} value={ch.id}>
                                  {ch.name} ({ch.chatId})
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-[11px] text-slate-500">
                              ارسال خودکار خطاهای ربات
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 text-left">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={manualBindSaving}
                              onClick={() => void handleSaveEditBinding(b.id)}
                              className="rounded bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                            >
                              ذخیره
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingBindingId(null);
                                setEditBindDraft(null);
                              }}
                              className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                            >
                              لغو
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr key={b.id} className="hover:bg-slate-50">
                      <td className="py-2.5 font-semibold text-slate-900">
                        {b.chatTitle}
                        <span className="mr-2 font-mono text-[11px] font-normal text-slate-400" dir="ltr">
                          {b.chatId}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700">
                        {b.topicTitle}{" "}
                        <span className="font-mono text-[11px] tabular-nums text-slate-400" dir="ltr">
                          #{b.threadId}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-semibold text-slate-600">
                        {tType === "reports"
                          ? "گزارشات ربات"
                          : tType === "channel"
                            ? "کانال مستقیم"
                            : `دسته: ${b.groupName}`}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums text-slate-700">
                        {tType === "reports" ? (
                          "ارسال خودکار خطاها و عیب‌یابی"
                        ) : tType === "channel" ? (
                          targetChannel ? (
                            <span className="inline-flex items-center gap-1.5">
                              <span>
                                {targetChannel.name} ({targetChannel.chatId})
                              </span>
                              {!exactChannel && (
                                <button
                                  type="button"
                                  onClick={() => handleStartEditBinding(b)}
                                  className="text-[11px] font-semibold text-amber-700 underline hover:text-amber-900"
                                >
                                  همگام‌سازی اتصال
                                </button>
                              )}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-amber-700">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              <span>{b.groupName} (کانال متصل نشد)</span>
                              <button
                                type="button"
                                onClick={() => handleStartEditBinding(b)}
                                className="font-semibold underline hover:text-amber-900"
                              >
                                اتصال مجدد
                              </button>
                            </span>
                          )
                        ) : matchedCount > 0 ? (
                          `${matchedCount} کانال`
                        ) : (
                          <span className="text-amber-700">
                            ۰ کانال (در دسته‌بندی موضوعی کانال اضافه کنید)
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 text-left">
                        <div className="inline-flex items-center gap-1">
                          {isAdmin && botConfigured && (
                            <button
                              type="button"
                              disabled={testingBindingId === b.id || manualBindSaving}
                              title="تست ارسال پیام در این تاپیک"
                              aria-label={`تست ارسال در ${b.topicTitle}`}
                              onClick={() => void handleTestSingleTopicRow(b)}
                              className="rounded p-1 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"
                            >
                              {testingBindingId === b.id ? (
                                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Send className="h-3.5 w-3.5" />
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={saving || manualBindSaving}
                            title="ویرایش اتصال و نام تاپیک"
                            aria-label={`ویرایش اتصال ${b.topicTitle}`}
                            onClick={() => handleStartEditBinding(b)}
                            className="rounded p-1 text-slate-500 hover:bg-sky-50 hover:text-sky-700"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={saving || manualBindSaving}
                            title="حذف اتصال"
                            aria-label={`حذف اتصال ${b.topicTitle}`}
                            onClick={() =>
                              void onForumBindingsChange(
                                topicForumBindings.filter((item) => item.id !== b.id)
                              )
                            }
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
            هنوز تاپیکی به ربات متصل نشده است؛ پس از ساخت خودکار تاپیک‌ها، ثبت اتصال دستی در بالا یا
            اجرای{" "}
            <span className="font-mono text-slate-700" dir="ltr">
              /setupgroup
            </span>{" "}
            و{" "}
            <span className="font-mono text-slate-700" dir="ltr">
              /bindtopic
            </span>{" "}
            در گروه تلگرامی شما، لیست اتصالات به‌صورت خودکار اینجا نمایش داده می‌شود.
          </p>
        )}
      </section>
    </div>
  );
};
