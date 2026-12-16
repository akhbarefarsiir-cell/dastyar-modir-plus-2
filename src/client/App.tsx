import { onAuthStateChanged, signInWithPopup, signOut, type User } from "firebase/auth";
import { BarChart3, Bot, Radio, Send, Settings, ShieldCheck, Shuffle } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createDefaultStudioConfig,
  DEFAULT_TOPIC_GROUP_PRESETS,
  normalizeTopicCategoryRegistry,
  normalizeTopicGroupList,
  type ChannelConfig,
  type ForceSubChannel,
  type ForumTopicBinding,
  type MenuScreenConfig,
  type MenuScreenId,
  type SocialPlatformKey,
  type StudioConfig,
  type TopicRoutingMode,
} from "../shared/studio";
import { PlatformAdminPanel } from "./components/PlatformAdminPanel";
import { PublicLanding } from "./components/PublicLanding";
import { PublishCenter } from "./components/PublishCenter";
import { QuickStartGuide } from "./components/QuickStartGuide";
import { RealTelegramBotPanel } from "./components/RealTelegramBotPanel";
import { ReportsPanel } from "./components/ReportsPanel";
import { SmartRoutingPanel } from "./components/SmartRoutingPanel";
import { SubscriptionPanel } from "./components/SubscriptionPanel";
import { WorkspaceChannelsPanel } from "./components/WorkspaceChannelsPanel";
import { auth, authedFetch, googleProvider } from "./firebase";
import {
  DEFAULT_BOT_USERNAME,
  DEFAULT_PANEL_SUBTITLE,
  SUPER_ADMIN_PHONE,
} from "../shared/studio";
import {
  checkIsAdminUser,
  DEFAULT_PLANS,
  ensureDefaultWorkspace,
  ensureUserProfile,
  listMySubscriptionRequests,
  listWorkspaceChannels,
  listWorkspacePosts,
  loadAdminMeta,
  loadPublicPlatformBundle,
  updateWorkspaceChannelCategories,
  updateWorkspaceDoc,
  type PlanDoc,
  type PlatformAdminMetaDoc,
  type PlatformSettingsDoc,
  type PublishedPostDoc,
  type SubscriptionRequestDoc,
  type UserProfileDoc,
  type WorkspaceDoc,
} from "./firestoreService";

type DashboardTab =
  | "publish"
  | "channels"
  | "routing"
  | "reports"
  | "bot"
  | "subscription"
  | "admin";
type StoredChannel = ChannelConfig & { verifiedTitle: string };

const defaults = createDefaultStudioConfig();

