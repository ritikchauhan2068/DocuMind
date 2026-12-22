import React from 'react';
import {
  Cpu,
  Menu,
  Moon,
  Search,
  Sun,
  User,
  Wifi,
  WifiOff,
  AlertTriangle,
} from 'lucide-react';
import clsx from 'clsx';
import type { KnowledgeBase } from '../../types/documents';

interface HeaderProps {
  workspaceName: string;
  knowledgeBases: KnowledgeBase[];
  selectedKbId: string;
  onSelectKb: (kbId: string) => void;
  activeModel: string;
  backendConnected: boolean;
  apiKeyConfigured: boolean;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onOpenMobileMenu: () => void;
  onOpenCommandPalette: () => void;
  onNavigateSettings: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  knowledgeBases,
  selectedKbId,
  onSelectKb,
  activeModel,
  backendConnected,
  apiKeyConfigured,
  theme,
  onToggleTheme,
  onOpenMobileMenu,
  onOpenCommandPalette,
  onNavigateSettings,
}) => {
  return (
    <header className="h-14 shrink-0 bg-surface border-b border-border px-3 lg:px-4 flex items-center justify-between gap-3">
      {/* Left: mobile menu + logo + workspace selector */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          onClick={onOpenMobileMenu}
          className="lg:hidden p-1.5 rounded-md text-text-muted hover:text-text hover:bg-surface-2"
          aria-label="Open navigation"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2 lg:hidden">
          <div className="h-6 w-6 rounded bg-accent/15 border border-accent/40 flex items-center justify-center text-accent font-mono text-[10px] font-semibold">
            DM
          </div>
          <span className="text-sm font-semibold text-text">DocuMind</span>
        </div>

        {/* Workspace / KB selector */}
        <div className="hidden sm:flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-mono uppercase tracking-wider text-text-muted">Workspace</span>
          <select
            value={selectedKbId}
            onChange={(e) => onSelectKb(e.target.value)}
            className="bg-surface-2 border border-border rounded-md px-2.5 py-1 text-xs font-medium text-text focus:outline-none focus:border-accent/60 max-w-[190px] truncate"
          >
            {knowledgeBases.map((kb) => (
              <option key={kb.id} value={kb.id}>
                {kb.name}
              </option>
            ))}
          </select>
        </div>

        {/* Quick Search / Command trigger */}
        <button
          onClick={onOpenCommandPalette}
          className="hidden md:flex items-center gap-2 px-2.5 py-1 rounded-md bg-surface-2 border border-border text-xs text-text-muted hover:text-text hover:border-border-strong transition-colors"
        >
          <Search className="w-3.5 h-3.5" />
          <span>Jump to...</span>
          <kbd className="font-mono text-[10px] px-1 rounded bg-surface-3 text-text-muted ml-2">⌘K</kbd>
        </button>
      </div>

      {/* Right: model + backend status + theme + profile */}
      <div className="flex items-center gap-2 shrink-0">
        {!apiKeyConfigured && backendConnected && (
          <button
            onClick={onNavigateSettings}
            title="GOOGLE_API_KEY / GEMINI_API_KEY not detected in backend environment"
            className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-warning/35 bg-warning/10 text-warning text-[11px] font-medium hover:bg-warning/15 transition-colors"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>API Key Missing</span>
          </button>
        )}

        {/* Active model */}
        <div
          className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-surface-2 border border-border text-[11px] font-mono text-text-muted"
          title="Active Google Gemini model"
        >
          <Cpu className="w-3.5 h-3.5 text-accent" />
          <span className="text-text">{activeModel || 'gemini'}</span>
        </div>

        {/* Backend status */}
        <div
          className={clsx(
            'flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-mono',
            backendConnected
              ? 'border-success/30 bg-success/10 text-success'
              : 'border-error/30 bg-error/10 text-error',
          )}
          title={backendConnected ? 'Connected to FastAPI backend' : 'Backend disconnected'}
        >
          {backendConnected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
          <span className="hidden sm:inline">{backendConnected ? 'Live' : 'Offline'}</span>
        </div>

        {/* Theme toggle */}
        <button
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="p-1.5 rounded-md border border-border bg-surface-2 text-text-muted hover:text-text hover:border-border-strong transition-colors"
          aria-label="Toggle theme"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        {/* User profile indicator */}
        <div
          className="h-7 w-7 rounded-full bg-surface-2 border border-border flex items-center justify-center text-text-muted"
          title="Workspace Operator"
        >
          <User className="w-3.5 h-3.5" />
        </div>
      </div>
    </header>
  );
};
