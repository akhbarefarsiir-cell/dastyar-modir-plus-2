import { Download, Plus, RotateCcw, Trash2, Upload } from "lucide-react";
import React, { useRef, useState } from "react";
import {
  SCREEN_ORDER,
  type BotButtonItem,
  type MenuScreenId,
  type StudioConfig,
} from "../../shared/studio";

interface MenuStudioProps {
  config: StudioConfig;
  activeScreen: MenuScreenId;
  onChangeScreen: (screen: MenuScreenId) => void;
  onUpdateConfig: (updater: (prev: StudioConfig) => StudioConfig) => void;
  onResetDefaults: () => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
}

export const MenuStudio: React.FC<MenuStudioProps> = ({
  config,
  activeScreen,
  onChangeScreen,
  onUpdateConfig,
  onResetDefaults,
  onExportJson,
  onImportJson,
}) => {
  const importRef = useRef<HTMLInputElement | null>(null);
  const [newBtnLabel, setNewBtnLabel] = useState("");
  const [newBtnCallback, setNewBtnCallback] = useState("");
  const [newBtnRow, setNewBtnRow] = useState(6);

  const [newFsubTitle, setNewFsubTitle] = useState("");
  const [newFsubLink, setNewFsubLink] = useState("");

  const screen = config.screens[activeScreen];

  const updateButton = (btnId: string, patch: Partial<BotButtonItem>) => {
    onUpdateConfig((prev) => ({
      ...prev,
      screens: {
        ...prev.screens,
        [activeScreen]: {
          ...prev.screens[activeScreen],
          buttons: prev.screens[activeScreen].buttons.map((b) =>
            b.id === btnId ? { ...b, ...patch } : b
          ),
        },
      },
    }));
  };

  const handleAddButton = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newBtnLabel.trim();
    if (!label) return;
    const callback =
      newBtnCallback.trim().replace(/\s+/g, "_").slice(0, 64) ||
      `custom:${Date.now().toString(36)}`;
    onUpdateConfig((prev) => ({
      ...prev,
      screens: {
        ...prev.screens,
        [activeScreen]: {
          ...prev.screens[activeScreen],
          buttons: [
            ...prev.screens[activeScreen].buttons,
            {
              id: `btn-${Date.now()}`,
              label,
              callback,
              row: Math.max(1, Math.min(20, newBtnRow)),
              enabled: true,
            },
          ],
        },
      },
    }));
    setNewBtnLabel("");
    setNewBtnCallback("");
  };

  const handleAddForceSub = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newFsubTitle.trim();
    const usernameOrLink = newFsubLink.trim();
    if (!title || !usernameOrLink) return;
    onUpdateConfig((prev) => ({
      ...prev,
      forceSubChannels: [
        ...prev.forceSubChannels,
        {
          id: `fsub-${Date.now()}`,
          title,
          usernameOrLink,
          enabled: true,
          simulatedJoined: false,
        },
      ],
    }));
    setNewFsubTitle("");
    setNewFsubLink("");
  };

  return (
    <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
      <section className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900">ویرایشگر منوهای ربات تلگرام</h1>
            <p className="mt-0.5 text-sm text-slate-500">
              ساختار صفحات دقیقاً منطبق بر قرارداد منوی مخزن است. روی هر صفحه بزنید تا در شبیه‌ساز
              سمت چپ هم‌زمان باز شود.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onExportJson}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>خروجی JSON</span>
            </button>
            <input
              ref={importRef}
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportJson(file);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => importRef.current?.click()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>بارگذاری JSON</span>
            </button>
            <button
              type="button"
              onClick={onResetDefaults}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>بازنشانی</span>
            </button>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-1.5" role="tablist" aria-label="صفحات منوی ربات">
          {SCREEN_ORDER.map((id) => {
            const active = id === activeScreen;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeScreen(id)}
                className={`whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-sky-600 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200/80"
                }`}
              >
                {config.screens[id].title}
              </button>
            );
          })}
        </div>
      </section>

      {/* General bot identity & direct links */}
      <section className="grid grid-cols-1 gap-4 p-6 sm:grid-cols-3">
        <label className="block text-xs font-semibold text-slate-700">
          <span>نام ربات در هدر</span>
          <input
            type="text"
            value={config.botName}
            onChange={(e) => onUpdateConfig((p) => ({ ...p, botName: e.target.value }))}
            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900 focus:border-sky-600 focus:outline-none"
          />
        </label>
        <label className="block text-xs font-semibold text-slate-700">
          <span>نام کاربری پشتیبانی</span>
          <input
            type="text"
            dir="ltr"
            value={config.supportUsername}
            onChange={(e) =>
              onUpdateConfig((p) => ({ ...p, supportUsername: e.target.value.replace(/^@/, "") }))
            }
            placeholder="dastyar_support"
            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm font-normal text-slate-900 focus:border-sky-600 focus:outline-none"
          />
        </label>
        <label className="block text-xs font-semibold text-slate-700">
          <span>کانال اطلاع‌رسانی ربات</span>
          <input
            type="text"
            dir="ltr"
            value={config.announcementChannelUsername}
            onChange={(e) =>
              onUpdateConfig((p) => ({
                ...p,
                announcementChannelUsername: e.target.value.replace(/^@/, ""),
              }))
            }
            placeholder="dastyar_news"
            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm font-normal text-slate-900 focus:border-sky-600 focus:outline-none"
          />
        </label>
      </section>

      {/* Active Screen Message */}
      <section className="p-6">
        <label className="block">
          <span className="text-sm font-bold text-slate-900">متن پیام صفحه «{screen.title}»</span>
          <textarea
            rows={4}
            value={screen.message}
            onChange={(e) => {
              const message = e.target.value;
              onUpdateConfig((prev) => ({
                ...prev,
                screens: {
                  ...prev.screens,
                  [activeScreen]: { ...prev.screens[activeScreen], message },
                },
              }));
            }}
            className="mt-2 w-full rounded-lg border border-slate-300 p-3 text-sm leading-7 text-slate-900 focus:border-sky-600 focus:outline-none"
          />
        </label>
      </section>

      {/* Force-Subscription extra panel */}
      {activeScreen === "force_sub" && (
        <section className="p-6">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">کانال‌های عضویت اجباری</h2>
              <p className="text-xs text-slate-500">
                تیک «عضو شده» فقط برای تست رفتار دکمه «✅ عضو شدم» داخل شبیه‌ساز است.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={config.forceSubscriptionEnabled}
                onChange={(e) =>
                  onUpdateConfig((p) => ({ ...p, forceSubscriptionEnabled: e.target.checked }))
                }
                className="h-4 w-4 rounded border-slate-300 accent-sky-600"
              />
              <span>دروازه فعال باشد</span>
            </label>
          </div>

          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {config.forceSubChannels.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <div className="flex min-w-0 flex-1 items-center gap-2.5 text-sm">
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    aria-label={`فعال‌سازی ${item.title}`}
                    onChange={(e) =>
                      onUpdateConfig((p) => ({
                        ...p,
                        forceSubChannels: p.forceSubChannels.map((c) =>
                          c.id === item.id ? { ...c, enabled: e.target.checked } : c
                        ),
                      }))
                    }
                    className="h-4 w-4 shrink-0 rounded border-slate-300 accent-sky-600"
                  />
                  <span className="truncate font-semibold text-slate-900">{item.title}</span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="truncate font-mono text-xs text-slate-500" dir="ltr">
                    {item.usernameOrLink}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={item.simulatedJoined}
                      onChange={(e) =>
                        onUpdateConfig((p) => ({
                          ...p,
                          forceSubChannels: p.forceSubChannels.map((c) =>
                            c.id === item.id ? { ...c, simulatedJoined: e.target.checked } : c
                          ),
                        }))
                      }
                      className="h-4 w-4 rounded border-slate-300 accent-emerald-600"
                    />
                    <span className="whitespace-nowrap">عضو شده (تست)</span>
                  </label>
                  <button
                    type="button"
                    aria-label={`حذف ${item.title}`}
                    onClick={() =>
                      onUpdateConfig((p) => ({
                        ...p,
                        forceSubChannels: p.forceSubChannels.filter((c) => c.id !== item.id),
                      }))
                    }
                    className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <form onSubmit={handleAddForceSub} className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-12">
            <input
              type="text"
              value={newFsubTitle}
              onChange={(e) => setNewFsubTitle(e.target.value)}
              placeholder="عنوان کانال اجباری"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-5"
            />
            <input
              type="text"
              dir="ltr"
              value={newFsubLink}
              onChange={(e) => setNewFsubLink(e.target.value)}
              placeholder="username یا https://t.me/..."
              className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm sm:col-span-5"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800 sm:col-span-2"
            >
              <Plus className="h-4 w-4" />
              <span>افزودن</span>
            </button>
          </form>
        </section>
      )}

      {/* Editable Buttons Table */}
      <section className="p-6">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">دکمه‌های شیشه‌ای این صفحه</h2>
          <span className="font-mono text-xs tabular-nums text-slate-500">
            {screen.buttons.filter((b) => b.enabled).length} / {screen.buttons.length} فعال
          </span>
        </div>

        {screen.buttons.length === 0 ? (
          <p className="text-sm text-slate-500">
            این مرحله منتظر دریافت متن آزاد از کاربر است و دکمه پیش‌فرض ندارد.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="w-10 py-2">نمایش</th>
                  <th className="py-2 pr-2">عنوان دکمه</th>
                  <th className="w-20 py-2 pr-2">ردیف</th>
                  <th className="py-2 pr-2">شناسه Callback</th>
                  <th className="w-10 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {screen.buttons.map((btn) => {
                  const gatedOff = btn.moduleGate && !config.modules[btn.moduleGate];
                  return (
                    <tr key={btn.id} className="hover:bg-slate-50/70">
                      <td className="py-2">
                        <input
                          type="checkbox"
                          checked={btn.enabled}
                          aria-label={`نمایش دکمه ${btn.label}`}
                          onChange={(e) => updateButton(btn.id, { enabled: e.target.checked })}
                          className="h-4 w-4 rounded border-slate-300 accent-sky-600"
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <input
                          type="text"
                          value={btn.label}
                          onChange={(e) => updateButton(btn.id, { label: e.target.value })}
                          className="w-full min-w-[160px] rounded-md border border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-slate-900 hover:border-slate-200 focus:border-sky-600 focus:bg-white focus:outline-none"
                        />
                        {gatedOff && (
                          <span className="pr-2 text-[11px] text-amber-700">
                            ماژول مرتبط در تب کانال‌ها خاموش است
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-2">
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={btn.row}
                          onChange={(e) =>
                            updateButton(btn.id, {
                              row: Math.max(1, Math.min(20, Number(e.target.value) || 1)),
                            })
                          }
                          className="w-16 rounded-md border border-slate-200 px-2 py-1 font-mono text-xs tabular-nums text-slate-700 focus:border-sky-600 focus:outline-none"
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <span className="font-mono text-xs text-slate-500" dir="ltr">
                          {btn.callback}
                        </span>
                      </td>
                      <td className="py-2 text-left">
                        <button
                          type="button"
                          aria-label={`حذف دکمه ${btn.label}`}
                          onClick={() =>
                            onUpdateConfig((prev) => ({
                              ...prev,
                              screens: {
                                ...prev.screens,
                                [activeScreen]: {
                                  ...prev.screens[activeScreen],
                                  buttons: prev.screens[activeScreen].buttons.filter(
                                    (b) => b.id !== btn.id
                                  ),
                                },
                              },
                            }))
                          }
                          className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <form onSubmit={handleAddButton} className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-12">
          <input
            type="text"
            value={newBtnLabel}
            onChange={(e) => setNewBtnLabel(e.target.value)}
            placeholder="عنوان دکمه جدید..."
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-5"
          />
          <input
            type="text"
            dir="ltr"
            value={newBtnCallback}
            onChange={(e) => setNewBtnCallback(e.target.value)}
            placeholder="callback:id"
            className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm sm:col-span-3"
          />
          <input
            type="number"
            min={1}
            max={20}
            value={newBtnRow}
            onChange={(e) => setNewBtnRow(Number(e.target.value) || 1)}
            aria-label="شماره ردیف"
            className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums sm:col-span-2"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800 sm:col-span-2"
          >
            <Plus className="h-4 w-4" />
            <span>افزودن</span>
          </button>
        </form>
      </section>
    </div>
  );
};
