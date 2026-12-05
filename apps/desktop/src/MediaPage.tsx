import { useEffect, useMemo, useRef, useState } from "react";
import { FileText, Image as ImageIcon, Search, Trash2, Upload } from "lucide-react";
import { useAppStore } from "./lib/appState";
import { useToast } from "./components/ToastProvider";
import { mensagemDeErro } from "./lib/copy";
import { Button, EmptyState, LoadingState, PageHeader } from "./components/ui";
import ConfirmDialog from "./components/ConfirmDialog";
import Icon from "./components/Icon";
import type { MediaItem, MediaKind } from "@ghost/domain";
import {
  deleteMediaFile,
  mediaCloudAvailable,
  signMediaPaths,
  uploadMediaFile,
} from "./lib/mediaStorage";
import {
  isR2UploadConfigured,
  resolveUploadAccessToken,
  uploadComposerMediaFile,
} from "./lib/r2MediaUpload";
import {
  readMediaAltTexts,
  removeMediaAltText,
  setMediaAltText,
} from "./components/MediaGalleryPicker";

/**
 * Biblioteca de Media (Acervo Editorial).
 * - Imagens carregam para Cloudflare R2 quando o serviço de entrega está ativo
 *   (fallback automático para Supabase Storage para PDFs ou sem R2).
 * - Pré-visualização híbrida via URLs temporários (R2 + Supabase Storage).
 * - Confirmação destrutiva acessível via ConfirmDialog com contagem de posts ligados.
 * - Eliminação permanente restrita a owner/admin.
 */

const KIND_LABELS: Record<MediaKind, string> = {
  avatar: "Avatar",
  post_image: "Imagem de post",
  comprovativo: "Comprovativo",
  other: "Outro",
};

const MAX_BYTES = 10 * 1024 * 1024;
const IMAGE_MIMES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const ALLOWED_MIMES = [...IMAGE_MIMES, "application/pdf"];
const NAME_MAX = 300;
const MIME_MAX = 100;

function validateFile(kind: MediaKind, file: File): string | null {
  if (file.name.length > NAME_MAX) {
    return `O nome do ficheiro excede ${NAME_MAX} caracteres.`;
  }
  if (file.size === 0) {
    return "O ficheiro está vazio.";
  }
  if (file.size > MAX_BYTES) {
    return `Ficheiro demasiado grande (${formatSize(file.size)}). Limite: ${formatSize(MAX_BYTES)}.`;
  }
  const mime = file.type;
  if (!mime || !ALLOWED_MIMES.includes(mime)) {
    return "Formato não aceite. Usa PNG, JPEG, WebP, GIF ou PDF.";
  }
  if (mime.length > MIME_MAX) {
    return "Tipo de ficheiro inválido.";
  }
  if ((kind === "avatar" || kind === "post_image") && !mime.startsWith("image/")) {
    return kind === "avatar"
      ? "O avatar tem de ser uma imagem."
      : "Imagens de publicação têm de ser imagens.";
  }
  return null;
}

