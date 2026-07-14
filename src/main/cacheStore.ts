import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import initSqlJs from "sql.js";
import type { Database, QueryExecResult, SqlJsStatic } from "sql.js";

import type {
  AnalysisRunSummary,
  AnalysisTarget,
  AnalysisTargetSummary,
  AnalysisSkillSource,
  AppSettings,
  BuiltInPersonaMetadata,
  ConnectorStepState,
  ConversationSummary,
  FriendProfile,
  FriendDistillationSummary,
  GeneratedPersonaMetadata,
  PersonaSummary,
  RuntimeChatMessage,
  RuntimeKind,
  SaveAppSettingsRequest,
  SaveFriendProfileRequest,
  WeChatConnectorState,
  WeChatContactSummary,
  WeChatMessageSummary
} from "../shared/types";
import { makeWeChatContactAvatarUrl } from "./weChatAvatarUrl";

interface CacheStoreOptions {
  dbPath: string;
  wasmPath?: string;
}

export interface CacheWeChatContactInput {
  username: string;
  displayName: string;
  isGroup: boolean;
  raw: unknown;
}

export interface CacheWeChatContactAvatarInput {
  username: string;
  filePath: string;
  mediaType: string;
  sourceMd5: string | null;
  sourceUpdatedAt: number | null;
}

export interface CacheWeChatMessageInput {
  localId: string | null;
  timestamp: number | null;
  timeText: string | null;
  senderName: string;
  content: string;
  messageType: string;
  raw: unknown;
}

export interface RuntimeSessionRecord {
  personaId: string;
  runtime: RuntimeKind;
  sessionId: string;
  createdAt: string;
  updatedAt: string;
}

interface ConversationRow extends Omit<ConversationSummary, "isPinned"> {
  isPinned: number;
}

export interface BuiltInPersonaSyncResult {
  personas: PersonaSummary[];
  retiredPersonaIds: string[];
}

const FRIEND_DISTILLATIONS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS friend_distillations (
    id TEXT PRIMARY KEY,
    contact_username TEXT NOT NULL,
    contact_display_name TEXT NOT NULL,
    package_id TEXT,
    source_material_package_directory TEXT,
    runtime TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('queued', 'extracting', 'distilling', 'ready', 'failed', 'cancelled')),
    distillation_kind TEXT NOT NULL DEFAULT 'friend' CHECK(distillation_kind IN ('friend', 'intimate_partner', 'colleague', 'celebrity')),
    dot_skill_path TEXT NOT NULL,
    distiller_skill_path TEXT,
    artifact_contract_version TEXT NOT NULL DEFAULT 'legacy-dot-skill-relationship',
    generated_skill_directory TEXT,
    persona_id TEXT,
    skill_path TEXT,
    error_message TEXT,
    runtime_session_id TEXT,
    runtime_progress TEXT,
    cancel_requested_at TEXT,
    started_at TEXT NOT NULL,
    completed_at TEXT,
    updated_at TEXT NOT NULL
  );
`;

const SETTINGS_STATE_KEY = "settings:v1";

const ANALYSIS_RUNS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS analysis_runs (
    id TEXT PRIMARY KEY,
    runtime TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('running', 'completed', 'failed', 'cancelled')),
    targets_json TEXT NOT NULL,
    analysis_skill_id TEXT,
    analysis_skill_name TEXT,
    analysis_skill_source TEXT,
    analysis_skill_path TEXT,
    free_instruction TEXT,
    source_package_id TEXT,
    source_package_directory TEXT,
    source_message_count INTEGER NOT NULL DEFAULT 0,
    source_summary TEXT,
    result_text TEXT,
    error_message TEXT,
    runtime_session_id TEXT,
    started_at TEXT NOT NULL,
    completed_at TEXT,
    updated_at TEXT NOT NULL
  );
`;

let sqlJsPromise: Promise<SqlJsStatic> | null = null;

export async function openCacheStore(
  options: CacheStoreOptions
): Promise<CacheStore> {
  const SQL = await loadSqlJs(options.wasmPath);
  return CacheStore.open(SQL, options.dbPath);
}

async function loadSqlJs(wasmPath?: string): Promise<SqlJsStatic> {
  sqlJsPromise ??= initSqlJs({
    locateFile: () => resolveSqlWasmPath(wasmPath)
  });

  return sqlJsPromise;
}

function resolveSqlWasmPath(wasmPath?: string): string {
  const candidates = [
    wasmPath,
    process.env.MINDMIRROR_SQL_WASM_PATH,
    join(process.cwd(), "resources", "sql-wasm.wasm"),
    join(process.resourcesPath ?? "", "sql-wasm.wasm"),
    join(process.cwd(), "node_modules", "sql.js", "dist", "sql-wasm.wasm")
  ].filter((candidate): candidate is string => Boolean(candidate));

  return candidates.find((candidate) => existsSync(candidate)) ?? candidates.at(-1)!;
}

export class CacheStore {
  static open(SQL: SqlJsStatic, dbPath: string): CacheStore {
    mkdirSync(dirname(dbPath), { recursive: true });
    const database = existsSync(dbPath)
      ? new SQL.Database(readFileSync(dbPath))
      : new SQL.Database();

    const store = new CacheStore(database, dbPath);
    store.ensureSchema();
    store.persist();
    return store;
  }

  private constructor(
    private readonly database: Database,
    private readonly dbPath: string
  ) {}

  syncBuiltInPersonas(
    personas: BuiltInPersonaMetadata[]
  ): BuiltInPersonaSyncResult {
    const activeIds = new Set(personas.map((persona) => persona.id));

    if (activeIds.size !== personas.length) {
      throw new Error("Cannot sync duplicate built-in Persona ids");
    }

    const retiredPersonaIds = this.query<{
      id: string;
      catalogActive: number;
    }>(
      `
        SELECT id, catalog_active AS catalogActive
        FROM personas
        WHERE kind = 'built-in'
      `
    )
      .filter((row) => row.catalogActive === 1 && !activeIds.has(row.id))
      .map((row) => row.id);
    const now = new Date().toISOString();

    this.database.run("BEGIN TRANSACTION");
    try {
      for (const personaId of retiredPersonaIds) {
        this.database.run(
          `
            UPDATE personas
            SET catalog_active = 0, updated_at = ?
            WHERE id = ?
          `,
          [now, personaId]
        );
        this.database.run(
          "DELETE FROM app_state WHERE key = 'lastOpenPersonaId' AND value = ?",
          [personaId]
        );
      }

      for (const persona of personas) {
        const existing = this.getPersona(persona.id);
        const createdAt = existing?.createdAt ?? now;
        this.database.run(
          `
            INSERT INTO personas (
              id,
              slug,
              display_name,
              description,
              skill_path,
              fidelity_path,
              source,
              source_slug,
              kind,
              visible,
              catalog_active,
              created_at,
              updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              slug = excluded.slug,
              display_name = excluded.display_name,
              description = excluded.description,
              skill_path = excluded.skill_path,
              fidelity_path = excluded.fidelity_path,
              source = excluded.source,
              source_slug = excluded.source_slug,
              kind = excluded.kind,
              catalog_active = 1,
              updated_at = excluded.updated_at
          `,
          [
            persona.id,
            persona.slug,
            persona.displayName,
            persona.description,
            persona.skillPath,
            persona.fidelityPath,
            persona.source,
            persona.sourceSlug,
            persona.kind,
            createdAt,
            now
          ]
        );
      }
      this.database.run("COMMIT");
    } catch (error) {
      this.database.run("ROLLBACK");
      throw new Error("Failed to sync built-in Personas with the catalog", {
        cause: error
      });
    }

    this.persist();

    const savedPersonas = personas.map((persona) => {
      const saved = this.getPersona(persona.id);

      if (!saved) {
        throw new Error(`Failed to read synced built-in Persona ${persona.id}`);
      }

      return saved;
    });

    return {
      personas: savedPersonas,
      retiredPersonaIds
    };
  }

