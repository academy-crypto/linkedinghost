import { useEffect, useState } from "react";
import { useAppStore } from "./lib/appState";
import { Button, Card, CardHeader, EmptyState, LoadingState, PageHeader } from "./components/ui";
import type { MediaItem, MediaKind } from "@ghost/domain";

/**
 * Media — upload local (avatar, imagens de posts, comprovativos).
 * O ficheiro é guardado como blob/data URL no MemoryStore (demo) ou copiado
 * para dataDir/media/ no Tauri. A lista mostra thumbnails para imagens.
 */

const KIND_LABELS: Record<MediaKind, string> = {
  avatar: "Avatar",
  post_image: "Imagem de post",
  comprovativo: "Comprovativo",
  other: "Outro",
};

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function MediaPage() {
  const appState = useAppStore();
  const ws = appState.workspace;
  const [items, setItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [kind, setKind] = useState<MediaKind>("post_image");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!ws) return;
    appState.store.listMediaItems(ws.id).then((list) => {
      setItems(list);
      setLoading(false);
    });
  }, [ws?.id]);

  if (!ws) return <LoadingState message="Sem workspace ativa..." />;

  const handleUpload = async () => {
    if (!file) {
      setError("Seleciona um ficheiro primeiro.");
      return;
    }
    setError(null);
    try {
      // Em demo/web, guardamos um data URL como localPath para poder mostrar
      // o thumbnail. No Tauri, o caminho seria dataDir/media/<id>.<ext>.
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Falha ao ler o ficheiro"));
        reader.readAsDataURL(file);
      });
      const item = await appState.store.createMediaItem({
        workspaceId: ws.id,
        kind,
        mime: file.type || "application/octet-stream",
        originalName: file.name,
        size: file.size,
        localPath: dataUrl.slice(0, 200), // prefixo do data URL (path indicativo)
      });
      setItems((prev) => [item, ...prev]);
      setFile(null);
      // Limpa o input
      const input = document.getElementById("media-file-input") as HTMLInputElement | null;
      if (input) input.value = "";
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const handleRemove = (id: string) => {
    appState.store.removeMediaItem(id);
    setItems((prev) => prev.filter((m) => m.id !== id));
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Media" subtitle="Upload de imagens e ficheiros (avatar, posts, comprovativos)." />

      <Card>
        <CardHeader>Novo upload</CardHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as MediaKind)}
            aria-label="Tipo de ficheiro"
            data-testid="media-kind"
            className="w-full rounded border px-3 py-1.5 text-sm"
          >
            {(Object.keys(KIND_LABELS) as MediaKind[]).map((k) => (
              <option key={k} value={k}>{KIND_LABELS[k]}</option>
            ))}
          </select>
          <input
            id="media-file-input"
            type="file"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            aria-label="Ficheiro a carregar"
            data-testid="media-file"
            className="w-full rounded border px-3 py-1.5 text-sm file:mr-2 file:rounded file:border-0 file:bg-slate-100 file:px-2 file:py-1"
          />
          <Button variant="primary" onClick={() => void handleUpload()} disabled={!file}>
            Carregar
          </Button>
        </div>
        {error && <p className="mt-2 text-xs text-red-600" role="alert">{error}</p>}
      </Card>

      <Card>
        <CardHeader>Ficheiros ({items.length})</CardHeader>
        {loading ? (
          <LoadingState message="A carregar media..." />
        ) : items.length === 0 ? (
          <EmptyState message="Nenhum ficheiro ainda. Carrega uma imagem acima." icon="🖼️" />
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {items.map((m) => (
              <li key={m.id} className="rounded border p-2">
                {m.mime.startsWith("image/") && m.localPath.length > 20 ? (
                  // Preview aproximado (demo guarda data URL prefixado; Tauri usaria o caminho real)
                  <div className="mb-1 flex h-20 items-center justify-center rounded bg-slate-100 text-3xl">
                    🖼️
                  </div>
                ) : (
                  <div className="mb-1 flex h-20 items-center justify-center rounded bg-slate-100 text-3xl">📄</div>
                )}
                <div className="truncate text-xs font-medium text-slate-800" title={m.originalName}>
                  {m.originalName}
                </div>
                <div className="text-[11px] text-slate-400">
                  {KIND_LABELS[m.kind]} · {formatSize(m.size)}
                </div>
                <div className="mt-1 flex items-center justify-between">
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{m.mime.split("/")[1] ?? m.mime}</span>
                  <button
                    onClick={() => handleRemove(m.id)}
                    aria-label={`Remover ${m.originalName}`}
                    className="text-xs text-red-500 hover:underline"
                  >
                    Remover
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}