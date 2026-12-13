import AccountIdentity from "@/components/AccountIdentity";
import WallpaperGallery from './WallpaperGallery';
import { ChoiceMenu } from "@/components/ui/ChoiceMenu";
import { Globe2 as EngineIcon } from "lucide-react";
import React, { useRef, useState } from 'react';
import { X, Upload, Zap, Eye, Clock, Monitor, Image, Globe, Palette, Film, Download, Database, User, LogOut, Sliders } from 'lucide-react';
import { useGlobal } from '../context/GlobalContext';
import { TRANSLATIONS } from '../constants';
import { saveVideo } from '../utils/db';
import { videoKey } from '../utils/profile';
import { extractWallpaper, validateWallpaper } from '../utils/wallpaper';
import { WallpaperControls } from './Wallpaper';
import AuthModal from './AuthModal';

interface SettingsModalProps {
  onClose: () => void;
  editing: boolean;
  onToggleEditor: () => void;
}

type Tab = 'general' | 'profile';

const SettingsModal: React.FC<SettingsModalProps> = ({ onClose, editing, onToggleEditor }) => {
  const { settings, updateSettings, importData, exportData, user, logout, lastSynced, isSyncing, syncError, retry } = useGlobal();
  const [activeTab, setActiveTab] = useState<Tab>('general');
  const [showLogin, setShowLogin] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const t = TRANSLATIONS[settings.language];

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 2 * 1024 * 1024) { 
         alert("Image is too large (max 2MB).");
         return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        updateSettings({ customBackground: reader.result as string, customVideo: false, media:undefined, motionId:undefined });
      };
      reader.readAsDataURL(file);
    }
  };

  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState('');
  const ru = settings.language === 'ru';
  const handleVideoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || busy) return;
    setBusy(true);
    setNotice('');
    try {
      const media = await extractWallpaper(file, ru);
      await validateWallpaper(media,ru);
      const revision=Date.now();
      await saveVideo(media,videoKey(user?.id ?? "guest",revision));
      updateSettings({ customVideo:true, customBackground:null, wallpaperRevision:revision,media:undefined,motionId:undefined });
      setNotice((ru?'Фон установлен · ':'Applied · ')+media.name);
    } catch (err) {
      setNotice(err instanceof Error && err.name === 'Error' ? err.message :
        ru?'Не удалось сохранить фон. Проверьте файл и свободное место.':'Check your file and available storage.');
    } finally { setBusy(false); }
  };

  const handleJsonImport = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (event) => {
          if (event.target?.result) {
             const success = importData(event.target.result as string);
             if (success) alert(t.importSuccess);
             else alert(t.importError);
          }
      };
      reader.readAsText(file);
  };

  const clearVideo = async () => {
      try {
          setNotice("");
          updateSettings({ customVideo: false, media:undefined, motionId:undefined });
      } catch (err) {
          console.error("Failed to delete video", err);
      }
  };

  const [gallery,setGallery] = useState(false);
  if (gallery) return <WallpaperGallery back={()=>setGallery(false)} close={onClose}/>;

  if (showLogin) {
      return <AuthModal language={settings.language} onClose={() => setShowLogin(false)} />;
  }

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-md glass-panel rounded-3xl shadow-2xl relative flex flex-col max-h-[85vh]">
        
        {/* Header with Tabs */}
        <div className="p-4 border-b theme-border flex justify-between items-center shrink-0">
          <div className="flex gap-2 bg-black/20 p-1 rounded-xl">
             <button 
                onClick={() => setActiveTab('general')}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2 ${activeTab === 'general' ? 'theme-bg text-white shadow-md' : 'text-white/60 hover:text-white'}`}
             >
                 <Sliders size={16} />
                 {t.settings}
             </button>
             <button 
                onClick={() => setActiveTab('profile')}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-2 ${activeTab === 'profile' ? 'theme-bg text-white shadow-md' : 'text-white/60 hover:text-white'}`}
             >
                 <User size={16} />
                 {t.profile}
             </button>
          </div>

          <button 
            onClick={onClose}
            className="p-2 rounded-full hover:bg-white/10 text-white/70 hover:text-white transition-colors"
          >
            <X size={20} />
          </button>
        </div>
        
        <div className="flex-1 overflow-y-auto custom-scrollbar p-6 space-y-6">
            
            {activeTab === 'general' ? (
                <>
                <button type="button" role="switch" aria-checked={editing}
                  aria-label={ru?'Конструктор страницы':'Page builder'}
                  onClick={onToggleEditor} disabled={busy}
                  className="group w-full p-4 flex gap-3 items-center rounded-2xl bg-white/5 border border-white/10 hover:bg-white/10 text-left transition-colors">
                  <Sliders size={18} className="theme-text-accent"/>
                  <span className="flex-1 text-sm font-semibold">{ru?'Конструктор страницы':'Page builder'}
                    <span className="block text-xs font-normal text-white/60 mt-1">
                      {editing ? (ru?'Закрыть без сохранения правок':'Close without saving edits')
                               : (ru?'Открыть инструменты редактирования':'Show editing tools')}
                    </span>
                  </span>
                  <span className="w-10 rounded-full p-1 bg-white/20 group-aria-checked:bg-[var(--theme-color)]">
                    <span className="block w-4 h-4 rounded-full bg-white transition-transform group-aria-checked:translate-x-4"/>
                  </span>
                </button>
                {/* Appearance */}
                <section className="space-y-3">
                    <h3 className="theme-text-accent text-xs font-bold uppercase tracking-widest flex items-center gap-2">
                        <Image size={12}/> {t.appearance}
                    </h3>
                    
                    <div className="flex items-center justify-between p-3 rounded-xl bg-black/20 hover:bg-black/30 transition-colors">
                        <span className="text-white text-sm">{t.lockBackground}</span>
                        <div 
                            onClick={() => updateSettings({ lockBackground: !settings.lockBackground })}
                            className={`w-10 h-6 rounded-full p-1 cursor-pointer transition-colors duration-300 ${settings.lockBackground ? 'theme-bg' : 'bg-white/20'}`}
                        >
                            <div className={`w-4 h-4 bg-white rounded-full shadow-sm transition-transform duration-300 ${settings.lockBackground ? 'translate-x-4' : 'translate-x-0'}`} />
                        </div>
                    </div>

                    <div className="rounded-xl bg-black/20 p-3 space-y-3">
                      <h4 className="text-sm font-medium text-white">{ru?'Поиск и быстрые действия':'Search and shortcuts'}</h4>
                      {([
                        ['showLauncherActions',ru?'Кнопки над логотипом':'Shortcuts above logo',false],
                        ['showSearchHint',ru?'Подсказка в строке поиска':'Show search hint',false],
                        ['autoOpenUrls',ru?'Сразу открывать ссылки HTTP и HTTPS':'Open HTTP and HTTPS links on paste',true],
                        ['topLinkSearch',ru?'Поиск по верхним закладкам':'Search top bookmarks',true]
                      ] as const).map(([key,label,fallback])=>{
                        const checked = settings[key] ?? fallback;
                        return <button type="button" role="switch" aria-checked={checked} key={key}
                          onClick={()=>updateSettings({[key]:!checked})}
                          className="flex w-full items-center justify-between gap-3 text-left text-sm text-white/85">
                          {label}
                          <span className={checked ? "theme-bg w-10 h-6 shrink-0 rounded-full p-1" : "bg-white/20 w-10 h-6 shrink-0 rounded-full p-1"}>
                            <span className={'block w-4 h-4 rounded-full bg-white transition-transform '+(checked?'translate-x-4':'')}/>
                          </span>
                        </button>
                      })}
                    </div>

                    {/* Custom Image Wallpaper */}
                    <div className="p-3 rounded-xl bg-black/20">
                        <span className="text-white text-sm block mb-2">{t.customWallpaper}</span>
                        <div className="flex gap-2">
                            <button 
                                onClick={() => fileInputRef.current?.click()}
                                className="flex-1 py-2 px-3 theme-bg-accent hover:bg-white/10 theme-text-accent rounded-lg text-xs font-medium flex items-center justify-center gap-2 transition-all border theme-border"
                            >
                                <Upload size={14}/> {t.uploadImage}
                            </button>
                            {settings.customBackground && (
                                <button 
                                    onClick={() => updateSettings({ customBackground: null })}
                                    className="py-2 px-3 bg-red-500/20 hover:bg-red-500/30 text-red-100 rounded-lg text-xs transition-all border border-red-500/20"
                                >
                                    {t.reset}
                                </button>
                            )}
                            <input 
                                type="file" 
                                accept="image/*" 
                                ref={fileInputRef} 
                                className="hidden" 
                                onChange={handleFileUpload}
                            />
                        </div>
                    </div>

                    {/* Custom Video Wallpaper */}
                    <div className="p-3 rounded-xl bg-black/20">
                        <span className="text-white text-sm block mb-2">{t.customVideo}</span>
                        <button disabled={busy} onClick={()=>setGallery(true)} className="w-full flex items-center gap-2 justify-center theme-bg text-black font-semibold text-sm mb-2 rounded-xl py-3 hover:brightness-110 transition">
                          <Monitor size={17}/>{ru?'Каталог живых обоев':'Live wallpaper gallery'}
                        </button>
                        <div className="flex gap-2">
                            <button 
                                disabled={busy} onClick={() => videoInputRef.current?.click()}
                                className="flex-1 py-2 px-3 theme-bg-accent hover:bg-white/10 theme-text-accent rounded-lg text-xs font-medium flex items-center justify-center gap-2 transition-all border theme-border"
                            >
                                <Film size={14}/> {busy ? (ru?'Загрузка…':'Loading…') : (ru?'Видео, GIF или ZIP':'Video, GIF or ZIP')}
                            </button>
                            {settings.customVideo && (
                                <button 
                                    disabled={busy} onClick={clearVideo}
                                    className="py-2 px-3 bg-red-500/20 hover:bg-red-500/30 text-red-100 rounded-lg text-xs transition-all border border-red-500/20"
                                >
                                    {t.reset}
                                </button>
                            )}
                            <input 
                                type="file" 
                                accept="video/*,image/gif,image/webp,image/apng,.zip,application/zip"
                                ref={videoInputRef} 
                                className="hidden" 
                                onChange={handleVideoUpload}
                            />
                        </div>
                        <p className="mt-2 text-xs text-white/60">{ru?'ZIP до 256 МБ. Для scene.pkg используется превью GIF или видео. После входа фон сохраняется в аккаунте.':'ZIP up to 256 MB. Scene packages use the GIF preview or video. Sign in to sync across devices.'}</p>
                        <p role="status" className="mt-1 text-xs break-all">{notice}</p>
                        {settings.customVideo && <WallpaperControls/>}
                    </div>

                    <div className="p-3 rounded-xl bg-black/20">
                        <div className="flex justify-between mb-2">
                            <span className="text-white text-sm flex items-center gap-2"><Eye size={14} className="theme-text-accent"/> {t.glassBlur}</span>
                            <span className="text-white/50 text-xs">{settings.blurAmount}px</span>
                        </div>
                        <input 
                            type="range" 
                            min="0" 
                            max="50" 
                            value={settings.blurAmount}
                            onChange={(e) => updateSettings({ blurAmount: parseInt(e.target.value) })}
                            className="w-full h-1 bg-white/20 rounded-lg appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:theme-bg [&::-webkit-slider-thumb]:rounded-full"
                        />
                    </div>
                    
                    {/* Theme Color Picker */}
                    <div className="flex items-center justify-between p-3 rounded-xl bg-black/20 hover:bg-black/30 transition-colors">
                        <span className="text-white text-sm flex items-center gap-2"><Palette size={14} className="theme-text-accent"/> {t.themeColor}</span>
                        <input 
                            type="color" 
                            value={settings.themeColor} 
                            onChange={(e) => updateSettings({ themeColor: e.target.value })}
                            className="w-8 h-8 rounded-full cursor-pointer bg-transparent border-none p-0"
                        />
                    </div>
                </section>

                {/* Functionality */}
                <section className="space-y-3 pt-4 border-t border-white/5">
                    <h3 className="theme-text-accent text-xs font-bold uppercase tracking-widest flex items-center gap-2">
                        <Zap size={12}/> {t.functionality}
                    </h3>
                    
                    {/* Language Selector */}
                    <div className="p-3 rounded-xl bg-black/20">
                        <span className="text-white text-sm block mb-2 flex items-center gap-2"><Globe size={14} className="theme-text-accent"/> {t.language}</span>
                        <div className="flex bg-black/30 rounded-lg p-1">
                            <button 
                                onClick={() => updateSettings({ language: 'en' })}
                                className={`flex-1 py-1 rounded-md text-xs font-medium transition-all ${settings.language === 'en' ? 'theme-bg text-white shadow-md' : 'text-white/50 hover:text-white'}`}
                            >
                                English
                            </button>
                            <button 
                                onClick={() => updateSettings({ language: 'ru' })}
                                className={`flex-1 py-1 rounded-md text-xs font-medium transition-all ${settings.language === 'ru' ? 'theme-bg text-white shadow-md' : 'text-white/50 hover:text-white'}`}
                            >
                                Русский
                            </button>
                        </div>
                    </div>

                    <div className="flex items-center justify-between p-3 rounded-xl bg-black/20 hover:bg-black/30 transition-colors">
                        <span className="text-white text-sm">{t.animations}</span>
                        <div 
                            onClick={() => updateSettings({ isAnimationEnabled: !settings.isAnimationEnabled })}
                            className={`w-10 h-6 rounded-full p-1 cursor-pointer transition-colors duration-300 ${settings.isAnimationEnabled ? 'theme-bg' : 'bg-white/20'}`}
                        >
                            <div className={`w-4 h-4 bg-white rounded-full shadow-sm transition-transform duration-300 ${settings.isAnimationEnabled ? 'translate-x-4' : 'translate-x-0'}`} />
                        </div>
                    </div>

                    <div className="p-3 rounded-xl bg-black/20 flex justify-between items-center">
                        <span className="text-white text-sm flex items-center gap-2"><Clock size={14} className="theme-text-accent"/> {t.timeFormat}</span>
                        <div className="flex bg-black/30 rounded-lg p-1">
                            <button 
                                onClick={() => updateSettings({ timeFormat: '12h' })}
                                className={`px-3 py-1 rounded-md text-xs font-medium transition-all ${settings.timeFormat === '12h' ? 'theme-bg text-white shadow-md' : 'text-white/50 hover:text-white'}`}
                            >
                                12h
                            </button>
                            <button 
                                onClick={() => updateSettings({ timeFormat: '24h' })}
                                className={`px-3 py-1 rounded-md text-xs font-medium transition-all ${settings.timeFormat === '24h' ? 'theme-bg text-white shadow-md' : 'text-white/50 hover:text-white'}`}
                            >
                                24h
                            </button>
                        </div>
                    </div>

                    <div className="p-3 rounded-xl bg-black/20">
                        <span className="text-white text-sm block mb-2">{t.searchEngine}</span>
                        <ChoiceMenu label="Поисковая система" value={settings.searchEngine} onChange={v=>updateSettings({searchEngine:v as typeof settings.searchEngine})} icon={EngineIcon} choices={[[ "google","Google"],["bing","Bing"],["duckduckgo","DuckDuckGo"],["yahoo","Yahoo"]]}/>
                    </div>
                </section>
                </>
            ) : (
                /* Profile Tab */
                <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-300">
                     <div className="flex flex-col items-center justify-center p-6 bg-black/20 rounded-2xl border border-white/5">
                        <div className="w-20 h-20 rounded-full theme-bg flex items-center justify-center text-3xl font-bold text-white shadow-2xl mb-3">
                             {user ? user.email?.charAt(0).toUpperCase() : <User size={32} />}
                        </div>
                        {user ? (
                            <>
                                <div className="w-full text-white"><AccountIdentity /></div>
                                <p className="text-xs text-white/50 mt-1 flex items-center gap-1">
                                    {syncError?<button className="text-amber-300" onClick={retry}>{ru?'Ошибка синхронизации · Повторить':'Sync failed · Retry'}</button>:isSyncing?(ru?'Сохранение…':'Saving…'):t.lastSynced} · <span className="text-white/80">{lastSynced ? lastSynced.toLocaleTimeString() : t.never}</span>
                                </p>
                                <button 
                                    onClick={logout}
                                    className="mt-4 px-4 py-2 bg-red-500/20 hover:bg-red-500/30 text-red-100 rounded-xl text-sm transition-all border border-red-500/20 flex items-center gap-2"
                                >
                                    <LogOut size={14} /> {t.logout}
                                </button>
                            </>
                        ) : (
                            <>
                                <h3 className="text-lg font-semibold text-white/80">{t.notLoggedIn}</h3>
                                <p className="text-xs text-center text-white/50 mt-2 px-4">{t.loginDescription}</p>
                                <button 
                                    onClick={() => setShowLogin(true)}
                                    className="mt-4 px-6 py-2 theme-bg hover:brightness-110 text-white rounded-xl font-medium shadow-lg transition-all"
                                >
                                    {t.login}
                                </button>
                            </>
                        )}
                     </div>

                     {/* Data Management Section - Now inside Profile */}
                     <section className="space-y-3">
                        <h3 className="theme-text-accent text-xs font-bold uppercase tracking-widest flex items-center gap-2">
                            <Database size={12}/> {t.dataManagement}
                        </h3>
                        <div className="grid grid-cols-2 gap-3">
                            <button 
                                onClick={exportData}
                                className="p-3 rounded-xl bg-black/20 hover:bg-black/30 border border-white/5 transition-colors flex flex-col items-center gap-2 text-center"
                            >
                                <Download size={20} className="text-white/70" />
                                <span className="text-xs text-white/80">{t.downloadSettings}</span>
                            </button>
                            <button 
                                onClick={() => jsonInputRef.current?.click()}
                                className="p-3 rounded-xl bg-black/20 hover:bg-black/30 border border-white/5 transition-colors flex flex-col items-center gap-2 text-center"
                            >
                                <Upload size={20} className="text-white/70" />
                                <span className="text-xs text-white/80">{t.uploadSettings}</span>
                                <input type="file" accept=".json" ref={jsonInputRef} className="hidden" onChange={handleJsonImport}/>
                            </button>
                        </div>
                    </section>
                </div>
            )}
        </div>
      </div>
    </div>
  );
};

export default SettingsModal;