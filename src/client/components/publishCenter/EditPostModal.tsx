/**
 * @file src/client/components/publishCenter/EditPostModal.tsx
 * @summary پنجره مودال ویرایش پیام منتشرشده یا پیش‌نویس همراه با ویرایش و پیش‌نمایش رسانه.
 * @description
 * از `PublishCenter.tsx` تفکیک شده است تا فرم ویرایش پیام و کنترل واترمارک/رسانه
 * در یک کامپوننت مستقل و خوانا نگهداری شود.
 */
import { ImagePlus, Trash2, X } from "lucide-react";
import React from "react";
import type { PublishedPostDoc } from "../../firestoreService";

export interface EditPostModalProps {
  editingPost: PublishedPostDoc;
  editFileInputRef: React.RefObject<HTMLInputElement | null>;
  hasEditMedia: boolean;
  editMediaData: string;
  editMediaUrlInput: string;
  editMediaRemoved: boolean;
  editMediaChanged: boolean;
  editPreviewMediaUrl: string;
  effectiveEditMediaType: "photo" | "video" | null;
  editMediaName: string;
  editApplyWatermark: boolean;
  editText: string;
  busy: boolean;
  botConfigured: boolean;
  onClose: () => void;
  onSelectMediaFile: (file: File) => void;
  onRemoveMedia: () => void;
  onRestoreMedia: () => void;
  onMediaUrlInputChange: (val: string) => void;
  onApplyWatermarkChange: (checked: boolean) => void;
  onEditTextChange: (val: string) => void;
  onSaveEdit: (publishNow: boolean) => void;
}

export const EditPostModal: React.FC<EditPostModalProps> = ({
  editingPost,
  editFileInputRef,
  hasEditMedia,
  editMediaData,
  editMediaUrlInput,
  editMediaRemoved,
  editMediaChanged,
  editPreviewMediaUrl,
  effectiveEditMediaType,
  editMediaName,
  editApplyWatermark,
  editText,
  busy,
  botConfigured,
  onClose,
  onSelectMediaFile,
  onRemoveMedia,
  onRestoreMedia,
  onMediaUrlInputChange,
  onApplyWatermarkChange,
  onEditTextChange,
  onSaveEdit,
}) => {
  return (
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
            onClick={onClose}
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
                  if (file) onSelectMediaFile(file);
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
                  onClick={onRemoveMedia}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>حذف رسانه</span>
                </button>
              )}
              {(editMediaRemoved || editMediaChanged) && editingPost.mediaUrl && (
                <button
                  type="button"
                  onClick={onRestoreMedia}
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
              onChange={(e) => onMediaUrlInputChange(e.target.value)}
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
                      onChange={(e) => onApplyWatermarkChange(e.target.checked)}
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
          onChange={(e) => onEditTextChange(e.target.value)}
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
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            انصراف
          </button>
          {editingPost.status === "DRAFT" ? (
            <>
              <button
                type="button"
                disabled={busy || (!editText.trim() && !hasEditMedia)}
                onClick={() => onSaveEdit(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                {busy ? "در حال ذخیره..." : "ذخیره پیش‌نویس"}
              </button>
              {botConfigured && (
                <button
                  type="button"
                  disabled={busy || (!editText.trim() && !hasEditMedia)}
                  onClick={() => onSaveEdit(true)}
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
              onClick={() => onSaveEdit(false)}
              className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
            >
              {busy ? "در حال بروزرسانی..." : "ذخیره و بروزرسانی در تلگرام"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
