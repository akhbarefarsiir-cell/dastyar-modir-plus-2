/**
 * @file src/client/components/smartRouting/TopicCategoriesSection.tsx
 * @summary بخش مدیریت دسته‌بندی‌های موضوعی فضای کاری (افزودن، تغییر نام، حذف و بازگردانی).
 * @description
 * از `SmartRoutingPanel.tsx` تفکیک شده است تا مدیریت رجیستری دسته‌بندی‌ها به‌صورت
 * ماژولار، قابل تست و بدون درهم‌ریختگی با سایر بخش‌های مسیریابی هوشمند نگهداری شود.
 */
import { Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import React from "react";
import { getChannelsForGroup } from "../../../shared/studio";
import type { StoredChannel } from "./routingHelpers";

export interface TopicCategoriesSectionProps {
  normalizedTopicCategories: string[];
  channels: StoredChannel[];
  categoryRegistrySaving: boolean;
  newCategoryInput: string;
  onNewCategoryInputChange: (value: string) => void;
  editingCategoryName: string | null;
  editingCategoryDraft: string;
  onEditingCategoryDraftChange: (value: string) => void;
  onStartEditCategory: (category: string) => void;
  onCancelEditCategory: () => void;
  onCreateCategory: (e: React.FormEvent) => void;
  onSaveRenameCategory: (category: string) => void;
  onDeleteCategory: (category: string) => void;
  onRestoreDefaults: () => void;
  categoryRegistryNotice: { ok: boolean; text: string } | null;
}

export const TopicCategoriesSection: React.FC<TopicCategoriesSectionProps> = ({
  normalizedTopicCategories,
  channels,
  categoryRegistrySaving,
  newCategoryInput,
  onNewCategoryInputChange,
  editingCategoryName,
  editingCategoryDraft,
  onEditingCategoryDraftChange,
  onStartEditCategory,
  onCancelEditCategory,
  onCreateCategory,
  onSaveRenameCategory,
  onDeleteCategory,
  onRestoreDefaults,
  categoryRegistryNotice,
}) => {
  return (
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
            onClick={onRestoreDefaults}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45"
          >
            <RefreshCw className="h-3 w-3" />
            <span>بازگردانی دسته‌های پیش‌فرض</span>
          </button>
        </div>
      </div>

      <form
        onSubmit={onCreateCategory}
        className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4"
      >
        <input
          type="text"
          maxLength={40}
          value={newCategoryInput}
          onChange={(e) => onNewCategoryInputChange(e.target.value)}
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
                    onChange={(e) => onEditingCategoryDraftChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        onSaveRenameCategory(cat);
                      } else if (e.key === "Escape") {
                        onCancelEditCategory();
                      }
                    }}
                    className="min-w-0 flex-1 rounded border border-sky-400 bg-white px-2 py-1 text-xs focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={categoryRegistrySaving}
                    onClick={() => onSaveRenameCategory(cat)}
                    title="ذخیره نام جدید"
                    className="rounded bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-45"
                  >
                    ذخیره
                  </button>
                  <button
                    type="button"
                    onClick={onCancelEditCategory}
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
                      onClick={() => onStartEditCategory(cat)}
                      title={`ویرایش ${cat}`}
                      className="rounded border border-slate-200 bg-white p-1.5 text-slate-600 hover:border-sky-500 hover:text-sky-700 disabled:opacity-45"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={categoryRegistrySaving}
                      onClick={() => onDeleteCategory(cat)}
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
  );
};
