// Inside the drawer frame, so the panel opens at once and the document fills in behind it.
export default function DocumentDrawerLoading() {
  return (
    <div className="flex flex-col gap-4 p-5" aria-busy="true" aria-label="Loading document">
      <div className="flex flex-col gap-2">
        <div className="h-3 w-14 animate-pulse rounded-[4px] bg-line-2" />
        <div className="h-7 w-56 animate-pulse rounded-[7px] bg-line-2" />
        <div className="h-3 w-40 animate-pulse rounded-[4px] bg-line-2" />
      </div>
      <div className="h-24 animate-pulse rounded-[14px] border border-line bg-card" />
      <div className="overflow-hidden rounded-[14px] border border-line bg-card">
        {Array.from({ length: 5 }).map((_, r) => (
          <div key={r} className="flex items-center justify-between gap-3 border-b border-line-2 px-5 py-3.5 last:border-0">
            <div className="h-3.5 w-48 animate-pulse rounded-[4px] bg-line-2" style={{ opacity: 1 - r * 0.12 }} />
            <div className="h-3.5 w-20 animate-pulse rounded-[4px] bg-line-2" style={{ opacity: 1 - r * 0.12 }} />
          </div>
        ))}
      </div>
    </div>
  );
}
