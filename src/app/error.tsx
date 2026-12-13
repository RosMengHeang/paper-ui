"use client";

import { useEffect } from "react";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[paper-ui] page error:", error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
      <div className="lcd px-4 py-2 text-sm">PAPER JAM</div>
      <h1 className="font-display mt-5 text-2xl font-extrabold">Something jammed on this screen</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-white/70">Your paper trail is saved on this device. Try again.</p>
      <button onClick={reset} className="key key-go mt-6">
        Try again
      </button>
    </main>
  );
}
