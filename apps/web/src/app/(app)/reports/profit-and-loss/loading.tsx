export default function Loading() {
  return (
    <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-6 p-4 sm:p-6" aria-busy="true" aria-label="Loading profit and loss">
      <div className="h-9 w-56 animate-pulse rounded-lg bg-band motion-reduce:animate-none" />
      <div className="h-36 animate-pulse rounded-2xl bg-band motion-reduce:animate-none" />
      <div className="h-56 animate-pulse rounded-3xl bg-band motion-reduce:animate-none" />
      <div className="h-72 animate-pulse rounded-3xl bg-band motion-reduce:animate-none" />
    </div>
  );
}
