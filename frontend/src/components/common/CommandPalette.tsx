import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  Cpu,
  FileText,
  GitBranch,
  History,
  LayoutDashboard,
  MessageSquare,
  Search,
  Settings,
  SunMoon,
} from 'lucide-react';
import type { NavRoute } from '../layout/Sidebar';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (route: NavRoute) => void;
  onToggleTheme: () => void;
  onClearChat: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  onNavigate,
  onToggleTheme,
  onClearChat,
}) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const commands = useMemo(
    () => [
      { id: 'overview', label: 'Go to Overview', icon: LayoutDashboard, run: () => onNavigate('overview') },
      { id: 'chat', label: 'Go to Chat & Live Execution', icon: MessageSquare, run: () => onNavigate('chat') },
      { id: 'documents', label: 'Go to Documents Library', icon: FileText, run: () => onNavigate('documents') },
      { id: 'knowledge', label: 'Go to Knowledge Base & Retrieval Inspector', icon: BookOpen, run: () => onNavigate('knowledge') },
      { id: 'workflow', label: 'Go to Workflow Explorer', icon: GitBranch, run: () => onNavigate('workflow') },
      { id: 'history', label: 'Go to Execution History', icon: History, run: () => onNavigate('history') },
      { id: 'evaluation', label: 'Go to Evaluation Dashboard', icon: Activity, run: () => onNavigate('evaluation') },
      { id: 'resources', label: 'Go to Resource Intelligence', icon: Cpu, run: () => onNavigate('resources') },
      { id: 'settings', label: 'Go to Settings', icon: Settings, run: () => onNavigate('settings') },
      { id: 'theme', label: 'Toggle Dark / Light Theme', icon: SunMoon, run: onToggleTheme },
      { id: 'clear', label: 'Clear Active Chat Session', icon: MessageSquare, run: onClearChat },
    ],
    [onNavigate, onToggleTheme, onClearChat],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter((c) => c.label.toLowerCase().includes(q));
  }, [commands, query]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center pt-[14vh] px-4">
      <div className="fixed inset-0 bg-black/60" onClick={onClose} />
      <div className="relative w-full max-w-lg rounded-xl border border-border-strong bg-surface shadow-2xl overflow-hidden">
        <div className="flex items-center gap-2.5 px-3.5 py-3 border-b border-border">
          <Search className="w-4 h-4 text-text-muted shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              if (e.key === 'Enter' && filtered[0]) {
                filtered[0].run();
                onClose();
              }
            }}
            placeholder="Type a command or destination..."
            className="w-full bg-transparent text-sm text-text placeholder:text-text-muted focus:outline-none"
          />
          <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-border bg-surface-2 text-text-muted">
            ESC
          </kbd>
        </div>
        <div className="max-h-72 overflow-y-auto py-1.5">
          {filtered.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-text-muted">No matching commands.</div>
          ) : (
            filtered.map((cmd) => {
              const Icon = cmd.icon;
              return (
                <button
                  key={cmd.id}
                  onClick={() => {
                    cmd.run();
                    onClose();
                  }}
                  className="w-full flex items-center gap-2.5 px-4 py-2 text-left text-[13px] text-text hover:bg-surface-2 transition-colors"
                >
                  <Icon className="w-4 h-4 text-accent shrink-0" />
                  <span>{cmd.label}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
