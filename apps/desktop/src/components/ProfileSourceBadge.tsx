import type { Profile } from "@ghost/domain";

interface ProfileSourceBadgeProps {
  profile: Pick<Profile, "profileDataSource" | "profileImportedAt">;
  className?: string;
}

/**
 * Badge de proveniência dos dados do perfil.
 *
 * Extraído do bloco inline do `ArchitectPage` (tab Otimização de Perfil) para
 * o `ProfileCard` mostrar EXACTAMENTE o mesmo rasto — copiar o markup era a
 * forma mais rápida de os dois começarem a dizer coisas diferentes.
 *
 * Sem `profileDataSource` (perfil nunca preenchido por nenhuma via) não se
 * renderiza: um badge a dizer "origem desconhecida" é ruído.
 */
export default function ProfileSourceBadge({ profile, className }: ProfileSourceBadgeProps) {
  if (!profile.profileDataSource) return null;

  const isCsv = profile.profileDataSource === "csv_import";

  return (
    <div
      className={`flex items-center gap-2 rounded-xl border border-outline-variant/40 bg-surface-container-low px-4 py-2.5 ${
        className ?? ""
      }`}
    >
      {isCsv ? (
        <>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-tertiary/30 bg-tertiary/10 px-2.5 py-0.5 font-mono text-[11px] text-tertiary">
            ✓ Importado do LinkedIn
          </span>
          {profile.profileImportedAt && (
            <span className="font-sans text-[11px] text-on-surface-variant">
              em{" "}
              {new Date(profile.profileImportedAt).toLocaleDateString("pt-PT", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}
            </span>
          )}
        </>
      ) : (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant/60 bg-surface-container px-2.5 py-0.5 font-mono text-[11px] text-outline">
          Preenchido manualmente
        </span>
      )}
    </div>
  );
}
