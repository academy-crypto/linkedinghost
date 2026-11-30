import { useCallback, useEffect, useState } from "react";
import { useAppStore } from "../lib/appState";
import type { Profile } from "@ghost/domain";
import ProfileCard from "./ProfileCard";
import ProfileEditModal from "./ProfileEditModal";

export default function ProfileBusinessCard() {
  const workspace = useAppStore((s) => s.workspace);
  const store = useAppStore((s) => s.store);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const loadProfile = useCallback(async () => {
    if (!workspace) {
      setProfile(null);
      return;
    }
    const next = await store.getProfile(workspace.id);
    setProfile(next);
  }, [workspace?.id, store]);

  useEffect(() => {
    let cancelled = false;
    if (!workspace) {
      setProfile(null);
      return;
    }
    void store.getProfile(workspace.id).then((next) => {
      if (!cancelled) setProfile(next);
    });
    return () => {
      cancelled = true;
    };
  }, [workspace?.id, store]);

  const initials = profile?.fullName
    ? profile.fullName.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase()
    : "??";

  return (
    <>
      <div className="rounded-lg border border-outline-variant bg-surface-container-low p-6">
        {profile === null || !profile.headline ? (
          <div className="flex flex-col items-center justify-center text-center">
            <div className="w-16 h-16 rounded-full bg-surface-container-high border border-outline-variant flex items-center justify-center mb-3">
              <span className="font-serif font-bold text-primary text-xl">{initials}</span>
            </div>
            <p className="font-sans text-sm text-on-surface-variant">
              O teu cartão de perfil aparece aqui assim que preencheres a headline.
            </p>
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="mt-3 inline-flex min-h-[36px] items-center rounded-md border border-primary/30 bg-primary/10 px-3.5 py-1.5 font-sans text-xs font-semibold text-primary hover:bg-primary/15 transition-colors"
            >
              Preencher agora
            </button>
          </div>
        ) : (
          <div className="flex items-start gap-4">
            <div className="w-16 h-16 rounded-full bg-surface-container-high border border-outline-variant flex items-center justify-center shrink-0">
              {profile.photoUrl ? (
                <img src={profile.photoUrl} alt={profile.fullName} className="w-16 h-16 rounded-full object-cover" />
              ) : (
                <span className="font-serif font-bold text-primary text-xl">{initials}</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="font-serif font-semibold text-on-surface truncate">{profile.fullName}</h3>
              <p className="font-sans text-xs text-on-surface-variant truncate">{profile.headline}</p>
              {profile.summary && (
                <p className="font-sans text-xs text-on-surface-variant mt-1 line-clamp-2">{profile.summary}</p>
              )}
              <button
                type="button"
                onClick={() => setCardOpen(true)}
                className="mt-2 inline-flex min-h-[32px] items-center rounded-md border border-outline-variant px-2.5 py-1 font-mono text-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors"
              >
                Ver perfil completo
              </button>
            </div>
          </div>
        )}
      </div>

      <ProfileCard
        open={cardOpen}
        onClose={() => {
          setCardOpen(false);
          void loadProfile();
        }}
      />
      <ProfileEditModal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        onSaved={(saved) => setProfile(saved)}
      />
    </>
  );
}
