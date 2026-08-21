"use client";

import { FolderInput, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { DEFAULT_FOLDERS } from "@/lib/folders";

/**
 * Moves a saved article between folders. Re-uses the save endpoint — saving an
 * already-saved article with a new folder is an update, which keeps the API
 * surface small.
 */
export function FolderSelect({
  articleId,
  folder,
  folders,
}: {
  articleId: string;
  folder: string;
  folders: string[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [value, setValue] = useState(folder);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState("");

  const options = [...new Set([...DEFAULT_FOLDERS, ...folders, folder])].sort();

  async function move(next: string) {
    const clean = next.trim().toUpperCase();
    if (!clean || clean === value) return;
    setBusy(true);
    setValue(clean);
    try {
      const res = await fetch("/api/saved", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ article_id: articleId, saved: true, folder: clean }),
      });
      if (!res.ok) throw new Error(String(res.status));
      router.refresh();
    } catch {
      setValue(folder);
    } finally {
      setBusy(false);
      setCreating(false);
      setDraft("");
    }
  }

  if (creating) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void move(draft);
        }}
        className="flex items-center gap-1"
      >
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => !draft && setCreating(false)}
          maxLength={40}
          placeholder="NEW FOLDER"
          className="tn-input !w-32 !py-1 !text-[10px] uppercase"
        />
        <button type="submit" className="tn-btn !px-1.5" disabled={busy}>
          OK
        </button>
      </form>
    );
  }

  return (
    <label className="flex items-center gap-1.5">
      {busy ? (
        <Loader2 size={11} className="animate-spin text-[var(--color-cyan)]" />
      ) : (
        <FolderInput size={11} className="text-[var(--color-text-mute)]" />
      )}
      <select
        value={value}
        disabled={busy}
        onChange={(e) => {
          if (e.target.value === "__new__") setCreating(true);
          else void move(e.target.value);
        }}
        aria-label="Move to folder"
        className="tn-btn cursor-pointer !py-[3px] appearance-none bg-[var(--color-void)]"
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
        <option value="__new__">+ NEW FOLDER…</option>
      </select>
    </label>
  );
}