  upsertGeneratedPersona(persona: GeneratedPersonaMetadata): PersonaSummary {
    const existing = this.getPersona(persona.id);
    const now = new Date().toISOString();
    const createdAt = existing?.createdAt ?? now;

    this.database.run(
      `
        INSERT INTO personas (
          id,
          slug,
          display_name,
          description,
          skill_path,
          fidelity_path,
          source,
          source_slug,
          kind,
          visible,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          slug = excluded.slug,
          display_name = excluded.display_name,
          description = excluded.description,
          skill_path = excluded.skill_path,
          fidelity_path = excluded.fidelity_path,
          source = excluded.source,
          source_slug = excluded.source_slug,
          kind = excluded.kind,
          visible = 1,
          updated_at = excluded.updated_at
      `,
      [
        persona.id,
        persona.slug,
        persona.displayName,
        persona.description,
        persona.skillPath,
        persona.fidelityPath,
        persona.source,
        persona.sourceSlug,
        persona.kind,
        createdAt,
        now
      ]
    );
    this.persist();

    const saved = this.getPersona(persona.id);

    if (!saved) {
      throw new Error(`Failed to save generated persona ${persona.id}`);
    }

    return saved;
  }

  listPersonas(): PersonaSummary[] {
    return this.query<PersonaSummary>(
      `
        SELECT
          id,
          slug,
          display_name AS displayName,
          description,
          skill_path AS skillPath,
          fidelity_path AS fidelityPath,
          source,
          source_slug AS sourceSlug,
          kind,
          created_at AS createdAt,
          updated_at AS updatedAt
        FROM personas
        WHERE visible = 1 AND catalog_active = 1
        ORDER BY display_name ASC
      `
    );
  }

  listHiddenPersonas(): PersonaSummary[] {
    return this.query<PersonaSummary>(
      `
        SELECT
          id,
          slug,
          display_name AS displayName,
          description,
          skill_path AS skillPath,
          fidelity_path AS fidelityPath,
          source,
          source_slug AS sourceSlug,
          kind,
          created_at AS createdAt,
          updated_at AS updatedAt
        FROM personas
        WHERE visible = 0 AND catalog_active = 1
        ORDER BY updated_at DESC, display_name ASC
      `
    );
  }

  listFriendProfiles(): FriendProfile[] {
    return this.query<FriendProfile>(
      `
        SELECT
          profiles.persona_id AS personaId,
          profiles.remark,
          profiles.avatar_data_url AS avatarDataUrl,
          profiles.updated_at AS updatedAt
        FROM friend_profiles AS profiles
        INNER JOIN personas
          ON personas.id = profiles.persona_id
        WHERE personas.catalog_active = 1
        ORDER BY profiles.updated_at DESC
      `
    );
  }

  saveFriendProfile(request: SaveFriendProfileRequest): FriendProfile {
    const persona = this.getPersona(request.personaId);

    if (!persona) {
      throw new Error(`Persona not found: ${request.personaId}`);
    }

    const existing = this.getFriendProfile(request.personaId);
    const now = new Date().toISOString();
    const remark =
      request.remark !== undefined
        ? normalizeOptionalText(request.remark)
        : existing?.remark ?? null;
    const avatarDataUrl =
      request.avatarDataUrl !== undefined
        ? normalizeOptionalText(request.avatarDataUrl)
        : existing?.avatarDataUrl ?? null;

    this.database.run(
      `
        INSERT INTO friend_profiles (
          persona_id,
          remark,
          avatar_data_url,
          updated_at
        ) VALUES (?, ?, ?, ?)
        ON CONFLICT(persona_id) DO UPDATE SET
          remark = excluded.remark,
          avatar_data_url = excluded.avatar_data_url,
          updated_at = excluded.updated_at
      `,
      [request.personaId, remark, avatarDataUrl, now]
    );
    this.persist();

    const saved = this.getFriendProfile(request.personaId);

    if (!saved) {
      throw new Error(`Failed to save friend profile for ${request.personaId}`);
    }

    return saved;
  }

  getFriendProfile(personaId: string): FriendProfile | null {
    return (
      this.query<FriendProfile>(
        `
          SELECT
            persona_id AS personaId,
            remark,
            avatar_data_url AS avatarDataUrl,
            updated_at AS updatedAt
          FROM friend_profiles
          WHERE persona_id = ?
          LIMIT 1
        `,
        [personaId]
      )[0] ?? null
    );
  }

  hidePersonaFromChatList(personaId: string): PersonaSummary {
    const existing = this.getPersona(personaId);

    if (!existing) {
      throw new Error(`Persona not found: ${personaId}`);
    }

    const now = new Date().toISOString();
    this.database.run(
      `
        UPDATE personas
        SET
          visible = 0,
          updated_at = ?
        WHERE id = ?
      `,
      [now, personaId]
    );
    this.persist();

    const hidden = this.getPersona(personaId);

    if (!hidden) {
      throw new Error(`Failed to hide friend persona ${personaId}`);
    }

    return hidden;
  }

  restorePersonaToChatList(personaId: string): PersonaSummary {
    const existing = this.getPersona(personaId);

    if (!existing) {
      throw new Error(`Persona not found: ${personaId}`);
    }

    const now = new Date().toISOString();
    this.database.run(
      `
        UPDATE personas
        SET
          visible = 1,
          updated_at = ?
        WHERE id = ?
      `,
      [now, personaId]
    );
    this.persist();

    const restored = this.getPersona(personaId);

    if (!restored) {
      throw new Error(`Failed to restore friend persona ${personaId}`);
    }

    return restored;
  }

  getPersona(personaId: string): PersonaSummary | null {
    return (
      this.query<PersonaSummary>(
        `
          SELECT
            id,
            slug,
            display_name AS displayName,
            description,
            skill_path AS skillPath,
            fidelity_path AS fidelityPath,
            source,
            source_slug AS sourceSlug,
            kind,
            created_at AS createdAt,
            updated_at AS updatedAt
          FROM personas
          WHERE id = ?
          LIMIT 1
        `,
        [personaId]
      )[0] ?? null
    );
  }

  ensureConversationForPersona(
    personaId: string,
    title: string
  ): ConversationSummary {
    const existing = this.getConversationForPersona(personaId);

    if (existing) {
      return existing;
    }

    const now = new Date().toISOString();
    const conversationId = `conversation:${personaId}`;

    this.database.run(
      `
        INSERT INTO conversations (
          id,
          persona_id,
          title,
          created_at,
          updated_at,
          message_count
        ) VALUES (?, ?, ?, ?, ?, 0)
      `,
      [conversationId, personaId, title, now, now]
    );
    this.persist();

    const saved = this.getConversationForPersona(personaId);

    if (!saved) {
      throw new Error(`Failed to save conversation for ${personaId}`);
    }

    return saved;
  }

  getConversationForPersona(personaId: string): ConversationSummary | null {
    const row = this.query<ConversationRow>(
        `
          SELECT
            id,
            persona_id AS personaId,
            title,
            is_pinned AS isPinned,
            created_at AS createdAt,
            updated_at AS updatedAt,
            message_count AS messageCount
          FROM conversations
          WHERE persona_id = ?
          LIMIT 1
        `,
        [personaId]
      )[0];

    return row ? rowToConversationSummary(row) : null;
  }

  listConversations(): ConversationSummary[] {
    return this.query<ConversationRow>(
      `
        SELECT
          conversations.id,
          conversations.persona_id AS personaId,
          conversations.title,
          conversations.is_pinned AS isPinned,
          conversations.created_at AS createdAt,
          conversations.updated_at AS updatedAt,
          conversations.message_count AS messageCount
        FROM conversations
        INNER JOIN personas
          ON personas.id = conversations.persona_id
        WHERE personas.catalog_active = 1
        ORDER BY conversations.is_pinned DESC, conversations.updated_at DESC
      `
    ).map(rowToConversationSummary);
  }

  setConversationPinned(
    conversationId: string,
    isPinned: boolean
  ): ConversationSummary {
    this.database.run(
      "UPDATE conversations SET is_pinned = ? WHERE id = ?",
      [isPinned ? 1 : 0, conversationId]
    );

    if (this.database.getRowsModified() === 0) {
      throw new Error(`Conversation not found: ${conversationId}`);
    }

    this.persist();
    const conversation = this.listConversations().find(
      (candidate) => candidate.id === conversationId
    );

    if (!conversation) {
      throw new Error(`Failed to read pinned conversation: ${conversationId}`);
    }

    return conversation;
  }

