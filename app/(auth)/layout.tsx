import { PageSlot } from "@/components/layout/page-slot";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <PageSlot>{children}</PageSlot>
    </main>
  );
}
