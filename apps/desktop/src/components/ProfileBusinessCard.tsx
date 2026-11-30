import { useCallback, useEffect, useState } from "react";
import { useAppStore } from "../lib/appState";
import type { Profile } from "@ghost/domain";
import ProfileCard from "./ProfileCard";
import ProfileEditModal from "./ProfileEditModal";

interface ProfileBusinessCardProps {
  /** Perfil opcional já carregado pelo pai; quando omitido, carrega do store. */
  profile?: Profile | null;
  /** Notifica o pai após edição no modal para manter checklists e auditorias sincronizadas. */
  onProfileUpdated?: (profile: Profile) => void;
}

function initialsOf(value: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.charAt(0) ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? "") : "";
  return (first + last).toUpperCase() || "??";
}

export default function ProfileBusinessCard({
  profile: externalProfile,
  onProfileUpdated,
}: ProfileBusinessCardProps = {}) {
  const workspace = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const store = useAppStore((s) => s.store);
  const [internalProfile, setInternalProfile] = useState<Profile | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [imgError, setImgError] = useState(false);

  const profile = externalProfile !== undefined ? externalProfile : internalProfile;

  const loadProfile = useCallback(async () => {
    if (!workspace) {
      if (externalProfile === undefined) setInternalProfile(null);
      return;
    }
    const next = await store.getProfile(workspace.id);
    if (externalProfile === undefined) {
      setInternalProfile(next);
    }
    if (next) {
      onProfileUpdated?.(next);
    }
  }, [workspace?.id, store, externalProfile, onProfileUpdated]);

  useEffect(() => {
    if (externalProfile !== undefined) return;
    let cancelled = false;
    if (!workspace) {
      setInternalProfile(null);
      return;
    }
    void store.getProfile(workspace.id).then((next) => {
      if (!cancelled) setInternalProfile(next);
    });
    return () => {
      cancelled = true;
    };
  }, [workspace?.id, store, externalProfile]);

  const rawAvatar = profile?.photoUrl || user?.avatarUrl || null;
  useEffect(() => {
    setImgError(false);
  }, [rawAvatar]);

  const avatarSrc = !imgError ? rawAvatar : null;
  const displayName = profile?.fullName || user?.name || workspace?.name || "";
  const initials = displayName ? initialsOf(displayName) : "??";

  return (
    <>
      <div className="rounded-xl border border-outline-variant bg-surface-container-low p-5">
        {profile === null || !profile.headline ? (
          <div className="flex flex-col items-center justify-center text-center">
            <div className="mb-3 flex h-14 w-14 items-center justify-center overflow-hidden rounded-full border border-outline-variant bg-surface-container-high">
              {avatarSrc ? (
                <img
                  src={avatarSrc}
                  alt={displayName || "Avatar do perfil"}
                  onError={() => setImgError(true)}
                  className="h-14 w-14 rounded-full object-cover"
                />
              ) : (
                <span className="font-serif text-lg font-bold text-primary">{initials}</span>
              )}
            </div>
            <p className="font-sans text-sm text-on-surface-variant">
              O teu cartão de perfil aparece aqui assim que preencheres a headline.
            </p>
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              className="mt-3 inline-flex min-h-[36px] items-center rounded-lg border border-primary/30 bg-primary/10 px-3.5 py-1.5 font-sans text-xs font-semibold text-primary transition-colors hover:bg-primary/15"
            >
              Preencher agora
            </button>
          </div>
        ) : (
          <div className="flex items-start gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border border-outline-variant bg-surface-container-high">
              {avatarSrc ? (
                <img
                  src={avatarSrc}
                  alt={profile.fullName}
                  onError={() => setImgError(true)}
                  className="h-14 w-14 rounded-full object-cover"
                />
              ) : (
                <span className="font-serif text-lg font-bold text-primary">{initials}</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="truncate font-serif font-semibold text-on-surface">{profile.fullName}</h3>
              <p className="truncate font-sans text-xs text-on-surface-variant">{profile.headline}</p>
              {profile.summary && (
                <p className="mt-1 line-clamp-2 font-sans text-xs text-on-surface-variant">{profile.summary}</p>
              )}
              <button
                type="button"
                onClick={() => setCardOpen(true)}
                className="mt-2 inline-flex min-h-[36px] items-center rounded-lg border border-outline-variant bg-surface-container px-3 py-1.5 font-sans text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high"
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
        onSaved={(saved) => {
          if (externalProfile === undefined) {
            setInternalProfile(saved);
          }
          onProfileUpdated?.(saved);
        }}
      />
    </>
  );
}
