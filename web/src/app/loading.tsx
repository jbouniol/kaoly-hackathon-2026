export default function Loading() {
  return (
    <div
      className="min-h-[calc(100svh-120px)] bg-desk px-4 py-8 sm:px-8"
      role="status"
      aria-busy="true"
      aria-label="Opening record"
    >
      <div className="mx-auto max-w-[1112px]">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <span className="bs-skeleton h-6 w-56" />
          <span className="bs-skeleton h-10 w-36" />
        </div>
        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1.93fr)_minmax(300px,1fr)] lg:gap-14">
          <div className="rounded-[5px] border border-line bg-paper p-6 sm:p-8">
            <span className="bs-skeleton mb-3 h-4 w-32" />
            <span className="bs-skeleton mb-6 h-9 w-3/4" />
            <div className="grid gap-4 border-y border-line py-5 sm:grid-cols-2">
              <div className="grid gap-2">
                <span className="bs-skeleton h-3.5 w-20" />
                <span className="bs-skeleton h-5 w-44" />
              </div>
              <div className="grid gap-2">
                <span className="bs-skeleton h-3.5 w-24" />
                <span className="bs-skeleton h-5 w-40" />
              </div>
            </div>
            <div className="mt-6 grid gap-3">
              <span className="bs-skeleton h-5 w-full" />
              <span className="bs-skeleton h-5 w-5/6" />
              <span className="bs-skeleton h-5 w-2/3" />
            </div>
            <div className="mt-8 flex gap-3">
              <span className="bs-skeleton h-14 w-48 rounded-md" />
              <span className="bs-skeleton h-14 w-36 rounded-md" />
            </div>
          </div>
          <div className="grid gap-4">
            <div className="rounded-[5px] border border-line bg-paper p-5">
              <span className="bs-skeleton mb-3 h-4 w-28" />
              <span className="bs-skeleton mb-2 h-5 w-full" />
              <span className="bs-skeleton h-5 w-4/5" />
            </div>
            <div className="rounded-[5px] border border-line bg-paper p-5">
              <span className="bs-skeleton mb-3 h-4 w-36" />
              <span className="bs-skeleton mb-2 h-5 w-11/12" />
              <span className="bs-skeleton h-5 w-2/3" />
            </div>
          </div>
        </div>
        <span className="sr-only">Opening record…</span>
      </div>
    </div>
  );
}
