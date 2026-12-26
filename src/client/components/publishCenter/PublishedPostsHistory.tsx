/**
 * @file src/client/components/publishCenter/PublishedPostsHistory.tsx
 * @summary جدول گزارش، فیلتر و عملیات پیام‌های منتشرشده (تفکیک‌شده از `PublishCenter.tsx`).
 */
import { Pencil, Send, Trash2, Video } from "lucide-react";
import React from "react";
import type { PublishedPostDoc } from "../../firestoreService";
import { STATUS_LABELS } from "./watermarkCanvas";

export type PostStatusFilter = "ALL" | PublishedPostDoc["status"];

export interface PublishedPostsHistoryProps {
  filterStatus: PostStatusFilter;
  onChangeFilter: (next: PostStatusFilter) => void;
  filteredPosts: PublishedPostDoc[];
  botConfigured: boolean;
  busy: boolean;
  onPublishDraft: (post: PublishedPostDoc) => void;
  onStartEdit: (post: PublishedPostDoc) => void;
  onDeletePost: (post: PublishedPostDoc) => void;
}

export const PublishedPostsHistory: React.FC<PublishedPostsHistoryProps> = ({
  filterStatus,
  onChangeFilter,
  filteredPosts,
  botConfigured,
  busy,
  onPublishDraft,
  onStartEdit,
  onDeletePost,
}) => {
  return (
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
              onClick={() => onChangeFilter(st)}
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
                            {post.mediaType === "photo"
                              ? "عکس · "
                              : post.mediaType === "video"
                                ? "ویدیو · "
                                : ""}
                            {post.formattedText}
                          </p>
                          {post.errorMessage && (
                            <p className="mt-0.5 truncate text-xs text-red-600">
                              {post.errorMessage}
                            </p>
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
                              onClick={() => onPublishDraft(post)}
                              title="انتشار در تلگرام"
                              className="rounded p-1.5 text-sky-700 hover:bg-sky-50"
                            >
                              <Send className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onStartEdit(post)}
                            title="ویرایش پیام"
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onDeletePost(post)}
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
  );
};
