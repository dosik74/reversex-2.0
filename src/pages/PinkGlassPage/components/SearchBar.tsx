import { pastedAddress, webAddress } from '../utils/search';
import { useGlobal } from '../context/GlobalContext';
import React, { useState, useEffect, useRef } from 'react';
import { Search, History, X } from 'lucide-react';
import { SEARCH_ENGINES, TRANSLATIONS } from '../constants';

interface SearchBarProps {
    engine: keyof typeof SEARCH_ENGINES;
    language: 'en' | 'ru';
}

const SearchBar: React.FC<SearchBarProps> = ({ engine, language }) => {
  const { settings } = useGlobal();
  const [query, setQuery] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [isFocused, setIsFocused] = useState(false);
  const t = TRANSLATIONS[language];
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const saved = localStorage.getItem('searchHistory');
    if (saved) {
      try {
        setHistory(JSON.parse(saved));
      } catch (e) {
        console.error(e);
      }
    }
    
    const handleClickOutside = (e: MouseEvent) => {
      if (formRef.current && !formRef.current.contains(e.target as Node)) {
        setIsFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const saveHistory = (newHistory: string[]) => {
    setHistory(newHistory);
    localStorage.setItem('searchHistory', JSON.stringify(newHistory));
  };

  const addToHistory = (term: string) => {
    const filtered = history.filter(h => h !== term);
    const newHistory = [term, ...filtered].slice(0, 8); // Keep last 8
    saveHistory(newHistory);
  };

  const removeFromHistory = (e: React.MouseEvent, term: string) => {
    e.stopPropagation();
    const newHistory = history.filter(h => h !== term);
    saveHistory(newHistory);
  };

  const handleSearch = (e?: React.FormEvent, searchTerm?: string) => {
    if (e) e.preventDefault();
    const finalQuery = searchTerm || query;
    if (finalQuery.trim()) {
      const address = settings.autoOpenUrls !== false && webAddress(finalQuery);
      if (address) {
        window.location.assign(address);
        return;
      }
      addToHistory(finalQuery.trim());
      const baseUrl = SEARCH_ENGINES[engine] || SEARCH_ENGINES.google;
      window.location.href = `${baseUrl}${encodeURIComponent(finalQuery)}`;
    }
  };

  return (
    <form ref={formRef} onSubmit={handleSearch} className="w-full max-w-2xl px-4 relative group z-10">
      <div className="relative transform transition-all duration-500 ease-out 
                      scale-95
                      group-hover:scale-[0.98]
                      group-focus-within:scale-100">
        <div className="absolute inset-y-0 left-0 pl-6 flex items-center pointer-events-none">
          <Search className="h-6 w-6 opacity-75 text-[color:var(--search-ink)]" />
        </div>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setIsFocused(true)}
          aria-label={t.searchPlaceholder}
          placeholder={settings.showSearchHint ? t.searchPlaceholder : undefined}
          onPaste={e=>{
            if (settings.autoOpenUrls === false) return;
            const address = pastedAddress(e.currentTarget, e.clipboardData.getData('text/plain'));
            if (address) {
              e.preventDefault();
              window.location.assign(address);
            }
          }}
          className={`block w-full pl-14 pr-6 py-4 
                     text-lg placeholder-current placeholder:opacity-60
                     br-search-input
                     focus:outline-none focus:ring-2 theme-ring-focus
                     transition-all duration-300
                     ${isFocused && history.length > 0 ? 'rounded-t-3xl rounded-b-none border-b-0' : 'rounded-full'}`}
          autoFocus
        />
        
        {isFocused && history.length > 0 && (
          <div className="absolute top-full left-0 w-full bg-zinc-950/90 backdrop-blur-xl border-t-0 rounded-b-3xl overflow-hidden shadow-2xl z-20">
            {history.map((item, index) => (
              <div 
                key={index}
                onClick={() => handleSearch(undefined, item)}
                className="flex items-center justify-between px-6 py-3 cursor-pointer hover:bg-white/10 transition-colors"
              >
                <div className="flex items-center gap-4 text-white/80">
                  <History className="h-4 w-4 opacity-50" />
                  <span>{item}</span>
                </div>
                <button 
                  type="button"
                  onClick={(e) => removeFromHistory(e, item)}
                  className="p-1 rounded-full hover:bg-white/20 text-white/50 hover:text-white transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      <style>{`
          .br-block input.br-search-input {
              background: rgba(255,255,255,var(--search-alpha));
              color: var(--search-ink);
              caret-color: currentColor;
              text-shadow: var(--search-shadow);
              backdrop-filter: blur(calc(var(--glass-blur) * var(--search-alpha)));
          }
          .theme-ring-focus:focus {
              --tw-ring-color: rgba(var(--theme-rgb), 0.5);
              --tw-ring-opacity: 1;
              box-shadow: 0 0 25px rgba(var(--theme-rgb), 0.3);
          }
      `}</style>
    </form>
  );
};

export default SearchBar;