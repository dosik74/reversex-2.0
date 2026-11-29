import { useState } from 'react';
import supabase from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface Account {
  id: string;
  username: string;
  name: string | null;
  bio: string | null;
  banned: boolean;
  premium: boolean;
  premium_expires_at?: string | null;
  protected: boolean;
}

const PREMIUM_PRESETS = [
  { label: 'Навсегда', value: 'forever', desc: 'Бессрочный доступ' },
  { label: '1 час', value: '1h', desc: 'Временный доступ' },
  { label: '24 часа', value: '24h', desc: 'На 1 сутки' },
  { label: '3 дня', value: '3d', desc: 'На 3 дня' },
  { label: '7 дней', value: '7d', desc: 'На неделю' },
  { label: '30 дней', value: '30d', desc: 'На месяц' },
  { label: '90 дней', value: '90d', desc: 'На 3 месяца' },
  { label: '365 дней', value: '365d', desc: 'На год' },
];

export default function AccountModeration() {
  const [query, setQuery] = useState('');
  const [account, setAccount] = useState<Account | null>(null);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  // Premium duration modal state
  const [premiumDialogOpen, setPremiumDialogOpen] = useState(false);
  const [premiumMode, setPremiumMode] = useState<'forever' | 'timed'>('forever');
  const [selectedPreset, setSelectedPreset] = useState('30d');
  const [customAmount, setCustomAmount] = useState('7');
  const [customUnit, setCustomUnit] = useState<'h' | 'd'>('d');
  const [useCustomDuration, setUseCustomDuration] = useState(false);

  async function find(targetUsername: string) {
    setPassword('');
    const { data, error } = await supabase.rpc('admin_find_account', { p_username: targetUsername.trim() });
    if (error) throw error;
    setAccount(data);
    setUsername(data?.username ?? '');
    setName(data?.name ?? '');
    setBio(data?.bio ?? '');
    if (!data) setMessage('Аккаунт не найден');
  }

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try {
      await task();
    } catch (error) {
      setAccount(null);
      setMessage(error instanceof Error ? error.message : 'Ошибка запроса. Повторите поиск.');
    } finally {
      setBusy(false);
    }
  }

  function change(action: string, label: string, value?: string, skipConfirm = false) {
    if (!account) return;
    if (!skipConfirm && !window.confirm(label + ' для @' + account.username + '?')) return;
    void run(async () => {
      const { error } = await supabase.rpc('admin_manage_account', {
        p_target: account.id, p_action: action, p_value: value ?? null,
      });
      if (error) throw error;
      setMessage('Изменение сохранено');
      const nextUsername = action === 'username' && value ? value : account.username;
      setQuery(nextUsername);
      await find(nextUsername);
    });
  }

  function formatPremiumStatus(acc: Account) {
    if (acc.protected || (acc.premium && !acc.premium_expires_at)) {
      return 'Премиум навсегда';
    }
    if (acc.premium && acc.premium_expires_at) {
      const formatted = new Date(acc.premium_expires_at).toLocaleString('ru-RU', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      return `Премиум до ${formatted}`;
    }
    return 'Без премиума';
  }

  function handleConfirmGrantPremium() {
    if (!account) return;
    let valueToSend: string | undefined;
    if (premiumMode === 'forever') {
      valueToSend = undefined; // compatible with both old & new RPC (null = forever)
    } else if (useCustomDuration) {
      const n = parseInt(customAmount, 10);
      if (!Number.isFinite(n) || n <= 0) {
        setMessage('Укажите корректное число для срока премиума');
        return;
      }
      valueToSend = `${n}${customUnit}`;
    } else {
      valueToSend = selectedPreset === 'forever' ? undefined : selectedPreset;
    }

    setPremiumDialogOpen(false);
    change(
      'grant_premium',
      premiumMode === 'forever' ? 'Выдать премиум навсегда' : `Выдать премиум (${valueToSend})`,
      valueToSend,
      true
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Управление аккаунтами</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setAccount(null);
            void run(() => find(query));
          }}
        >
          <Input
            aria-label="Ник пользователя"
            placeholder="Ник пользователя"
            value={query}
            disabled={busy}
            onChange={(e) => {
              setQuery(e.target.value);
              setAccount(null);
              setMessage('');
            }}
          />
          <Button disabled={busy || !query.trim()}>Найти</Button>
        </form>

        {account && (
          <div className="space-y-4">
            <h3 className="font-semibold">@{account.username}</h3>
            <p className="text-sm text-muted-foreground">
              {account.banned ? 'Аккаунт заблокирован' : 'Аккаунт активен'} · {formatPremiumStatus(account)}
            </p>
            {account.protected ? (
              <p className="text-sm text-emerald-400">
                Аккаунт администратора защищён · Премиум навсегда включён автоматически
              </p>
            ) : (
              <fieldset disabled={busy} className="space-y-4">
                <label className="block">
                  Ник профиля
                  <Input
                    value={username}
                    maxLength={20}
                    onChange={(e) => setUsername(e.target.value.toLowerCase())}
                  />
                </label>
                <Button
                  disabled={username === account.username || !/^[a-z0-9_]{3,20}$/.test(username)}
                  onClick={() => change('username', 'Сменить ник на @' + username, username)}
                >
                  Сменить ник
                </Button>

                <label className="block">
                  Отображаемое имя
                  <Input value={name} maxLength={64} onChange={(e) => setName(e.target.value)} />
                </label>
                <Button
                  disabled={!name.trim() || name === account.name}
                  onClick={() => change('name', 'Сохранить имя', name)}
                >
                  Сохранить имя
                </Button>

                <label className="block">
                  Описание профиля
                  <textarea
                    className="block w-full rounded border bg-background p-2"
                    value={bio}
                    maxLength={500}
                    onChange={(e) => setBio(e.target.value)}
                  />
                </label>
                <Button
                  disabled={bio === (account.bio ?? '')}
                  onClick={() => change('bio', 'Сохранить описание', bio)}
                >
                  Сохранить описание
                </Button>

                <label className="block">
                  Новый пароль
                  <Input
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="От 12 символов"
                  />
                </label>
                <Button
                  variant="outline"
                  disabled={password.length < 12 || new TextEncoder().encode(password).length > 72}
                  onClick={() => {
                    if (!window.confirm('Установить новый пароль для @' + account.username + '?')) return;
                    void run(async () => {
                      const { error } = await supabase.functions.invoke('admin-set-password', {
                        body: { id: account.id, username: account.username, password },
                      });
                      setPassword('');
                      if (error) throw error;
                      setMessage('Пароль изменён');
                    });
                  }}
                >
                  Установить пароль
                </Button>

                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    onClick={() => {
                      setPremiumMode('forever');
                      setUseCustomDuration(false);
                      setSelectedPreset('30d');
                      setPremiumDialogOpen(true);
                    }}
                  >
                    {account.premium ? 'Изменить срок премиума' : 'Выдать премиум'}
                  </Button>
                  {account.premium && (
                    <Button
                      variant="outline"
                      onClick={() => change('revoke_premium', 'Отозвать премиум')}
                    >
                      Отозвать премиум
                    </Button>
                  )}
                  <Button variant="outline" onClick={() => change('kick', 'Завершить все сеансы')}>
                    Завершить все сеансы
                  </Button>
                  <Button
                    variant={account.banned ? 'outline' : 'destructive'}
                    onClick={() =>
                      change(account.banned ? 'unban' : 'ban', account.banned ? 'Снять бан' : 'Заблокировать вход')
                    }
                  >
                    {account.banned ? 'Снять бан' : 'Заблокировать вход'}
                  </Button>
                </div>
              </fieldset>
            )}
          </div>
        )}

        <p role="status">{message}</p>

        {/* Dialog: Grant Premium Forever or Timed */}
        <Dialog open={premiumDialogOpen} onOpenChange={setPremiumDialogOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Выдать премиум @{account?.username}</DialogTitle>
              <DialogDescription>
                Выберите, на какой срок выдать премиум-доступ: навсегда или на ограниченное время.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPremiumMode('forever');
                    setUseCustomDuration(false);
                  }}
                  className={`rounded-lg border p-3 text-left transition-colors ${
                    premiumMode === 'forever'
                      ? 'border-primary bg-primary/15 text-foreground'
                      : 'border-border hover:bg-muted'
                  }`}
                >
                  <div className="font-semibold text-sm">Навсегда</div>
                  <div className="text-xs text-muted-foreground">Без срока окончания</div>
                </button>
                <button
                  type="button"
                  onClick={() => setPremiumMode('timed')}
                  className={`rounded-lg border p-3 text-left transition-colors ${
                    premiumMode === 'timed'
                      ? 'border-primary bg-primary/15 text-foreground'
                      : 'border-border hover:bg-muted'
                  }`}
                >
                  <div className="font-semibold text-sm">На время</div>
                  <div className="text-xs text-muted-foreground">Указать срок</div>
                </button>
              </div>

              {premiumMode === 'timed' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    {PREMIUM_PRESETS.filter((p) => p.value !== 'forever').map((preset) => {
                      const active = !useCustomDuration && selectedPreset === preset.value;
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          onClick={() => {
                            setUseCustomDuration(false);
                            setSelectedPreset(preset.value);
                          }}
                          className={`rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                            active
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border hover:bg-muted'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="pt-2 border-t border-border space-y-2">
                    <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useCustomDuration}
                        onChange={(e) => setUseCustomDuration(e.target.checked)}
                      />
                      Свой срок
                    </label>

                    {useCustomDuration && (
                      <div className="flex items-center gap-2">
                        <Input
                          type="number"
                          min={1}
                          max={3650}
                          value={customAmount}
                          onChange={(e) => setCustomAmount(e.target.value)}
                          className="w-28"
                        />
                        <select
                          value={customUnit}
                          onChange={(e) => setCustomUnit(e.target.value as 'h' | 'd')}
                          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                        >
                          <option value="h">часов</option>
                          <option value="d">дней</option>
                        </select>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setPremiumDialogOpen(false)}>
                Отмена
              </Button>
              <Button onClick={handleConfirmGrantPremium}>
                {premiumMode === 'forever' ? 'Выдать навсегда' : 'Выдать на время'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
