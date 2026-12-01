import type { AppProps } from 'next/app';
import Head from 'next/head';
import '../styles/globals.css';
import '../styles/public-experience.css';
import '../styles/memory-v8.css';
import '../styles/chat-history-v9.css';
import '../styles/documents-v11.css';
import '../styles/document-import-v11.css';
import '../styles/knowledge-sources-v12.css';
import '../styles/document-library-v14.css';
import '../styles/echo-redesign.css';
export default function App({ Component, pageProps }: AppProps) {
  return <>
    <Head>
      <title>ECHO — Your AI. Your Knowledge. Your Everyday Assistant.</title>
      <meta name="description" content="A personal AI assistant shaped by your knowledge, privacy choices, and everyday needs." />
      <meta name="theme-color" content="#11131a" />
      <link rel="icon" href="/echo-mark.svg" type="image/svg+xml" />
    </Head>
    <Component {...pageProps} />
  </>;
}
