import AccountIdentity from "@/components/AccountIdentity";
import { siteLogo } from "@/brand";
import { signInWithGoogle, takeGoogleDestination } from "@/lib/googleLogin";
import { useEffect, useRef, useState } from "react";
import { useAppContext } from "@/context/AppContext";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import supabase from "@/utils/supabase";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { QrCode, ShieldCheck } from "lucide-react";
import QRAuthModal from "@/components/QRAuthModal";
import LanguageSwitcher from "@/components/LanguageSwitcher";

/**
 * Служебный домен: Supabase Auth внутри всегда требует email.
 * Юзернейм конвертируется в детерминированный служебный email,
 * который пользователь никогда не видит и на который ничего не отправляется.
 */
const AUTH_EMAIL_DOMAIN = "users.reversex.app";

export const usernameToAuthEmail = (username: string) =>
  `${username.trim().toLowerCase()}@${AUTH_EMAIL_DOMAIN}`;

/** Разрешённые юзернеймы: 3–20 символов, латиница/цифры/_ */
export const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

const Auth = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const googleCallback = window.location.pathname === "/auth/google";
  const processing = useRef(false);
  const [loading, setLoading] = useState(googleCallback);
  const [showQRAuth, setShowQRAuth] = useState(false);
  const [tab, setTab] = useState('signin');
  // Постоянная ошибка (тосты исчезают — эта остаётся, чтобы было что скинуть)
  const [authError, setAuthError] = useState('');

  // --- Шаг 2FA (только если пользователь включил её в настройках) ---
  const [mfaPending, setMfaPending] = useState<{ factorId: string; challengeId: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  const { user: currentUser } = useAppContext();
  const showLogin = (message: string) => toast.success(message, {
    description: <AccountIdentity compact />, duration: 6500,
  });

  const fail = (message: string) => {
    const mapped = /invalid login credentials/i.test(message || '')
      ? 'Неверный юзернейм или пароль'
      : /email not confirmed/i.test(message || '')
        ? 'Аккаунт ещё не активирован. Попробуйте войти позже.'
        : message;
    toast.error(mapped);
    setAuthError(mapped);
  };

  const redirectAfterLogin = () => {
    const pending = sessionStorage.getItem('qr_pending_session');
    const destination = googleCallback ? takeGoogleDestination() : null;
    if (pending) {
      sessionStorage.removeItem('qr_pending_session');
      navigate(`/qr-auth?session=${pending}`);
    } else if (destination) {
      navigate(destination, { replace: true });
    } else {
      navigate(new URLSearchParams(window.location.search).get('from') === 'quick-pick' ? '/quick-pick' : '/');
    }
  };

  const saveQrAccount = (user: { id: string; email?: string }, username: string) => {
    localStorage.setItem(`qr_account_${user.id}`, JSON.stringify({
      id: user.id,
      email: user.email,
      username,
      lastLogin: new Date().toISOString(),
    }));
  };

  /**
   * После успешного входа по паролю проверяем, включена ли 2FA.
   * Если включена (aal1 → нужен aal2) — отправляем challenge и показываем ввод кода.
   */
  const checkMfaOrEnter = async (user: { id: string; email?: string }, username: string) => {
    try {
      const aal = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal.error) throw aal.error;
      if (aal.data.currentLevel === 'aal1' && aal.data.nextLevel === 'aal2') {
        const { data: factorData } = await supabase.auth.mfa.listFactors();
        const factor = factorData?.totp?.[0];
        if (!factor) throw new Error("Не удалось найти второй фактор");
        const { data: challenge, error } = await supabase.auth.mfa.challenge({ factorId: factor.id });
        if (error) throw error;
        setMfaPending({ factorId: factor.id, challengeId: challenge.id });
        setMfaCode('');
        return;
      }
    } catch (e) {
      console.error('MFA check failed:', e);
      await supabase.auth.signOut({ scope: "local" });
      throw new Error("Не удалось проверить второй фактор. Повторите вход.");
    }
    saveQrAccount(user, username);
    showLogin('Вы успешно вошли!');
    redirectAfterLogin();
  };

  useEffect(() => {
    if (!googleCallback || processing.current) return;
    processing.current = true;
    const finish = async () => {
      try {
        // The SDK exchanges the PKCE code during initialization.
        const { data, error } = await supabase.auth.getSession();
        const user = data.session?.user;
        if (error || !user || new URLSearchParams(window.location.search).has("error")) {
          throw new Error("Google sign-in failed");
        }
        await checkMfaOrEnter(user, user.user_metadata?.username || user.email?.split("@")[0] || "Google");
      } catch {
        takeGoogleDestination();
        fail("Не удалось завершить вход через Google. Попробуйте ещё раз.");
        navigate("/auth", { replace: true });
      } finally {
        setLoading(false);
      }
    };
    void finish();
  }, [googleCallback]);

  const handleGoogleLogin = async () => {
    setAuthError("");
    setLoading(true);
    try {
      await signInWithGoogle();
    } catch {
      fail("Не удалось открыть Google. Попробуйте ещё раз.");
      setLoading(false);
    }
  };

  const handleVerifyMfa = async (e?: React.FormEvent<HTMLFormElement>, codeOverride?: string) => {
    e?.preventDefault();
    const code = (codeOverride ?? mfaCode).replace(/\D/g, '');
    if (!mfaPending || code.length !== 6 || loading) return;
    try {
      setLoading(true);
      const { error } = await supabase.auth.mfa.verify({
        factorId: mfaPending.factorId,
        challengeId: mfaPending.challengeId,
        code,
      });
      if (error) throw error;
      setMfaPending(null);
      setMfaCode('');
      showLogin('Вы успешно вошли!');
      redirectAfterLogin();
    } catch (error: any) {
      fail('Неверный код 2FA. Попробуйте ещё раз.');
      setMfaCode('');
    } finally {
      setLoading(false);
    }
  };

  const handleMfaCodeChange = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 6);
    setMfaCode(digits);
    if (digits.length === 6) handleVerifyMfa(undefined, digits);
  };

  const handleSignUp = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const username = String(formData.get('username') || '').trim().toLowerCase();
    const password = String(formData.get('password') || '');
    const password2 = String(formData.get('password2') || '');

    if (!USERNAME_RE.test(username)) {
      fail('Юзернейм: 3–20 символов, только латиница, цифры и _');
      return;
    }
    if (password.length < 6) {
      fail('Пароль должен быть минимум 6 символов');
      return;
    }
    if (password !== password2) {
      fail('Пароли не совпадают');
      return;
    }

    try {
      setLoading(true);
      setAuthError('');

      // Проверяем занятость юзернейма (RPC; если не применён — пропускаем проверку)
      try {
        const { data: available } = await supabase.rpc('is_username_available', { p_username: username });
        if (available === false) {
          fail('Этот юзернейм уже занят');
          return;
        }
      } catch {
        // RPC ещё не создан — регистрируем без предпроверки
      }

      const { data, error } = await supabase.auth.signUp({
        email: usernameToAuthEmail(username),
        password,
        options: { data: { username } },
      });
      if (error) throw error;

      // Если в проекте включено подтверждение email — сессии не будет.
      if (!data.session) {
        setAuthError('Аккаунт создан, но требует активации. Отключи "Confirm email" в Supabase Dashboard → Authentication → Providers → Email.');
        toast.info('Выключи "Confirm email" в настройках Supabase, чтобы вход был без почты.');
        return;
      }

      if (data.user) saveQrAccount(data.user, username);
      showLogin('Аккаунт создан! Добро пожаловать.');
      redirectAfterLogin();
    } catch (error: any) {
      if (/already registered|already exists|duplicate|User already/i.test(error.message || '')) {
        fail('Этот юзернейм уже занят');
      } else {
        fail(error.message);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSignIn = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const usernameInput = String(formData.get('username') || '').trim();
    const password = String(formData.get('password') || '');

    if (!usernameInput || !password) {
      fail('Введите юзернейм и пароль');
      return;
    }

    try {
      setLoading(true);
      setAuthError('');

      // Если ввели email (старые аккаунты) — входим по нему напрямую,
      // иначе строим служебный email из юзернейма.
      const email = usernameInput.includes('@')
        ? usernameInput
        : usernameToAuthEmail(usernameInput);

      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;

      const username = data.user?.user_metadata?.username || usernameInput.split('@')[0];
      await checkMfaOrEnter({ id: data.user!.id, email: data.user!.email || undefined }, username);
    } catch (error: any) {
      fail(error.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="flex justify-end mb-4">
          <LanguageSwitcher />
        </div>
        <div className="text-center mb-8">
          <img
            src={siteLogo}
            alt="ReverseX"
            className="h-24 w-auto mx-auto mb-4"
          />
          <p className="text-muted-foreground">{t('auth.tagline')}</p>
        </div>

        {currentUser && !mfaPending && !loading ? (
          <Card className="card-glow">
            <CardHeader className="text-center">
              <span className="inline-flex w-14 h-14 rounded-full bg-green-500/15 items-center justify-center mx-auto mb-2">
                <span className="text-2xl">✓</span>
              </span>
              <CardTitle>{t('auth.loggedIn')}</CardTitle>
              <AccountIdentity />
              <Link to="/auth/recovery" className="text-sm text-primary hover:underline">{t('auth.forgotLink')}</Link>
            </CardHeader>
            <CardContent className="space-y-3">
              <Button className="w-full" onClick={() => redirectAfterLogin()}>
                {t('auth.continueBtn')}
              </Button>
              <Button
                variant="outline"
                className="w-full"
                onClick={async () => {
                  await supabase.auth.signOut();
                }}
              >
                {t('auth.signOut')}
              </Button>
            </CardContent>
          </Card>
        ) : (
        <Card className="card-glow">
          <CardHeader>
            <CardTitle>{t('auth.welcome')}</CardTitle>
            <CardDescription>Вход по логину или почте</CardDescription>
          </CardHeader>
          <CardContent>
            {!mfaPending && (
              <Button type="button" className="w-full mb-3 gap-2 bg-white text-black hover:bg-zinc-100"
                onClick={handleGoogleLogin} disabled={loading}>
                <svg viewBox="0 0 24 24" className="w-5 h-5">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.21z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                  </svg>
                {t('auth.continueGoogle')}
              </Button>
            )}
            <Button
              onClick={() => setShowQRAuth(true)}
              disabled={loading}
              className="w-full mb-6"
              variant="outline"
            >
              <QrCode className="w-4 h-4 mr-2" />
              {t('auth.scanQr')}
            </Button>

            {authError && (
              <div className="mb-4 rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                {authError}
              </div>
            )}

            {mfaPending ? (
              <form onSubmit={handleVerifyMfa} className="space-y-4">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <ShieldCheck className="w-4 h-4" />
                  Двухфакторная защита включена — введите код из приложения
                </div>
                <div className="space-y-2">
                  <Label htmlFor="mfa-code">Код 2FA</Label>
                  <Input
                    id="mfa-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="123456"
                    required
                    value={mfaCode}
                    onChange={(e) => handleMfaCodeChange(e.target.value)}
                  />
                </div>
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? 'Проверяем…' : 'Войти'}
                </Button>
                <button
                  type="button"
                  className="w-full text-xs text-muted-foreground hover:text-foreground transition-colors"
                  onClick={async () => {
                    await supabase.auth.signOut();
                    setMfaPending(null);
                    setMfaCode('');
                  }}
                >
                  Отмена
                </button>
              </form>
            ) : (
            <Tabs value={tab} onValueChange={(v) => { setTab(v); setAuthError(''); }} defaultValue="signin">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="signin">{t('auth.signIn')}</TabsTrigger>
                <TabsTrigger value="signup">{t('auth.signUp')}</TabsTrigger>
              </TabsList>

              <TabsContent value="signin">
                <form onSubmit={handleSignIn} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="signin-username">{t('auth.username')}</Label>
                    <Input
                      id="signin-username"
                      name="username"
                      type="text"
                      autoComplete="username"
                      placeholder="username / email"
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="signin-password">{t('auth.password')}</Label>
                      <Link to="/auth/recovery" className="text-sm text-primary hover:underline">{t('auth.forgotLink')}</Link>
                    </div>
                    <Input
                      id="signin-password"
                      name="password"
                      type="password"
                      autoComplete="current-password"
                      required
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={loading}>
                    {loading ? t('auth.signingIn') : t('auth.signInBtn')}
                  </Button>
                </form>
              </TabsContent>

              <TabsContent value="signup">
                <form onSubmit={handleSignUp} className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="signup-username">{t('auth.username')}</Label>
                    <Input
                      id="signup-username"
                      name="username"
                      type="text"
                      autoComplete="username"
                      placeholder="ваш_юзернейм"
                      required
                    />
                    <p className="text-xs text-muted-foreground">3–20 символов: латиница, цифры, _</p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="signup-password">{t('auth.password')}</Label>
                    <Input
                      id="signup-password"
                      name="password"
                      type="password"
                      autoComplete="new-password"
                      minLength={6}
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="signup-password2">{t('auth.confirmPassword')}</Label>
                    <Input
                      id="signup-password2"
                      name="password2"
                      type="password"
                      autoComplete="new-password"
                      minLength={6}
                      required
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={loading}>
                    {loading ? t('auth.creating') : t('auth.signUpBtn')}
                  </Button>
                  <p className="text-xs text-muted-foreground text-center">
                    Никакой почты не нужно. Двухфакторную защиту можно включить позже в Настройках.
                  </p>
                </form>
              </TabsContent>
            </Tabs>
            )}
          </CardContent>
        </Card>
        )}
      </div>
    </div>

    <QRAuthModal
      open={showQRAuth}
      onClose={() => setShowQRAuth(false)}
      onSuccess={async () => {
        showLogin('Вы вошли через QR!');
        navigate('/');
      }}
    />
    </>
  );
};

export default Auth;
