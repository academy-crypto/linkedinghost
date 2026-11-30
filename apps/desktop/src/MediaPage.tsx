import { useEffect, useRef, useState } from "react";
import { FileText, Image as ImageIcon, Upload } from "lucide-react";
import { useAppStore } from "./lib/appState";
import { Button, Card, CardHeader, EmptyState, LoadingState, PageHeader } from "./components/ui";
import Icon from "./components/Icon";
import type { MediaItem, MediaKind } from "@ghost/domain";
import {
  deleteMediaFile,
  mediaCloudAvailable,
  signMediaPaths,
  uploadMediaFile,
} from "./lib/mediaStorage";
import {
  readMediaAltTexts,
  removeMediaAltText,
  setMediaAltText,
} from "./components/MediaGalleryPicker";

/**
 * Media — registo local de ficheiros (avatar, imagens de posts, comprovativos).
 *
 * MEDIA-02 (auditoria 15/09, decisão 0.2): o upload NÃO lê nem persiste bytes
 * no journal/estado — o `localPath` é placeholder opaco e não sincroniza.
 * Bloco 2 (15/09): com cloud real (não-demo) os bytes vão diretamente para a
 * bucket privada "media" do Supabase Storage (File → SDK, sem FileReader);
 * `remoteUrl` fica o caminho do objeto e o preview usa signed URLs (Bloco 3).
 * Em demo mode permanece metadado-only, com aviso honesto na UI.
 */

const KIND_LABELS: Record<MediaKind, string> = {
  avatar: "Avatar",
  post_image: "Imagem de post",
  comprovativo: "Comprovativo",
  other: "Outro",
};

// Decisão 0.3 (15/09): imagens + PDF até 10 MiB.
const MAX_BYTES = 10 * 1024 * 1024;
const IMAGE_MIMES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const ALLOWED_MIMES = [...IMAGE_MIMES, "application/pdf"];
// Constraints do DB replicadas no cliente (MEDIA-04: linha rejeitada no flush
// era retry eterno e invisível).
const NAME_MAX = 300;
const MIME_MAX = 100;

