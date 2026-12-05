import Image from "next/image";

import { ThemeToggle } from "@/components/theme-toggle";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="hero-grid relative flex min-h-svh flex-col">
      <header className="relative flex items-center justify-between p-4">
        <div className="flex items-center gap-2">
          <Image src="/icons/icon-192.png" alt="" width={32} height={32} className="rounded" />
          <div className="leading-tight">
            <p className="font-semibold">Imarah.Tech</p>
            <p className="text-muted-foreground text-xs">Building monitoring</p>
          </div>
        </div>
        <ThemeToggle />
      </header>
      <main className="relative flex flex-1 items-start justify-center px-4 pt-6 pb-16 sm:items-center sm:pt-0">
        <div className="w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}
