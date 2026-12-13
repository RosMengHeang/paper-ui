"use client";

import "@/lib/no-devtools";
import { Desk } from "@/components/desk";
import { useIsClient } from "@/lib/use-is-client";

export default function Home() {
  // The desk lives in this browser (localStorage, camera, print), so it renders on the client only.
  const client = useIsClient();
  if (!client) return <main className="min-h-dvh" />;
  return <Desk />;
}
