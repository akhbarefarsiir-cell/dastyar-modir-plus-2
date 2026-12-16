import {
  AlertTriangle,
  BookOpen,
  Check,
  Link2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  collectChannelGroups,
  DEFAULT_TOPIC_GROUP_PRESETS,
  formatCaption,
  getChannelsForGroup,
  isValidTelegramChatId,
  matchTopicRouting,
  normalizeRoutingKeywordList,
  normalizeTelegramChatIdInput,
  normalizeTopicCategoryRegistry,
  normalizeTopicGroupList,
  normalizeTopicGroupName,
  TOPIC_GROUP_KEYWORD_PRESETS,
  TOPIC_KEYWORD_BANK,
  TOPIC_ROUTING_MODE_LABELS,
  TOPIC_ROUTING_SAMPLE_TEXTS,
  type ChannelConfig,
  type ForumTopicBinding,
  type ForumTopicTargetType,
  type TopicRoutingMode,
} from "../../shared/studio";
import { authedFetch } from "../firebase";
import {
  formatFirestoreErrorMessage,
  updateWorkspaceChannelCategories,
} from "../firestoreService";

type StoredChannel = ChannelConfig & { verifiedTitle: string };
const CUSTOM_KEYWORD_BANK_STORAGE_KEY = "dastyar_custom_keyword_bank_v1";
const CUSTOM_CATEGORY_KEYWORDS_STORAGE_KEY = "dastyar_custom_category_keywords_v1";

interface SmartRoutingPanelProps {
  botUsername: string;
  isAdmin: boolean;
  workspaceId: string;
  channels: StoredChannel[];
  activeChannel: StoredChannel | null;
  onSelectChannel: (id: string) => void;
  onChannelsChange: (
    next: StoredChannel[],
    options?: { skipRuntimeSync?: boolean; topicForumBindings?: ForumTopicBinding[] }
  ) => void | Promise<boolean>;
  defaultSignature: string;
  botConfigured: boolean;
  topicCategories: string[];
  onTopicCategoriesChange: (
    next: string[],
    options?: { nextChannels?: StoredChannel[]; nextBindings?: ForumTopicBinding[] }
  ) => Promise<boolean> | void;
  topicForumBindings: ForumTopicBinding[];
  onForumBindingsChange: (next: ForumTopicBinding[]) => Promise<boolean> | void;
  defaultRoutingMode?: TopicRoutingMode;
  onDefaultRoutingModeChange?: (mode: TopicRoutingMode) => Promise<void> | void;
  onGoToChannels: () => void;
}

function getBindingChannelIds(
  b: Pick<ForumTopicBinding, "targetChannelIds" | "targetChannelId" | "groupName">,
  channels: StoredChannel[]
): string[] {
  const ids: string[] = [];
  if (Array.isArray(b.targetChannelIds)) {
    for (const id of b.targetChannelIds) {
      if (typeof id === "string" && id.trim() && !ids.includes(id.trim())) {
        ids.push(id.trim());
      }
    }
  }
  if (b.targetChannelId && b.targetChannelId.trim() && !ids.includes(b.targetChannelId.trim())) {
    ids.unshift(b.targetChannelId.trim());
  }
  if (ids.length === 0 && b.groupName) {
    const key = b.groupName.trim().toLowerCase();
    const fallback = channels.find(
      (c) => c.name.trim().toLowerCase() === key || c.chatId.trim().toLowerCase() === key
    );
    if (fallback) ids.push(fallback.id);
  }
  return ids;
}