/** Kinds que têm de ser imagem (avatar/post_image); comprovativo/other aceitam PDF. */
function validateFile(kind: MediaKind, file: File): string | null {
  if (file.name.length > NAME_MAX) {
    return `Nome do ficheiro excede ${NAME_MAX} caracteres.`;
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
    return kind === "avatar" ? "O avatar tem de ser uma imagem." : "Imagens de post têm de ser imagens.";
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
  "h-10 w-full rounded-sm border border-outline-variant bg-surface px-3 py-1.5 text-sm text-on-surface placeholder:text-on-surface-variant";

export default function MediaPage() {
  const store = useAppStore((s) => s.store);
  const ws = useAppStore((s) => s.workspace);
  const lastSync = useAppStore((s) => s.lastSync);
  const [items, setItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [kind, setKind] = useState<MediaKind>("post_image");
  const [file, setFile] = useState<File | null>(null);
  const [uploadAltText, setUploadAltText] = useState("");
  const [altTexts, setAltTexts] = useState<Record<string, string>>(() =>
    ws ? readMediaAltTexts(ws.id) : {},
  );
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  // Bloco 5: confirmação inline para a ação destrutiva (o repo não tinha
  // nenhuma até aqui — MEDIA-05).
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Bloco 3: preview real via signed URLs (bucket privada, expira 120s).
  const [signedUrls, setSignedUrls] = useState<Map<string, string>>(new Map());
  const cloud = mediaCloudAvailable();

  useEffect(() => {
    setAltTexts(ws ? readMediaAltTexts(ws.id) : {});
  }, [ws?.id]);

  useEffect(() => {
    if (!cloud) return;
    const paths = [...new Set(items.map((m) => m.remoteUrl).filter((p): p is string => !!p))];
    if (paths.length === 0) {
      setSignedUrls(new Map());
      return;
    }
    let cancelled = false;
    signMediaPaths(paths).then((map) => {
      if (!cancelled) setSignedUrls(map);
    });
    return () => {
      cancelled = true;
    };
  }, [items, cloud]);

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
        if (!cancelled) setError(`Falha ao listar ficheiros: ${(e as Error).message}`);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ws?.id, store]);

  useEffect(() => () => { if (confirmTimer.current) clearTimeout(confirmTimer.current); }, []);

  if (!ws) return <EmptyState message="Escolhe uma conta para veres os teus ficheiros." />;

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
    try {
      // MEDIA-02: nenhum FileReader, nenhum data URL — só metadados no registo.
      const item = await store.createMediaItem({
        workspaceId: ws.id,
        kind,
        mime: file.type,
        originalName: file.name,
        size: file.size,
      });
      let record = item;
      if (cloud) {
        // Bloco 2: bytes File → Storage diretamente (nunca tocam localStorage).
        // Falha de upload não perde o registo: metadado fica, erro é visível.
        try {
          const path = await uploadMediaFile(item, file);
          store.setMediaRemoteUrl(item.id, path);
          record = { ...item, remoteUrl: path };
        } catch (e) {
          setError(`Registado como metadado, mas o envio para o armazenamento falhou: ${(e as Error).message}`);
        }
      }
      if (uploadAltText.trim()) {
        setAltTexts(setMediaAltText(ws.id, record.id, uploadAltText));
      }
      setItems((prev) => [record, ...prev]);
      setFile(null);
      setUploadAltText("");
      // O browser mantém o nome selecionado no input; sem limpar, o utilizador
      // não pode escolher o mesmo ficheiro duas vezes.
      const input = document.getElementById("media-file-input") as HTMLInputElement | null;
      if (input) input.value = "";
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const handleAltChange = (mediaId: string, value: string) => {
    const updated = setMediaAltText(ws.id, mediaId, value);
    setAltTexts({ ...updated, [mediaId]: value });
  };

  const handleRemove = (id: string) => {
    const item = items.find((m) => m.id === id);
    store.removeMediaItem(id);
    setAltTexts(removeMediaAltText(ws.id, id));
    setItems((prev) => prev.filter((m) => m.id !== id));
    setConfirmingId(null);
    // Bloco 2: limpar também o objeto no Storage (melhor-esforço, nunca lança).
    if (item?.remoteUrl && cloud) void deleteMediaFile(item.remoteUrl);
  };

  const askRemove = (id: string) => {
    setConfirmingId(id);
    if (confirmTimer.current) clearTimeout(confirmTimer.current);
    confirmTimer.current = setTimeout(() => setConfirmingId(null), 6000);
  };

  const deadOutbox = store.deadOutbox;

  return (
    <div className="space-y-6">
      <PageHeader title="Media" subtitle="Upload de imagens e ficheiros (avatar, posts, comprovativos)." />

      {/* Bloco 4: o estado de sincronização deixámos de o esconder — falhas de
          flush aparecem aqui em vez de morrerem em retry silencioso. */}
      {lastSync && lastSync.failed > 0 && (
        <p
          className="rounded-sm border border-error/40 bg-error/10 px-3 py-2 text-sm text-on-surface"
          role="status"
        >
          {lastSync.failed} operação(ões) falharam ao sincronizar
          {lastSync.error ? `: ${lastSync.error}` : ""}.
          {deadOutbox.length > 0
            ? ` ${deadOutbox.length} saiu(iram) da fila após retries esgotados — repete a ação se o dado ainda não está na cloud.`
            : ""}
        </p>
      )}

      <Card>
        <CardHeader>Novo upload</CardHeader>
        <div className="space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="sm:w-48 shrink-0 space-y-1">
              <label htmlFor="media-kind" className="block text-xs font-medium text-on-surface-variant">
                Tipo de ficheiro
              </label>
              <select
                id="media-kind"
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as MediaKind);
                  // Bloco 4: se o ficheiro já escolhido não vale para o novo tipo,
                  // avisa já em vez de deixar falhar no Carregar.
                  if (file) {
                    const invalid = validateFile(e.target.value as MediaKind, file);
                    setError(invalid);
                  }
                }}
                aria-label="Tipo de ficheiro"
                data-testid="media-kind"
                className={FIELD_CLASS}
              >
                {(Object.keys(KIND_LABELS) as MediaKind[]).map((k) => (
                  <option key={k} value={k}>{KIND_LABELS[k]}</option>
                ))}
              </select>
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <label htmlFor="media-file-input" className="block text-xs font-medium text-on-surface-variant">
                Ficheiro
              </label>
              <input
                id="media-file-input"
                type="file"
                accept={acceptFor(kind)}
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  setFile(f);
                  if (f) {
                    const invalid = validateFile(kind, f);
                    setError(invalid);
                  } else {
                    setError(null);
                  }
                }}
                aria-label="Ficheiro a carregar"
                data-testid="media-file"
                className="h-10 w-full min-w-0 rounded-sm border border-outline-variant bg-surface px-3 py-1.5 text-sm text-on-surface file:mr-2 file:rounded-xs file:border-0 file:bg-surface-container file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-on-surface"
              />
            </div>
            <Button
              variant="primary"
              onClick={() => void handleUpload()}
              disabled={!file || uploading}
              className="inline-flex min-h-[40px] items-center justify-center gap-2 px-4 py-2.5 shrink-0"
            >
              <Icon icon={Upload} size={14} className="shrink-0" />
              <span>{uploading ? "A guardar…" : "Carregar"}</span>
            </Button>
          </div>
          <div className="space-y-1">
            <label htmlFor="media-alt-input" className="block text-xs font-medium text-on-surface-variant">
              Texto alternativo (alt text · acessibilidade)
            </label>
            <input
              id="media-alt-input"
              type="text"
              maxLength={300}
              value={uploadAltText}
              onChange={(e) => setUploadAltText(e.target.value)}
              placeholder="Descreve a imagem para leitores de ecrã e redes de destino (opcional)"
              data-testid="media-alt"
              className={FIELD_CLASS}
            />
          </div>
        </div>
        <p className="mt-2 text-xs text-on-surface-variant">
          Formatos aceites: PNG, JPEG, WebP, GIF{kind === "comprovativo" || kind === "other" ? " e PDF" : ""} · máximo {formatSize(MAX_BYTES)}.
          {" "}{cloud
            ? "O ficheiro é guardado em segurança na tua conta e fica disponível no desktop e na web."
            : "Modo demo: só metadados são registados, o ficheiro não sai do dispositivo (armazenamento cloud desligado)."}
        </p>
        {error && (
          <p className="mt-2 rounded-sm border border-error/40 bg-error/10 px-3 py-2 text-sm text-error" role="alert">
            {error}
          </p>
        )}
      </Card>

      <Card>
        <CardHeader>Ficheiros ({items.length})</CardHeader>
        {loading ? (
          <LoadingState message="A carregar os teus ficheiros..." />
        ) : items.length === 0 ? (
          <EmptyState message="Nenhum ficheiro ainda. Carrega uma imagem acima." icon={<Icon icon={FileText} />} />
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {items.map((m) => {
              const isImage = m.mime.startsWith("image/");
              const altValue = altTexts[m.id] ?? "";
              return (
              <li key={m.id} className="space-y-1.5 rounded-sm border border-outline-variant bg-surface p-2.5" data-testid={`media-card-${m.id}`}>
                {/* Bloco 3 (MEDIA-03): preview real quando há objeto no Storage;
                    sem ele (demo/antes do upload) mantém-se o ícone. */}
                <div className="mb-1 flex h-24 items-center justify-center bg-surface-container overflow-hidden rounded-xs">
                  {m.remoteUrl && signedUrls.get(m.remoteUrl) ? (
                    <img
                      src={signedUrls.get(m.remoteUrl)}
                      alt={altValue.trim() || m.originalName}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Icon icon={isImage ? ImageIcon : FileText} size={28} className="text-on-surface-variant" />
                  )}
                </div>
                <div className="truncate text-xs font-medium text-on-surface" title={m.originalName}>
                  {m.originalName}
                </div>
                <div className="font-mono text-xs tabular-nums text-on-surface-variant">
                  {KIND_LABELS[m.kind]} · {formatSize(m.size)}
                  {m.remoteUrl ? " · cloud" : ""}
                </div>
                {isImage && (
                  <div className="pt-1">
                    <label htmlFor={`media-alt-${m.id}`} className="sr-only">
                      Texto alternativo de {m.originalName}
                    </label>
                    <input
                      id={`media-alt-${m.id}`}
                      type="text"
                      maxLength={300}
                      value={altValue}
                      onChange={(e) => handleAltChange(m.id, e.target.value)}
                      placeholder="Texto alternativo (alt text)..."
                      className="w-full rounded-xs border border-outline-variant bg-surface-container-low px-2 py-1.5 text-xs text-on-surface placeholder:text-on-surface-variant focus:border-primary"
                    />
                  </div>
                )}
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="rounded-xs bg-surface-container px-1.5 py-0.5 font-mono text-xs text-on-surface-variant">{m.mime.split("/")[1] ?? m.mime}</span>
                  {confirmingId === m.id ? (
                    <span className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleRemove(m.id)}
                        aria-label={`Confirmar remoção de ${m.originalName}`}
                        className="min-h-[32px] rounded-xs px-2 py-1 text-xs font-medium text-error hover:bg-error/10"
                      >
                        Confirmar?
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingId(null)}
                        aria-label={`Cancelar remoção de ${m.originalName}`}
                        className="min-h-[32px] rounded-xs px-2 py-1 text-xs text-on-surface-variant hover:bg-surface-container"
                      >
                        Cancelar
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => askRemove(m.id)}
                      aria-label={`Remover ${m.originalName}`}
                      className="min-h-[32px] rounded-xs px-2 py-1 text-xs text-error hover:bg-error/10"
                    >
                      Remover
                    </button>
                  )}
                </div>
              </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