export const App: React.FC = () => {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [pendingPlanId, setPendingPlanId] = useState<string | null>(null);

  const [botConfigured, setBotConfigured] = useState(false);
  const [relaysConfigured, setRelaysConfigured] = useState({
    rubika: false,
    bale: false,
    eitaa: false,
    soroush: false,
    igap: false,
  });
  const [socialConfigured, setSocialConfigured] = useState<Record<SocialPlatformKey, boolean>>({
    instagram: false,
    youtube: false,
    aparat: false,
    tiktok: false,
    twitter: false,
    virasty: false,
  });
  const [defaultRoutingMode, setDefaultRoutingMode] = useState<TopicRoutingMode>("auto");

  const [platform, setPlatform] = useState<PlatformSettingsDoc>({
    botName: defaults.botName,
    botUsername: DEFAULT_BOT_USERNAME,
    panelSubtitle: DEFAULT_PANEL_SUBTITLE,
    supportUsername: defaults.supportUsername,
    announcementUsername: defaults.announcementChannelUsername,
    defaultSignature: defaults.defaultChannelSignature,
    forceSubscriptionEnabled: defaults.forceSubscriptionEnabled,
    reportBackupEnabled: defaults.reportBackupEnabled,
    modules: defaults.modules,
    socialModules: defaults.socialModules,
  });
  const [adminMeta, setAdminMeta] = useState<PlatformAdminMetaDoc>({
    adminPhone: SUPER_ADMIN_PHONE,
    adminTelegramId: "",
  });
  const [screens, setScreens] = useState<Record<MenuScreenId, MenuScreenConfig>>(defaults.screens);
  const [forceSubChannels, setForceSubChannels] = useState<ForceSubChannel[]>(
    defaults.forceSubChannels
  );
  const [plans, setPlans] = useState<PlanDoc[]>(DEFAULT_PLANS);
  const [bundleLoaded, setBundleLoaded] = useState(false);

  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [profile, setProfile] = useState<UserProfileDoc | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [workspace, setWorkspace] = useState<WorkspaceDoc | null>(null);
  const [channels, setChannels] = useState<StoredChannel[]>([]);
  const [activeChannelId, setActiveChannelId] = useState("");
  const [posts, setPosts] = useState<PublishedPostDoc[]>([]);
  const [requests, setRequests] = useState<SubscriptionRequestDoc[]>([]);
  const [activeTab, setActiveTab] = useState<DashboardTab>("publish");

  const workspaceRef = useRef<WorkspaceDoc | null>(workspace);
  workspaceRef.current = workspace;
  const channelsRef = useRef<StoredChannel[]>(channels);
  channelsRef.current = channels;

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === activeChannelId) ?? channels[0] ?? null,
    [channels, activeChannelId]
  );

  // Public status + Firestore public landing bundle
  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/telegram/status");
        if (res.ok) {
          const data = (await res.json()) as {
            configured?: boolean;
            defaultRoutingMode?: TopicRoutingMode;
            relaysConfigured?: typeof relaysConfigured;
            socialConfigured?: typeof socialConfigured;
          };
          setBotConfigured(Boolean(data.configured));
          if (
            data.defaultRoutingMode === "auto" ||
            data.defaultRoutingMode === "ask" ||
            data.defaultRoutingMode === "defaults" ||
            data.defaultRoutingMode === "group"
          ) {
            setDefaultRoutingMode(data.defaultRoutingMode);
          }
          if (data.relaysConfigured) setRelaysConfigured(data.relaysConfigured);
          if (data.socialConfigured) setSocialConfigured(data.socialConfigured);
        }
      } catch {
        // Leave default unconfigured flags.
      }

      try {
        const bundle = await loadPublicPlatformBundle();
        setPlatform(bundle.platform);
        setScreens(bundle.screens);
        setForceSubChannels(bundle.forceSubChannels);
        setPlans(bundle.plans);
      } finally {
        setBundleLoaded(true);
      }
    })();
  }, []);

  // Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const areForumBindingsEqual = (a: ForumTopicBinding[], b: ForumTopicBinding[]): boolean => {
    if (a.length !== b.length) return false;
    return a.every(
      (item, idx) =>
        item.chatId === b[idx]?.chatId &&
        item.threadId === b[idx]?.threadId &&
        item.groupName === b[idx]?.groupName &&
        item.topicTitle === b[idx]?.topicTitle &&
        (item.targetType || "group") === (b[idx]?.targetType || "group") &&
        (item.targetChannelId || "") === (b[idx]?.targetChannelId || "") &&
        (item.targetChannelIds ?? []).join(",") === (b[idx]?.targetChannelIds ?? []).join(",")
    );
  };

  const syncRuntimeToServer = useCallback(
    async (override?: {
      platform?: PlatformSettingsDoc;
      screens?: Record<MenuScreenId, MenuScreenConfig>;
      forceSubChannels?: ForceSubChannel[];
      channels?: StoredChannel[];
      adminMeta?: PlatformAdminMetaDoc;
      topicForumBindings?: ForumTopicBinding[];
      replaceForumBindings?: boolean;
      defaultRoutingMode?: TopicRoutingMode;
      topicCategories?: string[];
    }): Promise<boolean> => {
      const p = override?.platform ?? platform;
      const sc = override?.screens ?? screens;
      const fsub = override?.forceSubChannels ?? forceSubChannels;
      const chs = override?.channels ?? channelsRef.current;
      const meta = override?.adminMeta ?? adminMeta;
      const currentWs = workspaceRef.current;
      const bindings = override?.topicForumBindings ?? currentWs?.topicForumBindings ?? [];
      const routingMode = override?.defaultRoutingMode ?? defaultRoutingMode;
      const topicCategories =
        override?.topicCategories ?? currentWs?.topicCategories ?? [...DEFAULT_TOPIC_GROUP_PRESETS];
      const snapshot: StudioConfig & { replaceForumBindings?: boolean } = {
        ...createDefaultStudioConfig(),
        botName: p.botName,
        botUsername: p.botUsername || DEFAULT_BOT_USERNAME,
        panelSubtitle: p.panelSubtitle || DEFAULT_PANEL_SUBTITLE,
        adminPhone: meta.adminPhone || SUPER_ADMIN_PHONE,
        adminTelegramId: meta.adminTelegramId || "",
        workspaceName: currentWs?.name || p.botName,
        supportUsername: p.supportUsername,
        announcementChannelUsername: p.announcementUsername,
        defaultChannelSignature: currentWs?.defaultSignature || p.defaultSignature,
        forceSubscriptionEnabled: p.forceSubscriptionEnabled,
        reportBackupEnabled: p.reportBackupEnabled,
        defaultRoutingMode: routingMode,
        topicCategories,
        modules: p.modules,
        socialModules: p.socialModules ?? defaults.socialModules,
        forceSubChannels: fsub,
        channels: chs.map(({ verifiedTitle: _, ...rest }) => rest),
        topicForumBindings: bindings,
        screens: sc,
        replaceForumBindings: Boolean(override?.replaceForumBindings),
      };
      try {
        const res = await authedFetch("/api/bot-runtime/sync", {
          method: "POST",
          body: JSON.stringify(snapshot),
        });
        if (!res.ok) return false;
        const data = (await res.json()) as { topicForumBindings?: ForumTopicBinding[] };
        if (
          currentWs &&
          !override?.replaceForumBindings &&
          Array.isArray(data.topicForumBindings) &&
          !areForumBindingsEqual(data.topicForumBindings, bindings)
        ) {
          const merged = data.topicForumBindings;
          setWorkspace((prev) => {
            const updated = prev ? { ...prev, topicForumBindings: merged } : prev;
            workspaceRef.current = updated;
            return updated;
          });
          void updateWorkspaceDoc(currentWs.id, { topicForumBindings: merged }).catch(() => {});
        }
        return true;
      } catch {
        return false;
      }
    },
    [platform, screens, forceSubChannels, adminMeta, defaultRoutingMode]
  );

  const handleForumBindingsChange = useCallback(
    async (next: ForumTopicBinding[]): Promise<boolean> => {
      const currentWs = workspaceRef.current;
      setWorkspace((prev) => {
        const updated = prev ? { ...prev, topicForumBindings: next } : prev;
        workspaceRef.current = updated;
        return updated;
      });
      if (!currentWs) return false;
      await updateWorkspaceDoc(currentWs.id, { topicForumBindings: next });
      if (isAdmin) {
        return syncRuntimeToServer({
          topicForumBindings: next,
          replaceForumBindings: true,
        });
      }
      return true;
    },
    [isAdmin, syncRuntimeToServer]
  );

  const handleTopicCategoriesChange = useCallback(
    async (
      nextCategories: string[],
      options?: { nextChannels?: StoredChannel[]; nextBindings?: ForumTopicBinding[] }
    ): Promise<boolean> => {
      const cleanCategories = normalizeTopicCategoryRegistry(nextCategories);
      const currentWs = workspaceRef.current;
      const currentChannels = channelsRef.current;
      const nextBindings = options?.nextBindings;

      if (!currentWs) return false;

      if (options?.nextChannels) {
        for (const nextCh of options.nextChannels) {
          const prevCh = currentChannels.find((c) => c.id === nextCh.id);
          const prevGroups = normalizeTopicGroupList(prevCh?.topicGroups);
          const nextGroups = normalizeTopicGroupList(nextCh.topicGroups);
          const changed =
            prevGroups.length !== nextGroups.length ||
            prevGroups.some((g, idx) => g !== nextGroups[idx]);
          if (changed) {
            await updateWorkspaceChannelCategories(currentWs.id, nextCh, {
              topicGroups: nextGroups,
            });
          }
        }
      }

      await updateWorkspaceDoc(currentWs.id, {
        topicCategories: cleanCategories,
        ...(nextBindings !== undefined ? { topicForumBindings: nextBindings } : {}),
      });

      setWorkspace((prev) => {
        if (!prev) return prev;
        const updated: WorkspaceDoc = {
          ...prev,
          topicCategories: cleanCategories,
          ...(nextBindings !== undefined ? { topicForumBindings: nextBindings } : {}),
        };
        workspaceRef.current = updated;
        return updated;
      });

      if (options?.nextChannels) {
        channelsRef.current = options.nextChannels;
        setChannels(options.nextChannels);
      }

      if (isAdmin) {
        return syncRuntimeToServer({
          topicCategories: cleanCategories,
          ...(options?.nextChannels ? { channels: options.nextChannels } : {}),
          ...(nextBindings !== undefined
            ? { topicForumBindings: nextBindings, replaceForumBindings: true }
            : {}),
        });
      }
      return true;
    },
    [isAdmin, syncRuntimeToServer]
  );

  // Hydrate authenticated user's profile, workspace, channels, posts, and requests
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setProfile(null);
      setWorkspace(null);
      setChannels([]);
      setPosts([]);
      setRequests([]);
      setIsAdmin(false);
      return;
    }

    let cancelled = false;
    setLoadingWorkspace(true);
    void (async () => {
      try {
        const [prof, adminFlag, ws, myReqs] = await Promise.all([
          ensureUserProfile(user),
          checkIsAdminUser(user),
          ensureDefaultWorkspace(user),
          listMySubscriptionRequests(user.uid),
        ]);
        const [chs, wsPosts] = await Promise.all([
          listWorkspaceChannels(ws.id),
          listWorkspacePosts(ws.id),
        ]);
        if (cancelled) return;
        setProfile(prof);
        setIsAdmin(adminFlag);
        setWorkspace(ws);
        setChannels(chs);
        setActiveChannelId(chs[0]?.id ?? "");
        setPosts(wsPosts);
        setRequests(myReqs);
        if (pendingPlanId) {
          setActiveTab("subscription");
        }
        if (adminFlag) {
          const loadedMeta = await loadAdminMeta().catch(() => ({
            adminPhone: SUPER_ADMIN_PHONE,
            adminTelegramId: "",
          }));
          if (!cancelled) {
            setAdminMeta(loadedMeta);
          }
        } else if (activeTab === "admin") {
          setActiveTab("publish");
        }
      } finally {
        if (!cancelled) setLoadingWorkspace(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user?.uid]);

  // Sync fresh Firestore bundle & workspace channels once both are hydrated
  useEffect(() => {
    if (!isAdmin || !bundleLoaded || loadingWorkspace || !workspace) return;
    void syncRuntimeToServer();
  }, [isAdmin, bundleLoaded, loadingWorkspace, workspace?.id, syncRuntimeToServer]);

  // Re-sync automatically if the backend container restarted or Telegram /bindtopic updated forum bindings
  useEffect(() => {
    if (!bundleLoaded || !workspace) return;
    const checkAndResync = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const res = await fetch("/api/telegram/status");
        if (res.ok) {
          const data = (await res.json()) as {
            channelsCount?: number;
            forumBindingsCount?: number;
          };
          if (
            isAdmin &&
            ((data.channelsCount === 0 && channels.length > 0) ||
              (data.forumBindingsCount === 0 && (workspace.topicForumBindings?.length ?? 0) > 0))
          ) {
            void syncRuntimeToServer();
            return;
          }
        }
        if (user) {
          const bindRes = await authedFetch("/api/bot-runtime/forum-bindings");
          if (bindRes.ok) {
            const bindData = (await bindRes.json()) as { bindings?: ForumTopicBinding[] };
            if (Array.isArray(bindData.bindings) && bindData.bindings.length > 0) {
              const current = workspace.topicForumBindings ?? [];
              if (!areForumBindingsEqual(bindData.bindings, current)) {
                const nextBindings = bindData.bindings.slice(0, 80);
                setWorkspace((prev) => (prev ? { ...prev, topicForumBindings: nextBindings } : prev));
                void updateWorkspaceDoc(workspace.id, { topicForumBindings: nextBindings }).catch(
                  () => {}
                );
              }
            }
          }
        }
      } catch {
        // Ignore transient network errors.
      }
    };
    window.addEventListener("focus", checkAndResync);
    document.addEventListener("visibilitychange", checkAndResync);
    return () => {
      window.removeEventListener("focus", checkAndResync);
      document.removeEventListener("visibilitychange", checkAndResync);
    };
  }, [isAdmin, bundleLoaded, channels.length, workspace, user, syncRuntimeToServer]);

  const handleSignIn = async (selectedPlanId?: string) => {
    setAuthError(null);
    setSigningIn(true);
    if (selectedPlanId) setPendingPlanId(selectedPlanId);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch {
      setAuthError("ورود با حساب گوگل انجام نشد. لطفاً دوباره تلاش کنید.");
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setActiveTab("publish");
    setPendingPlanId(null);
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F7F9] text-sm text-slate-500">
        در حال بارگذاری...
      </div>
    );
  }

  if (!user) {
    return (
      <PublicLanding
        platform={platform}
        plans={plans}
        relaysConfigured={relaysConfigured}
        botConfigured={botConfigured}
        signingIn={signingIn}
        authError={authError}
        onSignIn={(planId) => void handleSignIn(planId)}
      />
    );
  }

  const navItems: Array<{ id: DashboardTab; label: string; Icon: React.FC<{ className?: string }> }> = [
    { id: "publish", label: "انتشار", Icon: Send },
    { id: "channels", label: "کانال‌ها", Icon: Radio },
    { id: "routing", label: "هدایت هوشمند", Icon: Shuffle },
    { id: "reports", label: "گزارش‌ها", Icon: BarChart3 },
    { id: "bot", label: "اتصال ربات", Icon: Bot },
    { id: "subscription", label: "تنظیمات و اشتراک", Icon: Settings },
    ...(isAdmin ? [{ id: "admin" as const, label: "مدیریت کل", Icon: ShieldCheck }] : []),
  ];

  const currentPlan = plans.find((p) => p.id === profile?.plan);
  const maxChannels = currentPlan?.maxChannels ?? (profile?.plan === "enterprise" ? 500 : 2);

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-slate-900">
      {/* Strict 3-zone top bar */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 max-w-[1320px] items-center justify-between gap-6 px-4 sm:px-6">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab("publish");
            }}
            className="shrink-0 whitespace-nowrap text-base font-bold tracking-tight text-slate-900"
          >
            {platform.botName}
          </a>

          <nav className="hidden items-center gap-5 md:flex" aria-label="ناوبری پنل">
            {navItems.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 py-4 text-sm font-semibold transition-colors ${
                    active
                      ? "border-sky-600 text-slate-900"
                      : "border-transparent text-slate-500 hover:text-slate-900"
                  }`}
                >
                  <Icon className={`h-4 w-4 ${active ? "text-sky-600" : "text-slate-400"}`} />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="shrink-0 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            خروج
          </button>
        </div>
      </header>

      {/* Mobile non-sticky navigation row */}
      <nav className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 bg-white px-4 py-2 md:hidden">
        {navItems.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold ${
              activeTab === id ? "bg-slate-900 text-white" : "text-slate-600"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      <main className="mx-auto max-w-[1320px] px-4 py-6 sm:px-6">
        {loadingWorkspace || !profile || !workspace ? (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            در حال آماده‌سازی فضای کاری شما...
          </div>
        ) : profile.status === "SUSPENDED" ? (
          <div className="rounded-xl border border-red-200 bg-white p-8 text-center">
            <h1 className="text-base font-bold text-red-700">حساب کاربری شما موقتاً معلق شده است</h1>
            <p className="mt-2 text-sm text-slate-600">
              برای پیگیری و فعال‌سازی مجدد با پشتیبانی پلتفرم در ارتباط باشید.
            </p>
          </div>
        ) : (
          <>
            {activeTab !== "admin" && (
              <QuickStartGuide
                userId={profile.uid}
                botUsername={platform.botUsername || DEFAULT_BOT_USERNAME}
                channelCount={channels.length}
                hasPublishedPost={posts.some(
                  (p) => p.status === "PUBLISHED" || p.status === "EDITED"
                )}
                activeTab={activeTab}
                onGoToChannels={() => setActiveTab("channels")}
                onGoToPublish={() => setActiveTab("publish")}
                onGoToBot={() => setActiveTab("bot")}
              />
            )}

            {activeTab === "publish" && (
              <PublishCenter
                botName={platform.botName}
                botUsername={platform.botUsername || DEFAULT_BOT_USERNAME}
                workspaceId={workspace.id}
                ownerId={profile.uid}
                channels={channels}
                activeChannel={activeChannel}
                onSelectChannel={setActiveChannelId}
                defaultSignature={workspace.defaultSignature}
                modules={{
                  rubika: platform.modules.rubika && workspace.modules.rubika,
                  bale: platform.modules.bale && workspace.modules.bale,
                  eitaa: platform.modules.eitaa && workspace.modules.eitaa,
                  soroush: platform.modules.soroush && workspace.modules.soroush,
                  igap: platform.modules.igap && workspace.modules.igap,
                  transfer_bots: platform.modules.transfer_bots && workspace.modules.transfer_bots,
                }}
                menuPreviewConfig={{
                  ...defaults,
                  botName: platform.botName,
                  botUsername: platform.botUsername || DEFAULT_BOT_USERNAME,
                  panelSubtitle: platform.panelSubtitle || DEFAULT_PANEL_SUBTITLE,
                  workspaceName: workspace.name || platform.botName,
                  supportUsername: platform.supportUsername,
                  announcementChannelUsername: platform.announcementUsername,
                  defaultChannelSignature: workspace.defaultSignature || platform.defaultSignature,
                  forceSubscriptionEnabled: platform.forceSubscriptionEnabled,
                  reportBackupEnabled: platform.reportBackupEnabled,
                  modules: platform.modules,
                  forceSubChannels,
                  screens,
                }}
                botConfigured={botConfigured}
                posts={posts}
                onPostsChange={setPosts}
                onGoToChannels={() => setActiveTab("channels")}
                onGoToBotSetup={() => setActiveTab("bot")}
              />
            )}

            {activeTab === "channels" && (
              <WorkspaceChannelsPanel
                botName={platform.botName}
                botUsername={platform.botUsername || DEFAULT_BOT_USERNAME}
                isAdmin={isAdmin}
                workspaceId={workspace.id}
                ownerId={profile.uid}
                maxChannels={maxChannels}
                channels={channels}
                activeChannel={activeChannel}
                onSelectChannel={setActiveChannelId}
                onChannelsChange={async (next, options) => {
                  channelsRef.current = next;
                  setChannels(next);
                  if (options?.skipRuntimeSync) return true;
                  if (isAdmin) {
                    return syncRuntimeToServer({
                      platform,
                      screens,
                      forceSubChannels,
                      channels: next,
                      ...(options?.topicForumBindings !== undefined
                        ? {
                            topicForumBindings: options.topicForumBindings,
                            replaceForumBindings: true,
                          }
                        : {}),
                    });
                  }
                  return false;
                }}
                defaultSignature={workspace.defaultSignature}
                botConfigured={botConfigured}
                relaysConfigured={relaysConfigured}
                socialConfigured={socialConfigured}
                onGoToMessengerGuide={() => setActiveTab("subscription")}
                onGoToRouting={() => setActiveTab("routing")}
                platformModules={{
                  rubika: platform.modules.rubika && workspace.modules.rubika,
                  bale: platform.modules.bale && workspace.modules.bale,
                  eitaa: platform.modules.eitaa && workspace.modules.eitaa,
                  soroush: platform.modules.soroush && workspace.modules.soroush,
                  igap: platform.modules.igap && workspace.modules.igap,
                  transfer_bots: platform.modules.transfer_bots && workspace.modules.transfer_bots,
                }}
                socialModules={{
                  instagram:
                    (platform.socialModules?.instagram ?? true) &&
                    (workspace.socialModules?.instagram ?? true),
                  youtube:
                    (platform.socialModules?.youtube ?? true) &&
                    (workspace.socialModules?.youtube ?? true),
                  aparat:
                    (platform.socialModules?.aparat ?? true) &&
                    (workspace.socialModules?.aparat ?? true),
                  tiktok:
                    (platform.socialModules?.tiktok ?? true) &&
                    (workspace.socialModules?.tiktok ?? true),
                  twitter:
                    (platform.socialModules?.twitter ?? true) &&
                    (workspace.socialModules?.twitter ?? true),
                  virasty:
                    (platform.socialModules?.virasty ?? true) &&
                    (workspace.socialModules?.virasty ?? true),
                }}
                topicForumBindings={workspace.topicForumBindings ?? []}
                onForumBindingsChange={handleForumBindingsChange}
              />
            )}

            {activeTab === "routing" && (
              <SmartRoutingPanel
                botUsername={platform.botUsername || DEFAULT_BOT_USERNAME}
                isAdmin={isAdmin}
                workspaceId={workspace.id}
                channels={channels}
                activeChannel={activeChannel}
                onSelectChannel={setActiveChannelId}
                onChannelsChange={async (next, options) => {
                  channelsRef.current = next;
                  setChannels(next);
                  if (options?.skipRuntimeSync) return true;
                  if (isAdmin) {
                    return syncRuntimeToServer({
                      platform,
                      screens,
                      forceSubChannels,
                      channels: next,
                      ...(options?.topicForumBindings !== undefined
                        ? {
                            topicForumBindings: options.topicForumBindings,
                            replaceForumBindings: true,
                          }
                        : {}),
                    });
                  }
                  return false;
                }}
                defaultSignature={workspace.defaultSignature}
                botConfigured={botConfigured}
                topicCategories={workspace.topicCategories ?? [...DEFAULT_TOPIC_GROUP_PRESETS]}
                onTopicCategoriesChange={handleTopicCategoriesChange}
                topicForumBindings={workspace.topicForumBindings ?? []}
                onForumBindingsChange={handleForumBindingsChange}
                defaultRoutingMode={defaultRoutingMode}
                onDefaultRoutingModeChange={async (mode) => {
                  setDefaultRoutingMode(mode);
                  if (isAdmin) {
                    await authedFetch("/api/bot-runtime/routing-mode", {
                      method: "POST",
                      body: JSON.stringify({ mode }),
                    }).catch(() => null);
                  }
                }}
                onGoToChannels={() => setActiveTab("channels")}
              />
            )}

            {activeTab === "reports" && (
              <ReportsPanel
                botUsername={platform.botUsername || DEFAULT_BOT_USERNAME}
                isAdmin={isAdmin}
                channels={channels}
                posts={posts}
                relaysConfigured={relaysConfigured}
                modules={{
                  rubika: platform.modules.rubika && workspace.modules.rubika,
                  bale: platform.modules.bale && workspace.modules.bale,
                  eitaa: platform.modules.eitaa && workspace.modules.eitaa,
                  soroush: platform.modules.soroush && workspace.modules.soroush,
                  igap: platform.modules.igap && workspace.modules.igap,
                  transfer_bots: platform.modules.transfer_bots && workspace.modules.transfer_bots,
                }}
                onGoToMessengerGuide={() => setActiveTab("subscription")}
                onGoToPublish={() => setActiveTab("publish")}
              />
            )}

            {activeTab === "bot" && (
              <RealTelegramBotPanel
                isAdmin={isAdmin}
                configuredBotUsername={platform.botUsername || DEFAULT_BOT_USERNAME}
                onSyncRuntime={() => syncRuntimeToServer()}
              />
            )}

            {activeTab === "subscription" && (
              <SubscriptionPanel
                isAdmin={isAdmin}
                profile={profile}
                workspace={workspace}
                channels={channels}
                relaysConfigured={relaysConfigured}
                onRelaysConfiguredChange={setRelaysConfigured}
                socialConfigured={socialConfigured}
                onSocialConfiguredChange={setSocialConfigured}
                onChannelsChange={async (next) => {
                  setChannels(next);
                  if (isAdmin) {
                    return syncRuntimeToServer({
                      platform,
                      screens,
                      forceSubChannels,
                      channels: next,
                    });
                  }
                  return false;
                }}
                plans={plans}
                requests={requests}
                initialSelectedPlanId={pendingPlanId}
                onGoToChannels={() => setActiveTab("channels")}
                onWorkspaceChange={(nextWs) => {
                  setWorkspace(nextWs);
                  if (isAdmin) {
                    void syncRuntimeToServer({
                      platform: {
                        ...platform,
                        defaultSignature: nextWs.defaultSignature,
                      },
                      screens,
                      forceSubChannels,
                      channels,
                    });
                  }
                }}
                onRequestsChange={setRequests}
              />
            )}

            {activeTab === "admin" && isAdmin && (
              <PlatformAdminPanel
                currentUserEmail={user.email || ""}
                currentUserEmailVerified={user.emailVerified === true}
                currentUserPhone={user.phoneNumber || ""}
                platform={platform}
                adminMeta={adminMeta}
                screens={screens}
                forceSubChannels={forceSubChannels}
                plans={plans}
                onAdminMetaChange={setAdminMeta}
                onPlatformBundleChange={(next) => {
                  setPlatform(next.platform);
                  setScreens(next.screens);
                  setForceSubChannels(next.forceSubChannels);
                  setPlans(next.plans);
                }}
                onSyncRuntime={(override) => syncRuntimeToServer(override)}
                onGoToBotSetup={() => setActiveTab("bot")}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
};
