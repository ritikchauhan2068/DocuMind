import React from 'react';
import {
  Activity,
  BookOpen,
  Cpu,
  FileText,
  GitBranch,
  History,
  LayoutDashboard,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
} from 'lucide-react';
import clsx from 'clsx';

export type NavRoute =
  | 'overview'
  | 'chat'
  | 'documents'
  | 'knowledge'
  | 'workflow'
  | 'history'
  | 'evaluation'
  | 'resources'
  | 'settings';

interface SidebarProps {
  active: NavRoute;
  onSelect: (route: NavRoute) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  docCount: number;
  executionCount: number;
}

const NAV_ITEMS: Array<{ id: NavRoute; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'knowledge', label: 'Knowledge Base', icon: BookOpen },
  { id: 'workflow', label: 'Workflow Explorer', icon: GitBranch },
  { id: 'history', label: 'Execution History', icon: History },
  { id: 'evaluation', label: 'Evaluation', icon: Activity },
  { id: 'resources', label: 'Resource Intelligence', icon: Cpu },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const Sidebar: React.FC<SidebarProps> = ({
  active,
  onSelect,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  docCount,
  executionCount,
}) => {
  const renderNav = (isCollapsed: boolean) => (
    <div className="flex h-full flex-col bg-surface border-r border-border">
      {/* Brand */}
      <div className="flex h-14 items-center justify-between px-3 border-b border-border shrink-0">
        <div className={clsx('flex items-center gap-2.5 overflow-hidden', isCollapsed && 'justify-center w-full')}>
          <div className="h-7 w-7 rounded-md bg-accent/15 border border-accent/40 flex items-center justify-center text-accent font-mono text-xs font-semibold shrink-0">
            DM
          </div>
          {!isCollapsed && (
            <div className="min-w-0">
              <div className="text-sm font-semibold tracking-tight text-text leading-tight">DocuMind</div>
              <div className="text-[10px] font-mono text-text-muted uppercase tracking-wider">Self-RAG v2</div>
            </div>
          )}
        </div>
        {!isCollapsed && (
          <button
            onClick={onToggleCollapse}
            title="Collapse sidebar"
            className="hidden lg:inline-flex p-1.5 rounded-md text-text-muted hover:text-text hover:bg-surface-2 transition-colors"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-0.5">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = active === id;
          const badge =
            id === 'documents' && docCount > 0
              ? docCount
              : id === 'history' && executionCount > 0
                ? executionCount
                : null;
          return (
            <button
              key={id}
              onClick={() => {
                onSelect(id);
                onCloseMobile();
              }}
              title={isCollapsed ? label : undefined}
              className={clsx(
                'w-full flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors',
                isCollapsed && 'justify-center px-0',
                isActive
                  ? 'bg-accent-dim text-accent border border-accent/25'
                  : 'text-text-muted hover:text-text hover:bg-surface-2 border border-transparent',
              )}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {!isCollapsed && (
                <>
                  <span className="truncate flex-1 text-left">{label}</span>
                  {badge !== null && (
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-surface-3 text-text-muted">
                      {badge}
                    </span>
                  )}
                </>
              )}
            </button>
          );
        })}
      </nav>

      {/* Expand button when collapsed */}
      {isCollapsed && (
        <div className="p-2 border-t border-border hidden lg:flex justify-center">
          <button
            onClick={onToggleCollapse}
            title="Expand sidebar"
            className="p-1.5 rounded-md text-text-muted hover:text-text hover:bg-surface-2 transition-colors"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Footer shortcut hint */}
      {!isCollapsed && (
        <div className="p-3 border-t border-border shrink-0">
          <div className="flex items-center justify-between text-[11px] text-text-muted">
            <span>Command Palette</span>
            <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-border bg-surface-2 text-text-muted">
              Ctrl K
            </kbd>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        className={clsx(
          'hidden lg:block shrink-0 transition-[width] duration-200 h-full',
          collapsed ? 'w-[60px]' : 'w-[228px]',
        )}
      >
        {renderNav(collapsed)}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[248px] h-full shadow-2xl">{renderNav(false)}</div>
          <div className="flex-1 bg-black/60" onClick={onCloseMobile} />
        </div>
      )}
    </>
  );
};