  listChatMessages(conversationId: string): RuntimeChatMessage[] {
    return this.query<ChatMessageRow>(
      `
        SELECT
          id,
          role,
          content,
          created_at AS createdAt,
          attachments_json AS attachmentsJson,
          referenced_chat_records_json AS referencedChatRecordsJson
        FROM chat_messages
        WHERE conversation_id = ?
        ORDER BY created_at ASC, rowid ASC
      `,
      [conversationId]
    ).map(rowToRuntimeChatMessage);
  }

  listChatMessagesByConversationId(): Record<string, RuntimeChatMessage[]> {
    const rows = this.query<ChatMessageRow & { conversationId: string }>(
      `
        SELECT
          messages.conversation_id AS conversationId,
          messages.id,
          messages.role,
          messages.content,
          messages.created_at AS createdAt,
          messages.attachments_json AS attachmentsJson,
          messages.referenced_chat_records_json AS referencedChatRecordsJson
        FROM chat_messages AS messages
        INNER JOIN conversations
          ON conversations.id = messages.conversation_id
        INNER JOIN personas
          ON personas.id = conversations.persona_id
        WHERE personas.catalog_active = 1
        ORDER BY messages.created_at ASC, messages.rowid ASC
      `
    );
    const messagesByConversationId: Record<string, RuntimeChatMessage[]> = {};

    for (const row of rows) {
      messagesByConversationId[row.conversationId] = [
        ...(messagesByConversationId[row.conversationId] ?? []),
        rowToRuntimeChatMessage(row)
      ];
    }

    return messagesByConversationId;
  }

  saveChatMessage(
    conversationId: string,
    message: RuntimeChatMessage
  ): RuntimeChatMessage {
    this.database.run(
      `
        INSERT INTO chat_messages (
          id,
          conversation_id,
          role,
          content,
          attachments_json,
          referenced_chat_records_json,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          role = excluded.role,
          content = excluded.content,
          attachments_json = excluded.attachments_json,
          referenced_chat_records_json = excluded.referenced_chat_records_json,
          created_at = excluded.created_at
      `,
      [
        message.id,
        conversationId,
        message.role,
        message.content,
        JSON.stringify(message.attachments ?? []),
        JSON.stringify(message.referencedChatRecords ?? null),
        message.createdAt
      ]
    );
    this.database.run(
      `
        UPDATE conversations
        SET
          updated_at = ?,
          message_count = (
            SELECT COUNT(*)
            FROM chat_messages
            WHERE conversation_id = ?
          )
        WHERE id = ?
      `,
      [message.createdAt, conversationId, conversationId]
    );
    this.persist();

    return message;
  }

  saveFriendDistillation(
    distillation: FriendDistillationSummary
  ): FriendDistillationSummary {
    this.database.run(
      `
        INSERT INTO friend_distillations (
          id,
          contact_username,
          contact_display_name,
          package_id,
          source_material_package_directory,
          runtime,
          status,
          distillation_kind,
          dot_skill_path,
          distiller_skill_path,
          artifact_contract_version,
          generated_skill_directory,
          persona_id,
          skill_path,
          error_message,
          runtime_session_id,
          runtime_progress,
          cancel_requested_at,
          started_at,
          completed_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          contact_username = excluded.contact_username,
          contact_display_name = excluded.contact_display_name,
          package_id = excluded.package_id,
          source_material_package_directory = excluded.source_material_package_directory,
          runtime = excluded.runtime,
          status = excluded.status,
          distillation_kind = excluded.distillation_kind,
          dot_skill_path = excluded.dot_skill_path,
          distiller_skill_path = excluded.distiller_skill_path,
          artifact_contract_version = excluded.artifact_contract_version,
          generated_skill_directory = excluded.generated_skill_directory,
          persona_id = excluded.persona_id,
          skill_path = excluded.skill_path,
          error_message = excluded.error_message,
          runtime_session_id = excluded.runtime_session_id,
          runtime_progress = excluded.runtime_progress,
          cancel_requested_at = excluded.cancel_requested_at,
          started_at = excluded.started_at,
          completed_at = excluded.completed_at,
          updated_at = excluded.updated_at
      `,
      [
        distillation.id,
        distillation.contactUsername,
        distillation.contactDisplayName,
        distillation.packageId,
        distillation.sourceMaterialPackageDirectory,
        distillation.runtime,
        distillation.status,
        distillation.distillationKind,
        distillation.dotSkillPath,
        distillation.distillerSkillPath,
        distillation.artifactContractVersion,
        distillation.generatedSkillDirectory,
        distillation.personaId,
        distillation.skillPath,
        distillation.errorMessage,
        distillation.runtimeSessionId ?? null,
        distillation.runtimeProgress ?? null,
        distillation.cancelRequestedAt ?? null,
        distillation.startedAt,
        distillation.completedAt,
        distillation.updatedAt
      ]
    );
    this.persist();

    const saved = this.getFriendDistillation(distillation.id);

    if (!saved) {
      throw new Error(`Failed to save friend distillation ${distillation.id}`);
    }

    return saved;
  }

  getFriendDistillation(id: string): FriendDistillationSummary | null {
    return this.query<FriendDistillationRow>(
      `
        SELECT
          id,
          contact_username AS contactUsername,
          contact_display_name AS contactDisplayName,
          package_id AS packageId,
          source_material_package_directory AS sourceMaterialPackageDirectory,
          runtime,
          status,
          distillation_kind AS distillationKind,
          dot_skill_path AS dotSkillPath,
          distiller_skill_path AS distillerSkillPath,
          artifact_contract_version AS artifactContractVersion,
          generated_skill_directory AS generatedSkillDirectory,
          persona_id AS personaId,
          skill_path AS skillPath,
          error_message AS errorMessage,
          runtime_session_id AS runtimeSessionId,
          runtime_progress AS runtimeProgress,
          cancel_requested_at AS cancelRequestedAt,
          started_at AS startedAt,
          completed_at AS completedAt,
          updated_at AS updatedAt
        FROM friend_distillations
        WHERE id = ?
        LIMIT 1
      `,
      [id]
    ).map(rowToFriendDistillationSummary)[0] ?? null;
  }

  listFriendDistillations(): FriendDistillationSummary[] {
    return this.query<FriendDistillationRow>(
      `
        SELECT
          id,
          contact_username AS contactUsername,
          contact_display_name AS contactDisplayName,
          package_id AS packageId,
          source_material_package_directory AS sourceMaterialPackageDirectory,
          runtime,
          status,
          distillation_kind AS distillationKind,
          dot_skill_path AS dotSkillPath,
          distiller_skill_path AS distillerSkillPath,
          artifact_contract_version AS artifactContractVersion,
          generated_skill_directory AS generatedSkillDirectory,
          persona_id AS personaId,
          skill_path AS skillPath,
          error_message AS errorMessage,
          runtime_session_id AS runtimeSessionId,
          runtime_progress AS runtimeProgress,
          cancel_requested_at AS cancelRequestedAt,
          started_at AS startedAt,
          completed_at AS completedAt,
          updated_at AS updatedAt
        FROM friend_distillations
        ORDER BY updated_at DESC
      `
    ).map(rowToFriendDistillationSummary);
  }

  listRunnableFriendDistillations(): FriendDistillationSummary[] {
    return this.query<FriendDistillationRow>(
      `
        SELECT
          id,
          contact_username AS contactUsername,
          contact_display_name AS contactDisplayName,
          package_id AS packageId,
          source_material_package_directory AS sourceMaterialPackageDirectory,
          runtime,
          status,
          distillation_kind AS distillationKind,
          dot_skill_path AS dotSkillPath,
          distiller_skill_path AS distillerSkillPath,
          artifact_contract_version AS artifactContractVersion,
          generated_skill_directory AS generatedSkillDirectory,
          persona_id AS personaId,
          skill_path AS skillPath,
          error_message AS errorMessage,
          runtime_session_id AS runtimeSessionId,
          runtime_progress AS runtimeProgress,
          cancel_requested_at AS cancelRequestedAt,
          started_at AS startedAt,
          completed_at AS completedAt,
          updated_at AS updatedAt
        FROM friend_distillations
        WHERE status IN ('queued', 'extracting', 'distilling')
          AND id LIKE 'friend-distillation-job:%'
        ORDER BY started_at ASC, updated_at ASC, id ASC
      `
    ).map(rowToFriendDistillationSummary);
  }

