import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { Cloud, CloudOff, FileDown, FileUp, LogIn, LogOut, Settings } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  getCloudUser,
  onCloudAuthChange,
  onAuthBroadcast,
  broadcastAuthChange,
  readCloudSnapshot,
  signInWithGoogle,
  signOutCloud,
  writeCloudSnapshot,
  type CloudUser,
} from "@/lib/cloudSync";
import { storage } from "@/lib/storage";
import { createBackup, parseBackup } from "@/lib/dataBackup";
import { useApp } from "@/lib/store";
import type { Match, SavedTeam } from "@/lib/types";

export function CloudSyncStatus() {
  const [user, setUser] = useState<CloudUser | null>(null);
  const [busy, setBusy] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const teams = useApp((s) => s.teams);
  const matches = useApp((s) => s.matches);
  const activeMatchId = useApp((s) => s.activeMatchId);
  const syncStatus = useApp((s) => s.syncStatus);
  const syncMessage = useApp((s) => s.syncMessage);
  const replaceLocalData = useApp((s) => s.replaceLocalData);
  const markSynced = useApp((s) => s.markSynced);

  const exportLocalData = () => {
    const contents = createBackup({ teams, matches, activeMatchId });
    const blob = new Blob([contents], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `gully-cricket-scorer-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success("JSON backup downloaded");
  };

  const importLocalData = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    try {
      const backup = parseBackup(await file.text());
      const confirmed = window.confirm(
        `Import ${backup.data.teams.length} team(s) and ${backup.data.matches.length} match(es)? This replaces data on this device${user ? " and will sync to your signed-in account" : ""}.`,
      );
      if (!confirmed) return;

      replaceLocalData({ ...backup.data, clientUpdatedAt: Date.now() });
      toast.success("JSON backup imported");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not import this backup");
    } finally {
      input.value = "";
    }
  };

  const syncNow = useCallback(
    async (reason: "manual" | "auto" = "auto") => {
      const currentUser = await getCloudUser();
      setUser(currentUser);
      if (!currentUser) {
        markSynced("guest", null);
        return;
      }
      if (!navigator.onLine) {
        markSynced("offline", "Offline — will sync when internet returns");
        return;
      }
      setBusy(true);
      markSynced("syncing", "Syncing…");
      try {
        const remote = await readCloudSnapshot();
        const localUpdatedAt = storage.getClientUpdatedAt();
        if (remote && remote.client_updated_at > localUpdatedAt) {
          const merged = mergeSnapshots({
            localTeams: useApp.getState().teams,
            localMatches: useApp.getState().matches,
            localActive: useApp.getState().activeMatchId,
            remoteTeams: remote.teams as unknown as SavedTeam[],
            remoteMatches: remote.matches as unknown as Match[],
            remoteActive: remote.active_match_id,
          });
          replaceLocalData({ ...merged, clientUpdatedAt: Date.now() });
          await writeCloudSnapshot({ ...merged, clientUpdatedAt: storage.getClientUpdatedAt() });
          markSynced("idle", "Cloud data loaded");
          if (reason === "manual") toast.success("Cloud data loaded");
        } else {
          const latest = useApp.getState();
          await writeCloudSnapshot({
            teams: latest.teams,
            matches: latest.matches,
            activeMatchId: latest.activeMatchId,
          });
          markSynced("idle", "Synced");
          if (reason === "manual") toast.success("Synced to cloud");
        }
      } catch (error) {
        markSynced("error", error instanceof Error ? error.message : "Sync failed");
        if (reason === "manual") toast.error("Cloud sync failed");
      } finally {
        setBusy(false);
      }
    },
    [markSynced, replaceLocalData],
  );

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      const u = await getCloudUser();
      if (cancelled) return;
      setUser(u);
      markSynced(u ? "idle" : "guest", null);
      if (u) void syncNow();
      return u;
    };
    void check();
    // If we land here from an OAuth redirect the session may not be parsed yet — retry a few times.
    const retries = [400, 900, 1800, 3200].map((delay) =>
      window.setTimeout(async () => {
        if (cancelled) return;
        const u = await getCloudUser();
        if (u && !cancelled) {
          setUser((prev) => prev ?? u);
          markSynced("idle", null);
          void syncNow();
        }
      }, delay),
    );
    const unsub = onCloudAuthChange((u) => {
      setUser(u);
      markSynced(u ? "idle" : "guest", null);
      if (u) void syncNow();
      broadcastAuthChange();
    });
    const unsubBroadcast = onAuthBroadcast(() => void check());
    const onFocus = () => void check();
    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      cancelled = true;
      retries.forEach((id) => window.clearTimeout(id));
      unsub();
      unsubBroadcast();
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pageshow", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [markSynced, syncNow]);

  useEffect(() => {
    if (!user) return;
    const timer = window.setTimeout(() => {
      void syncNow();
    }, 900);
    return () => window.clearTimeout(timer);
  }, [teams, matches, activeMatchId, user, syncNow]);

  useEffect(() => {
    const onOnline = () => {
      if (user) void syncNow();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [syncNow, user]);

  return (
    <>
      <div className="flex items-center gap-1.5">
        {!user ? (
          <button
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary px-2.5 py-1 text-[11px] text-secondary-foreground"
            onClick={() => void signInWithGoogle()}
          >
            <LogIn className="h-3 w-3" /> Google Sync
          </button>
        ) : (
          <button
            title={syncMessage ?? (user.email ? `Logged in: ${user.email}` : "Logged in")}
            className="inline-flex w-[150px] items-center gap-1.5 rounded-full border border-border bg-secondary px-2.5 py-1 text-[11px] text-secondary-foreground"
            onClick={() => void syncNow("manual")}
            disabled={busy}
          >
            {syncStatus === "offline" || syncStatus === "error" ? (
              <CloudOff className="h-3 w-3 shrink-0" />
            ) : (
              <Cloud className="h-3 w-3 shrink-0" />
            )}
            <span className="flex-1 truncate text-left">
              {busy || syncStatus === "syncing"
                ? "Syncing…"
                : syncStatus === "offline"
                  ? "Offline"
                  : user.email
                    ? user.email.split("@")[0]
                    : "Logged in"}
            </span>
          </button>
        )}
        <button
          aria-label="Settings"
          className="rounded-full border border-border bg-secondary p-1 text-secondary-foreground"
          onClick={() => setSettingsOpen(true)}
        >
          <Settings className="h-3 w-3" />
        </button>
      </div>
      {settingsOpen && (
        <Dialog open onOpenChange={setSettingsOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Settings</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 text-sm">
              {user && (
              <div className="rounded-md border border-border bg-secondary p-3">
                <div className="text-xs text-muted-foreground">Signed in as</div>
                <div className="font-semibold">{user.email ?? "Google account"}</div>
              </div>
              )}
              <div className="space-y-2 rounded-md border border-border p-3">
                <div>
                  <div className="font-semibold">Local data backup</div>
                  <p className="text-xs text-muted-foreground">
                    Export teams and matches to a JSON file, then import it later—even without signing in.
                  </p>
                </div>
                <Button className="w-full" variant="secondary" onClick={exportLocalData}>
                  <FileDown className="mr-2 h-4 w-4" /> Export data as JSON
                </Button>
                <Button className="w-full" variant="outline" onClick={() => importInputRef.current?.click()}>
                  <FileUp className="mr-2 h-4 w-4" /> Import JSON backup
                </Button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,application/json"
                  aria-label="Choose a JSON backup to import"
                  className="sr-only"
                  onChange={(event) => void importLocalData(event)}
                />
              </div>
              {user && (
              <Button
                className="w-full"
                variant="secondary"
                onClick={() => void syncNow("manual")}
                disabled={busy}
              >
                Sync now
              </Button>
              <Button
                className="w-full"
                variant="destructive"
                onClick={() => {
                  void signOutCloud();
                  setSettingsOpen(false);
                }}
              >
                <LogOut className="mr-2 h-4 w-4" />
                Logout
              </Button>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

function mergeSnapshots(input: {
  localTeams: SavedTeam[];
  localMatches: Match[];
  localActive: string | null;
  remoteTeams: SavedTeam[];
  remoteMatches: Match[];
  remoteActive: string | null;
}) {
  const teams = mergeById(input.localTeams, input.remoteTeams);
  const matches = mergeById(input.localMatches, input.remoteMatches);
  const activeMatchId =
    input.localActive &&
    matches.some((m) => m.id === input.localActive && m.status === "in_progress")
      ? input.localActive
      : input.remoteActive;
  return { teams, matches, activeMatchId };
}

function mergeById<T extends { id: string; updatedAt?: number }>(local: T[], remote: T[]) {
  const map = new Map<string, T>();
  [...remote, ...local].forEach((item) => {
    const old = map.get(item.id);
    if (!old || (item.updatedAt ?? 0) >= (old.updatedAt ?? 0)) map.set(item.id, item);
  });
  return [...map.values()];
}
