import { ExternalLink, FileText, Pencil, Send, Trash2, X } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import {
  formatCaption,
  MESSENGER_META,
  QUEUE_MODE_LABELS,
  type ChannelConfig,
  type MenuScreenId,
  type MessengerKey,
  type StudioConfig,
} from "../../shared/studio";
import { authedFetch } from "../firebase";
import {
  createWorkspacePost,
  updateWorkspacePost,
  type PublishedPostDoc,
} from "../firestoreService";
import { TelegramPhone } from "./TelegramPhone";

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
  const [rawText, setRawText] = useState("");
  const [previewScreen, setPreviewScreen] = useState<MenuScreenId>("main_panel");
  const [previewMessenger, setPreviewMessenger] = useState<MessengerKey>("telegram");
  const [disablePreview, setDisablePreview] = useState(Boolean(activeChannel?.disableWebPagePreview));
  const [silentMode, setSilentMode] = useState(Boolean(activeChannel?.silentMode));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setDisablePreview(Boolean(activeChannel?.disableWebPagePreview));
    setSilentMode(Boolean(activeChannel?.silentMode));
  }, [activeChannel?.id, activeChannel?.disableWebPagePreview, activeChannel?.silentMode]);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [filterStatus, setFilterStatus] = useState<"ALL" | PublishedPostDoc["status"]>("ALL");
  const [editingPost, setEditingPost] = useState<PublishedPostDoc | null>(null);
  const [editText, setEditText] = useState("");

  const formatted = useMemo(() => {
    if (!activeChannel) return null;
    return formatCaption({
      rawText,
      channel: activeChannel,
      defaultChannelSignature: defaultSignature,
      messenger: previewMessenger,
      hasMedia: false,
    });
  }, [rawText, activeChannel, defaultSignature, previewMessenger]);

  const telegramFormatted = useMemo(() => {
    if (!activeChannel) return null;
    return formatCaption({
      rawText,
      channel: activeChannel,
      defaultChannelSignature: defaultSignature,
      messenger: "telegram",
      hasMedia: false,
    });
  }, [rawText, activeChannel, defaultSignature]);

  const filteredPosts = useMemo(
    () => (filterStatus === "ALL" ? posts : posts.filter((p) => p.status === filterStatus)),
    [posts, filterStatus]
  );

  const handlePublish = async (asDraft: boolean) => {
    if (!activeChannel || !telegramFormatted) return;
    const cleanRaw = rawText.trim();
    const cleanOut = telegramFormatted.output.trim();
    if (!cleanRaw || !cleanOut) {
      setFeedback({ ok: false, text: "متن پیام نمی‌تواند خالی باشد." });
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      if (asDraft) {
        const created = await createWorkspacePost({
          workspaceId,
          ownerId,
          channelId: activeChannel.id,
          channelName: activeChannel.name,
          chatId: activeChannel.chatId,
          rawText: cleanRaw,
          formattedText: cleanOut,
          status: "DRAFT",
          telegramMessageId: 0,
          errorMessage: "",
        });
        onPostsChange([created, ...posts]);
        setRawText("");
        setFeedback({ ok: true, text: "پیش‌نویس در فضای کاری شما ذخیره شد." });
        return;
      }

      const res = await authedFetch("/api/telegram/publish", {
        method: "POST",
        body: JSON.stringify({
          chatId: activeChannel.chatId,
          text: cleanOut,
          parseMode: telegramFormatted.parseMode,
          disableNotification: silentMode,
          disableWebPagePreview: disablePreview,
          channelId: activeChannel.id,
          rawText: cleanRaw,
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
        channelId: activeChannel.id,
        channelName: activeChannel.name,
        chatId: activeChannel.chatId,
        rawText: cleanRaw,
        formattedText: cleanOut,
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
        setFeedback({
          ok: true,
          text: `پیام با موفقیت در ${activeChannel.name} منتشر شد (شماره پیام ${data.messageId}).${relaySummary}`,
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
            rows={8}
            maxLength={4096}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder="متن پیام را بنویسید (تگ‌های HTML تلگرام مانند <b>بولد</b>، <i>ایتالیک</i>، <u>زیرخط</u>، <code>کد</code> و <a href='...'>لینک</a> پشتیبانی می‌شوند)..."
            className="w-full rounded-lg border border-slate-300 bg-slate-50/50 p-3.5 text-sm leading-7 text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:bg-white focus:outline-none"
          />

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
              disabled={busy || !botConfigured || !rawText.trim()}
              onClick={() => void handlePublish(false)}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              <Send className="h-4 w-4" />
              <span>{busy ? "در حال ارسال..." : "انتشار واقعی در تلگرام"}</span>
            </button>
            <button
              type="button"
              disabled={busy || !rawText.trim()}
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
            channel={{ ...activeChannel, silentMode, disableWebPagePreview: disablePreview }}
            defaultSignature={defaultSignature}
            rawText={rawText}
            messenger={previewMessenger}
            onChangeMessenger={setPreviewMessenger}
            showPhotoToggle
            defaultShowPhoto={false}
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