  getWeChatConnectorState(): WeChatConnectorState {
    const row = this.query<WeChatConnectorStateRow>(
      `
        SELECT
          connector_id AS connectorId,
          executable_path AS executablePath,
          version,
          availability_status AS availabilityStatus,
          availability_message AS availabilityMessage,
          availability_updated_at AS availabilityUpdatedAt,
          initialization_status AS initializationStatus,
          initialization_message AS initializationMessage,
          initialization_updated_at AS initializationUpdatedAt,
          contacts_status AS contactsStatus,
          contacts_message AS contactsMessage,
          contacts_updated_at AS contactsUpdatedAt,
          messages_status AS messagesStatus,
          messages_message AS messagesMessage,
          messages_updated_at AS messagesUpdatedAt,
          updated_at AS updatedAt
        FROM wechat_connector_state
        WHERE connector_id = 'wx-cli'
        LIMIT 1
      `
    )[0];

    if (!row) {
      return createDefaultWeChatConnectorState();
    }

    return {
      connectorId: "wx-cli",
      displayName: "wx-cli",
      executablePath: row.executablePath,
      version: row.version,
      availability: makeStep(
        row.availabilityStatus,
        row.availabilityMessage,
        row.availabilityUpdatedAt
      ),
      initialization: makeStep(
        row.initializationStatus,
        row.initializationMessage,
        row.initializationUpdatedAt
      ),
      contacts: makeStep(
        row.contactsStatus,
        row.contactsMessage,
        row.contactsUpdatedAt
      ),
      messages: makeStep(
        row.messagesStatus,
        row.messagesMessage,
        row.messagesUpdatedAt
      ),
      updatedAt: row.updatedAt
    };
  }

  saveWeChatConnectorState(state: WeChatConnectorState): WeChatConnectorState {
    const updatedAt = state.updatedAt ?? new Date().toISOString();

    this.database.run(
      `
        INSERT INTO wechat_connector_state (
          connector_id,
          executable_path,
          version,
          availability_status,
          availability_message,
          availability_updated_at,
          initialization_status,
          initialization_message,
          initialization_updated_at,
          contacts_status,
          contacts_message,
          contacts_updated_at,
          messages_status,
          messages_message,
          messages_updated_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(connector_id) DO UPDATE SET
          executable_path = excluded.executable_path,
          version = excluded.version,
          availability_status = excluded.availability_status,
          availability_message = excluded.availability_message,
          availability_updated_at = excluded.availability_updated_at,
          initialization_status = excluded.initialization_status,
          initialization_message = excluded.initialization_message,
          initialization_updated_at = excluded.initialization_updated_at,
          contacts_status = excluded.contacts_status,
          contacts_message = excluded.contacts_message,
          contacts_updated_at = excluded.contacts_updated_at,
          messages_status = excluded.messages_status,
          messages_message = excluded.messages_message,
          messages_updated_at = excluded.messages_updated_at,
          updated_at = excluded.updated_at
      `,
      [
        state.connectorId,
        state.executablePath,
        state.version,
        state.availability.status,
        state.availability.message,
        state.availability.updatedAt,
        state.initialization.status,
        state.initialization.message,
        state.initialization.updatedAt,
        state.contacts.status,
        state.contacts.message,
        state.contacts.updatedAt,
        state.messages.status,
        state.messages.message,
        state.messages.updatedAt,
        updatedAt
      ]
    );
    this.persist();

    return this.getWeChatConnectorState();
  }

  upsertWeChatContacts(
    contacts: CacheWeChatContactInput[]
  ): WeChatContactSummary[] {
    const now = new Date().toISOString();

    this.database.run("BEGIN TRANSACTION");
    try {
      for (const contact of contacts) {
        this.database.run(
          `
            INSERT INTO wechat_contacts (
              id,
              username,
              display_name,
              normalized_search,
              is_group,
              source,
              raw_json,
              last_seen_at,
              updated_at
            ) VALUES (?, ?, ?, ?, ?, 'wx-cli', ?, ?, ?)
            ON CONFLICT(username) DO UPDATE SET
              display_name = excluded.display_name,
              normalized_search = excluded.normalized_search,
              is_group = excluded.is_group,
              source = excluded.source,
              raw_json = excluded.raw_json,
              last_seen_at = excluded.last_seen_at,
              updated_at = excluded.updated_at
          `,
          [
            makeWeChatContactId(contact.username),
            contact.username,
            contact.displayName,
            normalizeSearchText(
              contact.username,
              contact.displayName,
              ...extractWeChatContactSearchParts(contact.raw)
            ),
            contact.isGroup ? 1 : 0,
            JSON.stringify(contact.raw),
            now,
            now
          ]
        );
      }
      this.database.run("COMMIT");
    } catch (error) {
      this.database.run("ROLLBACK");
      throw error;
    }

    this.persist();
    return this.listWeChatContacts();
  }

  upsertWeChatContactAvatars(
    avatars: CacheWeChatContactAvatarInput[]
  ): WeChatContactSummary[] {
    if (avatars.length === 0) {
      return this.listWeChatContacts();
    }

    const now = new Date().toISOString();

    this.database.run("BEGIN TRANSACTION");
    try {
      for (const avatar of avatars) {
        this.database.run(
          `
            UPDATE wechat_contacts
            SET
              avatar_file_path = ?,
              avatar_media_type = ?,
              avatar_source_md5 = ?,
              avatar_source_updated_at = ?,
              avatar_updated_at = ?,
              updated_at = ?
            WHERE username = ?
          `,
          [
            avatar.filePath,
            avatar.mediaType,
            avatar.sourceMd5,
            avatar.sourceUpdatedAt,
            now,
            now,
            avatar.username
          ]
        );
        if (this.database.getRowsModified() === 0) {
          throw new Error(`WeChat contact not found for avatar cache: ${avatar.username}`);
        }
      }
      this.database.run("COMMIT");
    } catch (error) {
      this.database.run("ROLLBACK");
      throw error;
    }

    this.persist();
    return this.listWeChatContacts();
  }

  listWeChatContacts(query = ""): WeChatContactSummary[] {
    const normalizedQuery = normalizeSearchText(query);
    const whereClause =
      normalizedQuery.length > 0
        ? "WHERE normalized_search LIKE ? OR username LIKE ?"
        : "";
    const params =
      normalizedQuery.length > 0
        ? [`%${normalizedQuery}%`, `%${normalizedQuery}%`]
        : [];

    return this.query<WeChatContactSummaryRow>(
      `
        SELECT
          contacts.id,
          contacts.username,
          contacts.display_name AS displayName,
          contacts.normalized_search AS searchText,
          contacts.avatar_file_path AS avatarFilePath,
          contacts.is_group AS isGroup,
          contacts.source,
          contacts.last_seen_at AS lastSeenAt,
          contacts.updated_at AS updatedAt,
          COALESCE(conversations.message_count, 0) AS messageCount,
          (
            SELECT MAX(messages.timestamp)
            FROM wechat_messages messages
            WHERE messages.contact_username = contacts.username
          ) AS lastMessageAt,
          (
            SELECT messages.content
            FROM wechat_messages messages
            WHERE messages.contact_username = contacts.username
            ORDER BY
              CASE WHEN messages.timestamp IS NULL THEN 1 ELSE 0 END ASC,
              messages.timestamp DESC,
              messages.updated_at DESC
            LIMIT 1
          ) AS lastMessagePreview
        FROM wechat_contacts contacts
        LEFT JOIN wechat_conversations conversations
          ON conversations.contact_username = contacts.username
        ${whereClause}
        ORDER BY contacts.display_name COLLATE NOCASE ASC
      `,
      params
    ).map(rowToWeChatContactSummary);
  }

