import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
      <div className="lcd px-4 py-2 text-sm">404 · OUT OF PAPER</div>
      <h1 className="font-display mt-5 text-2xl font-extrabold">That page doesn&apos;t exist</h1>
      <Link href="/" className="key key-go mt-6">
        Back to the desk
      </Link>
    </main>
  );
}
