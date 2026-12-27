import { House } from "lucide-react";
import Link from "@/components/nav/link";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6 text-ink">
      <div className="w-full max-w-md rounded-xl bg-surface px-6 py-10 text-center shadow-2">
        <div className="font-display text-6xl leading-none text-module-ink">404</div>
        <h1 className="mt-4 text-xl font-bold tracking-tight">This page does not exist</h1>
        <p className="mt-1.5 text-sm text-ink-2">
          The link may be old, or the item was deleted.
        </p>
        <Button asChild variant="outline" className="mt-6">
          <Link href="/">
            <House />
            Go to Home
          </Link>
        </Button>
      </div>
    </main>
  );
}