  getWeChatContact(username: string): WeChatContactSummary | null {
    return this.listWeChatContacts(username).find(
      (contact) => contact.username === username
    ) ?? null;
  }

  upsertWeChatMessages(
    contactUsername: string,
    messages: CacheWeChatMessageInput[]
  ): WeChatMessageSummary[] {
    const contact = this.getWeChatContact(contactUsername);

    if (!contact) {
      throw new Error(`WeChat contact not found: ${contactUsername}`);
    }

    const now = new Date().toISOString();
    const conversationId = makeWeChatConversationId(contact.username);

    this.database.run("BEGIN TRANSACTION");
    try {
      this.database.run(
        `
          INSERT INTO wechat_conversations (
            id,
            contact_username,
            title,
            is_group,
            source,
            raw_json,
            message_count,
            updated_at
          ) VALUES (?, ?, ?, ?, 'wx-cli', ?, 0, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            is_group = excluded.is_group,
            source = excluded.source,
            raw_json = excluded.raw_json,
            updated_at = excluded.updated_at
        `,
        [
          conversationId,
          contact.username,
          contact.displayName,
          contact.isGroup ? 1 : 0,
          JSON.stringify({
            username: contact.username,
            displayName: contact.displayName
          }),
          now
        ]
      );

      messages.forEach((message, index) => {
        this.database.run(
          `
            INSERT INTO wechat_messages (
              id,
              conversation_id,
              contact_username,
              local_id,
              sender_name,
              content,
              message_type,
              timestamp,
              time_text,
              source,
              raw_json,
              created_at,
              updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'wx-cli', ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              sender_name = excluded.sender_name,
              content = excluded.content,
              message_type = excluded.message_type,
              timestamp = excluded.timestamp,
              time_text = excluded.time_text,
              source = excluded.source,
              raw_json = excluded.raw_json,
              updated_at = excluded.updated_at
          `,
          [
            makeWeChatMessageId(conversationId, message, index),
            conversationId,
            contact.username,
            message.localId,
            message.senderName,
            message.content,
            message.messageType,
            message.timestamp,
            message.timeText,
            JSON.stringify(message.raw),
            now,
            now
          ]
        );
      });

      this.database.run(
        `
          UPDATE wechat_conversations
          SET
            message_count = (
              SELECT COUNT(*)
              FROM wechat_messages
              WHERE conversation_id = ?
            ),
            updated_at = ?
          WHERE id = ?
        `,
        [conversationId, now, conversationId]
      );
      this.database.run("COMMIT");
    } catch (error) {
      this.database.run("ROLLBACK");
      throw error;
    }

    this.persist();
    return this.listWeChatMessages(contact.username);
  }

  listWeChatMessages(contactUsername: string): WeChatMessageSummary[] {
    return this.query<WeChatMessageSummary>(
      `
        SELECT
          id,
          conversation_id AS conversationId,
          contact_username AS contactUsername,
          local_id AS localId,
          sender_name AS senderName,
          content,
          message_type AS messageType,
          timestamp,
          time_text AS timeText,
          source,
          created_at AS createdAt,
          updated_at AS updatedAt
        FROM wechat_messages
        WHERE contact_username = ?
        ORDER BY
          CASE WHEN timestamp IS NULL THEN 1 ELSE 0 END ASC,
          timestamp ASC,
          id ASC
      `,
      [contactUsername]
    );
  }

  listAnalysisTargets(query = ""): AnalysisTargetSummary[] {
    return this.listWeChatContacts(query).map((contact) => ({
      id: contact.id,
      username: contact.username,
      displayName: contact.displayName,
      targetType: contact.isGroup ? "group" : "friend",
      avatarUrl: contact.avatarUrl,
      source: contact.source,
      searchText: contact.searchText,
      messageCount: contact.messageCount,
      lastMessageAt: contact.lastMessageAt,
      lastMessagePreview: contact.lastMessagePreview,
      updatedAt: contact.updatedAt
    }));
  }

  saveAnalysisRun(run: AnalysisRunSummary): AnalysisRunSummary {
    this.database.run(
      `
        INSERT INTO analysis_runs (
          id,
          runtime,
          status,
          targets_json,
          analysis_skill_id,
          analysis_skill_name,
          analysis_skill_source,
          analysis_skill_path,
          free_instruction,
          source_package_id,
          source_package_directory,
          source_message_count,
          source_summary,
          result_text,
          error_message,
          runtime_session_id,
          started_at,
          completed_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          runtime = excluded.runtime,
          status = excluded.status,
          targets_json = excluded.targets_json,
          analysis_skill_id = excluded.analysis_skill_id,
          analysis_skill_name = excluded.analysis_skill_name,
          analysis_skill_source = excluded.analysis_skill_source,
          analysis_skill_path = excluded.analysis_skill_path,
          free_instruction = excluded.free_instruction,
          source_package_id = excluded.source_package_id,
          source_package_directory = excluded.source_package_directory,
          source_message_count = excluded.source_message_count,
          source_summary = excluded.source_summary,
          result_text = excluded.result_text,
          error_message = excluded.error_message,
          runtime_session_id = excluded.runtime_session_id,
          started_at = excluded.started_at,
          completed_at = excluded.completed_at,
          updated_at = excluded.updated_at
      `,
      [
        run.id,
        run.runtime,
        run.status,
        JSON.stringify(run.targets),
        run.analysisSkillId,
        run.analysisSkillName,
        run.analysisSkillSource,
        run.analysisSkillPath,
        run.freeInstruction,
        run.sourcePackageId,
        run.sourcePackageDirectory,
        run.sourceMessageCount,
        run.sourceSummary,
        run.resultText,
        run.errorMessage,
        run.runtimeSessionId ?? null,
        run.startedAt,
        run.completedAt,
        run.updatedAt
      ]
    );
    this.persist();

    const saved = this.getAnalysisRun(run.id);

    if (!saved) {
      throw new Error(`Failed to save analysis run ${run.id}`);
    }

    return saved;
  }

  getAnalysisRun(id: string): AnalysisRunSummary | null {
    return this.query<AnalysisRunRow>(
      `
        SELECT
          id,
          runtime,
          status,
          targets_json AS targetsJson,
          analysis_skill_id AS analysisSkillId,
          analysis_skill_name AS analysisSkillName,
          analysis_skill_source AS analysisSkillSource,
          analysis_skill_path AS analysisSkillPath,
          free_instruction AS freeInstruction,
          source_package_id AS sourcePackageId,
          source_package_directory AS sourcePackageDirectory,
          source_message_count AS sourceMessageCount,
          source_summary AS sourceSummary,
          result_text AS resultText,
          error_message AS errorMessage,
          runtime_session_id AS runtimeSessionId,
          started_at AS startedAt,
          completed_at AS completedAt,
          updated_at AS updatedAt
        FROM analysis_runs
        WHERE id = ?
        LIMIT 1
      `,
      [id]
    ).map(rowToAnalysisRunSummary)[0] ?? null;
  }

  listAnalysisRuns(): AnalysisRunSummary[] {
    return this.query<AnalysisRunRow>(
      `
        SELECT
          id,
          runtime,
          status,
          targets_json AS targetsJson,
          analysis_skill_id AS analysisSkillId,
          analysis_skill_name AS analysisSkillName,
          analysis_skill_source AS analysisSkillSource,
          analysis_skill_path AS analysisSkillPath,
          free_instruction AS freeInstruction,
          source_package_id AS sourcePackageId,
          source_package_directory AS sourcePackageDirectory,
          source_message_count AS sourceMessageCount,
          source_summary AS sourceSummary,
          result_text AS resultText,
          error_message AS errorMessage,
          runtime_session_id AS runtimeSessionId,
          started_at AS startedAt,
          completed_at AS completedAt,
          updated_at AS updatedAt
        FROM analysis_runs
        ORDER BY updated_at DESC
      `
    ).map(rowToAnalysisRunSummary);
  }

