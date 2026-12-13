import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { ArrowLeft, KeyRound, Mail, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createRecoveryClient } from "@/lib/supabase";
import { siteLogo } from "@/brand";

type Step = 'email' | 'code' | 'mfa' | 'password' | 'done';
const callback = 'https://reversex-2-0.vercel.app/auth/recovery';

export default function PasswordRecovery() {
  const { i18n } = useTranslation();
  const tr = (ru:string,en:string,kk:string) => i18n.language.startsWith('en') ? en : i18n.language.startsWith('kk') ? kk : ru;
  const [client] = useState(createRecoveryClient);
  const [step,setStep] = useState<Step>('email');
  const [email,setEmail] = useState('');
  const [code,setCode] = useState('');
  const [factor,setFactor] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [seconds,setSeconds] = useState(0);
  const invalid = tr('Проверьте код из последнего письма. Если срок истёк, запросите новый.','Check the latest code. If it expired, request a new one.','Соңғы кодты тексеріңіз. Мерзімі өтсе, жаңасын сұраңыз.');
  const network = tr('Не удалось выполнить запрос. Попробуйте ещё раз.','Request failed. Try again.','Қайта көріңіз.');

  async function verified() {
    const {data,error} = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error || !data.currentLevel) throw Error(invalid);
    setCode('');
    if (data.nextLevel==='aal2' && data.currentLevel!=='aal2') {
      const factors = await client.auth.mfa.listFactors();
      const id = factors.data?.totp[0]?.id;
      if (!id) throw Error(network);
      setFactor(id);
      setStep('mfa');
    } else setStep('password');
  }

  useEffect(()=>{
    const params = new URLSearchParams(window.location.search);
    const authCode = params.get('code');
    if (!authCode && !params.has('error') && !location.hash.includes('error=')) return;
    window.history.replaceState(window.history.state,'',window.location.pathname);
    if (!authCode) { setError(invalid); return; }
    setBusy(true);
    client.auth.exchangeCodeForSession(authCode).then(async result=>{
      if (result.error || !result.data.session) throw Error(invalid);
      await verified();
    }).catch(()=>setError(tr('Откройте свежую ссылку в том браузере, где запросили письмо.','Open the latest link in the browser that requested it.','Сілтемені сұрау жіберген браузерде ашыңыз.'))).finally(()=>setBusy(false));
  },[client]);

  useEffect(()=>{
    if (!seconds) return;
    const timer=window.setTimeout(()=>setSeconds(seconds-1),1000);
    return ()=>clearTimeout(timer);
  },[seconds]);

  async function send() {
    if (busy || seconds>0) return;
    const address = email.trim().toLowerCase();
    if (address.endsWith('@users.reversex.app')) {
      setError(tr('Укажите настоящую почту, привязанную к аккаунту.','Enter the real email linked to your account.','Аккаунтқа тіркелген нақты поштаңызды енгізіңіз.'));
      return;
    }
    setError('');
    setBusy(true);
    try {
      const {error} = await client.auth.resetPasswordForEmail(address,{redirectTo:callback});
      if (error?.code==='email_address_not_authorized') {
        setError(tr('Отправка писем временно ограничена. Обратитесь в поддержку.','Email delivery is restricted. Contact support.','Хат жіберу шектелген. Қолдау қызметіне хабарласыңыз.'));
        return;
      }
      if (error && error.status!==429) throw error;
      setSeconds(60);
      setEmail(address);
      setStep('code');
      setCode('');
      if (error?.status===429) setError(tr('Слишком много запросов. Повторите позже.','Too many requests. Try later.','Сұрау тым көп. Кейінірек қайталаңыз.'));
    } catch { setError(network); }
    finally { setBusy(false); }
  }

  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (step==='email') return send();
    const form=new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      if (step==='code') {
        const {data,error}=await client.auth.verifyOtp({type:'recovery',email,token:code});
        if (error || !data.session) {setError(invalid);return;}
        await verified();
      } else if(step==='mfa') {
        const {error}=await client.auth.mfa.challengeAndVerify({factorId:factor,code});
        if (error) {setError(tr('Проверьте код 2FA.','Check your 2FA code.','2FA кодын тексеріңіз.'));return;}
        await verified();
      } else if (step==='password') {
        const password=String(form.get('newPassword')||'');
        if (password.length<8 || password!==form.get('confirm')) {
          setError(tr('Пароли должны совпадать и содержать не менее 8 символов.','Passwords must match and contain at least 8 characters.','Құпиясөздер сәйкес болуы және кемінде 8 таңбадан тұруы керек.'));
          return;
        }
        const {error}=await client.auth.updateUser({password});
        if (error) {
          setError(error.code==='same_password'||error.code==='weak_password'
            ? tr('Выберите другой, более надёжный пароль.','Choose a different, stronger password.','Басқа сенімді құпиясөзді таңдаңыз.') : invalid);
          return;
        }
        setStep('done');
        await client.auth.signOut({scope:'local'}).catch(()=>{});
      }
    } catch { setError(network); }
    finally {setBusy(false);}
  }

  const title={
    email:tr('Восстановить пароль','Reset password','Құпиясөзді қалпына келтіру'),
    code:tr('Проверьте почту','Check your inbox','Поштаңызды тексеріңіз'),
    mfa:tr('Код из приложения','Authenticator code','Қолданбадағы код'),
    password:tr('Новый пароль','New password','Жаңа құпиясөз'),
    done:tr('Пароль изменён','Password updated','Құпиясөз өзгертілді')
  };
  const digits=step==='mfa'?6:8;
  const Icon=step==='done'||step==='mfa'?ShieldCheck:step==='code'?Mail:KeyRound;
  return <main className="min-h-screen flex flex-col justify-center items-center p-4 gap-7">
    <img src={siteLogo} alt="ReverseX" className="h-16"/>
    <Card className="w-full max-w-md card-glow">
      <CardHeader>
        <Icon className="mb-2 text-primary" size={28}/>
        <CardTitle>{title[step]}</CardTitle>
        <CardDescription>
          {step==='email' && tr('Введите почту аккаунта. Для логина без привязанной почты восстановление по email недоступно.','Use the email linked to your account. Username-only accounts cannot receive email.','Аккаунтқа тіркелген поштаңызды енгізіңіз. Поштасыз аккаунтқа код жіберілмейді.')}
          {step==='code' && <>
            {tr('Введите 8 цифр из последнего письма на','Enter the 8 digits from the latest email to','Соңғы хаттағы 8 санды енгізіңіз:')} <strong className="break-all">{email}</strong>.
            <span className="mt-2 block">{tr('Тема письма','Subject','Хат тақырыбы')} — «ReverseX — код восстановления пароля».</span>
          </>}
          {step==='password' && tr('Минимум 8 символов.','At least 8 characters.','Кемінде 8 таңба.')}
          {step==='done' && tr('Теперь войдите с новым паролем.','Sign in with your new password.','Жаңа құпиясөзбен кіріңіз.')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {step!=='done' && <form onSubmit={submit} key={step} className="space-y-4">
          {step==='email' && <div className="space-y-2"><Label htmlFor="recovery-email">Email</Label>
            <Input id="recovery-email" type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} disabled={busy} placeholder="name@example.com" required/>
          </div>}
          {(step==='code'||step==='mfa') && <div className="space-y-2">
            <Label htmlFor="otp">{tr('Код','Code','Код')} · {digits} {tr('цифр','digits','сан')}</Label>
            <Input id="otp" autoFocus autoComplete="one-time-code" inputMode="numeric" value={code}
              onChange={e=>setCode(e.target.value.replace(/\D/g,'').slice(0,digits))}
              className="h-14 text-center text-xl tracking-[.25em] tabular-nums" required minLength={digits}/>
          </div>}
          {step==='password' && <>
            <Label htmlFor="newPassword">{title.password}</Label>
            <Input type="password" name="newPassword" id="newPassword" autoComplete="new-password" minLength={8} required/>
            <Label htmlFor="confirm">{tr('Повторите пароль','Confirm password','Құпиясөзді қайталаңыз')}</Label>
            <Input type="password" name="confirm" id="confirm" autoComplete="new-password" minLength={8} required/>
          </>}
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          <Button className="w-full" disabled={busy || (step==='email' && seconds>0) || ((step==='mfa'||step==='code')&&code.length!==digits)}>
            {busy?'…':step==='email'?tr('Получить код','Send code','Код алу')+(seconds?' · '+seconds+' с':''):step==='password'?tr('Сохранить пароль','Save password','Сақтау'):tr('Подтвердить','Verify','Растау')}
          </Button>
          {step==='email' && <button type="button" disabled={busy} className="w-full text-sm text-primary hover:underline"
            onClick={event=>{
              if (!event.currentTarget.form?.reportValidity()) return;
              setEmail(email.trim().toLowerCase());
              setCode('');
              setError('');
              setStep('code');
            }}>
            {tr('У меня уже есть код','I already have a code','Менде код бар')}
          </button>}
          {step==='code' && <div className="flex justify-between gap-2 text-sm">
            <button type="button" disabled={busy} onClick={()=>{setStep('email');setError('');}}>{tr('Изменить почту','Change email','Поштаны өзгерту')}</button>
            <button type="button" disabled={busy||seconds>0} className="text-primary disabled:text-muted-foreground" onClick={send}>{tr('Отправить ещё раз','Resend','Қайта жіберу')} {seconds||''}</button>
          </div>}
        </form>}
        <Link to="/auth" replace className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft size={16}/>{tr('Вернуться ко входу','Back to sign in','Кіруге оралу')}</Link>
      </CardContent>
    </Card>
  </main>;
}
