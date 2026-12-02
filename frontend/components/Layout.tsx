import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { auth } from '../lib/api';

type IconName = 'home' | 'chat' | 'brain' | 'tasks' | 'workspace' | 'integrations' | 'person' | 'bell' | 'settings' | 'plus' | 'collapse' | 'chevron';

function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, ReactNode> = {
    home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9M9 20v-6h6v6" /></>,
    chat: <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l-2 2v-6a7.5 7.5 0 1 1 17-3.5Z" /><path d="M8 11h8M8 14h5" /></>,
    brain: <><path d="M12 4a3 3 0 0 0-5.8 1.1A3.5 3.5 0 0 0 4 11a3.5 3.5 0 0 0 2.2 6.1A3 3 0 0 0 12 19Z" /><path d="M12 4a3 3 0 0 1 5.8 1.1A3.5 3.5 0 0 1 20 11a3.5 3.5 0 0 1-2.2 6.1A3 3 0 0 1 12 19ZM8 9h4m-4 5h4m4-5h-4m4 5h-4" /></>,
    tasks: <><path d="m5 12 4 4L19 6" /><path d="M20 12v7H4V5h11" /></>,
    workspace: <><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H10l2 2h7.5A1.5 1.5 0 0 1 21 9.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5Z" /></>,
    integrations: <><path d="M8 7V4m8 3V4M7 11h10M8 20v-3m8 3v-3" /><rect x="4" y="7" width="16" height="10" rx="3" /></>,
    person: <><circle cx="12" cy="8" r="3.3" /><path d="M5 20a7 7 0 0 1 14 0" /><path d="M18 5h3m-1.5-1.5v3" /></>,
    bell: <><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.6.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.6-.9l-1.7.7-1.4-2.4 1.4-1.1a7 7 0 0 1 0-1.9l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.6-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.6.9l1.7-.7 1.4 2.4-1.4 1.1a7 7 0 0 1 0 1.9Z" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    collapse: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16m5-11 3 3-3 3" /></>,
    chevron: <path d="m9 18 6-6-6-6" />,
  };
  return <svg className="echo-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function BrandMark() {
  return <span className="echo-brand-mark" aria-hidden="true">E</span>;
}

const navigation: Array<{ href: string; label: string; icon: IconName }> = [
  { href: '/chat', label: 'Chat', icon: 'chat' },
  { href: '/brain', label: 'ECHO Brain', icon: 'brain' },
  { href: '/tasks', label: 'Tasks', icon: 'tasks' },
  { href: '/workspace?tab=documents', label: 'Documents', icon: 'workspace' },
  { href: '/representative', label: 'My Representative', icon: 'person' },
  { href: '/workspace?tab=apps', label: 'Integrations', icon: 'integrations' },
  { href: '/dashboard', label: 'Home', icon: 'home' },
];

function pageTitle(path: string, query: string): string {
  if (path === '/dashboard') return 'Home';
  if (path.startsWith('/dashboard/')) return 'My Representative';
  if (path === '/chat') return 'Chat';
  if (path === '/brain') return 'ECHO Brain';
  if (path === '/tasks') return 'Tasks';
  if (path === '/workspace') return query === 'apps' ? 'Integrations' : 'Documents';
  if (path === '/representative' || path === '/creator') return 'My Representative';
  if (path === '/notifications') return 'Notifications';
  if (path === '/settings' || path === '/billing') return 'Settings';
  return 'Your workspace';
}

function isActive(path: string, href: string, tab: string): boolean {
  if (href === '/workspace?tab=documents') return path === '/workspace' && tab !== 'apps';
  if (href === '/workspace?tab=apps') return path === '/workspace' && tab === 'apps';
  if (href === '/dashboard') return path === '/dashboard';
  if (href === '/representative') return path === '/representative' || path === '/creator' || path.startsWith('/dashboard/');
  return path === href || path.startsWith(`${href}/`);
}