  deleteAnalysisRun(id: string): boolean {
    const existing = this.getAnalysisRun(id);

    if (!existing) {
      return false;
    }

    this.database.run("DELETE FROM analysis_runs WHERE id = ?", [id]);
    this.persist();

    return true;
  }

  setLastOpenPersonaId(personaId: string): void {
    this.database.run(
      `
        INSERT INTO app_state (key, value)
        VALUES ('lastOpenPersonaId', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `,
      [personaId]
    );
    this.persist();
  }

  getLastOpenPersonaId(): string | null {
    const row = this.query<{ value: string }>(
      "SELECT value FROM app_state WHERE key = 'lastOpenPersonaId' LIMIT 1"
    )[0];

    return row?.value ?? null;
  }

  getAppSettings(): AppSettings {
    const row = this.query<{ value: string }>(
      "SELECT value FROM app_state WHERE key = ? LIMIT 1",
      [SETTINGS_STATE_KEY]
    )[0];

    if (!row?.value) {
      return createDefaultAppSettings();
    }

    try {
      return normalizeAppSettings(JSON.parse(row.value));
    } catch {
      return createDefaultAppSettings();
    }
  }

  saveAppSettings(request: SaveAppSettingsRequest): AppSettings {
    const current = this.getAppSettings();
    const now = new Date().toISOString();
    const settings: AppSettings = {
      selectedRuntime: request.selectedRuntime ?? current.selectedRuntime,
      runtimes: {
        codex: {
          command:
            cleanCommand(request.runtimes?.codex?.command) ??
            current.runtimes.codex.command
        },
        "claude-code": {
          command:
            cleanCommand(request.runtimes?.["claude-code"]?.command) ??
            current.runtimes["claude-code"].command
        }
      },
      weChat: {
        executablePath:
          request.weChat && "executablePath" in request.weChat
            ? cleanOptionalPath(request.weChat.executablePath)
            : current.weChat.executablePath
      },
      updatedAt: now
    };

    this.database.run(
      `
        INSERT INTO app_state (key, value)
        VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `,
      [SETTINGS_STATE_KEY, JSON.stringify(settings)]
    );
    this.persist();

    return settings;
  }

  getRuntimeSession(
    personaId: string,
    runtime: RuntimeKind
  ): RuntimeSessionRecord | null {
    const row = this.query<RuntimeSessionRecord>(
      `
        SELECT
          persona_id AS personaId,
          runtime,
          session_id AS sessionId,
          created_at AS createdAt,
          updated_at AS updatedAt
        FROM runtime_sessions
        WHERE persona_id = ? AND runtime = ?
        LIMIT 1
      `,
      [personaId, runtime]
    )[0];

    return row ?? null;
  }

  upsertRuntimeSession(
    personaId: string,
    runtime: RuntimeKind,
    sessionId: string
  ): RuntimeSessionRecord {
    const existing = this.getRuntimeSession(personaId, runtime);
    const now = new Date().toISOString();
    const createdAt = existing?.createdAt ?? now;

    this.database.run(
      `
        INSERT INTO runtime_sessions (
          persona_id,
          runtime,
          session_id,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(persona_id, runtime) DO UPDATE SET
          session_id = excluded.session_id,
          updated_at = excluded.updated_at
      `,
      [personaId, runtime, sessionId, createdAt, now]
    );
    this.persist();

    const saved = this.getRuntimeSession(personaId, runtime);

    if (!saved) {
      throw new Error(`Failed to save runtime session for ${personaId}.`);
    }

    return saved;
  }

  close(): void {
    this.persist();
    this.database.close();
  }

  private ensureSchema(): void {
    this.database.run(`
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS personas (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL,
        display_name TEXT NOT NULL,
        description TEXT NOT NULL,
        skill_path TEXT NOT NULL,
        fidelity_path TEXT,
        source TEXT NOT NULL,
        source_slug TEXT NOT NULL,
        kind TEXT NOT NULL CHECK(kind IN ('built-in', 'generated')),
        visible INTEGER NOT NULL DEFAULT 1,
        catalog_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS friend_profiles (
        persona_id TEXT PRIMARY KEY REFERENCES personas(id),
        remark TEXT,
        avatar_data_url TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        persona_id TEXT NOT NULL REFERENCES personas(id),
        title TEXT NOT NULL,
        is_pinned INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        message_count INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS app_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS runtime_sessions (
        persona_id TEXT NOT NULL REFERENCES personas(id),
        runtime TEXT NOT NULL,
        session_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (persona_id, runtime)
      );

      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id),
        role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
        content TEXT NOT NULL,
        attachments_json TEXT NOT NULL DEFAULT '[]',
        referenced_chat_records_json TEXT NOT NULL DEFAULT 'null',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS wechat_connector_state (
        connector_id TEXT PRIMARY KEY,
        executable_path TEXT,
        version TEXT,
        availability_status TEXT NOT NULL,
        availability_message TEXT,
        availability_updated_at TEXT,
        initialization_status TEXT NOT NULL,
        initialization_message TEXT,
        initialization_updated_at TEXT,
        contacts_status TEXT NOT NULL,
        contacts_message TEXT,
        contacts_updated_at TEXT,
        messages_status TEXT NOT NULL,
        messages_message TEXT,
        messages_updated_at TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS wechat_contacts (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        normalized_search TEXT NOT NULL,
        is_group INTEGER NOT NULL DEFAULT 0,
        source TEXT NOT NULL,
        raw_json TEXT NOT NULL,
        avatar_file_path TEXT,
        avatar_media_type TEXT,
        avatar_source_md5 TEXT,
        avatar_source_updated_at INTEGER,
        avatar_updated_at TEXT,
        last_seen_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS wechat_conversations (
        id TEXT PRIMARY KEY,
        contact_username TEXT NOT NULL REFERENCES wechat_contacts(username),
        title TEXT NOT NULL,
        is_group INTEGER NOT NULL DEFAULT 0,
        source TEXT NOT NULL,
        raw_json TEXT NOT NULL,
        message_count INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS wechat_messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES wechat_conversations(id),
        contact_username TEXT NOT NULL REFERENCES wechat_contacts(username),
        local_id TEXT,
        sender_name TEXT NOT NULL,
        content TEXT NOT NULL,
        message_type TEXT NOT NULL,
        timestamp INTEGER,
        time_text TEXT,
        source TEXT NOT NULL,
        raw_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      ${ANALYSIS_RUNS_TABLE_SQL}

      CREATE INDEX IF NOT EXISTS idx_conversations_persona_id
        ON conversations(persona_id);

      CREATE INDEX IF NOT EXISTS idx_runtime_sessions_session_id
        ON runtime_sessions(session_id);

      CREATE INDEX IF NOT EXISTS idx_chat_messages_conversation_created_at
        ON chat_messages(conversation_id, created_at);

      CREATE INDEX IF NOT EXISTS idx_wechat_contacts_search
        ON wechat_contacts(normalized_search);

      CREATE INDEX IF NOT EXISTS idx_wechat_conversations_contact_username
        ON wechat_conversations(contact_username);

      CREATE INDEX IF NOT EXISTS idx_wechat_messages_contact_username
        ON wechat_messages(contact_username);

      CREATE INDEX IF NOT EXISTS idx_wechat_messages_conversation_timestamp
        ON wechat_messages(conversation_id, timestamp);

      CREATE INDEX IF NOT EXISTS idx_analysis_runs_status_updated_at
        ON analysis_runs(status, updated_at);

    `);
    this.ensurePersonasSchema();
    this.ensureConversationsSchema();
    this.ensureChatMessagesSchema();
    this.ensureWeChatContactsSchema();
    this.ensureFriendDistillationsSchema();
  }

  private ensureConversationsSchema(): void {
    const columns = new Set(
      this.query<{ name: string }>("PRAGMA table_info(conversations)").map(
        (column) => column.name
      )
    );

    if (!columns.has("is_pinned")) {
      this.database.run(
        "ALTER TABLE conversations ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0"
      );
    }
  }

  private ensureChatMessagesSchema(): void {
    const columns = new Set(
      this.query<{ name: string }>("PRAGMA table_info(chat_messages)").map(
        (column) => column.name
      )
    );

    if (!columns.has("referenced_chat_records_json")) {
      this.database.run(
        "ALTER TABLE chat_messages ADD COLUMN referenced_chat_records_json TEXT NOT NULL DEFAULT 'null'"
      );
    }
  }

