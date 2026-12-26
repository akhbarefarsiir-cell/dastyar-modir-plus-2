/**
 * @file src/client/modules/WorkspaceTeamCard.tsx
 * @summary کارت رابط کاربری مدیریت اعضای تیم و نقش‌های دسترسی (RBAC).
 * @description
 * افزودن عضو با نقش مالک/ادمین/ویرایشگر/ناظر و لغو دسترسی اعضا را درون
 * تب «تنظیمات و اشتراک ← تیم و دسترسی» فراهم می‌کند.
 */
import React, { useEffect, useState } from "react";
import { authedFetch } from "../firebase";

interface MemberItem {
  id: string;
  email: string;
  displayName: string;
  role: "OWNER" | "ADMIN" | "EDITOR" | "VIEWER";
  telegramUserId: string;
  status: string;
}

const ROLE_LABELS: Record<MemberItem["role"], string> = {
  OWNER: "مالک",
  ADMIN: "ادمین",
  EDITOR: "ویرایشگر",
  VIEWER: "ناظر",
};

export const WorkspaceTeamCard: React.FC<{ workspaceId: string }> = ({ workspaceId }) => {
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [role, setRole] = useState<MemberItem["role"]>("EDITOR");
  const [telegramUserId, setTelegramUserId] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const load = async () => {
    const res = await authedFetch(
      `/api/modules/rbac/members?workspaceId=${encodeURIComponent(workspaceId)}`
    );
    if (res.ok) {
      const data = (await res.json()) as { members?: MemberItem[] };
      setMembers(data.members ?? []);
    }
  };

  useEffect(() => {
    void load();
  }, [workspaceId]);

  const handleAdd = async () => {
    setMessage(null);
    const res = await authedFetch("/api/modules/rbac/members", {
      method: "POST",
      body: JSON.stringify({ workspaceId, email, displayName, role, telegramUserId }),
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (data.ok) {
      setEmail("");
      setDisplayName("");
      setTelegramUserId("");
      setMessage("عضو جدید به فضای کاری اضافه شد.");
      await load();
    } else {
      setMessage(data.error || "ثبت عضو ناموفق بود.");
    }
  };

  const handleRevoke = async (memberId: string) => {
    await authedFetch(
      `/api/modules/rbac/members/${encodeURIComponent(memberId)}?workspaceId=${encodeURIComponent(workspaceId)}`,
      { method: "DELETE" }
    );
    await load();
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
      <div>
        <h2 className="text-sm font-bold text-slate-900">تیم و سطح دسترسی (RBAC)</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          اعضای فضای کاری را با نقش‌های مالک، ادمین، ویرایشگر و ناظر تعریف و مدیریت کنید.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <input
          type="email"
          placeholder="ایمیل عضو"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
        />
        <input
          type="text"
          placeholder="نام نمایشی"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
        />
        <input
          type="text"
          placeholder="شناسه تلگرام (اختیاری)"
          value={telegramUserId}
          onChange={(e) => setTelegramUserId(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
        />
        <select
          value={role}
          onChange={(e) => setRole(e.target.value as MemberItem["role"])}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
        >
          <option value="ADMIN">ادمین</option>
          <option value="EDITOR">ویرایشگر</option>
          <option value="VIEWER">ناظر</option>
        </select>
        <button
          type="button"
          onClick={() => void handleAdd()}
          className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700"
        >
          افزودن عضو
        </button>
      </div>

      {message && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
          {message}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-right text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th className="py-2 font-semibold">نام</th>
              <th className="py-2 font-semibold">ایمیل</th>
              <th className="py-2 font-semibold">نقش</th>
              <th className="py-2 font-semibold">وضعیت</th>
              <th className="py-2 font-semibold">اقدام</th>
            </tr>
          </thead>
          <tbody>
            {members.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-4 text-center text-slate-400">
                  عضوی اضافه نشده است.
                </td>
              </tr>
            ) : (
              members.map((m) => (
                <tr key={m.id} className="border-b border-slate-100">
                  <td className="py-2 font-medium text-slate-800">{m.displayName}</td>
                  <td className="py-2 text-slate-600">{m.email}</td>
                  <td className="py-2 text-slate-700">{ROLE_LABELS[m.role] || m.role}</td>
                  <td className="py-2 text-slate-500">{m.status}</td>
                  <td className="py-2">
                    {m.status !== "REVOKED" && (
                      <button
                        type="button"
                        onClick={() => void handleRevoke(m.id)}
                        className="text-red-600 hover:underline"
                      >
                        لغو دسترسی
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