export default function Layout({ children, loggedIn = false }: { children: ReactNode; loggedIn?: boolean }) {
  const router = useRouter();
  const sidebarRef = useRef<HTMLElement>(null);
  const mobileToggleRef = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>('light');
  const [themeNotice, setThemeNotice] = useState('');
  const [logoutError, setLogoutError] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [pathname, queryString = ''] = router.asPath.split('?');
  const currentPath = pathname.split('#')[0];
  const currentTab = new URLSearchParams(queryString).get('tab') || '';

  useEffect(() => {
    if (!loggedIn) {
      delete document.documentElement.dataset.theme;
      return;
    }
    let preference: string | null = null;
    try {
      preference = window.localStorage.getItem('echo-theme');
    } catch {
      setThemeNotice('Theme preference will last for this visit only because browser storage is unavailable.');
    }
    const nextTheme = preference === 'dark' ? 'dark' : 'light';
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
  }, [loggedIn]);

  useEffect(() => {
    if (!menuOpen) return;
    const focusable = sidebarRef.current?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)');
    focusable?.[0]?.focus();
    function manageDrawerKeys(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        mobileToggleRef.current?.focus();
        return;
      }
      if (event.key !== 'Tab' || !focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    window.addEventListener('keydown', manageDrawerKeys);
    return () => window.removeEventListener('keydown', manageDrawerKeys);
  }, [menuOpen]);

  useEffect(() => {
    setMenuOpen(false);
  }, [router.asPath]);

  function toggleTheme() {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    setThemeNotice('');
    try {
      window.localStorage.setItem('echo-theme', nextTheme);
    } catch {
      setThemeNotice('Theme changed for this visit, but could not be saved in browser storage.');
    }
  }

  async function signOut() {
    if (signingOut) return;
    setLogoutError('');
    setSigningOut(true);
    try {
      await auth.logout();
      await router.push('/login');
    } catch (cause) {
      setLogoutError(cause instanceof Error ? cause.message : 'Could not sign out. Please try again.');
    } finally {
      setSigningOut(false);
    }
  }

  if (!loggedIn) {
    return <div className="shell public-shell">
      <header className="public-header">
        <Link href="/" className="brand-lockup" aria-label="ECHO home"><BrandMark /><span>ECHO</span></Link>
        <nav className="public-nav" aria-label="Main navigation">
          <Link href="/#presence">How ECHO works</Link>
          <Link href="/login">Sign in</Link>
          <Link className="button button-outline small" href="/register">Get started <span aria-hidden="true">↗</span></Link>
        </nav>
      </header>
      {children}
      <footer className="public-footer">
        <span>ECHO · Your AI. Your Knowledge. Your Everyday Assistant.</span>
        <span>Private by default. Directed by you.</span>
      </footer>
    </div>;
  }

  return <div className={`shell workspace-shell echo-shell ${currentPath === '/chat' ? 'chat-route' : ''} ${menuOpen ? 'menu-open' : ''} ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
    <aside ref={sidebarRef} className={`workspace-sidebar echo-sidebar ${sidebarCollapsed ? 'is-collapsed' : ''}`} id="echo-sidebar" aria-label="Application sidebar" role={menuOpen ? 'dialog' : undefined} aria-modal={menuOpen ? true : undefined}>
      <div className="echo-sidebar-top">
        <Link href="/chat" className="echo-brand" aria-label="ECHO chat">
          <BrandMark /><span className="echo-brand-name">ECHO</span>
        </Link>
        <button className="echo-collapse-button" type="button" aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!sidebarCollapsed} onClick={() => setSidebarCollapsed(value => !value)}>
          <Icon name="collapse" />
        </button>
      </div>
      <Link href="/chat?new=1" className="echo-new-chat" title="Start a new conversation with ECHO" onClick={() => setMenuOpen(false)}>
        <Icon name="plus" /><span className="echo-link-text">New Chat</span>
      </Link>
      <nav className="sidebar-nav echo-navigation" aria-label="Workspace navigation">
        <p className="echo-nav-label">WORKSPACE</p>
        {navigation.map(item => <Link
          key={item.href}
          href={item.href}
          className={`side-link echo-nav-link ${isActive(currentPath, item.href, currentTab) ? 'is-active' : ''}`}
          aria-current={isActive(currentPath, item.href, currentTab) ? 'page' : undefined}
          title={sidebarCollapsed ? item.label : undefined}
          onClick={() => setMenuOpen(false)}
        >
          <Icon name={item.icon} /><span className="echo-link-text">{item.label}</span>
        </Link>)}
      </nav>
      <div className="echo-sidebar-bottom">
        <Link href="/settings" className={`side-link echo-nav-link ${currentPath === '/settings' || currentPath === '/billing' ? 'is-active' : ''}`} aria-current={currentPath === '/settings' || currentPath === '/billing' ? 'page' : undefined} title={sidebarCollapsed ? 'Settings' : undefined} onClick={() => setMenuOpen(false)}>
          <Icon name="settings" /><span className="echo-link-text">Settings</span>
        </Link>
        {!sidebarCollapsed ? <div className="echo-sidebar-note"><span>YOUR AI, YOUR RULES</span><strong>Knowledge stays in your control.</strong></div> : null}
      </div>
    </aside>
    {menuOpen ? <button className="sidebar-scrim" aria-label="Close navigation" onClick={() => setMenuOpen(false)} /> : null}
    <div className="workspace-main echo-workspace-main">
      <header className="workspace-topbar echo-topbar">
        <button ref={mobileToggleRef} className="mobile-menu-button echo-mobile-menu" type="button" aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen} aria-controls="echo-sidebar" onClick={() => setMenuOpen(open => !open)}>
          <span /><span />
        </button>
        <div className="echo-page-title"><span>ECHO</span><Icon name="chevron" /><strong>{pageTitle(currentPath, currentTab)}</strong></div>
        <div className="echo-header-actions">
          <Link className={`echo-notifications-link ${currentPath === '/notifications' ? 'is-active' : ''}`} href="/notifications" aria-label="Notifications" aria-current={currentPath === '/notifications' ? 'page' : undefined} title="Notifications">
            <Icon name="bell" />
          </Link>
          <button className="echo-theme-button" type="button" onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} aria-pressed={theme === 'light'}>
            <span aria-hidden="true">{theme === 'dark' ? '☼' : '◐'}</span><span className="echo-theme-label">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
          <details className="echo-account-menu">
            <summary aria-label="Account menu"><span className="echo-account-avatar"><Icon name="person" /></span><span className="echo-account-label">Account</span></summary>
            <div className="echo-account-popover">
              <Link href="/settings">Account settings</Link>
              <Link href="/billing">Plans &amp; usage</Link>
              <button type="button" disabled={signingOut} onClick={() => void signOut()}>{signingOut ? 'Signing out…' : 'Sign out'}</button>
            </div>
          </details>
        </div>
      </header>
      {themeNotice ? <p className="echo-shell-notice" role="status">{themeNotice}</p> : null}
      {logoutError ? <p className="echo-shell-error" role="alert">{logoutError}</p> : null}
      {children}
      <footer className="workspace-footer echo-footer"><span>ECHO · Your AI. Your Knowledge. Your Everyday Assistant.</span><span>Private by default · Always under your control.</span></footer>
    </div>
  </div>;
}