  private ensurePersonasSchema(): void {
    const columns = new Set(
      this.query<{ name: string }>("PRAGMA table_info(personas)").map(
        (column) => column.name
      )
    );

    if (!columns.has("catalog_active")) {
      this.database.run(
        "ALTER TABLE personas ADD COLUMN catalog_active INTEGER NOT NULL DEFAULT 1"
      );
    }
  }

  private ensureWeChatContactsSchema(): void {
    const columns = new Set(
      this.query<{ name: string }>("PRAGMA table_info(wechat_contacts)").map(
        (column) => column.name
      )
    );
    const additions: Array<[string, string]> = [
      ["avatar_file_path", "avatar_file_path TEXT"],
      ["avatar_media_type", "avatar_media_type TEXT"],
      ["avatar_source_md5", "avatar_source_md5 TEXT"],
      ["avatar_source_updated_at", "avatar_source_updated_at INTEGER"],
      ["avatar_updated_at", "avatar_updated_at TEXT"]
    ];

    for (const [column, definition] of additions) {
      if (!columns.has(column)) {
        this.database.run(`ALTER TABLE wechat_contacts ADD COLUMN ${definition}`);
      }
    }
  }

  private ensureFriendDistillationsSchema(): void {
    this.database.run(FRIEND_DISTILLATIONS_TABLE_SQL);

    const table = this.query<{ sql: string }>(
      `
        SELECT sql
        FROM sqlite_master
        WHERE type = 'table' AND name = 'friend_distillations'
        LIMIT 1
      `
    )[0];
    const tableSql = table?.sql ?? "";
    const needsMigration =
      !tableSql.includes("'queued'") ||
      !tableSql.includes("'cancelled'") ||
      !tableSql.includes("runtime_session_id") ||
      !tableSql.includes("runtime_progress") ||
      !tableSql.includes("cancel_requested_at") ||
      !tableSql.includes("distillation_kind") ||
      !tableSql.includes("distiller_skill_path") ||
      !tableSql.includes("artifact_contract_version") ||
      tableSql.includes("package_id TEXT NOT NULL") ||
      tableSql.includes("source_material_package_directory TEXT NOT NULL") ||
      tableSql.includes("generated_skill_directory TEXT NOT NULL");

    if (needsMigration) {
      this.database.run("BEGIN TRANSACTION");
      try {
        this.database.run(
          "ALTER TABLE friend_distillations RENAME TO friend_distillations_legacy"
        );
        this.database.run(FRIEND_DISTILLATIONS_TABLE_SQL);
        this.database.run(`
          INSERT INTO friend_distillations (
            id,
            contact_username,
            contact_display_name,
            package_id,
            source_material_package_directory,
            runtime,
            status,
            distillation_kind,
            dot_skill_path,
            distiller_skill_path,
            artifact_contract_version,
            generated_skill_directory,
            persona_id,
            skill_path,
            error_message,
            runtime_session_id,
            runtime_progress,
            cancel_requested_at,
            started_at,
            completed_at,
            updated_at
          )
          SELECT
            id,
            contact_username,
            contact_display_name,
            package_id,
            source_material_package_directory,
            runtime,
            status,
            'friend',
            dot_skill_path,
            dot_skill_path,
            'legacy-dot-skill-relationship',
            generated_skill_directory,
            persona_id,
            skill_path,
            error_message,
            NULL,
            NULL,
            NULL,
            started_at,
            completed_at,
            updated_at
          FROM friend_distillations_legacy
        `);
        this.database.run("DROP TABLE friend_distillations_legacy");
        this.database.run("COMMIT");
      } catch (error) {
        this.database.run("ROLLBACK");
        throw error;
      }
    }

    this.database.run(`
      CREATE INDEX IF NOT EXISTS idx_friend_distillations_contact_username
        ON friend_distillations(contact_username);

      CREATE INDEX IF NOT EXISTS idx_friend_distillations_runnable
        ON friend_distillations(status, started_at, updated_at);
    `);
  }

  private query<T>(sql: string, params: unknown[] = []): T[] {
    const result = this.database.exec(sql, params as never[]) as QueryExecResult[];
    const firstResult = result[0];

    if (!firstResult) {
      return [];
    }

    return firstResult.values.map((values) =>
      Object.fromEntries(
        firstResult.columns.map((column, index) => [column, values[index] ?? null])
      )
    ) as T[];
  }

  private persist(): void {
    writeFileSync(this.dbPath, Buffer.from(this.database.export()));
  }
}

interface WeChatConnectorStateRow {
  connectorId: string;
  executablePath: string | null;
  version: string | null;
  availabilityStatus: ConnectorStepState["status"];
  availabilityMessage: string | null;
  availabilityUpdatedAt: string | null;
  initializationStatus: ConnectorStepState["status"];
  initializationMessage: string | null;
  initializationUpdatedAt: string | null;
  contactsStatus: ConnectorStepState["status"];
  contactsMessage: string | null;
  contactsUpdatedAt: string | null;
  messagesStatus: ConnectorStepState["status"];
  messagesMessage: string | null;
  messagesUpdatedAt: string | null;
  updatedAt: string;
}

interface ChatMessageRow {
  id: string;
  role: RuntimeChatMessage["role"];
  content: string;
  createdAt: string;
  attachmentsJson: string;
  referencedChatRecordsJson: string;
}

interface WeChatContactSummaryRow {
  id: string;
  username: string;
  displayName: string;
  searchText: string;
  avatarFilePath: string | null;
  isGroup: number;
  source: "wx-cli";
  lastSeenAt: string;
  updatedAt: string;
  messageCount: number;
  lastMessageAt: number | null;
  lastMessagePreview: string | null;
}

interface FriendDistillationRow {
  id: string;
  contactUsername: string;
  contactDisplayName: string;
  packageId: string | null;
  sourceMaterialPackageDirectory: string | null;
  runtime: FriendDistillationSummary["runtime"];
  status: FriendDistillationSummary["status"];
  distillationKind: FriendDistillationSummary["distillationKind"];
  dotSkillPath: string;
  distillerSkillPath: string | null;
  artifactContractVersion: string;
  generatedSkillDirectory: string | null;
  personaId: string | null;
  skillPath: string | null;
  errorMessage: string | null;
  runtimeSessionId: string | null;
  runtimeProgress: string | null;
  cancelRequestedAt: string | null;
  startedAt: string;
  completedAt: string | null;
  updatedAt: string;
}

interface AnalysisRunRow {
  id: string;
  runtime: AnalysisRunSummary["runtime"];
  status: AnalysisRunSummary["status"];
  targetsJson: string;
  analysisSkillId: string | null;
  analysisSkillName: string | null;
  analysisSkillSource: AnalysisSkillSource | null;
  analysisSkillPath: string | null;
  freeInstruction: string | null;
  sourcePackageId: string | null;
  sourcePackageDirectory: string | null;
  sourceMessageCount: number;
  sourceSummary: string | null;
  resultText: string | null;
  errorMessage: string | null;
  runtimeSessionId: string | null;
  startedAt: string;
  completedAt: string | null;
  updatedAt: string;
}

export function createDefaultWeChatConnectorState(): WeChatConnectorState {
  return {
    connectorId: "wx-cli",
    displayName: "wx-cli",
    executablePath: null,
    version: null,
    availability: makeStep("idle", null, null),
    initialization: makeStep("idle", null, null),
    contacts: makeStep("idle", null, null),
    messages: makeStep("idle", null, null),
    updatedAt: null
  };
}

export function createDefaultAppSettings(): AppSettings {
  return {
    selectedRuntime: "codex",
    runtimes: {
      codex: {
        command: process.env.MINDMIRROR_CODEX_COMMAND ?? "codex"
      },
      "claude-code": {
        command: process.env.MINDMIRROR_CLAUDE_CODE_COMMAND ?? "claude"
      }
    },
    weChat: {
      executablePath: cleanOptionalPath(process.env.MINDMIRROR_WX_CLI_PATH)
    },
    updatedAt: null
  };
}

