import { useTranslation } from "react-i18next";
import { useAppContext } from "@/context/AppContext";
import { accountIdentity } from "@/lib/accountIdentity";

export default function AccountIdentity({compact = false}: {compact?: boolean}) {
  const {user, profile} = useAppContext();
  const {i18n} = useTranslation();
  if (!user) return null;
  const {username,email} = accountIdentity(user, profile);
  const kk = i18n.language.startsWith('kk');
  const en = i18n.language.startsWith('en');
  const empty = en ? "No email linked" : kk ? "Пошта байланыстырылмаған" : "Почта не привязана";
  if (compact) return <span className="block break-all">
    {username && <strong>@{username} · </strong>}{email || empty}
  </span>;
  return <div className="w-full min-w-0 space-y-2 text-left text-sm">
    {username && <div className="flex flex-wrap items-baseline justify-between gap-x-3">
      <span className="opacity-65">{en ? 'Username' : 'Логин'}</span>
      <bdi className="font-medium break-all">@{username}</bdi>
    </div>}
    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
      <span className="opacity-65">{en ? 'Linked email' : kk ? 'Пошта' : 'Привязанная почта'}</span>
      <bdi className="font-medium break-all">{email || empty}</bdi>
    </div>
  </div>;
}
