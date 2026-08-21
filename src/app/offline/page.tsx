export const metadata = { title: "Offline" };

/** Offline shell cached by the service worker. Must not depend on any data. */
export default function OfflinePage() {
  return (
    <main className="relative z-10 flex min-h-dvh items-center justify-center p-4">
      <div
        className="tn-panel w-full max-w-[420px] p-6"
        style={{ ["--accent" as string]: "var(--color-amber)" }}
      >
        <p className="tn-label !text-[var(--color-amber)]">⚠ NETWORK OFFLINE</p>
        <h1 className="tn-wordmark mt-2 text-[18px] text-[var(--color-text)]">
          TECH<span className="sep">{"//"}</span>NEXUS
        </h1>
        <p className="tn-meta mt-3">
          The app shell loaded from cache, but article data is fetched live and needs a connection.
          Reconnect and reload to resume.
        </p>
        {/* A plain anchor on purpose: this page is served by the service worker
            while offline, and retrying must be a real network request rather
            than a client-side route transition.
            eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a
          href="/"
          className="tn-btn tn-btn-primary mt-5"
          style={{ ["--accent" as string]: "var(--color-cyan)" }}
        >
          RETRY CONNECTION
        </a>
      </div>
    </main>
  );
}
