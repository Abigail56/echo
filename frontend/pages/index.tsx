import Link from 'next/link';
import Head from 'next/head';
import Layout from '../components/Layout';

const features = [
  { number: '01', category: 'CONVERSATION', title: 'Think with ECHO.', description: 'Ask questions in a private conversation grounded in your approved knowledge.', href: '/chat', action: 'Start a conversation' },
  { number: '02', category: 'KNOWLEDGE', title: 'Teach it what matters.', description: 'Organize facts and documents by category, visibility, and purpose.', href: '/brain', action: 'Manage ECHO Brain' },
  { number: '03', category: 'EVERYDAY TASKS', title: 'Keep your day moving.', description: 'Create tasks, set due dates, and choose priorities in one place.', href: '/tasks', action: 'Manage tasks' },
  { number: '04', category: 'DOCUMENTS', title: 'Work with your knowledge.', description: 'Upload documents and choose whether their extracted knowledge stays private or public.', href: '/workspace?tab=documents', action: 'Open Workspace' },
  { number: '05', category: 'REPRESENTATIVE', title: 'Share on your terms.', description: 'Configure an AI representative with a public profile and approved biography.', href: '/representative', action: 'Manage representative' },
];

function PresenceGraphic() {
  return <div className="new-hero-visual" aria-label="Illustration of ECHO connected to private conversations and owner-managed knowledge">
    <div className="new-orbit new-orbit-outer" aria-hidden="true" />
    <div className="new-orbit new-orbit-inner" aria-hidden="true" />
    <div className="new-presence-card">
      <span className="new-preview-label"><i /> ECHO / PERSONAL AI</span>
      <div className="new-presence-glyph" aria-hidden="true"><span>E</span></div>
      <div className="new-presence-bottom">
        <strong>Your context.</strong>
        <span>Your control.</span>
      </div>
    </div>
    <div className="new-float new-float-one"><span className="new-float-icon">◎</span><span>PRIVATE CHAT<br /><strong>Saved to your account</strong></span></div>
    <div className="new-float new-float-two"><span className="new-float-icon">◌</span><span>ECHO BRAIN<br /><strong>Knowledge you control</strong></span></div>
    <span className="new-preview-disclaimer">A PERSONAL AI / HUMAN-DIRECTED BY DESIGN</span>
  </div>;
}

export default function Home() {
  return <Layout>
    <Head>
      <title>ECHO — Your AI. Your Knowledge. Your Everyday Assistant.</title>
      <meta name="description" content="A personal AI assistant for conversation, knowledge, tasks, documents, and public representation." />
    </Head>
    <main className="new-home">
      <section className="new-home-hero">
        <div className="new-home-copy">
          <div className="new-home-eyebrow"><span /> PERSONAL AI, HUMAN-DIRECTED</div>
          <h1>Your AI.<br /><em>Your knowledge.<br />Your everyday assistant.</em></h1>
          <p>Ask ECHO, teach it what matters, manage your tasks and documents, and stay in control of what you share.</p>
          <div className="new-home-actions">
            <Link className="button" href="/register">Get started <span aria-hidden="true">↗</span></Link>
            <Link className="new-home-secondary" href="/login">Sign in <span aria-hidden="true">→</span></Link>
          </div>
          <div className="new-home-micro"><span className="new-mini-dot" /> YOUR IDENTITY. YOUR CONSENT. YOUR CONTROL.</div>
        </div>
        <PresenceGraphic />
      </section>

      <section className="new-promise" id="presence">
        <div className="new-section-caption">THE IDEA / 001</div>
        <div className="new-promise-grid">
          <h2>More than a chatbot.<br /><span>A personal AI you direct.</span></h2>
          <p>ECHO brings conversation, saved knowledge, everyday tasks, and documents into one private workspace. Choose what to teach it and what to share.</p>
        </div>
      </section>

      <section className="new-feature-section" id="experiences">
        <div className="new-feature-head">
          <div><span className="new-section-caption">YOUR WORKSPACE / 002</span><h2>Conversation.<br />Knowledge. Everyday work.</h2></div>
          <p>Start with the capabilities that work today. No empty feature panels or hidden provider requirements.</p>
        </div>
        <div className="new-feature-grid">
          {features.map(feature => <article key={feature.number} className="new-feature-card">
            <div className="new-feature-card-top"><span>{feature.category}</span><span>{feature.number} / 03</span></div>
            <div className="new-feature-symbol" aria-hidden="true">{feature.number}</div>
            <h3>{feature.title}</h3>
            <p>{feature.description}</p>
            <Link href={feature.href}>{feature.action} <span aria-hidden="true">↗</span></Link>
          </article>)}
        </div>
      </section>

      <section className="new-how">
        <div><span className="new-section-caption">GET STARTED / 003</span><h2>Private by default.<br /><em>Yours to direct.</em></h2></div>
        <div className="new-how-steps">
          <div><span>01</span><strong>Create your ECHO</strong><p>Give your assistant a name, communication style, and sharing boundaries.</p></div>
          <div><span>02</span><strong>Teach and organize</strong><p>Add facts and documents, choosing categories and private or public visibility.</p></div>
          <div><span>03</span><strong>Ask and accomplish</strong><p>Use a private conversation and manage everyday tasks in your workspace.</p></div>
        </div>
      </section>

      <section className="new-home-cta">
        <span className="new-section-caption">YOUR NEXT CHAPTER</span>
        <h2>Make your AI<br /><em>work for you.</em></h2>
        <p>Build your ECHO at your own pace. Your account, identity, and knowledge stay yours.</p>
        <Link className="button" href="/register">Create your account <span aria-hidden="true">↗</span></Link>
      </section>
    </main>
  </Layout>;
}
