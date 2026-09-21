import { useEffect, useState } from "react";
import { useAppStore } from "../lib/appState";
import type { Profile } from "@ghost/domain";

export default function ProfileBusinessCard() {
  const appState = useAppStore();
  const workspace = appState.workspace;
  const [profile, setProfile] = useState<Profile | null>(null);

  useEffect(() => {
    if (!workspace) return;
    appState.store.getProfile(workspace.id).then(setProfile);
  }, [workspace?.id]);

  const initials = profile?.fullName
    ? profile.fullName.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase()
    : "??"

  return (
    <div className="rounded-2xl border border-outline-variant/30 bg-surface-container-low p-6">
      {profile === null || !profile.headline ? (
        <div className="flex flex-col items-center justify-center text-center">
          <div className="w-16 h-16 rounded-full bg-surface-container-high border border-outline-variant flex items-center justify-center mb-3">
            <span className="font-serif font-bold text-primary text-xl">{initials}</span>
          </div>
          <p className="font-sans text-sm text-outline">
            O teu cartão de perfil aparece aqui assim que preencheres a headline.
          </p>
          <button
            onClick={() => appState.setPage("settings")}
            className="mt-3 rounded-lg bg-secondary/10 px-3 py-1.5 font-sans text-xs font-semibold text-secondary hover:bg-secondary/20"
          >
            Preencher agora
          </button>
        </div>
      ) : (
        <div className="flex items-start gap-4">
          <div className="w-16 h-16 rounded-full bg-surface-container-high border border-outline-variant flex items-center justify-center shrink-0">
            {profile.photoUrl ? (
              <img src={profile.photoUrl} alt="" className="w-16 h-16 rounded-full object-cover" />
            ) : (
              <span className="font-serif font-bold text-primary text-xl">{initials}</span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="font-serif font-semibold text-on-surface truncate">{profile.fullName}</h3>
            <p className="font-sans text-xs text-outline truncate">{profile.headline}</p>
            {profile.summary && (
              <p className="font-sans text-xs text-outline-variant mt-1 line-clamp-2">{profile.summary}</p>
            )}
            <button
              onClick={() => appState.setPage("settings")}
              className="mt-2 rounded-lg border border-outline-variant/40 px-2 py-1 font-mono text-[10px] text-outline hover:bg-surface-container-high"
            >
              Ver perfil completo
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
