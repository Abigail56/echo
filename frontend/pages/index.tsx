import Link from 'next/link';
import Head from 'next/head';
import Layout from '../components/Layout';

const features = [
  { number: '01', category: 'CONVERSATION', title: 'Think with ECHO.', description: 'Ask questions in a private conversation that is saved to your account.', href: '/chat', action: 'Start a conversation' },
  { number: '02', category: 'KNOWLEDGE', title: 'Teach it what matters.', description: 'Add, review, and manage the knowledge your ECHO may use.', href: '/brain', action: 'Manage ECHO Brain' },
  { number: '03', category: 'IDENTITY', title: 'Make it yours.', description: 'Shape your representative’s identity, personality, and public sharing boundaries.', href: '/creator', action: 'Create your representative' },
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
      <title>ECHO — Your personal AI, shaped by you.</title>
      <meta name="description" content="Talk with a personal AI, manage the knowledge it uses, and stay in control of your identity and privacy." />
    </Head>
    <main className="new-home">
      <section className="new-home-hero">
        <div className="new-home-copy">
          <div className="new-home-eyebrow"><span /> PERSONAL AI, HUMAN-DIRECTED</div>
          <h1>A personal AI<br /><em>shaped by you.</em></h1>
          <p>Talk with ECHO, build its knowledge from information you approve, and keep your identity and choices in your hands.</p>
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
          <p>ECHO keeps identity and knowledge under your control. Choose what to teach it, keep private information private, and review its responses in a conversation saved to your account.</p>
        </div>
      </section>

      <section className="new-feature-section" id="experiences">
        <div className="new-feature-head">
          <div><span className="new-section-caption">YOUR WORKSPACE / 002</span><h2>Conversation.<br />Knowledge. Control.</h2></div>
          <p>Start with the capabilities that work today. No empty feature panels or hidden provider requirements.</p>
        </div>
        <div className="new-feature-grid">
          {features.map(feature => <article key={feature.number} className="new-feature-card">
            <div className="new-feature-card-top"><span>{feature.category}</span><span>{feature.number} / 03</span></div>
            <div className="new-feature-symbol" aria-hidden="true">{feature.number === '01' ? '↗' : feature.number === '02' ? '◉' : 'E'}</div>
            <h3>{feature.title}</h3>
            <p>{feature.description}</p>
            <Link href={feature.href}>{feature.action} <span aria-hidden="true">↗</span></Link>
          </article>)}
        </div>
      </section>

      <section className="new-how">
        <div><span className="new-section-caption">GET STARTED / 003</span><h2>Private by default.<br /><em>Yours to direct.</em></h2></div>
        <div className="new-how-steps">
          <div><span>01</span><strong>Create your ECHO</strong><p>Give your representative a name, personality, and purpose.</p></div>
          <div><span>02</span><strong>Manage its knowledge</strong><p>Add facts and documents, choosing private or public visibility.</p></div>
          <div><span>03</span><strong>Start a conversation</strong><p>Ask questions and review knowledge references used in responses.</p></div>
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
