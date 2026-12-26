/**
 * @file src/client/modules/PlatformModulesHub.tsx
 * @summary رجیستری مرکزی و نمای مرجع کارت‌های ماژولار رابط کاربری.
 * @description
 * برای جلوگیری از تکرار منوها در نوار بالای پنل، هر کارت ماژولار در جای منطقی خودش
 * (تنظیمات و اشتراک، انتشار، و مدیریت کل) نمایش داده می‌شود و این فایل به‌عنوان
 * نمای تجمیعی و الگوی افزودن ماژول جدید در دسترس باقی می‌ماند.
 */
import React, { useEffect, useState } from "react";
import { CreditCard, Shield, Users, Database, Share2, Sparkles } from "lucide-react";
import { authedFetch } from "../firebase";
import { BackupCenterCard } from "./BackupCenterCard";
import { ContentToolsCard } from "./ContentToolsCard";
import { PaymentsCard } from "./PaymentsCard";
import { Security2FACard } from "./Security2FACard";
import { TransferBotsCard } from "./TransferBotsCard";
import { WorkspaceTeamCard } from "./WorkspaceTeamCard";

export interface PlatformModulesHubProps {
  workspaceId: string;
  workspaceName: string;
  isAdmin: boolean;
  defaultSignature: string;
  plans: Array<{ id: string; name: string; priceToman: number }>;
}

interface ModuleTab {
  id: string;
  label: string;
  adminOnly?: boolean;
  Icon: React.FC<{ className?: string }>;
}

/**
 * Single frontend registry for plug-and-play module cards.
 * To add a new UI module: create `<Feature>Card.tsx` and add one entry here.
 */
const MODULE_TABS: ModuleTab[] = [
  { id: "contentTools", label: "ابزارهای محتوا و استوری", Icon: Sparkles },
  { id: "transferBots", label: "ربات انتقال، پراکسی و وبهوک", Icon: Share2 },
  { id: "payments", label: "درگاه آبان‌گیت‌وی", Icon: CreditCard },
  { id: "rbac", label: "تیم و دسترسی‌ها", Icon: Users },
  { id: "security2fa", label: "تأیید دومرحله‌ای (2FA)", Icon: Shield },
  { id: "backup", label: "بکاپ و گزارش خودکار", adminOnly: true, Icon: Database },
];

interface RegistryItem {
  id: string;
  label: string;
  health?: { status: string; detail?: string };
}

export const PlatformModulesHub: React.FC<PlatformModulesHubProps> = ({
  workspaceId,
  workspaceName,
  isAdmin,
  defaultSignature,
  plans,
}) => {
  const visibleTabs = MODULE_TABS.filter((tab) => !tab.adminOnly || isAdmin);
  const [activeId, setActiveId] = useState<string>(visibleTabs[0]?.id ?? "contentTools");
  const [registry, setRegistry] = useState<RegistryItem[]>([]);

  useEffect(() => {
    void (async () => {
      try {
        const res = await authedFetch("/api/modules/registry");
        if (res.ok) {
          const data = (await res.json()) as { modules?: RegistryItem[] };
          if (Array.isArray(data.modules)) setRegistry(data.modules);
        }
      } catch {
        // Ignore transient fetch issues.
      }
    })();
  }, []);

  const currentMeta = registry.find((m) => m.id === activeId);

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-base font-bold text-slate-900">ماژول‌ها و ابزارهای پلتفرم</h1>
            <p className="mt-1 text-xs text-slate-500">
              هر بخش به‌صورت ماژول مستقل طراحی شده تا بدون اختلال در سایر بخش‌ها توسعه و نگهداری شود.
            </p>
          </div>
          {currentMeta?.health?.detail && (
            <span className="inline-flex w-fit items-center rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600">
              {currentMeta.health.detail}
            </span>
          )}
        </div>

        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
          {visibleTabs.map(({ id, label, Icon }) => {
            const active = activeId === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveId(id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? "border-sky-600 bg-sky-50 text-sky-700"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {activeId === "contentTools" && (
        <ContentToolsCard workspaceName={workspaceName} defaultSignature={defaultSignature} />
      )}
      {activeId === "transferBots" && <TransferBotsCard workspaceId={workspaceId} />}
      {activeId === "payments" && <PaymentsCard workspaceId={workspaceId} plans={plans} />}
      {activeId === "rbac" && <WorkspaceTeamCard workspaceId={workspaceId} />}
      {activeId === "security2fa" && <Security2FACard />}
      {activeId === "backup" && isAdmin && <BackupCenterCard />}
    </div>
  );
};