function acceptFor(kind: MediaKind): string {
  return (kind === "avatar" || kind === "post_image" ? IMAGE_MIMES : ALLOWED_MIMES).join(",");
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const FIELD_CLASS =
  "h-10 w-full rounded-md border border-outline-variant bg-surface px-3 py-1.5 text-sm text-on-surface placeholder:text-on-surface-variant";

interface MediaPageProps {
  embedded?: boolean;
}

export default function MediaPage({ embedded = false }: MediaPageProps) {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const user = useAppStore((s) => s.user);
  const currentUserRole = useAppStore((s) => s.currentUserRole);
  const lastSync = useAppStore((s) => s.lastSync);
  const toast = useToast();

  const canDelete =
    currentUserRole === "owner" ||
    currentUserRole === "admin" ||
    (Boolean(user?.demo) && currentUserRole === null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [items, setItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [kind, setKind] = useState<MediaKind>("post_image");
  const [file, setFile] = useState<File | null>(null);
  const [uploadAltText, setUploadAltText] = useState("");
  const [altTexts, setAltTexts] = useState<Record<string, string>>(() =>
    ws ? readMediaAltTexts(ws.id) : {},
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<MediaKind | "all">("all");
  const [dragOver, setDragOver] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [savedAltId, setSavedAltId] = useState<string | null>(null);

  const [confirmDeleteItem, setConfirmDeleteItem] = useState<{
    item: MediaItem;
    linkedPostsCount: number;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [signedUrls, setSignedUrls] = useState<Map<string, string>>(new Map());
  const cloud = mediaCloudAvailable();

  useEffect(() => {
    setAltTexts(ws ? readMediaAltTexts(ws.id) : {});
    setConfirmDeleteItem(null);
    setFile(null);
    setError(null);
  }, [ws?.id]);

  useEffect(() => {
    if (!ws) {
      setItems([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    store
      .listMediaItems(ws.id)
      .then((list) => {
        if (!cancelled) setItems(list);
      })
      .catch((e) => {
        if (!cancelled) setError(mensagemDeErro(e, "Não foi possível listar os ficheiros."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ws?.id, store]);

  useEffect(() => {
    if (!ws || (!cloud && !isR2UploadConfigured())) return;
    const paths = [...new Set(items.map((m) => m.remoteUrl).filter((p): p is string => !!p))];
    if (paths.length === 0) {
      setSignedUrls(new Map());
      return;
    }
    let cancelled = false;
    void signMediaPaths(paths, ws.id).then((map) => {
      if (!cancelled) setSignedUrls(map);
    });
    return () => {
      cancelled = true;
    };
  }, [items, cloud, ws?.id]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((m) => {
      if (kindFilter !== "all" && m.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        m.originalName.toLowerCase().includes(q) ||
        KIND_LABELS[m.kind].toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, kindFilter]);

  if (!ws) return <EmptyState message="Escolhe um workspace para veres os teus ficheiros." />;

  const selectCandidateFile = (f: File | null) => {
    setFile(f);
    if (f) {
      setError(validateFile(kind, f));
    } else {
      setError(null);
    }
  };

  const handleUpload = async () => {
    if (!file) {
      setError("Seleciona um ficheiro primeiro.");
      return;
    }
    const invalid = validateFile(kind, file);
    if (invalid) {
      setError(invalid);
      return;
    }
    setError(null);
    setUploading(true);
    setUploadProgress(0);
    try {
      const item = await store.createMediaItem({
        workspaceId: ws.id,
        kind,
        mime: file.type,
        originalName: file.name,
        size: file.size,
      });
      let record = item;
      const isImg = file.type.startsWith("image/");
      const canUseR2 = isImg && isR2UploadConfigured() && !user?.demo;
      let uploadedToRemote = false;
      let remoteFailed = false;

      if (canUseR2) {
        const token = await resolveUploadAccessToken(user?.accessToken);
        if (token) {
          try {
            const r2Res = await uploadComposerMediaFile({
              workspaceId: ws.id,
              file,
              kind: "image",
              altText: uploadAltText.trim(),
              accessToken: token,
              onProgress: (ev) => setUploadProgress(ev.percent),
            });
            if (r2Res.mode === "r2") {
              store.setMediaRemoteUrl(item.id, r2Res.storageKey);
              record = { ...item, remoteUrl: r2Res.storageKey };
              uploadedToRemote = true;
              setUploadProgress(100);
            }
          } catch (r2Err) {
            if (!cloud) {
              remoteFailed = true;
              setError(mensagemDeErro(r2Err, "Registado localmente, mas o envio remoto falhou."));
            } else {
              console.warn("[MediaPage] R2 falhou, a tentar fallback cloud:", r2Err);
            }
          }
        }
      }

      if (!uploadedToRemote && cloud) {
        try {
          setUploadProgress(50);
          const path = await uploadMediaFile(item, file);
          store.setMediaRemoteUrl(item.id, path);
          record = { ...item, remoteUrl: path };
          uploadedToRemote = true;
          setUploadProgress(100);
        } catch (e) {
          remoteFailed = true;
          setError(mensagemDeErro(e, "Registado localmente, mas o envio remoto falhou."));
        }
      }

      if (uploadAltText.trim()) {
        setAltTexts(setMediaAltText(ws.id, record.id, uploadAltText));
      }
      setItems((prev) => [record, ...prev]);
      setFile(null);
      setUploadAltText("");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      if (uploadedToRemote || Boolean(record.remoteUrl)) {
        toast.success("Ficheiro adicionado à biblioteca.");
      } else if (remoteFailed) {
        toast.warning("Ficheiro registado localmente, mas o envio para a cloud falhou.");
      } else {
        toast.info("Ficheiro registado apenas localmente neste dispositivo (sem armazenamento remoto).");
      }
    } catch (e) {
      setError(mensagemDeErro(e, "Não foi possível carregar o ficheiro."));
    } finally {
      setUploading(false);
      setUploadProgress(null);
    }
  };

  const handleAltChange = (mediaId: string, value: string) => {
    const updated = setMediaAltText(ws.id, mediaId, value);
    setAltTexts({ ...updated, [mediaId]: value });
  };

  const handleAltCommit = (mediaId: string) => {
    setSavedAltId(mediaId);
    toast.success("Descrição alternativa guardada neste dispositivo.");
  };

  const requestRemove = async (item: MediaItem) => {
    if (!canDelete) {
      toast.warning("Apenas proprietários ou administradores podem eliminar ficheiros.");
      return;
    }
    let linkedPostsCount = 0;
    try {
      const allPosts = await store.listContent(ws.id);
      for (const p of allPosts) {
        const attached = await store.listPostMedia(p.id);
        if (attached.some((row) => row.mediaId === item.id)) {
          linkedPostsCount += 1;
        }
      }
    } catch {
      linkedPostsCount = 0;
    }
    setConfirmDeleteItem({ item, linkedPostsCount });
  };

  const handleConfirmRemove = async () => {
    if (!confirmDeleteItem) return;
    const { item } = confirmDeleteItem;
    setDeleting(true);
    try {
      if (item.remoteUrl && (cloud || isR2UploadConfigured())) {
        const delRes = await deleteMediaFile(item.remoteUrl, ws.id);
        if (!delRes.ok) {
          toast.warning(
            mensagemDeErro(
              delRes.error,
              "Não foi possível apagar o ficheiro no armazenamento remoto; registo removido localmente.",
            ),
          );
        }
      }
      store.removeMediaItem(item.id);
      setAltTexts(removeMediaAltText(ws.id, item.id));
      setItems((prev) => prev.filter((m) => m.id !== item.id));
      setConfirmDeleteItem(null);
      toast.info(`Ficheiro "${item.originalName}" removido.`);
    } finally {
      setDeleting(false);
    }
  };

  const deadOutbox = store.deadOutbox;

  return (
    <div className="space-y-6 pb-12">
      {!embedded ? (
        <PageHeader
          title="Biblioteca de Media"
          subtitle="Carrega e gere imagens, avatares e comprovativos do workspace para reutilização nas publicações."
        />
      ) : (
        <p className="text-xs text-on-surface-variant">
          Imagens carregadas aqui ficam disponíveis no Compositor e em todo o workspace.
        </p>
      )}

      {lastSync && lastSync.failed > 0 && (
        <p
          className="rounded-md border border-error/40 bg-error/10 px-3 py-2 text-xs text-on-surface"
          role="status"
        >
          {lastSync.failed} alteração(ões) pendentes falharam ao sincronizar
          {lastSync.error ? `: ${lastSync.error}` : ""}.
          {deadOutbox.length > 0
            ? ` ${deadOutbox.length} tentativa(s) esgotaram o limite — repete a ação para garantir gravação.`
            : ""}
        </p>
      )}

      {/* Área de carregamento com Drag & Drop */}
      <section className="rounded-md border border-outline-variant bg-surface-container p-5 space-y-4">
        <h2 className="font-serif text-lg font-semibold text-on-surface">
          Carregar novo ficheiro
        </h2>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const dropped = e.dataTransfer.files?.[0] ?? null;
            selectCandidateFile(dropped);
          }}
          className={`rounded-md border border-dashed p-4 transition-colors ${
            dragOver ? "border-primary bg-primary/5" : "border-outline-variant bg-surface"
          }`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="sm:w-48 shrink-0 space-y-1">
              <label htmlFor="media-kind" className="block text-xs font-medium text-on-surface-variant">
                Tipo de ficheiro
              </label>
              <select
                id="media-kind"
                value={kind}
                onChange={(e) => {
                  const nextKind = e.target.value as MediaKind;
                  setKind(nextKind);
                  if (file) {
                    setError(validateFile(nextKind, file));
                  }
                }}
                aria-label="Tipo de ficheiro"
                data-testid="media-kind"
                className={FIELD_CLASS}
              >
                {(Object.keys(KIND_LABELS) as MediaKind[]).map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <label htmlFor="media-file-input" className="block text-xs font-medium text-on-surface-variant">
                Ficheiro (ou arrasta para aqui)
              </label>
              <input
                ref={fileInputRef}
                id="media-file-input"
                type="file"
                accept={acceptFor(kind)}
                onChange={(e) => selectCandidateFile(e.target.files?.[0] ?? null)}
                aria-label="Ficheiro a carregar"
                data-testid="media-file"
                className="h-10 w-full min-w-0 rounded-md border border-outline-variant bg-surface px-3 py-1.5 text-sm text-on-surface file:mr-2 file:rounded file:border-0 file:bg-surface-container file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-on-surface"
              />
            </div>

            <Button
              variant="primary"
              onClick={() => void handleUpload()}
              disabled={!file || uploading}
              className="inline-flex min-h-[40px] items-center justify-center gap-2 px-4 py-2 shrink-0"
            >
              <Icon icon={Upload} size={14} className="shrink-0" />
              <span>{uploading ? "A guardar…" : "Carregar"}</span>
            </Button>
          </div>

          <div className="mt-3 space-y-1">
            <label htmlFor="media-alt-input" className="block text-xs font-medium text-on-surface-variant">
              Descrição alternativa para acessibilidade (opcional)
            </label>
            <input
              id="media-alt-input"
              type="text"
              maxLength={300}
              value={uploadAltText}
              onChange={(e) => setUploadAltText(e.target.value)}
              placeholder="Descreve o que aparece na imagem para leitores de ecrã..."
              data-testid="media-alt"
              className={FIELD_CLASS}
            />
          </div>
        </div>

        <p className="text-xs text-on-surface-variant">
          Formatos aceites: PNG, JPEG, WebP, GIF{kind === "comprovativo" || kind === "other" ? " e PDF" : ""} · máximo {formatSize(MAX_BYTES)}.{" "}
          {cloud || isR2UploadConfigured()
            ? "O ficheiro fica guardado em segurança na tua conta para uso no desktop e na web."
            : "Modo de demonstração: apenas os metadados ficam registados neste dispositivo."}
        </p>

        {uploading && uploadProgress !== null && (
          <div className="space-y-1" role="status" aria-live="polite">
            <div className="flex items-center justify-between text-xs font-mono text-on-surface-variant tabular-nums">
              <span>A enviar ficheiro…</span>
              <span>{uploadProgress}%</span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={uploadProgress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progresso de envio do ficheiro"
              className="h-1.5 w-full overflow-hidden rounded-full bg-surface-container-high"
            >
              <div
                className="h-full bg-primary transition-all duration-150 motion-reduce:transition-none"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <p className="rounded-md border border-error/40 bg-error/10 px-3 py-2 text-xs text-error" role="alert">
            {error}
          </p>
        )}
      </section>

      {/* Galeria & Filtros */}
      <section className="rounded-md border border-outline-variant bg-surface-container p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline-variant/40 pb-3">
          <h2 className="font-serif text-lg font-semibold text-on-surface">
            Ficheiros do workspace ({filteredItems.length})
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <label htmlFor="media-search" className="sr-only">
                Pesquisar ficheiros
              </label>
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-on-surface-variant" aria-hidden="true" />
              <input
                id="media-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Pesquisar por nome..."
                className="min-h-[34px] w-48 rounded-md border border-outline-variant bg-surface pl-8 pr-3 py-1 text-xs text-on-surface focus:border-primary"
              />
            </div>

            <label htmlFor="media-kind-filter" className="sr-only">
              Filtrar por tipo
            </label>
            <select
              id="media-kind-filter"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as MediaKind | "all")}
              className="min-h-[34px] rounded-md border border-outline-variant bg-surface px-2.5 py-1 text-xs text-on-surface"
            >
              <option value="all">Todos os tipos</option>
              {(Object.keys(KIND_LABELS) as MediaKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <LoadingState message="A carregar os teus ficheiros..." />
        ) : filteredItems.length === 0 ? (
          <EmptyState
            message={
              items.length === 0
                ? "Nenhum ficheiro carregado ainda. Envia uma imagem acima."
                : "Nenhum ficheiro corresponde aos filtros aplicados."
            }
            icon={<Icon icon={FileText} />}
          />
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {filteredItems.map((m) => {
              const isImage = m.mime.startsWith("image/");
              const altValue = altTexts[m.id] ?? "";
              const previewUrl = m.remoteUrl ? signedUrls.get(m.remoteUrl) : undefined;
              return (
                <li
                  key={m.id}
                  className="space-y-2 rounded-md border border-outline-variant bg-surface p-2.5"
                  data-testid={`media-card-${m.id}`}
                >
                  <div className="flex h-28 items-center justify-center bg-surface-container overflow-hidden rounded">
                    {previewUrl && isImage ? (
                      <img
                        src={previewUrl}
                        alt={altValue.trim() || m.originalName}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    ) : previewUrl && !isImage ? (
                      <a
                        href={previewUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex flex-col items-center gap-1 text-xs font-medium text-primary hover:underline"
                      >
                        <Icon icon={FileText} size={24} />
                        <span>Abrir ficheiro</span>
                      </a>
                    ) : (
                      <Icon
                        icon={isImage ? ImageIcon : FileText}
                        size={28}
                        className="text-on-surface-variant"
                      />
                    )}
                  </div>

                  <div className="truncate text-xs font-medium text-on-surface" title={m.originalName}>
                    {m.originalName}
                  </div>
                  <div className="font-mono text-xs tabular-nums text-on-surface-variant">
                    {KIND_LABELS[m.kind]} · {formatSize(m.size)}
                    {m.remoteUrl ? " · remoto" : " · local"}
                  </div>

                  {isImage && (
                    <div>
                      <label htmlFor={`media-alt-${m.id}`} className="sr-only">
                        Descrição alternativa de {m.originalName}
                      </label>
                      <input
                        id={`media-alt-${m.id}`}
                        type="text"
                        maxLength={300}
                        value={altValue}
                        onChange={(e) => handleAltChange(m.id, e.target.value)}
                        onBlur={() => handleAltCommit(m.id)}
                        placeholder="Descrição alternativa..."
                        className="w-full min-h-[32px] rounded border border-outline-variant bg-surface-container-low px-2 py-1 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary"
                      />
                      {savedAltId === m.id && (
                        <span className="mt-1 block font-mono text-[11px] text-success">
                          Alt text guardado localmente
                        </span>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-outline-variant/40">
                    <span className="rounded bg-surface-container px-1.5 py-0.5 font-mono text-xs text-on-surface-variant">
                      {m.mime.split("/")[1] ?? m.mime}
                    </span>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => void requestRemove(m)}
                        aria-label={`Remover ${m.originalName}`}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded px-2 py-1 text-xs text-error hover:bg-error/10 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Remover</span>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={confirmDeleteItem !== null && !deleting}
        title={`Remover "${confirmDeleteItem?.item.originalName}"?`}
        description={
          confirmDeleteItem && confirmDeleteItem.linkedPostsCount > 0
            ? `Este ficheiro está associado a ${confirmDeleteItem.linkedPostsCount} publicação(ões). Ao remover, será desanexado desses rascunhos/agendamentos e eliminado do armazenamento.`
            : "O ficheiro e o respetivo registo serão removidos permanentemente do workspace."
        }
        variant="danger"
        confirmLabel="Sim, remover"
        onConfirm={() => void handleConfirmRemove()}
        onCancel={() => setConfirmDeleteItem(null)}
      />
    </div>
  );
}