function normalizeAppSettings(value: unknown): AppSettings {
  const defaults = createDefaultAppSettings();

  if (!isRecord(value)) {
    return defaults;
  }

  const selectedRuntime =
    value.selectedRuntime === "codex" || value.selectedRuntime === "claude-code"
      ? value.selectedRuntime
      : defaults.selectedRuntime;
  const runtimes = isRecord(value.runtimes) ? value.runtimes : {};
  const codexRuntime = isRecord(runtimes.codex) ? runtimes.codex : {};
  const claudeRuntime = isRecord(runtimes["claude-code"])
    ? runtimes["claude-code"]
    : {};
  const weChat = isRecord(value.weChat) ? value.weChat : {};

  return {
    selectedRuntime,
    runtimes: {
      codex: {
        command:
          cleanCommand(codexRuntime.command) ?? defaults.runtimes.codex.command
      },
      "claude-code": {
        command:
          cleanCommand(claudeRuntime.command) ??
          defaults.runtimes["claude-code"].command
      }
    },
    weChat: {
      executablePath:
        "executablePath" in weChat
          ? cleanOptionalPath(weChat.executablePath)
          : defaults.weChat.executablePath
    },
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : null
  };
}

function cleanCommand(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function cleanOptionalPath(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeOptionalText(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function makeStep(
  status: ConnectorStepState["status"],
  message: string | null,
  updatedAt: string | null
): ConnectorStepState {
  return {
    status,
    message,
    updatedAt
  };
}

function rowToConversationSummary(row: ConversationRow): ConversationSummary {
  return {
    ...row,
    isPinned: row.isPinned === 1
  };
}

function rowToWeChatContactSummary(
  row: WeChatContactSummaryRow
): WeChatContactSummary {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    searchText: row.searchText,
    avatarUrl: row.avatarFilePath
      ? makeWeChatContactAvatarUrl(row.avatarFilePath)
      : null,
    isGroup: row.isGroup === 1,
    source: row.source,
    lastSeenAt: row.lastSeenAt,
    updatedAt: row.updatedAt,
    messageCount: row.messageCount,
    lastMessageAt: row.lastMessageAt,
    lastMessagePreview: row.lastMessagePreview
  };
}

function rowToRuntimeChatMessage(row: ChatMessageRow): RuntimeChatMessage {
  const attachments = parseChatAttachments(row.attachmentsJson);
  const referencedChatRecords = parseReferencedChatRecords(
    row.referencedChatRecordsJson
  );

  return {
    id: row.id,
    role: row.role,
    content: row.content,
    createdAt: row.createdAt,
    ...(attachments.length > 0 ? { attachments } : {}),
    ...(referencedChatRecords ? { referencedChatRecords } : {})
  };
}

function rowToFriendDistillationSummary(
  row: FriendDistillationRow
): FriendDistillationSummary {
  return {
    id: row.id,
    contactUsername: row.contactUsername,
    contactDisplayName: row.contactDisplayName,
    packageId: row.packageId,
    sourceMaterialPackageDirectory: row.sourceMaterialPackageDirectory,
    runtime: row.runtime,
    status: row.status,
    distillationKind: row.distillationKind ?? "friend",
    dotSkillPath: row.dotSkillPath,
    distillerSkillPath: row.distillerSkillPath ?? row.dotSkillPath,
    artifactContractVersion:
      row.artifactContractVersion ?? "legacy-dot-skill-relationship",
    generatedSkillDirectory: row.generatedSkillDirectory,
    personaId: row.personaId,
    skillPath: row.skillPath,
    errorMessage: row.errorMessage,
    runtimeSessionId: row.runtimeSessionId,
    runtimeProgress: row.runtimeProgress,
    cancelRequestedAt: row.cancelRequestedAt,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    updatedAt: row.updatedAt
  };
}

function rowToAnalysisRunSummary(row: AnalysisRunRow): AnalysisRunSummary {
  return {
    id: row.id,
    runtime: row.runtime,
    status: row.status,
    targets: parseAnalysisTargets(row.targetsJson),
    analysisSkillId: row.analysisSkillId,
    analysisSkillName: row.analysisSkillName,
    analysisSkillSource: row.analysisSkillSource,
    analysisSkillPath: row.analysisSkillPath,
    freeInstruction: row.freeInstruction,
    sourcePackageId: row.sourcePackageId,
    sourcePackageDirectory: row.sourcePackageDirectory,
    sourceMessageCount: Number(row.sourceMessageCount) || 0,
    sourceSummary: row.sourceSummary,
    resultText: row.resultText,
    errorMessage: row.errorMessage,
    runtimeSessionId: row.runtimeSessionId,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    updatedAt: row.updatedAt
  };
}

function parseChatAttachments(value: string): NonNullable<
  RuntimeChatMessage["attachments"]
> {
  try {
    const parsed = JSON.parse(value);

    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed.filter(
      (
        attachment
      ): attachment is NonNullable<RuntimeChatMessage["attachments"]>[number] =>
        isRecord(attachment) &&
        typeof attachment.id === "string" &&
        typeof attachment.name === "string" &&
        typeof attachment.path === "string" &&
        typeof attachment.size === "number"
    );
  } catch {
    return [];
  }
}

function parseReferencedChatRecords(
  value: string
): RuntimeChatMessage["referencedChatRecords"] {
  const parsed: unknown = JSON.parse(value);

  if (parsed === null) {
    return undefined;
  }

  if (
    !isRecord(parsed) ||
    !Array.isArray(parsed.targets) ||
    !parsed.targets.every(
      (target) =>
        isRecord(target) &&
        typeof target.id === "string" &&
        typeof target.username === "string" &&
        typeof target.displayName === "string" &&
        (target.targetType === "friend" || target.targetType === "group") &&
        target.source === "wx-cli" &&
        typeof target.messageCount === "number"
    ) ||
    !(
      parsed.sourcePackage === null ||
      (isRecord(parsed.sourcePackage) &&
        typeof parsed.sourcePackage.packageId === "string" &&
        typeof parsed.sourcePackage.directory === "string" &&
        typeof parsed.sourcePackage.summaryPath === "string" &&
        typeof parsed.sourcePackage.messagesPath === "string" &&
        typeof parsed.sourcePackage.metadataPath === "string")
    )
  ) {
    throw new Error("Invalid referenced chat records stored in chat_messages.");
  }

  return parsed as unknown as NonNullable<
    RuntimeChatMessage["referencedChatRecords"]
  >;
}

function parseAnalysisTargets(value: string): AnalysisTarget[] {
  try {
    const parsed = JSON.parse(value);

    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed.filter(
      (target): target is AnalysisTarget =>
        isRecord(target) &&
        typeof target.id === "string" &&
        typeof target.username === "string" &&
        typeof target.displayName === "string" &&
        (target.targetType === "friend" || target.targetType === "group") &&
        target.source === "wx-cli" &&
        typeof target.messageCount === "number"
    );
  } catch {
    return [];
  }
}

function makeWeChatContactId(username: string): string {
  return `wechat-contact:${username}`;
}

function makeWeChatConversationId(username: string): string {
  return `wechat-conversation:${username}`;
}

function makeWeChatMessageId(
  conversationId: string,
  message: CacheWeChatMessageInput,
  index: number
): string {
  const localPart =
    message.localId ??
    `${message.timestamp ?? "unknown-timestamp"}:${index}:${message.content.slice(0, 32)}`;
  return `${conversationId}:message:${localPart}`;
}

function normalizeSearchText(...parts: string[]): string {
  return parts
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function extractWeChatContactSearchParts(raw: unknown): string[] {
  if (!isRecord(raw)) {
    return [];
  }

  return [
    "display",
    "display_name",
    "displayName",
    "remark",
    "nickname",
    "nick_name",
    "nickName",
    "alias",
    "conRemark",
    "conRemarkPYFull",
    "conRemarkPYShort",
    "py_initial",
    "quan_pin",
    "pinyin",
    "pinyinInitial",
    "pinyin_initial"
  ]
    .map((field) => raw[field])
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
}
