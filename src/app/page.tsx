import { Suspense } from "react";
import { loadInitialCatalogData } from "@/lib/catalog";
import { CipherCurveApp } from "@/components/CipherCurveApp";

interface HomePageProps {
  searchParams: Promise<{
    room?: string;
    role?: string;
    tab?: string;
  }>;
}

async function CipherCurveLoader({ searchParams }: HomePageProps) {
  const [initialData, params] = await Promise.all([
    loadInitialCatalogData(),
    searchParams,
  ]);

  const roomCode = params.room?.trim().toUpperCase() || null;
  const role =
    params.role === "alice" || params.role === "bob" ? params.role : null;
  const tab = params.tab || null;

  return (
    <CipherCurveApp
      initialData={initialData}
      initialRoomCode={roomCode}
      initialRole={role}
      initialTab={tab}
    />
  );
}

function LabSkeleton() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#070b14] text-slate-300">
      <div className="flex flex-col items-center gap-3">
        <div className="h-9 w-9 animate-spin rounded-full border-2 border-emerald-400/30 border-t-emerald-400" />
        <p className="font-mono text-xs text-slate-400">
          Loading CipherCurve Lab from Supabase…
        </p>
      </div>
    </div>
  );
}

export default function HomePage({ searchParams }: HomePageProps) {
  return (
    <Suspense fallback={<LabSkeleton />}>
      <CipherCurveLoader searchParams={searchParams} />
    </Suspense>
  );
}
