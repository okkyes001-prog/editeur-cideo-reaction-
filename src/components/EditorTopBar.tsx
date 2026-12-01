import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Download,
  Globe,
  Layers,
  Redo2,
  Undo2,
} from 'lucide-react';
import { AspectRatio } from '../types/editor';
import { CREATOR_AVATAR_URL } from '../data/presets';
import { useI18n } from '../i18n/I18nContext';

interface EditorTopBarProps {
  title: string;
  aspectRatio?: AspectRatio;
  canUndo: boolean;
  canRedo: boolean;
  onOpenProjects: () => void;
  onTitleChange: (nextTitle: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenExport: () => void;
}

export const EditorTopBar: React.FC<EditorTopBarProps> = ({
  title,
  canUndo,
  canRedo,
  onOpenProjects,
  onTitleChange,
  onUndo,
  onRedo,
  onOpenExport,
}) => {
  const { lang, setLang, t, currentLanguage, languages } = useI18n();
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!langMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        langMenuRef.current &&
        !langMenuRef.current.contains(e.target as Node)
      ) {
        setLangMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLangMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [langMenuOpen]);

  return (
    <header className="h-12 px-4 bg-[#090909] border-b border-[#262626] flex items-center justify-between gap-4 shrink-0 relative z-50">
      {/* Left: Klivaro Brand + Project Switcher + Inline Title */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenProjects}
          className="inline-flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-[#191919] transition-colors shrink-0 cursor-pointer"
          title={t('switchCreateProjects')}
        >
          <div className="w-6 h-6 rounded-md bg-[#C8FF00] flex items-center justify-center shrink-0">
            <Layers className="w-3.5 h-3.5 text-[#090909]" />
          </div>
          <span className="font-display font-bold text-sm tracking-tight text-white whitespace-nowrap">
            Klivaro
          </span>
          <ChevronDown className="w-3.5 h-3.5 text-[#888888]" />
        </button>

        <span className="text-[#262626]" aria-hidden="true">
          /
        </span>

        <input
          type="text"
          value={title}
          onChange={(e) => onTitleChange(e.target.value)}
          aria-label={t('projectTitleLabel')}
          className="bg-transparent border border-transparent hover:border-[#262626] focus:border-[#C8FF00] focus:bg-[#191919] rounded-md px-2 py-1 text-xs font-medium text-white outline-none w-32 sm:w-52 truncate transition-colors"
        />
      </div>

      {/* Center: Fixed 9:16 Vertical Format Indicator */}
      <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 bg-[#191919] border border-[#262626] rounded-lg">
        <span className="w-2 h-3 rounded-[2px] border border-[#C8FF00]" />
        <span className="text-[11px] font-mono-tabular font-semibold text-white">
          9:16
        </span>
        <span className="text-[10px] text-[#888888]">{t('reelsTiktok')}</span>
      </div>

      {/* Right: Language Switcher + Undo / Redo + Export CTA + Avatar */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <div ref={langMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setLangMenuOpen((o) => !o)}
            title={t('languageLabel')}
            aria-label={t('languageLabel')}
            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
              langMenuOpen
                ? 'bg-[#191919] border-[#C8FF00] text-white'
                : 'bg-[#141416] border-[#262626] hover:border-[#3f3f46] text-[#d4d4d8] hover:text-white'
            }`}
          >
            <Globe className="w-3.5 h-3.5 text-[#C8FF00]" />
            <span className="font-mono-tabular font-semibold">
              {currentLanguage.shortCode}
            </span>
            <ChevronDown className="w-3 h-3 text-[#888888]" />
          </button>

          {langMenuOpen && (
            <div className="absolute right-0 mt-1.5 w-56 rounded-xl border border-[#2a2a2e] bg-[#141416]/98 backdrop-blur-md shadow-[0_20px_50px_rgba(0,0,0,0.85)] py-1.5 z-50 max-h-[70vh] overflow-y-auto">
              <div className="px-3 py-1 border-b border-[#262626] mb-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#888888]">
                  {t('languageLabel')}
                </span>
              </div>
              {languages.map((item) => {
                const isSelected = item.code === lang;
                return (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => {
                      setLang(item.code);
                      setLangMenuOpen(false);
                    }}
                    className={`w-full px-3 py-1.5 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#1e1e22] text-[#C8FF00] font-semibold'
                        : 'text-[#e4e4e7] hover:bg-[#19191c]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-6 text-[10px] font-mono-tabular font-bold text-[#888888] shrink-0">
                        {item.shortCode}
                      </span>
                      <span className="truncate">{item.nativeName}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[9px] text-[#71717a] font-mono-tabular">
                        {item.region}
                      </span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-[#C8FF00]" />}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          title={t('undo')}
          className="p-1.5 rounded-md text-[#888888] hover:text-white hover:bg-[#191919] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          title={t('redo')}
          className="p-1.5 rounded-md text-[#888888] hover:text-white hover:bg-[#191919] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
        >
          <Redo2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onOpenExport}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#C8FF00] hover:bg-[#b5e600] text-[#090909] text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ml-1"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{t('exportBtn')}</span>
        </button>

        <img
          src={CREATOR_AVATAR_URL}
          alt="Studio account"
          referrerPolicy="no-referrer"
          className="w-7 h-7 rounded-full object-cover border border-[#262626] hidden sm:block ml-1 shrink-0"
        />
      </div>
    </header>
  );
};
