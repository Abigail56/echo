import { useEffect, useState, type KeyboardEvent } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import DocumentPanel from '../components/DocumentPanel';
import DocumentLibrary from '../components/DocumentLibrary';
import Layout from '../components/Layout';
import { echoes, isUnauthorizedError } from '../lib/api';
import type { Echo } from '../types';

type WorkspaceTab = 'documents' | 'email' | 'calendar' | 'apps';
const tabs: Array<{ id: WorkspaceTab; label: string }> = [
  { id: 'documents', label: 'Documents' },
  { id: 'email', label: 'Email' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'apps', label: 'Connected Apps' },
];

function validTab(value: unknown): WorkspaceTab {
  return tabs.some(tab => tab.id === value) ? value as WorkspaceTab : 'documents';
}

export default function WorkspacePage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('documents');
  const [profiles, setProfiles] = useState<Echo[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (router.isReady) setActiveTab(validTab(router.query.tab));
  }, [router.isReady, router.query.tab]);

  useEffect(() => {
    let active = true;
    echoes.list().then(items => {
      if (!active) return;
      setProfiles(items);
      setSelectedId(items[0]?.id || '');
    }).catch(cause => {
      if (!active) return;
      if (isUnauthorizedError(cause)) {
        void router.replace('/login');
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not load your ECHOs.');
      }
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [router]);

  function chooseTab(tab: WorkspaceTab) {
    setActiveTab(tab);
    void router.replace({ pathname: '/workspace', query: { tab } }, undefined, { shallow: true });
  }

  function moveTabFocus(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabs.length;
    if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = tabs.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = tabs[nextIndex];
    chooseTab(nextTab.id);
    document.getElementById(`workspace-tab-${nextTab.id}`)?.focus();
  }

  return <Layout loggedIn>
    <Head><title>Workspace | ECHO</title><meta name="description" content="Manage your documents and connected work tools." /></Head>
    <main className="echo-page echo-workspace-page">
      <header className="echo-page-heading">
        <div><span className="echo-overline">YOUR WORK, IN ONE PLACE</span><h1>Workspace</h1><p>Manage ECHO knowledge documents and check which work integrations are available.</p></div>
      </header>
      <div className="echo-workspace-tabs" role="tablist" aria-label="Workspace sections">
        {tabs.map((tab, index) => <button key={tab.id} type="button" role="tab" id={`workspace-tab-${tab.id}`} aria-selected={activeTab === tab.id} aria-controls={`workspace-panel-${tab.id}`} tabIndex={activeTab === tab.id ? 0 : -1} onKeyDown={event => moveTabFocus(event, index)} onClick={() => chooseTab(tab.id)}>{tab.label}</button>)}
      </div>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {tabs.map(tab => <section key={tab.id} id={`workspace-panel-${tab.id}`} role="tabpanel" aria-labelledby={`workspace-tab-${tab.id}`} className="echo-workspace-panel" hidden={activeTab !== tab.id} tabIndex={0}>
        {activeTab === tab.id && tab.id === 'documents' ? <>
          <div className="echo-workspace-panel-heading"><div><span className="echo-overline">DOCUMENTS</span><h2>Documents</h2><p>Manage uploaded files and knowledge imported into this ECHO.</p></div><Link className="echo-text-link" href="/brain">Manage saved knowledge ↗</Link></div>
          {loading ? <p className="echo-muted" role="status">Loading your ECHOs…</p> : null}
          {!loading && profiles.length === 0 ? <div className="echo-empty-card"><h3>Create an ECHO to add documents</h3><p>Documents are attached to a specific ECHO and follow its privacy settings.</p><Link className="echo-button echo-button-primary" href="/creator">Create an ECHO</Link></div> : null}
          {!loading && profiles.length > 0 ? <>
            <label className="echo-select-label" htmlFor="workspace-echo-select">Choose an ECHO
              <select id="workspace-echo-select" value={selectedId} onChange={event => setSelectedId(event.target.value)}>{profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}</select>
            </label>
            {selectedId ? <>
              <DocumentPanel key={selectedId} echoId={selectedId} />
              <DocumentLibrary key={`imported-${selectedId}`} echoId={selectedId} />
            </> : null}
          </> : null}
          <p className="echo-limit-note">Document preview and full-text search are not supported by the current document API. Imported knowledge sections can be reviewed and searched in <Link href="/brain">ECHO Brain</Link>.</p>
        </> : null}
        {activeTab === tab.id && tab.id === 'email' ? <UnavailableIntegration title="Email" description="There is no email account connection or mail action API available in this build. No account is shown as connected." /> : null}
        {activeTab === tab.id && tab.id === 'calendar' ? <UnavailableIntegration title="Calendar" description="There is no calendar connection or event API available in this build. No events or connected accounts are being fabricated." /> : null}
        {activeTab === tab.id && tab.id === 'apps' ? <UnavailableIntegration title="Connected Apps" description="Connection management is not available yet. ECHO will not display an app as connected unless a verified integration is present." /> : null}
      </section>)}
    </main>
  </Layout>;
}

function UnavailableIntegration({ title, description }: { title: string; description: string }) {
  return <div className="echo-unavailable-card">
    <span className="echo-unavailable-icon" aria-hidden="true">—</span>
    <span className="echo-overline">NOT AVAILABLE YET</span>
    <h2>{title}</h2>
    <p>{description}</p>
    <span className="echo-status-pill">No live actions available</span>
  </div>;
}
