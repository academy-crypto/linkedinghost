import { DatabaseSync } from "node:sqlite";
import { dirname } from "node:path";
import { ensureDataDir, loadOrCreateInstallationKey, installationKeyBytes, installationSaltBytes } from "./keys.js";
import { deriveDataKey } from "./crypto.js";
import { applySchema } from "./schema.js";
import { Outbox } from "./outbox.js";
import {
  BillingRequestRepository,
  CalendarRepository,
  ContactRepository,
  ContentRepository,
  EngagementRepository,
  KeywordRepository,
  LeadRepository,
  MediaItemRepository,
  RedactionRepository,
  StoryRepository,
  WorkspaceRepository,
} from "./repositories.js";

/**
 * Armazenamento local-first do Ghost Profile: SQLite cifrado + outbox.
 * Abre a base de dados, aplica o schema e expõe os repositórios.
 */
export class LocalStore {
  readonly outbox: Outbox;
  readonly workspaces: WorkspaceRepository;
  readonly stories: StoryRepository;
  readonly redaction: RedactionRepository;
  readonly keywords: KeywordRepository;
  readonly calendar: CalendarRepository;
  readonly contacts: ContactRepository;
  readonly leads: LeadRepository;
  readonly content: ContentRepository;
  readonly engagements: EngagementRepository;
  readonly billingRequests: BillingRequestRepository;
  readonly mediaItems: MediaItemRepository;

  constructor(
    private db: DatabaseSync,
    cipherKey: CryptoKey,
  ) {
    this.outbox = new Outbox(db, cipherKey);
    this.workspaces = new WorkspaceRepository(db, cipherKey);
    this.stories = new StoryRepository(db, cipherKey, this.outbox);
    this.redaction = new RedactionRepository(db, cipherKey);
    this.keywords = new KeywordRepository(db);
    this.calendar = new CalendarRepository(db, cipherKey);
    this.contacts = new ContactRepository(db, cipherKey);
    this.leads = new LeadRepository(db, cipherKey, this.outbox);
    this.content = new ContentRepository(db, cipherKey, this.outbox);
    this.engagements = new EngagementRepository(db);
    this.billingRequests = new BillingRequestRepository(db, this.outbox);
    this.mediaItems = new MediaItemRepository(db, this.outbox);
  }

  close(): void {
    this.db.close();
  }
}

export interface OpenLocalStoreOptions {
  /** Caminho do ficheiro SQLite. */
  dbPath: string;
  /** Diretório de dados da app (onde vive o keyfile). */
  dataDir: string;
}

/**
 * Abre (ou cria) o armazenamento local:
 * 1. garante o diretório de dados e o keyfile de instalação;
 * 2. deriva a chave de dados (PBKDF2 → AES-256-GCM);
 * 3. abre o SQLite com WAL + foreign keys e aplica o schema.
 */
export async function openLocalStore(opts: OpenLocalStoreOptions): Promise<LocalStore> {
  await ensureDataDir(dirname(opts.dbPath));
  const installation = await loadOrCreateInstallationKey(opts.dataDir);
  const cipherKey = await deriveDataKey(
    installationKeyBytes(installation),
    installationSaltBytes(installation),
  );

  const db = new DatabaseSync(opts.dbPath);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  applySchema((sql) => db.exec(sql));

  return new LocalStore(db, cipherKey);
}
