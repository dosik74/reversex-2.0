import { useState } from 'react';
import supabase from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface Account {
  id: string;
  username: string;
  name: string | null;
  bio: string | null;
  banned: boolean;
  premium: boolean;
  protected: boolean;
}

export default function AccountModeration() {
  const [query, setQuery] = useState('');
  const [account, setAccount] = useState<Account | null>(null);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function find(username: string) {
    setPassword('');
    const { data, error } = await supabase.rpc('admin_find_account', { p_username: username.trim() });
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

  function change(action: string, label: string, value?: string) {
    if (!account || !window.confirm(label + ' для @' + account.username + '?')) return;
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

  return <Card>
    <CardHeader><CardTitle>Управление аккаунтами</CardTitle></CardHeader>
    <CardContent className="space-y-5">
      <form className="flex gap-2" onSubmit={e => {
        e.preventDefault();
        setAccount(null);
        void run(() => find(query));
      }}>
        <Input aria-label="Ник пользователя" placeholder="Ник пользователя" value={query} disabled={busy}
          onChange={e => { setQuery(e.target.value); setAccount(null); setMessage(''); }} />
        <Button disabled={busy || !query.trim()}>Найти</Button>
      </form>
      {account && <div className="space-y-4">
        <h3 className="font-semibold">@{account.username}</h3>
        <p>{account.banned ? 'Аккаунт заблокирован' : 'Аккаунт активен'} · {account.premium ? 'Есть премиум' : 'Без премиума'}</p>
        {account.protected ? <p>Аккаунт администратора защищён</p> : <fieldset disabled={busy} className="space-y-4">
          <label className="block">Ник профиля<Input value={username} maxLength={20} onChange={e => setUsername(e.target.value.toLowerCase())} /></label>
          <Button disabled={username === account.username || !/^[a-z0-9_]{3,20}$/.test(username)}
            onClick={() => change('username', 'Сменить ник на @' + username, username)}>Сменить ник</Button>
          <label className="block">Отображаемое имя<Input value={name} maxLength={64} onChange={e => setName(e.target.value)} /></label>
          <Button disabled={!name.trim() || name === account.name} onClick={() => change('name', 'Сохранить имя', name)}>Сохранить имя</Button>
          <label className="block">Описание профиля<textarea className="block w-full rounded border bg-background p-2" value={bio} maxLength={500} onChange={e => setBio(e.target.value)} /></label>
          <Button disabled={bio === (account.bio ?? '')} onClick={() => change('bio', 'Сохранить описание', bio)}>Сохранить описание</Button>
          <label className="block">Новый пароль<Input type="password" autoComplete="new-password" value={password}
            onChange={e => setPassword(e.target.value)} placeholder="От 12 символов" /></label>
          <Button variant="outline" disabled={password.length < 12 || new TextEncoder().encode(password).length > 72}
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
            }}>Установить пароль</Button>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => change(account.premium ? 'revoke_premium' : 'grant_premium', account.premium ? 'Отозвать премиум' : 'Выдать премиум')}>{account.premium ? 'Отозвать премиум' : 'Выдать премиум'}</Button>
            <Button variant="outline" onClick={() => change('kick', 'Завершить все сеансы')}>Завершить все сеансы</Button>
            <Button variant={account.banned ? 'outline' : 'destructive'} onClick={() => change(account.banned ? 'unban' : 'ban', account.banned ? 'Снять бан' : 'Заблокировать вход')}>{account.banned ? 'Снять бан' : 'Заблокировать вход'}</Button>
          </div>
        </fieldset>}
      </div>}
      <p role="status">{message}</p>
    </CardContent>
  </Card>;
}
