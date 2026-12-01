import { useEffect } from 'react';
import { useRouter } from 'next/router';

export default function Meeting() {
  const router = useRouter();
  useEffect(() => {
    void router.replace('/chat');
  }, [router]);

  return <main className="container narrow"><p className="muted" role="status">Opening ECHO chat…</p></main>;
}