export const SmartRoutingPanel: React.FC<SmartRoutingPanelProps> = ({
  botUsername,
  isAdmin,
  workspaceId,
  channels,
  activeChannel,
  onSelectChannel,
  onChannelsChange,
  defaultSignature,
  botConfigured,
  topicCategories,
  onTopicCategoriesChange,
  topicForumBindings,
  onForumBindingsChange,
  defaultRoutingMode = "auto",
  onDefaultRoutingModeChange,
  onGoToChannels,
}) => {
  const selectedChannel = useMemo(
    () => activeChannel ?? channels[0] ?? null,
    [activeChannel, channels]
  );

  // Workspace-level topic category registry editor state
  const [newCategoryInput, setNewCategoryInput] = useState("");
  const [editingCategoryName, setEditingCategoryName] = useState<string | null>(null);
  const [editingCategoryDraft, setEditingCategoryDraft] = useState("");
  const [categoryRegistrySaving, setCategoryRegistrySaving] = useState(false);
  const [categoryRegistryNotice, setCategoryRegistryNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // Per-channel category + keyword editor state
  const [channelGroupsDraft, setChannelGroupsDraft] = useState<string[]>(
    normalizeTopicGroupList(selectedChannel?.topicGroups)
  );
  const [keywordsInput, setKeywordsInput] = useState(
    (selectedChannel?.routingKeywords ?? []).join("، ")
  );
  const [customGroupInput, setCustomGroupInput] = useState("");
  const [channelRoutingSaving, setChannelRoutingSaving] = useState(false);
  const [channelRoutingNotice, setChannelRoutingNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // Interactive keyword database / bank state
  const [activeBankCategory, setActiveBankCategory] = useState<string>(
    TOPIC_KEYWORD_BANK[0]?.category ?? "عمومی"
  );
  const [keywordBankSearch, setKeywordBankSearch] = useState("");
  const [customBankKeywordInput, setCustomBankKeywordInput] = useState("");
  const [customKeywordBank, setCustomKeywordBank] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(CUSTOM_KEYWORD_BANK_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 50)
        : [];
    } catch {
      return [];
    }
  });
  const [customCategoryKeywords, setCustomCategoryKeywords] = useState<Record<string, string[]>>(() => {
    try {
      const raw = window.localStorage.getItem(CUSTOM_CATEGORY_KEYWORDS_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (!parsed || typeof parsed !== "object") return {};
      const clean: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (Array.isArray(v)) {
          clean[k] = v
            .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
            .slice(0, 40);
        }
      }
      return clean;
    } catch {
      return {};
    }
  });

  // Batch matrix assignment state
  const [matrixGroupEdits, setMatrixGroupEdits] = useState<Record<string, string[]>>({});
  const [matrixSaving, setMatrixSaving] = useState(false);
  const [matrixNotice, setMatrixNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [routingModeSaving, setRoutingModeSaving] = useState(false);

  // Live routing simulator state
  const [routingTestText, setRoutingTestText] = useState(
    TOPIC_ROUTING_SAMPLE_TEXTS[0]?.text ?? ""
  );
  const [routingTestBusy, setRoutingTestBusy] = useState(false);
  const [routingTestFeedback, setRoutingTestFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // Forum topics automation & diagnostics
  const [forumGroupChatId, setForumGroupChatId] = useState(
    () => topicForumBindings[0]?.chatId ?? ""
  );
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

  // Create single topic
  const [singleCreateOpen, setSingleCreateOpen] = useState(false);
  const [singleCreateTitle, setSingleCreateTitle] = useState("");
  const [singleCreateType, setSingleCreateType] = useState<ForumTopicTargetType>("group");
  const [singleCreateGroup, setSingleCreateGroup] = useState<string>(DEFAULT_TOPIC_GROUP_PRESETS[0]);
  const [singleCreateChannelIds, setSingleCreateChannelIds] = useState<string[]>(() =>
    channels[0]?.id ? [channels[0].id] : []
  );
  const [singleCreateBusy, setSingleCreateBusy] = useState(false);
  const [singleCreateNotice, setSingleCreateNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // Manual bind form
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
  const [manualBindGroupName, setManualBindGroupName] = useState<string>(
    DEFAULT_TOPIC_GROUP_PRESETS[0]
  );
  const [manualBindChannelIds, setManualBindChannelIds] = useState<string[]>(() =>
    channels[0]?.id ? [channels[0].id] : []
  );
  const [manualBindExtraGroupChIds, setManualBindExtraGroupChIds] = useState<string[]>([]);
  const [manualBindNotice, setManualBindNotice] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [manualBindSaving, setManualBindSaving] = useState(false);
  const [testingBindingId, setTestingBindingId] = useState<string | null>(null);

  // Inline edit forum binding
  const [editingBindingId, setEditingBindingId] = useState<string | null>(null);
  const [inlineEditError, setInlineEditError] = useState<string | null>(null);
  const [editBindDraft, setEditBindDraft] = useState<{
    chatId: string;
    chatTitle: string;
    threadId: string;
    topicTitle: string;
    targetType: ForumTopicTargetType;
    groupName: string;
    targetChannelIds: string[];
    groupChannelIds: string[];
    renameInTelegram: boolean;
  } | null>(null);

  const prevSelectedChannelIdRef = useRef<string | null>(selectedChannel?.id ?? null);

  useEffect(() => {
    const nextId = selectedChannel?.id ?? null;
    const idChanged = prevSelectedChannelIdRef.current !== nextId;
    prevSelectedChannelIdRef.current = nextId;
    setChannelGroupsDraft(normalizeTopicGroupList(selectedChannel?.topicGroups));
    setKeywordsInput((selectedChannel?.routingKeywords ?? []).join("، "));
    if (idChanged) {
      setCustomGroupInput("");
      setChannelRoutingNotice(null);
    }
  }, [selectedChannel]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CUSTOM_KEYWORD_BANK_STORAGE_KEY, JSON.stringify(customKeywordBank));
    } catch {
      // Ignore storage quota issues.
    }
  }, [customKeywordBank]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        CUSTOM_CATEGORY_KEYWORDS_STORAGE_KEY,
        JSON.stringify(customCategoryKeywords)
      );
    } catch {
      // Ignore storage quota issues.
    }
  }, [customCategoryKeywords]);

  useEffect(() => {
    const initial: Record<string, string[]> = {};
    for (const ch of channels) {
      initial[ch.id] = normalizeTopicGroupList(ch.topicGroups);
    }
    setMatrixGroupEdits(initial);
  }, [channels]);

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
    if (manualBindChannelIds.length === 0 && channels[0]?.id) {
      setManualBindChannelIds([channels[0].id]);
    }
    if (singleCreateChannelIds.length === 0 && channels[0]?.id) {
      setSingleCreateChannelIds([channels[0].id]);
    }
  }, [channels, manualBindChannelIds.length, singleCreateChannelIds.length]);

  useEffect(() => {
    if (manualBindTargetType === "group") {
      setManualBindExtraGroupChIds(
        getChannelsForGroup(channels, manualBindGroupName).map((c) => c.id)
      );
    }
  }, [manualBindTargetType, manualBindGroupName, channels]);

  const normalizedTopicCategories = useMemo(
    () => normalizeTopicCategoryRegistry(topicCategories),
    [topicCategories]
  );

  const availableGroupOptions = useMemo(() => {
    const set = new Map<string, string>();
    for (const preset of normalizedTopicCategories) {
      set.set(preset.toLowerCase(), preset);
    }
    for (const summary of collectChannelGroups(channels)) {
      set.set(summary.name.toLowerCase(), summary.name);
    }
    for (const grp of channelGroupsDraft) {
      set.set(grp.toLowerCase(), grp);
    }
    for (const editGroups of Object.values(matrixGroupEdits)) {
      for (const grp of editGroups) {
        const clean = normalizeTopicGroupName(grp);
        if (clean) set.set(clean.toLowerCase(), clean);
      }
    }
    for (const b of topicForumBindings) {
      if ((b.targetType || "group") === "group" && b.groupName) {
        const clean = normalizeTopicGroupName(b.groupName);
        if (clean) set.set(clean.toLowerCase(), clean);
      }
    }
    return Array.from(set.values());
  }, [normalizedTopicCategories, channels, channelGroupsDraft, matrixGroupEdits, topicForumBindings]);

  const liveChannelsSnapshot = useMemo(() => {
    return channels.map((c) => {
      const matrixGroups = matrixGroupEdits[c.id];
      if (selectedChannel && c.id === selectedChannel.id) {
        return {
          ...c,
          topicGroups: channelGroupsDraft,
          routingKeywords: normalizeRoutingKeywordList(keywordsInput.split(/[،,\n]+/)),
        };
      }
      if (matrixGroups) {
        return { ...c, topicGroups: matrixGroups };
      }
      return c;
    });
  }, [channels, matrixGroupEdits, selectedChannel, channelGroupsDraft, keywordsInput]);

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
    };
  }, [routingTestText, liveChannelsSnapshot]);

  const parsedChannelKeywords = useMemo(
    () => normalizeRoutingKeywordList(keywordsInput.split(/[،,\n]+/)),
    [keywordsInput]
  );

  const toggleSelectedChannelGroup = (groupName: string) => {
    const clean = normalizeTopicGroupName(groupName);
    if (!clean) return;
    setChannelRoutingNotice(null);
    const exists = channelGroupsDraft.some((g) => g.toLowerCase() === clean.toLowerCase());
    const next = exists
      ? channelGroupsDraft.filter((g) => g.toLowerCase() !== clean.toLowerCase())
      : normalizeTopicGroupList([...channelGroupsDraft, clean]);
    setChannelGroupsDraft(next);
    if (selectedChannel) {
      setMatrixGroupEdits((prev) => ({ ...prev, [selectedChannel.id]: next }));
    }
  };

  const handleCreateWorkspaceCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeTopicGroupName(newCategoryInput);
    if (!clean) {
      setCategoryRegistryNotice({ ok: false, text: "نام دسته‌بندی موضوعی را وارد کنید." });
      return;
    }
    if (normalizedTopicCategories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      setCategoryRegistryNotice({ ok: false, text: `دسته «${clean}» از قبل در فهرست وجود دارد.` });
      return;
    }
    if (normalizedTopicCategories.length >= 30) {
      setCategoryRegistryNotice({
        ok: false,
        text: "سقف ۳۰ دسته‌بندی موضوعی پر شده است؛ ابتدا یکی را حذف یا ویرایش کنید.",
      });
      return;
    }
    const nextCategories = normalizeTopicCategoryRegistry([...normalizedTopicCategories, clean]);
    setCategoryRegistrySaving(true);
    setCategoryRegistryNotice(null);
    try {
      await onTopicCategoriesChange(nextCategories);
      setNewCategoryInput("");
      setCategoryRegistryNotice({
        ok: true,
        text: `دسته‌بندی «${clean}» اضافه و ذخیره شد. اکنون می‌توانید کانال‌ها را عضو آن کنید.`,
      });
    } catch (err) {
      setCategoryRegistryNotice({
        ok: false,
        text: formatFirestoreErrorMessage(err, "خطا هنگام افزودن دسته‌بندی موضوعی"),
      });
    } finally {
      setCategoryRegistrySaving(false);
    }
  };

  const handleSaveRenameCategory = async (oldName: string) => {
    const cleanNew = normalizeTopicGroupName(editingCategoryDraft);
    if (!cleanNew) {
      setCategoryRegistryNotice({ ok: false, text: "نام جدید دسته‌بندی نمی‌تواند خالی باشد." });
      return;
    }
    if (cleanNew.toLowerCase() === oldName.toLowerCase() && cleanNew === oldName) {
      setEditingCategoryName(null);
      setEditingCategoryDraft("");
      return;
    }
    const collision = normalizedTopicCategories.some(
      (c) => c.toLowerCase() !== oldName.toLowerCase() && c.toLowerCase() === cleanNew.toLowerCase()
    );
    if (collision) {
      setCategoryRegistryNotice({
        ok: false,
        text: `دسته دیگری با نام «${cleanNew}» از قبل وجود دارد.`,
      });
      return;
    }

    const nextCategories = normalizeTopicCategoryRegistry(
      normalizedTopicCategories.map((c) =>
        c.toLowerCase() === oldName.toLowerCase() ? cleanNew : c
      )
    );
    const nextChannels = channels.map((ch) => {
      const currentGroups = normalizeTopicGroupList(ch.topicGroups);
      if (!currentGroups.some((g) => g.toLowerCase() === oldName.toLowerCase())) {
        return ch;
      }
      return {
        ...ch,
        topicGroups: normalizeTopicGroupList(
          currentGroups.map((g) => (g.toLowerCase() === oldName.toLowerCase() ? cleanNew : g))
        ),
      };
    });
    const nextBindings = topicForumBindings.map((b) =>
      (b.targetType || "group") === "group" && b.groupName.toLowerCase() === oldName.toLowerCase()
        ? { ...b, groupName: cleanNew }
        : b
    );

    setCategoryRegistrySaving(true);
    setCategoryRegistryNotice(null);
    try {
      await onTopicCategoriesChange(nextCategories, { nextChannels, nextBindings });
      setChannelGroupsDraft((prev) =>
        normalizeTopicGroupList(
          prev.map((g) => (g.toLowerCase() === oldName.toLowerCase() ? cleanNew : g))
        )
      );
      setEditingCategoryName(null);
      setEditingCategoryDraft("");
      setCategoryRegistryNotice({
        ok: true,
        text: `دسته «${oldName}» به «${cleanNew}» تغییر نام یافت و در کانال‌ها به‌روزرسانی شد.`,
      });
    } catch (err) {
      setCategoryRegistryNotice({
        ok: false,
        text: formatFirestoreErrorMessage(err, "خطا هنگام ویرایش نام دسته‌بندی"),
      });
    } finally {
      setCategoryRegistrySaving(false);
    }
  };

  const handleDeleteWorkspaceCategory = async (catName: string) => {
    const nextCategories = normalizedTopicCategories.filter(
      (c) => c.toLowerCase() !== catName.toLowerCase()
    );
    const nextChannels = channels.map((ch) => {
      const currentGroups = normalizeTopicGroupList(ch.topicGroups);
      if (!currentGroups.some((g) => g.toLowerCase() === catName.toLowerCase())) {
        return ch;
      }
      return {
        ...ch,
        topicGroups: currentGroups.filter((g) => g.toLowerCase() !== catName.toLowerCase()),
      };
    });

    setCategoryRegistrySaving(true);
    setCategoryRegistryNotice(null);
    try {
      await onTopicCategoriesChange(nextCategories, { nextChannels });
      setChannelGroupsDraft((prev) =>
        prev.filter((g) => g.toLowerCase() !== catName.toLowerCase())
      );
      if (editingCategoryName?.toLowerCase() === catName.toLowerCase()) {
        setEditingCategoryName(null);
        setEditingCategoryDraft("");
      }
      if (activeBankCategory.toLowerCase() === catName.toLowerCase()) {
        setActiveBankCategory(nextCategories[0] ?? "__custom__");
      }
      setCategoryRegistryNotice({
        ok: true,
        text: `دسته‌بندی «${catName}» از فهرست و عضویت کانال‌ها حذف شد.`,
      });
    } catch (err) {
      setCategoryRegistryNotice({
        ok: false,
        text: formatFirestoreErrorMessage(err, "خطا هنگام حذف دسته‌بندی موضوعی"),
      });
    } finally {
      setCategoryRegistrySaving(false);
    }
  };

  const handleRestoreDefaultCategories = async () => {
    const merged = normalizeTopicCategoryRegistry([
      ...DEFAULT_TOPIC_GROUP_PRESETS,
      ...normalizedTopicCategories,
    ]);
    setCategoryRegistrySaving(true);
    setCategoryRegistryNotice(null);
    try {
      await onTopicCategoriesChange(merged);
      setCategoryRegistryNotice({
        ok: true,
        text: "دسته‌های پیش‌فرض موضوعی بازگردانی و ذخیره شدند.",
      });
    } catch (err) {
      setCategoryRegistryNotice({
        ok: false,
        text: formatFirestoreErrorMessage(err, "خطا هنگام بازگردانی دسته‌های پیش‌فرض"),
      });
    } finally {
      setCategoryRegistrySaving(false);
    }
  };

  const handleAddCustomGroup = async () => {
    const clean = normalizeTopicGroupName(customGroupInput);
    if (!clean) return;
    const next = normalizeTopicGroupList([...channelGroupsDraft, clean]);
    setChannelGroupsDraft(next);
    if (selectedChannel) {
      setMatrixGroupEdits((prev) => ({ ...prev, [selectedChannel.id]: next }));
    }
    setCustomGroupInput("");
    if (!normalizedTopicCategories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      const nextRegistry = normalizeTopicCategoryRegistry([...normalizedTopicCategories, clean]);
      try {
        await onTopicCategoriesChange(nextRegistry);
      } catch {
        // Non-blocking: user can still save on the channel or via registry editor.
      }
    }
  };

  const handleApplyKeywordPreset = (presetGroup: string) => {
    const presetWords =
      presetGroup === "__custom__"
        ? customKeywordBank
        : TOPIC_GROUP_KEYWORD_PRESETS[presetGroup] ?? customCategoryKeywords[presetGroup] ?? [];
    if (presetWords.length === 0) return;
    const merged = normalizeRoutingKeywordList([...parsedChannelKeywords, ...presetWords]);
    setKeywordsInput(merged.join("، "));
    setChannelRoutingNotice(null);
  };

  const handleApplyChannelGroupKeywords = () => {
    const wordsFromGroups = channelGroupsDraft.flatMap(
      (grp) => TOPIC_GROUP_KEYWORD_PRESETS[grp] ?? customCategoryKeywords[grp] ?? []
    );
    if (wordsFromGroups.length === 0) return;
    const merged = normalizeRoutingKeywordList([...parsedChannelKeywords, ...wordsFromGroups]);
    setKeywordsInput(merged.join("، "));
    setChannelRoutingNotice(null);
  };

  const handleToggleBankKeyword = (kw: string) => {
    const clean = kw.trim();
    if (!clean) return;
    setChannelRoutingNotice(null);
    const exists = parsedChannelKeywords.some(
      (item) => item.toLowerCase() === clean.toLowerCase()
    );
    if (exists) {
      const next = parsedChannelKeywords.filter(
        (item) => item.toLowerCase() !== clean.toLowerCase()
      );
      setKeywordsInput(next.join("، "));
      return;
    }
    if (parsedChannelKeywords.length >= 20) {
      setChannelRoutingNotice({
        ok: false,
        text: "سقف ۲۰ کلیدواژه برای هر کانال پر شده است؛ ابتدا یکی از کلیدواژه‌ها را حذف کنید.",
      });
      return;
    }
    const merged = normalizeRoutingKeywordList([...parsedChannelKeywords, clean]);
    setKeywordsInput(merged.join("، "));
  };

  const handleAddToCustomKeywordBank = () => {
    const parts = customBankKeywordInput
      .split(/[،,\n]+/)
      .map((s) => s.trim().slice(0, 40))
      .filter(Boolean);
    if (parts.length === 0) return;
    const isCustomCategoryTab =
      activeBankCategory !== "__custom__" &&
      !TOPIC_KEYWORD_BANK.some((b) => b.category === activeBankCategory);

    if (isCustomCategoryTab) {
      setCustomCategoryKeywords((prev) => {
        const current = prev[activeBankCategory] ?? [];
        const nextCat = [...current];
        for (const p of parts) {
          if (!nextCat.some((x) => x.toLowerCase() === p.toLowerCase())) {
            nextCat.unshift(p);
          }
        }
        return { ...prev, [activeBankCategory]: nextCat.slice(0, 40) };
      });
    } else {
      const nextBank = [...customKeywordBank];
      for (const p of parts) {
        if (!nextBank.some((x) => x.toLowerCase() === p.toLowerCase())) {
          nextBank.unshift(p);
        }
      }
      setCustomKeywordBank(nextBank.slice(0, 50));
      setActiveBankCategory("__custom__");
    }

    const merged = normalizeRoutingKeywordList([...parsedChannelKeywords, ...parts]);
    setKeywordsInput(merged.join("، "));
    setCustomBankKeywordInput("");
    setChannelRoutingNotice(null);
  };

  const handleRemoveKeywordChip = (kw: string) => {
    const next = parsedChannelKeywords.filter((k) => k !== kw);
    setKeywordsInput(next.join("، "));
  };

  const handleSaveSelectedChannelRouting = async () => {
    if (!selectedChannel) return;
    setChannelRoutingSaving(true);
    setChannelRoutingNotice(null);
    try {
      await updateWorkspaceChannelCategories(workspaceId, selectedChannel, {
        topicGroups: channelGroupsDraft,
        routingKeywords: parsedChannelKeywords,
      });
      const updatedCh: StoredChannel = {
        ...selectedChannel,
        topicGroups: channelGroupsDraft,
        routingKeywords: parsedChannelKeywords,
      };
      const nextList = channels.map((c) => (c.id === selectedChannel.id ? updatedCh : c));
      const synced = await onChannelsChange(nextList);
      setChannelRoutingNotice({
        ok: true,
        text:
          isAdmin && synced
            ? `دسته‌بندی و کلیدواژه‌های «${selectedChannel.name}» ذخیره و با ربات همگام شد.`
            : `دسته‌بندی و کلیدواژه‌های «${selectedChannel.name}» ذخیره شد.`,
      });
    } catch (err) {
      setChannelRoutingNotice({
        ok: false,
        text: formatFirestoreErrorMessage(err, "خطا هنگام ذخیره دسته‌بندی و کلیدواژه‌های کانال"),
      });
    } finally {
      setChannelRoutingSaving(false);
    }
  };

  const handleToggleMatrixGroup = (channelId: string, grp: string) => {
    const clean = normalizeTopicGroupName(grp);
    if (!clean) return;
    setMatrixNotice(null);
    const curr =
      matrixGroupEdits[channelId] ??
      normalizeTopicGroupList(channels.find((c) => c.id === channelId)?.topicGroups);
    const exists = curr.some((g) => g.toLowerCase() === clean.toLowerCase());
    const next = exists
      ? curr.filter((g) => g.toLowerCase() !== clean.toLowerCase())
      : normalizeTopicGroupList([...curr, clean]);
    setMatrixGroupEdits((prev) => ({ ...prev, [channelId]: next }));
    if (selectedChannel?.id === channelId) {
      setChannelGroupsDraft(next);
    }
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
          await updateWorkspaceChannelCategories(workspaceId, ch, {
            topicGroups: targetGroups,
          });
          updatedList.push({ ...ch, topicGroups: targetGroups });
          changedCount += 1;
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
            ? `دسته‌بندی موضوعی ${changedCount} کانال با موفقیت ذخیره و با ربات همگام‌سازی شد.`
            : "همه دسته‌بندی‌ها از قبل به‌روز بودند.",
      });
    } catch (err) {
      setMatrixNotice({
        ok: false,
        text: formatFirestoreErrorMessage(err, "خطا هنگام ذخیره دسته‌بندی کانال‌ها"),
      });
    } finally {
      setMatrixSaving(false);
    }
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

  const syncChannelsForGroupCategory = async (
    groupName: string,
    selectedIds: string[],
    options?: { deferRuntimeSync?: boolean }
  ): Promise<void> => {
    const cleanGroup = normalizeTopicGroupName(groupName);
    if (!cleanGroup) return;
    const selectedSet = new Set(selectedIds);
    const updatedList: StoredChannel[] = [];
    let anyChanged = false;

    for (const ch of channels) {
      const currentGroups = normalizeTopicGroupList(ch.topicGroups);
      const isMember = currentGroups.some((g) => g.toLowerCase() === cleanGroup.toLowerCase());
      const shouldBeMember = selectedSet.has(ch.id);

      if (isMember === shouldBeMember) {
        updatedList.push(ch);
        continue;
      }

      const nextGroups = shouldBeMember
        ? normalizeTopicGroupList([...currentGroups, cleanGroup])
        : currentGroups.filter((g) => g.toLowerCase() !== cleanGroup.toLowerCase());

      await updateWorkspaceChannelCategories(workspaceId, ch, { topicGroups: nextGroups });
      updatedList.push({ ...ch, topicGroups: nextGroups });
      anyChanged = true;
    }

    if (anyChanged) {
      await onChannelsChange(updatedList, {
        skipRuntimeSync: Boolean(options?.deferRuntimeSync),
      });
    }
  };

  const handleAutoSetupForumTopics = async (e: React.FormEvent) => {
    e.preventDefault();
    setForumSetupResult(null);
    const cleanChatId = normalizeTelegramChatIdInput(forumGroupChatId);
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
        body: JSON.stringify({
          chatId: cleanChatId,
          onlyMissing: forumOnlyMissing,
          extraGroups: availableGroupOptions,
        }),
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
    if (singleCreateType === "channel" && singleCreateChannelIds.length === 0) {
      setSingleCreateNotice({ ok: false, text: "حداقل یک کانال مقصد انتخاب کنید." });
      return;
    }

    setSingleCreateBusy(true);
    try {
      const selectedChannels = channels.filter((c) => singleCreateChannelIds.includes(c.id));
      const fallbackChannelLabel =
        selectedChannels.length === 1
          ? selectedChannels[0].name
          : selectedChannels.length > 1
            ? `${selectedChannels[0].name} +${selectedChannels.length - 1}`
            : "";

      const res = await authedFetch("/api/telegram/forum/create-topic", {
        method: "POST",
        body: JSON.stringify({
          chatId: cleanChatId,
          topicTitle: singleCreateTitle.trim(),
          targetType: singleCreateType,
          groupName:
            singleCreateType === "channel" ? fallbackChannelLabel : singleCreateGroup,
          targetChannelId:
            singleCreateType === "channel" ? singleCreateChannelIds[0] : undefined,
          targetChannelIds:
            singleCreateType === "channel" ? singleCreateChannelIds : undefined,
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
    let targetChannelIds: string[] | undefined;

    if (manualBindTargetType === "reports") {
      groupName = "گزارشات ربات";
    } else if (manualBindTargetType === "channel") {
      const selected = channels.filter((c) => manualBindChannelIds.includes(c.id));
      if (selected.length === 0) {
        setManualBindNotice({ ok: false, text: "حداقل یک کانال مقصد را انتخاب کنید." });
        return;
      }
      targetChannelIds = selected.map((c) => c.id);
      targetChannelId = selected[0].id;
      groupName =
        selected.length === 1
          ? selected[0].name.slice(0, 40)
          : `${selected[0].name.slice(0, 22)} +${selected.length - 1}`.slice(0, 40);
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
      ...(targetChannelIds ? { targetChannelIds } : {}),
    };

    const filtered = topicForumBindings.filter(
      (b) => !(b.chatId.trim() === cleanChatId && Number(b.threadId || 0) === threadId)
    );
    setManualBindSaving(true);
    try {
      if (manualBindTargetType === "group" && channels.length > 0) {
        await syncChannelsForGroupCategory(groupName, manualBindExtraGroupChIds, {
          deferRuntimeSync: true,
        });
      }
      await onForumBindingsChange([...filtered, newItem].slice(0, 80));
      setManualBindNotice({
        ok: true,
        text: `تاپیک «${topicTitle}» (#${threadId}) ذخیره و متصل شد.`,
      });
      setManualBindTopicTitle("");
      setShowManualBindForm(false);
    } catch (err) {
      setManualBindNotice({
        ok: false,
        text: formatFirestoreErrorMessage(err, "خطا هنگام ذخیره اتصال تاپیک"),
      });
    } finally {
      setManualBindSaving(false);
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
    setManualBindNotice(null);
    setInlineEditError(null);
    const resolvedDirectIds = getBindingChannelIds(b, channels);
    const resolvedGroupIds = getChannelsForGroup(channels, b.groupName).map((c) => c.id);
    setEditingBindingId(b.id);
    setEditBindDraft({
      chatId: b.chatId,
      chatTitle: b.chatTitle,
      threadId: String(b.threadId ?? 0),
      topicTitle: b.topicTitle,
      targetType: b.targetType || "group",
      groupName: b.groupName,
      targetChannelIds:
        resolvedDirectIds.length > 0
          ? resolvedDirectIds
          : channels[0]?.id
            ? [channels[0].id]
            : [],
      groupChannelIds: resolvedGroupIds,
      renameInTelegram: true,
    });
  };

  const handleSaveEditBinding = async (bindingId: string) => {
    if (!editBindDraft) return;
    setInlineEditError(null);
    setManualBindNotice(null);
    const cleanChatId = normalizeTelegramChatIdInput(editBindDraft.chatId);
    if (!isValidTelegramChatId(cleanChatId)) {
      const msg = "شناسه گروه تلگرام معتبر نیست. مثال: -1001234567890 یا @group_username";
      setInlineEditError(msg);
      setManualBindNotice({ ok: false, text: msg });
      return;
    }
    const parsedThread = Number.parseInt(editBindDraft.threadId.trim() || "0", 10);
    const threadId = Number.isFinite(parsedThread) && parsedThread >= 0 ? parsedThread : 0;

    let groupName = normalizeTopicGroupName(editBindDraft.groupName);
    let targetChannelId: string | undefined;
    let targetChannelIds: string[] | undefined;

    if (editBindDraft.targetType === "reports") {
      groupName = "گزارشات ربات";
    } else if (editBindDraft.targetType === "channel") {
      const selectedChannels = channels.filter((c) =>
        editBindDraft.targetChannelIds.includes(c.id)
      );
      if (selectedChannels.length === 0) {
        const msg = "حداقل یک کانال مقصد را انتخاب کنید.";
        setInlineEditError(msg);
        setManualBindNotice({ ok: false, text: msg });
        return;
      }
      targetChannelIds = selectedChannels.map((c) => c.id);
      targetChannelId = selectedChannels[0].id;
      groupName =
        selectedChannels.length === 1
          ? selectedChannels[0].name.slice(0, 40)
          : `${selectedChannels[0].name.slice(0, 22)} +${selectedChannels.length - 1}`.slice(
              0,
              40
            );
    } else if (!groupName) {
      const msg = "نام دسته موضوعی را وارد کنید.";
      setInlineEditError(msg);
      setManualBindNotice({ ok: false, text: msg });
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
      ...(targetChannelIds ? { targetChannelIds } : {}),
    };

    setManualBindSaving(true);
    try {
      // Sync channel memberships for group topics without racing runtime bindings overwrite
      if (editBindDraft.targetType === "group" && channels.length > 0) {
        await syncChannelsForGroupCategory(groupName, editBindDraft.groupChannelIds, {
          deferRuntimeSync: true,
        });
      }

      const nextLocalList = topicForumBindings
        .filter(
          (item) =>
            item.id === bindingId ||
            !(item.chatId.trim() === cleanChatId && Number(item.threadId || 0) === threadId)
        )
        .map((item) => (item.id === bindingId ? updated : item));

      let serverWarning: string | undefined;
      let finalBindings = nextLocalList;

      if (isAdmin && botConfigured) {
        try {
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
              targetChannelIds: updated.targetChannelIds,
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
            finalBindings = data.bindings.some((item) => item.id === bindingId)
              ? data.bindings
              : nextLocalList;
            serverWarning = data.warning;
          } else {
            serverWarning = data.error || "همگام‌سازی فوری تلگرام با خطا مواجه شد";
          }
        } catch {
          serverWarning = "ارتباط با سرور تلگرام موقتاً برقرار نشد";
        }
      }

      await onForumBindingsChange(finalBindings);
      setEditingBindingId(null);
      setEditBindDraft(null);
      setInlineEditError(null);
      setManualBindNotice({
        ok: true,
        text: serverWarning
          ? `تغییرات اتصال «${updated.topicTitle}» ذخیره شد (${serverWarning}).`
          : `اتصال «${updated.topicTitle}» با موفقیت ذخیره و در ربات اعمال شد.`,
      });
    } catch (err) {
      const formatted = formatFirestoreErrorMessage(err, "خطا هنگام ذخیره ویرایش تاپیک");
      setInlineEditError(formatted);
      setManualBindNotice({
        ok: false,
        text: formatted,
      });
    } finally {
      setManualBindSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header & Routing Strategy Mode */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <Shuffle className="h-5 w-5 text-sky-600" />
              <span>هدایت هوشمند و ارسال هم‌زمان به چند کانال</span>
            </h1>
            <p className="mt-1 text-xs leading-5 text-slate-600">
              دسته‌های موضوعی کانال‌ها، کلیدواژه‌های تشخیص خودکار، تست زنده مسیریابی و اتصال گروه تلگرامی موضوع‌دار (Forum Topics) را در این بخش مدیریت کنید.
            </p>
          </div>
          {channels.length === 0 ? (
            <button
              type="button"
              onClick={onGoToChannels}
              className="whitespace-nowrap rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700"
            >
              افزودن اولین کانال
            </button>
          ) : (
            <button
              type="button"
              onClick={onGoToChannels}
              className="whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              مدیریت و تنظیمات پایه کانال‌ها ({channels.length})
            </button>
          )}
        </div>

        {/* 3 Clear Routing Paths */}
        <div className="mt-5 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 text-xs leading-5 text-slate-700 md:grid-cols-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="font-bold text-slate-900">۱. با هشتگ یا دستور در متن (# یا !)</div>
            <p className="mt-1 text-slate-600">
              اگر در متن خبر <code className="font-mono text-sky-800" dir="ltr">#سیاسی</code> یا{" "}
              <code className="font-mono text-sky-800" dir="ltr">!بین‌الملل</code> بنویسید، به همه کانال‌های آن دسته می‌رود (نشانهٔ <code className="font-mono" dir="ltr">!</code> پاک می‌شود).
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="font-bold text-slate-900">۲. تشخیص خودکار کلیدواژه</div>
            <p className="mt-1 text-slate-600">
              در حالت «تشخیص خودکار»، وجود هر یک از کلیدواژه‌های تعریف‌شده در متن، پیام را خودکار به همان کانال و کانال‌های هم‌دسته هدایت می‌کند.
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="font-bold text-slate-900">۳. از طریق تاپیک گروه تلگرام</div>
            <p className="mt-1 text-slate-600">
              هر پیام یا رسانه‌ای داخل تاپیک یک دسته (مثلاً «ورزشی» یا «بین‌الملل») بفرستید، مستقیم به همه کانال‌های عضو آن دسته ارسال می‌شود.
            </p>
          </div>
        </div>

        {onDefaultRoutingModeChange && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/50 px-4 py-3">
            <div>
              <div className="text-xs font-bold text-slate-900">
                حالت پیش‌فرض هدایت پیام‌های مستقیم در ربات تلگرام
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                هنگام ارسال مستقیم پیام به ربات{" "}
                <span className="font-mono text-slate-700" dir="ltr">
                  @{botUsername.replace(/^@/, "")}
                </span>
                ، مقصد بر این اساس انتخاب می‌شود:
              </p>
            </div>
            <div className="inline-flex flex-wrap rounded-lg bg-slate-200/70 p-0.5 text-xs font-semibold">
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
                  className={`rounded-md px-3 py-1 transition-colors ${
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
        )}
      </section>

      {/* Section 0: Topic Categories Registry Settings */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              تنظیمات و مدیریت دسته‌بندی‌های موضوعی
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              دسته‌بندی‌های پایه و سفارشی فضای کاری (مثل «طنز و سرگرمی»، «حوادث» و...) را اینجا بسازید، ویرایش نام دهید یا حذف کنید تا در کل پنل و ربات اعمال شوند.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {normalizedTopicCategories.length} / 30 دسته
            </span>
            <button
              type="button"
              disabled={categoryRegistrySaving}
              onClick={() => void handleRestoreDefaultCategories()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45"
            >
              <RefreshCw className="h-3 w-3" />
              <span>بازگردانی دسته‌های پیش‌فرض</span>
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => void handleCreateWorkspaceCategory(e)}
          className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4"
        >
          <input
            type="text"
            maxLength={40}
            value={newCategoryInput}
            onChange={(e) => {
              setNewCategoryInput(e.target.value);
              setCategoryRegistryNotice(null);
            }}
            placeholder="نام دسته‌بندی جدید (مثلاً طنز و سرگرمی، سلامت، خودرو)..."
            className="min-w-[240px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-sky-600 focus:outline-none"
          />
          <button
            type="submit"
            disabled={categoryRegistrySaving || !newCategoryInput.trim()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{categoryRegistrySaving ? "در حال ذخیره..." : "افزودن دسته‌بندی"}</span>
          </button>
        </form>

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {normalizedTopicCategories.map((cat) => {
            const isEditing = editingCategoryName === cat;
            const channelCount = getChannelsForGroup(channels, cat).length;
            return (
              <div
                key={cat}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2"
              >
                {isEditing ? (
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    <input
                      type="text"
                      maxLength={40}
                      value={editingCategoryDraft}
                      onChange={(e) => setEditingCategoryDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleSaveRenameCategory(cat);
                        } else if (e.key === "Escape") {
                          setEditingCategoryName(null);
                          setEditingCategoryDraft("");
                        }
                      }}
                      className="min-w-0 flex-1 rounded border border-sky-400 bg-white px-2 py-1 text-xs focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={categoryRegistrySaving}
                      onClick={() => void handleSaveRenameCategory(cat)}
                      title="ذخیره نام جدید"
                      className="rounded bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-45"
                    >
                      ذخیره
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCategoryName(null);
                        setEditingCategoryDraft("");
                      }}
                      title="انصراف"
                      className="rounded border border-slate-300 bg-white p-1 text-slate-600 hover:bg-slate-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-slate-900">{cat}</div>
                      <div className="text-[11px] text-slate-500">
                        {channelCount > 0 ? `${channelCount} کانال متصل` : "بدون کانال متصل"}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={categoryRegistrySaving}
                        onClick={() => {
                          setEditingCategoryName(cat);
                          setEditingCategoryDraft(cat);
                          setCategoryRegistryNotice(null);
                        }}
                        title={`ویرایش ${cat}`}
                        className="rounded border border-slate-200 bg-white p-1.5 text-slate-600 hover:border-sky-500 hover:text-sky-700 disabled:opacity-45"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={categoryRegistrySaving}
                        onClick={() => void handleDeleteWorkspaceCategory(cat)}
                        title={`حذف ${cat}`}
                        className="rounded border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-red-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-45"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>

        {categoryRegistryNotice && (
          <p
            className={`mt-3 text-xs font-semibold ${
              categoryRegistryNotice.ok ? "text-emerald-700" : "text-red-600"
            }`}
          >
            {categoryRegistryNotice.text}
          </p>
        )}
      </section>

      {/* Section 1: Batch Multi-Channel Category Assignment */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              تخصیص سریع دسته‌بندی برای همه کانال‌ها هم‌زمان
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              به‌سادگی مشخص کنید هر کانال عضو کدام یک از دسته‌بندی‌های تعریف‌شده باشد و با یک کلیک ذخیره کنید.
            </p>
          </div>
          {channels.length > 0 && (
            <button
              type="button"
              disabled={matrixSaving}
              onClick={() => void handleSaveAllChannelCategories()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{matrixSaving ? "در حال ذخیره..." : "ذخیره دسته‌بندی همه کانال‌ها"}</span>
            </button>
          )}
        </div>

        {channels.length === 0 ? (
          <p className="mt-4 border-t border-slate-100 pt-4 text-xs text-slate-500">
            هنوز هیچ کانالی در فضای کاری ثبت نشده است. ابتدا از بخش «کانال‌ها» کانال‌های خود را اضافه کنید.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto border-t border-slate-100 pt-3">
            <table className="w-full min-w-[600px] text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 font-semibold text-slate-500">
                  <th className="py-2">کانال</th>
                  <th className="py-2 pr-3">دسته‌های موضوعی عضو</th>
                  <th className="py-2 pr-3">کلیدواژه</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {channels.map((ch) => {
                  const chGroups = matrixGroupEdits[ch.id] ?? normalizeTopicGroupList(ch.topicGroups);
                  const isFocused = selectedChannel?.id === ch.id;
                  return (
                    <tr key={ch.id} className={isFocused ? "bg-sky-50/40" : "hover:bg-slate-50"}>
                      <td className="py-2.5 font-semibold text-slate-900">
                        <button
                          type="button"
                          onClick={() => onSelectChannel(ch.id)}
                          className="text-right hover:text-sky-700"
                        >
                          {ch.name}
                        </button>
                        <div className="font-mono text-[11px] font-normal text-slate-400" dir="ltr">
                          {ch.chatId}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="flex flex-wrap gap-1.5">
                          {availableGroupOptions.map((grp) => {
                            const on = chGroups.some(
                              (g) => g.toLowerCase() === grp.toLowerCase()
                            );
                            return (
                              <button
                                key={grp}
                                type="button"
                                onClick={() => handleToggleMatrixGroup(ch.id, grp)}
                                className={`rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
                                  on
                                    ? "border-sky-600 bg-sky-50 text-sky-800"
                                    : "border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-900"
                                }`}
                              >
                                {on ? `✓ ${grp}` : grp}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-xs tabular-nums text-slate-500">
                        <button
                          type="button"
                          onClick={() => onSelectChannel(ch.id)}
                          className="font-semibold text-sky-700 hover:underline"
                        >
                          {(ch.routingKeywords ?? []).length > 0
                            ? `${(ch.routingKeywords ?? []).length} کلیدواژه (ویرایش)`
                            : "افزودن کلیدواژه"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {matrixNotice && (
          <p
            className={`mt-3 text-xs font-semibold ${
              matrixNotice.ok ? "text-emerald-700" : "text-red-600"
            }`}
          >
            {matrixNotice.text}
          </p>
        )}
      </section>

      {/* Section 2: Per-Channel Keywords & Distribution Overview */}
      {selectedChannel && (
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                دسته‌بندی موضوعی و کلیدواژه‌های هدایت هوشمند
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                تنظیم دقیق دسته‌ها، گروه دلخواه و کلیدواژه‌های تشخیص خودکار برای هر کانال به همراه نقشه کلی توزیع موضوعی.
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              <select
                value={selectedChannel.id}
                onChange={(e) => onSelectChannel(e.target.value)}
                aria-label="انتخاب کانال برای تنظیم کلیدواژه"
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900"
              >
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.name} ({ch.chatId})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={channelRoutingSaving}
                onClick={() => void handleSaveSelectedChannelRouting()}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{channelRoutingSaving ? "در حال ذخیره..." : "ذخیره کلیدواژه و دسته‌ها"}</span>
              </button>
            </div>
          </div>

          <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">
                عضویت «{selectedChannel.name}» در دسته‌های موضوعی:
              </span>
              <span className="font-mono text-xs tabular-nums text-slate-500">
                {channelGroupsDraft.length} / 10 دسته · {parsedChannelKeywords.length} / 20 کلیدواژه
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {availableGroupOptions.map((grp) => {
                const active = channelGroupsDraft.some(
                  (g) => g.toLowerCase() === grp.toLowerCase()
                );
                return (
                  <button
                    key={grp}
                    type="button"
                    onClick={() => toggleSelectedChannelGroup(grp)}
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
                  placeholder="نام دسته دلخواه (مثلاً حوادث)..."
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-sky-600 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!customGroupInput.trim() || channelGroupsDraft.length >= 10}
                  onClick={handleAddCustomGroup}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>افزودن</span>
                </button>
              </div>
              <input
                type="text"
                maxLength={400}
                value={keywordsInput}
                onChange={(e) => setKeywordsInput(e.target.value)}
                placeholder="کلیدواژه‌های تشخیص خودکار (با کاما جدا کنید: مجلس، انتخابات، دولت)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-sky-600 focus:outline-none sm:col-span-7"
              />
            </div>

            {/* Interactive Keyword Database & Curated Presets */}
            {(() => {
              const queryClean = keywordBankSearch.trim().toLowerCase();
              const customWorkspaceCategories = availableGroupOptions.filter(
                (grp) => !TOPIC_KEYWORD_BANK.some((b) => b.category.toLowerCase() === grp.toLowerCase())
              );
              const activeBankMeta = TOPIC_KEYWORD_BANK.find(
                (b) => b.category === activeBankCategory
              );
              const activeCustomCatWords =
                activeBankCategory !== "__custom__" && !activeBankMeta
                  ? customCategoryKeywords[activeBankCategory] ?? []
                  : [];
              const displayedWords: Array<{ word: string; category: string }> = queryClean
                ? [
                    ...customKeywordBank
                      .filter((w) => w.toLowerCase().includes(queryClean))
                      .map((w) => ({ word: w, category: "سفارشی من" })),
                    ...Object.entries(customCategoryKeywords).flatMap(([cat, words]) =>
                      words
                        .filter((w) => w.toLowerCase().includes(queryClean))
                        .map((w) => ({ word: w, category: cat }))
                    ),
                    ...TOPIC_KEYWORD_BANK.flatMap((b) =>
                      b.keywords
                        .filter((w) => w.toLowerCase().includes(queryClean))
                        .map((w) => ({ word: w, category: b.category }))
                    ),
                  ]
                : activeBankCategory === "__custom__"
                  ? customKeywordBank.map((w) => ({ word: w, category: "سفارشی من" }))
                  : activeBankMeta
                    ? activeBankMeta.keywords.map((w) => ({
                        word: w,
                        category: activeBankCategory,
                      }))
                    : activeCustomCatWords.map((w) => ({
                        word: w,
                        category: activeBankCategory,
                      }));

              const selectedKeywordSet = new Set(
                parsedChannelKeywords.map((k) => k.toLowerCase())
              );

              return (
                <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <BookOpen className="h-4 w-4 text-sky-600" />
                      <div>
                        <div className="text-xs font-bold text-slate-900">
                          بانک اطلاعاتی کلیدواژه و بسته‌های آماده
                        </div>
                        <p className="text-[11px] text-slate-500">
                          روی هر کلیدواژه کلیک کنید تا برای این کانال فعال/حذف شود، یا کل بسته موضوعی را یک‌جا اضافه کنید.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {channelGroupsDraft.length > 0 && (
                        <button
                          type="button"
                          onClick={handleApplyChannelGroupKeywords}
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-100"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>پیشنهاد خودکار بر اساس دسته‌های این کانال</span>
                        </button>
                      )}
                      {parsedChannelKeywords.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setKeywordsInput("");
                            setChannelRoutingNotice(null);
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:border-red-300 hover:text-red-600"
                        >
                          پاک‌کردن لیست ({parsedChannelKeywords.length})
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Category Tabs + Bank Search */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                    <div className="flex flex-wrap gap-1">
                      {TOPIC_KEYWORD_BANK.map((bank) => {
                        const isActiveTab = !queryClean && activeBankCategory === bank.category;
                        const activeCount = bank.keywords.filter((w) =>
                          selectedKeywordSet.has(w.toLowerCase())
                        ).length;
                        return (
                          <button
                            key={bank.category}
                            type="button"
                            onClick={() => {
                              setKeywordBankSearch("");
                              setActiveBankCategory(bank.category);
                            }}
                            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                              isActiveTab
                                ? "bg-slate-900 text-white"
                                : "bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                            }`}
                          >
                            <span>{bank.category}</span>
                            {activeCount > 0 && (
                              <span
                                className={`mr-1 font-mono tabular-nums ${
                                  isActiveTab ? "text-sky-300" : "text-sky-700"
                                }`}
                              >
                                ({activeCount})
                              </span>
                            )}
                          </button>
                        );
                      })}
                      {customWorkspaceCategories.map((cat) => {
                        const isActiveTab = !queryClean && activeBankCategory === cat;
                        const catWords = customCategoryKeywords[cat] ?? [];
                        const activeCount = catWords.filter((w) =>
                          selectedKeywordSet.has(w.toLowerCase())
                        ).length;
                        return (
                          <button
                            key={`ws-cat:${cat}`}
                            type="button"
                            onClick={() => {
                              setKeywordBankSearch("");
                              setActiveBankCategory(cat);
                            }}
                            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                              isActiveTab
                                ? "bg-slate-900 text-white"
                                : "bg-white text-slate-700 ring-1 ring-sky-200 hover:bg-sky-50"
                            }`}
                          >
                            <span>{cat}</span>
                            {(activeCount > 0 || catWords.length > 0) && (
                              <span
                                className={`mr-1 font-mono tabular-nums ${
                                  isActiveTab ? "text-sky-300" : "text-sky-700"
                                }`}
                              >
                                ({activeCount > 0 ? activeCount : catWords.length})
                              </span>
                            )}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => {
                          setKeywordBankSearch("");
                          setActiveBankCategory("__custom__");
                        }}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          !queryClean && activeBankCategory === "__custom__"
                            ? "bg-slate-900 text-white"
                            : "bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                        }`}
                      >
                        سفارشی من
                        {customKeywordBank.length > 0 && (
                          <span className="mr-1 font-mono tabular-nums opacity-75">
                            ({customKeywordBank.length})
                          </span>
                        )}
                      </button>
                    </div>

                    <div className="relative min-w-[200px]">
                      <Search className="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        maxLength={40}
                        value={keywordBankSearch}
                        onChange={(e) => setKeywordBankSearch(e.target.value)}
                        placeholder="جست‌وجو در بانک کلیدواژه..."
                        className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-8 pl-2.5 text-[11px] focus:border-sky-600 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Active Category Description + Bulk Add */}
                  {!queryClean && activeBankMeta && (
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                      <span>{activeBankMeta.description}</span>
                      <button
                        type="button"
                        onClick={() => handleApplyKeywordPreset(activeBankMeta.category)}
                        className="inline-flex items-center gap-1 rounded-md bg-white px-2.5 py-1 font-semibold text-sky-800 ring-1 ring-slate-200 hover:ring-sky-500"
                      >
                        <Plus className="h-3 w-3" />
                        <span>افزودن بسته {activeBankMeta.category}</span>
                      </button>
                    </div>
                  )}
                  {!queryClean && !activeBankMeta && activeBankCategory !== "__custom__" && (
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                      <span>
                        دسته اختصاصی «{activeBankCategory}» — کلیدواژه‌های دلخواه را از کادر زیر برای این موضوع اضافه کنید.
                      </span>
                      {activeCustomCatWords.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleApplyKeywordPreset(activeBankCategory)}
                          className="inline-flex items-center gap-1 rounded-md bg-white px-2.5 py-1 font-semibold text-sky-800 ring-1 ring-slate-200 hover:ring-sky-500"
                        >
                          <Plus className="h-3 w-3" />
                          <span>افزودن بسته {activeBankCategory}</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Clickable Keyword Grid */}
                  {displayedWords.length > 0 ? (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {displayedWords.map(({ word, category }) => {
                        const selected = selectedKeywordSet.has(word.toLowerCase());
                        return (
                          <button
                            key={`${category}:${word}`}
                            type="button"
                            onClick={() => handleToggleBankKeyword(word)}
                            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                              selected
                                ? "border-sky-600 bg-sky-50 text-sky-900"
                                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:text-slate-900"
                            }`}
                          >
                            {selected ? (
                              <Check className="h-3 w-3 text-sky-700" />
                            ) : (
                              <Plus className="h-3 w-3 text-slate-400" />
                            )}
                            <span>{word}</span>
                            {queryClean && (
                              <span className="text-[10px] font-normal text-slate-400">
                                ({category})
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="mt-2.5 text-[11px] text-slate-500">
                      {queryClean
                        ? "کلیدواژه‌ای مطابق جست‌وجوی شما در بانک یافت نشد؛ می‌توانید آن را در کادر زیر اضافه کنید."
                        : activeBankCategory !== "__custom__" && !activeBankMeta
                          ? `هنوز کلیدواژه‌ای برای دسته «${activeBankCategory}» ثبت نکرده‌اید؛ از کادر زیر اضافه کنید.`
                          : "هنوز کلیدواژه‌ای در بانک سفارشی خود ذخیره نکرده‌اید."}
                    </p>
                  )}

                  {/* Save reusable custom keyword into bank */}
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-2.5">
                    <input
                      type="text"
                      maxLength={80}
                      value={customBankKeywordInput}
                      onChange={(e) => setCustomBankKeywordInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddToCustomKeywordBank();
                        }
                      }}
                      placeholder="افزودن کلیدواژه جدید به بانک سفارشی و این کانال (مثلاً قیمت سکه)..."
                      className="min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] focus:border-sky-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={!customBankKeywordInput.trim()}
                      onClick={handleAddToCustomKeywordBank}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-45"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>ذخیره در بانک و افزودن</span>
                    </button>
                  </div>

                  {/* Active Keywords on this Channel */}
                  {parsedChannelKeywords.length > 0 && (
                    <div className="mt-3 border-t border-slate-200 pt-2.5">
                      <div className="mb-1.5 text-[11px] font-semibold text-slate-700">
                        کلیدواژه‌های فعال برای «{selectedChannel.name}» ({parsedChannelKeywords.length} / 20):
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {parsedChannelKeywords.map((kw) => (
                          <button
                            key={kw}
                            type="button"
                            onClick={() => handleRemoveKeywordChip(kw)}
                            title="حذف کلیدواژه"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-800 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                          >
                            <span>{kw}</span>
                            <X className="h-3 w-3" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {channelRoutingNotice && (
              <p
                className={`text-xs font-semibold ${
                  channelRoutingNotice.ok ? "text-emerald-700" : "text-red-600"
                }`}
              >
                {channelRoutingNotice.text}
              </p>
            )}

            {/* Distribution map */}
            <div className="border-t border-slate-100 pt-4">
              <div className="text-xs font-bold text-slate-800">
                نقشه توزیع کانال‌ها در دسته‌های موضوعی
              </div>
              {liveGroupSummaries.length > 0 ? (
                <div className="mt-2 overflow-x-auto">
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
                <p className="mt-2 text-xs text-amber-700">
                  هنوز هیچ کانالی عضو دسته‌های موضوعی نیست؛ از جدول بالا برای هر کانال حداقل یک دسته انتخاب کنید.
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Section 3: Live Smart Routing Simulator */}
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
                  setRoutingTestText(sample.text);
                  setRoutingTestFeedback(null);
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
          onChange={(e) => setRoutingTestText(e.target.value)}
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
            onClick={() => void handleExecuteSmartRoutingTest()}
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

      {/* Section 4: Telegram Forum Topics */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              اتصال گروه تلگرامی موضوع‌دار (Forum Topics) به کانال‌ها
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              یک سوپرگروه با Topics بسازید و هر تاپیک را به یک یا چند کانال یا دسته موضوعی متصل کنید تا پیام‌های ادمین خودکار منتشر شوند.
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
              یک گروه تلگرامی بسازید و در تنظیمات گروه گزینه Topics را یک‌بار روشن (ON) کنید.
            </p>
          </li>
          <li className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <span className="font-bold text-slate-900">۲. افزودن ربات به عنوان ادمین</span>
            <p className="mt-1 leading-5 text-slate-600">
              ربات{" "}
              <span className="font-mono font-semibold text-slate-900" dir="ltr">
                @{botUsername.replace(/^@/, "")}
              </span>{" "}
              را در گروه ادمین کنید و دسترسی <span className="font-semibold">Manage Topics</span> بدهید.
            </p>
          </li>
          <li className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <span className="font-bold text-slate-900">۳. ساخت خودکار همه تاپیک‌ها</span>
            <p className="mt-1 leading-5 text-slate-600">
              شناسه گروه را وارد کنید یا داخل گروه دستور{" "}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-sky-800" dir="ltr">
                /setupgroup
              </code>{" "}
              را بفرستید تا ۷ دسته اصلی (از جمله بین‌الملل)، همه کانال‌ها و تاپیک گزارشات ساخته شوند.
            </p>
          </li>
        </ol>

        {/* Automated Forum Topics Builder */}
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
                شامل دسته‌های عمومی، سیاسی، ورزشی، اقتصادی، فناوری، فرهنگی و بین‌الملل + تاپیک اختصاصی برای تک‌تک{" "}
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
                      همه دسترسی‌های گروه سالم است و ربات پیام‌های داخل تاپیک‌ها را دریافت می‌کند.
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

        {/* Create Single Forum Topic */}
        {singleCreateOpen && (
          <form
            onSubmit={(e) => void handleCreateSingleForumTopic(e)}
            className="mt-3 grid grid-cols-1 gap-2.5 rounded-xl border border-sky-200 bg-sky-50/40 p-4 sm:grid-cols-12 sm:items-end"
          >
            <div className="sm:col-span-12">
              <div className="text-xs font-bold text-slate-900">
                ساخت یک تاپیک جدید در گروه و اتصال مستقیم به یک یا چند کانال یا دسته
              </div>
            </div>
            <label className="block text-[11px] font-semibold text-slate-700 sm:col-span-4">
              عنوان تاپیک جدید در تلگرام
              <input
                type="text"
                maxLength={80}
                value={singleCreateTitle}
                onChange={(e) => setSingleCreateTitle(e.target.value)}
                placeholder="مثلاً: 🌍 اخبار بین‌الملل"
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
                <option value="channel">انتخاب مستقیم کانال(ها)</option>
                <option value="reports">گزارشات و باگ‌های ربات</option>
              </select>
            </label>
            <div className="sm:col-span-3">
              {singleCreateType === "group" ? (
                <label className="block text-[11px] font-semibold text-slate-700">
                  دسته مقصد
                  <select
                    value={
                      availableGroupOptions.includes(singleCreateGroup)
                        ? singleCreateGroup
                        : "__custom__"
                    }
                    onChange={(e) => {
                      if (e.target.value === "__custom__") {
                        setSingleCreateGroup("");
                      } else {
                        setSingleCreateGroup(e.target.value);
                      }
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-normal"
                  >
                    {availableGroupOptions.map((g) => (
                      <option key={g} value={g}>
                        {g} ({getChannelsForGroup(liveChannelsSnapshot, g).length} کانال)
                      </option>
                    ))}
                    <option value="__custom__">+ دسته دلخواه...</option>
                  </select>
                  {!availableGroupOptions.includes(singleCreateGroup) && (
                    <input
                      type="text"
                      maxLength={40}
                      value={singleCreateGroup}
                      onChange={(e) => setSingleCreateGroup(e.target.value)}
                      placeholder="نام دسته دلخواه را بنویسید..."
                      className="mt-1 w-full rounded-lg border border-sky-300 bg-white px-2 py-1 text-xs font-normal"
                    />
                  )}
                </label>
              ) : singleCreateType === "channel" ? (
                <div className="text-[11px] font-semibold text-slate-700">
                  کانال‌های مقصد ({singleCreateChannelIds.length} انتخاب‌شده)
                </div>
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

            {singleCreateType === "channel" && channels.length > 0 && (
              <div className="flex flex-wrap gap-2 border-t border-sky-200/70 pt-2.5 sm:col-span-12">
                {channels.map((ch) => {
                  const checked = singleCreateChannelIds.includes(ch.id);
                  return (
                    <label
                      key={ch.id}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs ${
                        checked
                          ? "border-sky-600 bg-white font-semibold text-sky-900"
                          : "border-slate-200 bg-white text-slate-600"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSingleCreateChannelIds((prev) =>
                            prev.includes(ch.id)
                              ? prev.filter((id) => id !== ch.id)
                              : [...prev, ch.id]
                          )
                        }
                        className="h-3.5 w-3.5 accent-sky-600"
                      />
                      <span>{ch.name}</span>
                      <span className="font-mono text-[10px] text-slate-400" dir="ltr">
                        {ch.chatId}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}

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

        {/* Manual Add / Bind Topic Form */}
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-slate-900">
                اتصال دستی یا ویرایش تاپیک به کانال یا دسته موضوعی
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500">
                تاپیک‌های ساخته‌شده را می‌توانید به یک دسته یا چند کانال موجود متصل و در جدول زیر ویرایش کنید.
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
              className="mt-3 space-y-3 border-t border-slate-100 pt-3"
            >
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-end">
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

                <label className="block text-[11px] font-semibold text-slate-700 sm:col-span-3">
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
                    <option value="channel">انتخاب مستقیم کانال(ها)</option>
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
                          if (e.target.value === "__custom__") {
                            setManualBindGroupName("");
                          } else {
                            setManualBindGroupName(e.target.value);
                          }
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-normal"
                      >
                        {availableGroupOptions.map((g) => (
                          <option key={g} value={g}>
                            {g} ({getChannelsForGroup(liveChannelsSnapshot, g).length} کانال)
                          </option>
                        ))}
                        <option value="__custom__">+ دسته دلخواه...</option>
                      </select>
                      {!availableGroupOptions.includes(manualBindGroupName) && (
                        <input
                          type="text"
                          maxLength={40}
                          value={manualBindGroupName}
                          onChange={(e) => setManualBindGroupName(e.target.value)}
                          placeholder="نام دسته دلخواه..."
                          className="mt-1 w-full rounded-lg border border-sky-300 bg-white px-2 py-1 text-xs font-normal"
                        />
                      )}
                    </label>
                  ) : (
                    <button
                      type="submit"
                      disabled={manualBindSaving}
                      className="inline-flex w-full items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>ثبت اتصال</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Channel Checklist inside Manual Add Form */}
              {manualBindTargetType !== "reports" && channels.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-700">
                    <span>
                      {manualBindTargetType === "channel"
                        ? `کانال‌های موجود برای اتصال مستقیم به این تاپیک (${manualBindChannelIds.length} انتخاب‌شده):`
                        : `کانال‌های عضو دسته «${manualBindGroupName}» (با تیک‌زدن، کانال‌های موجود هم عضو این دسته می‌شوند):`}
                    </span>
                    {manualBindTargetType === "group" && (
                      <button
                        type="submit"
                        disabled={manualBindSaving}
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45"
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>ثبت اتصال</span>
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {channels.map((ch) => {
                      const list =
                        manualBindTargetType === "channel"
                          ? manualBindChannelIds
                          : manualBindExtraGroupChIds;
                      const checked = list.includes(ch.id);
                      return (
                        <label
                          key={ch.id}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs ${
                            checked
                              ? "border-sky-600 bg-white font-semibold text-sky-900"
                              : "border-slate-200 bg-white text-slate-600"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              if (manualBindTargetType === "channel") {
                                setManualBindChannelIds((prev) =>
                                  prev.includes(ch.id)
                                    ? prev.filter((id) => id !== ch.id)
                                    : [...prev, ch.id]
                                );
                              } else {
                                setManualBindExtraGroupChIds((prev) =>
                                  prev.includes(ch.id)
                                    ? prev.filter((id) => id !== ch.id)
                                    : [...prev, ch.id]
                                );
                              }
                            }}
                            className="h-3.5 w-3.5 accent-sky-600"
                          />
                          <span>{ch.name}</span>
                          <span className="font-mono text-[10px] text-slate-400" dir="ltr">
                            {ch.chatId}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </form>
          )}
        </div>

        {/* Forum Topic Bindings Table with Inline Multi-Channel Edit */}
        {topicForumBindings.length > 0 ? (
          <div className="mt-4 overflow-x-auto border-t border-slate-100 pt-3">
            <table className="w-full min-w-[740px] text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 font-semibold text-slate-500">
                  <th className="py-2">گروه تلگرام</th>
                  <th className="py-2 pr-3">تاپیک</th>
                  <th className="py-2 pr-3">نوع اتصال</th>
                  <th className="py-2 pr-3">کانال‌های متصل</th>
                  <th className="w-32 py-2 text-left">مدیریت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {topicForumBindings.map((b) => {
                  const isEditing = editingBindingId === b.id && editBindDraft !== null;
                  const tType = b.targetType || "group";
                  const connectedDirectIds = getBindingChannelIds(b, channels);
                  const connectedDirectChannels = channels.filter((c) =>
                    connectedDirectIds.includes(c.id)
                  );
                  const connectedGroupChannels = getChannelsForGroup(channels, b.groupName);
                  const needsSync =
                    tType === "channel" &&
                    connectedDirectChannels.length > 0 &&
                    (!b.targetChannelId ||
                      !b.targetChannelIds ||
                      b.targetChannelIds.length !== connectedDirectChannels.length);

                  if (isEditing && editBindDraft) {
                    return (
                      <tr key={b.id} className="bg-sky-50/40 align-top">
                        <td className="py-3">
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
                        <td className="py-3 pr-3">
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
                        <td className="py-3 pr-3">
                          <select
                            value={editBindDraft.targetType}
                            onChange={(e) => {
                              const nextType = e.target.value as ForumTopicTargetType;
                              setEditBindDraft({
                                ...editBindDraft,
                                targetType: nextType,
                                groupChannelIds:
                                  nextType === "group"
                                    ? getChannelsForGroup(channels, editBindDraft.groupName).map(
                                        (c) => c.id
                                      )
                                    : editBindDraft.groupChannelIds,
                              });
                            }}
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          >
                            <option value="group">دسته موضوعی</option>
                            <option value="channel">انتخاب مستقیم کانال(ها)</option>
                            <option value="reports">گزارشات ربات</option>
                          </select>
                        </td>
                        <td className="py-3 pr-3">
                          {editBindDraft.targetType === "group" ? (
                            <div className="space-y-2">
                              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                <select
                                  value={
                                    availableGroupOptions.includes(editBindDraft.groupName)
                                      ? editBindDraft.groupName
                                      : "__custom__"
                                  }
                                  onChange={(e) => {
                                    if (e.target.value !== "__custom__") {
                                      const nextGrp = e.target.value;
                                      setEditBindDraft({
                                        ...editBindDraft,
                                        groupName: nextGrp,
                                        groupChannelIds: getChannelsForGroup(
                                          channels,
                                          nextGrp
                                        ).map((c) => c.id),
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
                                    setEditBindDraft({
                                      ...editBindDraft,
                                      groupName: e.target.value,
                                      groupChannelIds: getChannelsForGroup(
                                        channels,
                                        e.target.value
                                      ).map((c) => c.id),
                                    })
                                  }
                                  placeholder="یا نام دسته دلخواه"
                                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                />
                              </div>
                              {channels.length > 0 && (
                                <div className="rounded border border-slate-200 bg-white p-2">
                                  <div className="mb-1 text-[11px] font-semibold text-slate-700">
                                    کانال‌های متصل و موجود ({editBindDraft.groupChannelIds.length}{" "}
                                    انتخاب‌شده):
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {channels.map((ch) => {
                                      const checked = editBindDraft.groupChannelIds.includes(ch.id);
                                      return (
                                        <label
                                          key={ch.id}
                                          className={`inline-flex cursor-pointer items-center gap-1 rounded border px-2 py-0.5 text-[11px] ${
                                            checked
                                              ? "border-sky-600 bg-sky-50 font-semibold text-sky-900"
                                              : "border-slate-200 bg-white text-slate-600"
                                          }`}
                                        >
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() =>
                                              setEditBindDraft((prev) =>
                                                prev
                                                  ? {
                                                      ...prev,
                                                      groupChannelIds: prev.groupChannelIds.includes(
                                                        ch.id
                                                      )
                                                        ? prev.groupChannelIds.filter(
                                                            (id) => id !== ch.id
                                                          )
                                                        : [...prev.groupChannelIds, ch.id],
                                                    }
                                                  : prev
                                              )
                                            }
                                            className="h-3 w-3 accent-sky-600"
                                          />
                                          <span>{ch.name}</span>
                                        </label>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                            </div>
                          ) : editBindDraft.targetType === "channel" ? (
                            <div className="rounded border border-slate-200 bg-white p-2">
                              <div className="mb-1 text-[11px] font-semibold text-slate-700">
                                کانال‌های متصل و افزودن از کانال‌های موجود (
                                {editBindDraft.targetChannelIds.length} انتخاب‌شده):
                              </div>
                              {channels.length > 0 ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {channels.map((ch) => {
                                    const checked = editBindDraft.targetChannelIds.includes(ch.id);
                                    return (
                                      <label
                                        key={ch.id}
                                        className={`inline-flex cursor-pointer items-center gap-1 rounded border px-2 py-0.5 text-[11px] ${
                                          checked
                                            ? "border-sky-600 bg-sky-50 font-semibold text-sky-900"
                                            : "border-slate-200 bg-white text-slate-600"
                                        }`}
                                      >
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={() =>
                                            setEditBindDraft((prev) =>
                                              prev
                                                ? {
                                                    ...prev,
                                                    targetChannelIds: prev.targetChannelIds.includes(
                                                      ch.id
                                                    )
                                                      ? prev.targetChannelIds.filter(
                                                          (id) => id !== ch.id
                                                        )
                                                      : [...prev.targetChannelIds, ch.id],
                                                  }
                                                : prev
                                            )
                                          }
                                          className="h-3 w-3 accent-sky-600"
                                        />
                                        <span>{ch.name}</span>
                                        <span
                                          className="font-mono text-[10px] text-slate-400"
                                          dir="ltr"
                                        >
                                          {ch.chatId}
                                        </span>
                                      </label>
                                    );
                                  })}
                                </div>
                              ) : (
                                <span className="text-[11px] text-amber-700">
                                  هیچ کانالی ثبت نشده است.
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-500">
                              ارسال خودکار خطاهای ربات
                            </span>
                          )}
                        </td>
                        <td className="py-3 text-left">
                          <div className="flex flex-col items-end gap-1.5">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={manualBindSaving}
                                onClick={() => void handleSaveEditBinding(b.id)}
                                className="rounded bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                              >
                                {manualBindSaving ? "..." : "ذخیره"}
                              </button>
                              <button
                                type="button"
                                disabled={manualBindSaving}
                                onClick={() => {
                                  setEditingBindingId(null);
                                  setEditBindDraft(null);
                                  setInlineEditError(null);
                                }}
                                className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                              >
                                لغو
                              </button>
                            </div>
                            {inlineEditError && (
                              <span className="max-w-[200px] text-right text-[11px] font-semibold text-red-600">
                                {inlineEditError}
                              </span>
                            )}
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
                      <td className="py-2.5 pr-3 text-slate-700">
                        {tType === "reports" ? (
                          "ارسال خودکار خطاها و عیب‌یابی"
                        ) : tType === "channel" ? (
                          connectedDirectChannels.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>
                                {connectedDirectChannels
                                  .map((c) => `${c.name} (${c.chatId})`)
                                  .join("، ")}
                              </span>
                              {needsSync && (
                                <button
                                  type="button"
                                  onClick={() => handleStartEditBinding(b)}
                                  className="text-[11px] font-semibold text-amber-700 underline hover:text-amber-900"
                                >
                                  همگام‌سازی
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-amber-700">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              <span>{b.groupName} (کانال متصل نشد)</span>
                              <button
                                type="button"
                                onClick={() => handleStartEditBinding(b)}
                                className="font-semibold underline hover:text-amber-900"
                              >
                                افزودن کانال
                              </button>
                            </span>
                          )
                        ) : connectedGroupChannels.length > 0 ? (
                          <span>
                            ({connectedGroupChannels.length}){" "}
                            {connectedGroupChannels.map((c) => c.name).join("، ")}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-amber-700">
                            <span>۰ کانال</span>
                            <button
                              type="button"
                              onClick={() => handleStartEditBinding(b)}
                              className="font-semibold underline hover:text-amber-900"
                            >
                              افزودن کانال
                            </button>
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
                            disabled={manualBindSaving}
                            title="ویرایش اتصال و افزودن کانال"
                            aria-label={`ویرایش اتصال ${b.topicTitle}`}
                            onClick={() => handleStartEditBinding(b)}
                            className="rounded p-1 text-slate-500 hover:bg-sky-50 hover:text-sky-700"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={manualBindSaving}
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
            هنوز هیچ تاپیک گروهی متصل نشده است. پس از افزودن ربات به گروه موضوع‌دار، روی «ساخت و اتصال خودکار همه تاپیک‌ها» کلیک کنید یا داخل گروه دستور{" "}
            <code className="font-mono text-slate-700" dir="ltr">
              /setupgroup
            </code>{" "}
            بفرستید.
          </p>
        )}
      </section>
    </div>
  );
};
