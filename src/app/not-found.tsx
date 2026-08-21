import Link from "next/link";

export default function NotFound() {
  return (
    <main className="relative z-10 flex min-h-dvh items-center justify-center p-4">
      <div
        className="tn-panel w-full max-w-[440px] p-6"
        style={{ ["--accent" as string]: "var(--color-amber)" }}
      >
        <p className="tn-label !text-[var(--color-amber)]">⚠ RECORD NOT FOUND</p>
        <h1 className="tn-wordmark mt-2 text-[18px] text-[var(--color-text)]">HTTP 404</h1>
        <p className="tn-meta mt-3">
          The requested resource is not in the corpus. It may have been purged, or the identifier
          may be malformed.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Link href="/" className="tn-btn tn-btn-primary" style={{ ["--accent" as string]: "var(--color-cyan)" }}>
            RETURN TO DASHBOARD
          </Link>
          <Link href="/feed" className="tn-btn">
            OPEN LIVE FEED
          </Link>
        </div>
      </div>
    </main>
  );
}
