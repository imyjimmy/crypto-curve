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
    <div className="min-h-screen flex items-center justify-center bg-[#FAF6EE] text-[#1F1A17]">
      <div className="flex flex-col items-center gap-3">
        <div className="h-9 w-9 animate-spin rounded-full border-2 border-[#C85A32]/25 border-t-[#C85A32]" />
        <p className="font-mono text-xs text-[#6E6256]">
          Loading Curve Your Cryptography from Supabase…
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
