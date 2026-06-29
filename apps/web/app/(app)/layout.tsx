import { Sidebar } from "@/components/app/Sidebar";
import { Providers } from "@/app/providers";
import { WalletBar } from "@/components/app/WalletBar";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Providers>
      <div className="flex min-h-dvh">
        <Sidebar />
        <main className="flex flex-1 flex-col overflow-auto">
          <WalletBar />
          {children}
        </main>
      </div>
    </Providers>
  );
}
