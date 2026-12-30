import { ownBackend, type Backend } from "./backend";
import type {
  AddProjectBody,
  ProjectIconCatalog,
  AddProjectResponse,
  FolderCompletions,
  FileMatches,
  FileSource,
  CommandList,
  CommandSource,
  ReadableCards,
  AnswerBody,
  ChatAnswerBody,
  ApiError,
  DeviceResponse,
  BackendInfo,
  HealthResponse,
  UpdateInfo,
  UpdateStarted,
  SetBackendNameBody,
  DevicesInfo,
  BoardResponse,
  CardDetail,
  CardTokens,
  CardVisits,
  CardSummary,
  ForYouResponse,
  UsageInfo,
  PresenceBody,
  PushDeviceAnswer,
  RegisterDeviceBody,
  ShownBody,
  HiddenProjectsBody,
  PushKey,
  PushKeyPair,
  SettingsResponse,
  SharedNotifySettings,
  TestDeviceResult,
  RolesResponse,
  StatsView,
  Rulebook,
  RulebookSaveBody,
  RulebookSaveResult,
  FeedbackBody,
  ShipPlan,
  MessageBody,
  MoveBody,
  NewCardBody,
  NewPhasesBody,
  PhasesResponse,
  UpdateIdeaBody,
  WaitOptions,
  DeleteResult,
  DeleteCardResult,
  BinEntry,
  RestoreResult,
  GoodBody,
  ReviewBody, AcceptBody, PauseBeforePlannerBody,
  MockupInfo,
  MachineLoad,
  ProjectColor,
  ProjectIdeas,
  ProjectRemoval,
  ProjectSummary,
  ProjectsResponse,
  ReorderProjectsBody,
  UpdateProjectBody,
  ProjectChatDetail,
  ProjectChatList,
  LandBody,
  ProjectChatSummary,
  ScratchFilesResponse,
  SessionFeed,
  SessionSummary,
} from "@hive/shared";

/** The hive answered with an error status. A failed fetch, with no answer at all, is a plain error. */
export class HttpError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const failedListeners = new Set<(backend: Backend) => void>();

/**
 * Called when a request got no answer at all (the fetch itself threw), never for an HttpError, with the backend it
 * went to. Returns the unsubscribe.
 */
export function onRequestFailed(listener: (backend: Backend) => void): () => void {
  failedListeners.add(listener);
  return () => {
    failedListeners.delete(listener);
  };
}

interface RequestOptions {
  keepalive?: boolean;
  signal?: AbortSignal;
  /** The backend's own reach check: its failure isn't reported through `onRequestFailed`. */
  quiet?: boolean;
}

async function send<T>(
  base: string,
  backendOf: () => Backend,
  method: string,
  path: string,
  body?: unknown,
  init?: RequestOptions,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      ...(init?.keepalive ? { keepalive: true } : {}),
      ...(init?.signal ? { signal: init.signal } : {}),
    });
  } catch (err) {
    if (!init?.quiet) {
      const backend = backendOf();
      for (const listener of [...failedListeners]) listener(backend);
    }
    throw err;
  }
  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = undefined;
  }
  if (!res.ok) {
    const message = (data as ApiError | undefined)?.error;
    throw new HttpError(message ?? `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

/** The URL a backend serves a mockup file at. `path` is relative to the mockup's folder, as the entries of `files` are. */
export function mockupHref(cardId: string, path: string, base = "/api"): string {
  return `${base}/cards/${encodeURIComponent(cardId)}/mockup/${path.split("/").map(encodeURIComponent).join("/")}`;
}

/** The same for a `MockupRef` page, which is relative to the worktree: the folder prefix is cut off first. */
export function mockupPageHref(cardId: string, mockup: Pick<MockupInfo, "folder">, page: string, base = "/api"): string {
  const prefix = `${mockup.folder}/`;
  return mockupHref(cardId, page.startsWith(prefix) ? page.slice(prefix.length) : page, base);
}

/** The URL a backend serves a file of a project chat's scratch folder at. `path` is relative to the folder. */
export function scratchHref(chatId: string, path: string, base = "/api"): string {
  return `${base}/chats/${encodeURIComponent(chatId)}/files/${path.split("/").map(encodeURIComponent).join("/")}`;
}

/** The URL a backend serves a pasted image at (docs/specs/2026-12-14-paste-images-in-ideas-and-chats.md). */
export function imageUrl(id: string, base = "/api"): string {
  return `${base}/images/${encodeURIComponent(id)}`;
}

/** The URL a backend serves an attached file at (docs/specs/2026-12-27-attach-files-that-aren-t-images.md). */
export function fileUrl(id: string, base = "/api"): string {
  return `${base}/files/${encodeURIComponent(id)}`;
}

/** A backend's root certificate, as a download link in Settings. */
export function certificateHref(base = "/api"): string {
  return `${base}/certificate`;
}

/**
 * Today's method set on one backend's base (docs/specs/2026-12-19-several-backends-in-one-page.md, The backend scope).
 * `backendOf` names the backend a failed request reports.
 */
function makeApi(base: string, backendOf: () => Backend) {
  const request = <T,>(method: string, path: string, body?: unknown, init?: RequestOptions) =>
    send<T>(base, backendOf, method, path, body, init);
  return {
    /** Where this backend's calls go, and the URLs its files are served at. */
    base,
    imageUrl: (id: string) => imageUrl(id, base),
    fileUrl: (id: string) => fileUrl(id, base),
    mockupHref: (cardId: string, path: string) => mockupHref(cardId, path, base),
    scratchHref: (chatId: string, path: string) => scratchHref(chatId, path, base),
    mockupPageHref: (cardId: string, mockup: Pick<MockupInfo, "folder">, page: string) =>
      mockupPageHref(cardId, mockup, page, base),
    certificateHref: certificateHref(base),
    /** The backend's version, for the line under the header; aborted by `signal`, and never reported as a failed request. */
    health: (signal?: AbortSignal) => request<HealthResponse>("GET", "/health", undefined, { signal, quiet: true }),
    // Update a hive from Settings (docs/specs/2026-12-20-update-a-hive-from-settings.md). A hive from before it answers 404.
    updateInfo: (signal?: AbortSignal) => request<UpdateInfo>("GET", "/update", undefined, { signal, quiet: true }),
    startUpdate: () => request<UpdateStarted>("POST", "/update"),
    // A hive's name (docs/specs/2026-12-20-hive-names-and-the-hives-in-your-order.md): read without starting a reach read.
    backendInfo: (signal?: AbortSignal) => request<BackendInfo>("GET", "/backend", undefined, { signal, quiet: true }),
    /** Names the hive; null or an empty name clears it. A hive that has no /api/backend answers 404. */
    setBackendName: (name: string | null) => request<BackendInfo>("PUT", "/backend", { name } satisfies SetBackendNameBody),
    device: () => request<DeviceResponse>("GET", "/device"),
    devices: () => request<DevicesInfo>("GET", "/devices"),
    board: () => request<BoardResponse>("GET", "/board"),
    forYou: () => request<ForYouResponse>("GET", "/for-you"),
    usage: () => request<UsageInfo>("GET", "/usage"),
    // The machine's CPU and memory for the header's readout, polled every 5 s: quiet, so a failed poll isn't a request
    // failure for the reach check. A hive from before it answers 404 (docs/specs/2026-12-23-memory-and-cpu-of-the-top-hive-in-the-he.md).
    load: () => request<MachineLoad>("GET", "/load", undefined, { quiet: true }),
    retryAll: () => request<UsageInfo>("POST", "/usage/retry-all"),
    refreshUsage: () => request<UsageInfo>("POST", "/usage/refresh"),
    forgetSubscription: (organization: string) =>
      request<UsageInfo>("DELETE", `/usage/subscriptions/${encodeURIComponent(organization)}`),
    // Notifications from every backend over Web Push (docs/specs/2026-12-19-notifications-from-every-backend-over-we.md).
    settings: () => request<SettingsResponse>("GET", "/settings"),
    /** The whole shared set: the backend keeps it only when its savedAt is newer, and answers its settings either way. */
    putSettings: (set: SharedNotifySettings) => request<SettingsResponse>("PUT", "/settings", set),
    /** The backend's key pair, the private part included: the key sync carries it to the backends holding another. */
    pushKey: () => request<PushKeyPair>("GET", "/push/key"),
    /** Offers the backend a key pair; it adopts it only when it wins, and answers the key it holds afterwards. */
    putPushKey: (pair: PushKeyPair) => request<PushKey>("PUT", "/push/key", pair),
    /** Registers this device's subscription: 409 for another key, 410 for a removed id, 400 for anything else wrong. */
    putPushDevice: (body: RegisterDeviceBody) => request<PushDeviceAnswer>("PUT", "/push/devices", body),
    /** Drops a device; `timeoutMs` aborts the request after that long (Settings → Hives's Remove waits 3 s). */
    deleteDevice: (id: string, options?: { timeoutMs?: number }) =>
      request<unknown>("DELETE", `/push/devices/${encodeURIComponent(id)}`, undefined,
        options?.timeoutMs !== undefined ? { signal: AbortSignal.timeout(options.timeoutMs) } : undefined),
    /** The Mac app's page reports what became of one `notification.show` note. */
    shownNote: (id: string, body: ShownBody) =>
      request<unknown>("POST", `/push/devices/${encodeURIComponent(id)}/shown`, body),
    /** The ids of this backend's projects the device's Projects filter hides, for its push badge's count. */
    setHiddenProjects: (id: string, hidden: string[]) =>
      request<{ ok: true }>("PUT", `/push/devices/${encodeURIComponent(id)}/hidden`, { hidden } satisfies HiddenProjectsBody),
    testDevice: (id: string) => request<TestDeviceResult>("POST", `/push/devices/${encodeURIComponent(id)}/test`),
    presence: (body: PresenceBody, options?: { keepalive?: boolean }) =>
      request<unknown>("POST", "/presence", body, options),
    /** One device's switch for a project's cards, saved on the project's own backend. */
    setProjectNotifyDevice: (id: string, device: string, on: boolean) =>
      request<ProjectSummary>("PATCH", `/projects/${encodeURIComponent(id)}`,
        { notifyDevice: { device, on } } satisfies UpdateProjectBody),
    /** A Lucide icon's name, or null to take the icon away (docs/specs/2026-12-15-icons-for-projects.md). */
    setProjectIcon: (id: string, icon: string | null) =>
      request<ProjectSummary>("PATCH", `/projects/${encodeURIComponent(id)}`, { icon } satisfies UpdateProjectBody),
    /** Every Lucide icon the server can store, for the picker; fetched through `components/iconCatalog.ts`. */
    projectIcons: () => request<ProjectIconCatalog>("GET", "/project-icons"),
    roles: () => request<RolesResponse>("GET", "/roles"),
    /** What the check roles cost and caught, one cell per project and week (docs/specs/2026-12-17-stats-page-are-the-check-and-test-roles.md). */
    stats: () => request<StatsView>("GET", "/stats"),
    rulebook: (projectId: string) => request<Rulebook>("GET", `/projects/${encodeURIComponent(projectId)}/rulebook`),
    saveRulebook: (projectId: string, body: RulebookSaveBody) =>
      request<RulebookSaveResult>("PUT", `/projects/${encodeURIComponent(projectId)}/rulebook`, body),
    // Both return the whole board, with the project as it now stands.
    addProject: (body: AddProjectBody) => request<AddProjectResponse>("POST", "/projects", body),
    folders: (path: string) => request<FolderCompletions>("GET", `/folders?path=${encodeURIComponent(path)}`),
    // A box's @ list: the best matches for `query` in a card's or a project's files.
    files: (source: FileSource, query: string) =>
      request<FileMatches>(
        "GET",
        "cardId" in source
          ? `/cards/${encodeURIComponent(source.cardId)}/files?q=${encodeURIComponent(query)}`
          : `/projects/${encodeURIComponent(source.projectId)}/files?from=${encodeURIComponent(source.from)}&q=${encodeURIComponent(query)}`,
      ),
    // A box's / list: Claude Code's commands for a card's worktree or a project's checkout, matched by the page.
    commands: (source: CommandSource) =>
      request<CommandList>(
        "GET",
        "cardId" in source
          ? `/cards/${encodeURIComponent(source.cardId)}/commands`
          : `/projects/${encodeURIComponent(source.projectId)}/commands`,
      ),
    // A box's card list after /hive:read: the cards of the project a session may read, the asking card left out.
    readableCards: (source: CommandSource) =>
      request<ReadableCards>(
        "GET",
        "cardId" in source
          ? `/cards/${encodeURIComponent(source.cardId)}/readable-cards`
          : `/projects/${encodeURIComponent(source.projectId)}/readable-cards`,
      ),
    checkProject: (id: string) => request<BoardResponse>("POST", `/projects/${encodeURIComponent(id)}/check`),
    // The Projects page: the list, a new color (answers with the project), what removing would delete, and removing.
    listProjects: (signal?: AbortSignal) =>
      request<ProjectsResponse>("GET", "/projects", undefined, signal ? { signal } : undefined),
    updateProject: (id: string, color: ProjectColor) =>
      request<ProjectSummary>("PATCH", `/projects/${encodeURIComponent(id)}`, { color } satisfies UpdateProjectBody),
    /** Home's drop: the shown projects in their new order. Answers every project in the order the hive now holds. */
    reorderProjects: (ids: string[]) =>
      request<ProjectsResponse>("PUT", "/projects/order", { projectIds: ids } satisfies ReorderProjectsBody),
    projectIdeas: (id: string) => request<ProjectIdeas>("GET", `/projects/${encodeURIComponent(id)}/ideas`),
    /** The cards an idea may wait for, loops flagged; `forId` is the idea being edited, left out for a new one. */
    waitOptions: (projectId: string, forId?: string) =>
      request<WaitOptions>(
        "GET",
        `/projects/${encodeURIComponent(projectId)}/wait-options${forId ? `?for=${encodeURIComponent(forId)}` : ""}`,
      ),
    projectRemoval: (id: string) => request<ProjectRemoval>("GET", `/projects/${encodeURIComponent(id)}/removal`),
    removeProject: (id: string) => request<DeleteResult>("DELETE", `/projects/${encodeURIComponent(id)}`),
    newCard: (body: NewCardBody) => request<CardSummary | undefined>("POST", "/cards", body),
    updateIdea: (id: string, body: UpdateIdeaBody) =>
      request<CardSummary>("PATCH", `/cards/${encodeURIComponent(id)}`, body),
    card: (id: string, signal?: AbortSignal) =>
      request<CardDetail>("GET", `/cards/${encodeURIComponent(id)}`, undefined, signal ? { signal } : undefined),
    // The card's sessions, oldest first, and one session's feed (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md).
    sessions: (cardId: string) => request<SessionSummary[]>("GET", `/cards/${encodeURIComponent(cardId)}/sessions`),
    // What the card's sessions and subagents used, by lane and round (docs/specs/2026-11-29-tokens-page-per-card-tokens-agents-and-d.md).
    tokens: (cardId: string) => request<CardTokens>("GET", `/cards/${encodeURIComponent(cardId)}/tokens`),
    visits: (cardId: string) => request<CardVisits>("GET", `/cards/${encodeURIComponent(cardId)}/visits`),
    sessionFeed: (cardId: string, sessionId: string) =>
      request<SessionFeed>("GET", `/cards/${encodeURIComponent(cardId)}/sessions/${encodeURIComponent(sessionId)}`),
    moveCard: (id: string, body: MoveBody) =>
      request<CardSummary | undefined>("POST", `/cards/${encodeURIComponent(id)}/move`, body),
    sendMessage: (id: string, body: MessageBody) =>
      request<unknown>("POST", `/cards/${encodeURIComponent(id)}/messages`, body),
    stop: (id: string) => request<unknown>("POST", `/cards/${encodeURIComponent(id)}/stop`),
    retry: (id: string) => request<unknown>("POST", `/cards/${encodeURIComponent(id)}/retry`),
    // Refine → Spec, Spec → Plan (refused unless the review is fresh), a blocked plan → Spec.
    // Refine: { skipMockup }; Mockup: { keep }.
    good: (id: string, body: GoodBody) => request<CardSummary>("POST", `/cards/${encodeURIComponent(id)}/good`, body),
    // Spec: commit the mockup folder after all.
    keepMockup: (id: string) => request<unknown>("POST", `/cards/${encodeURIComponent(id)}/keep-mockup`),
    // `{ signoff: true }` is Review & sign off: the backend signs the card off by itself if the review asks nothing.
    review: (id: string, body?: ReviewBody) => request<{ ok: true }>("POST", `/cards/${encodeURIComponent(id)}/review`, body),
    // Sign off takes no options: Pause before the planner, set on the card, decides whether it pauses.
    signoff: (id: string) => request<CardSummary>("POST", `/cards/${encodeURIComponent(id)}/signoff`),
    // Spec: Pause before the planner, on or off (docs/specs/2026-12-06-a-pause-switch-that-every-sign-off-honou.md).
    pauseBeforePlanner: (id: string, on: boolean) =>
      request<CardSummary>("PUT", `/cards/${encodeURIComponent(id)}/pause-before-planner`, { on } satisfies PauseBeforePlannerBody),
    resume: (id: string) => request<CardSummary>("POST", `/cards/${encodeURIComponent(id)}/resume`),
    backToSpec: (id: string) => request<CardSummary>("POST", `/cards/${encodeURIComponent(id)}/back-to-spec`),
    backToRefine: (id: string) => request<CardSummary>("POST", `/cards/${encodeURIComponent(id)}/back-to-refine`),
    backToMockup: (id: string) => request<CardSummary>("POST", `/cards/${encodeURIComponent(id)}/back-to-mockup`),
    backToBuild: (id: string) => request<CardSummary>("POST", `/cards/${encodeURIComponent(id)}/back-to-build`),
    park: (id: string) => request<CardSummary>("POST", `/cards/${encodeURIComponent(id)}/park`),
    moveOn: (id: string) => request<CardSummary>("POST", `/cards/${encodeURIComponent(id)}/move-on`),
    // Try it: send your words to Build, accept into Ship, bring a Ship card back, and run the worktree setup.
    feedback: (id: string, text: string) =>
      request<CardSummary>("POST", `/cards/${encodeURIComponent(id)}/feedback`, { text } satisfies FeedbackBody),
    // Try it: take your words back after a failed pick, so Accept and the box are yours again.
    editSendBack: (id: string) => request<CardSummary>("DELETE", `/cards/${encodeURIComponent(id)}/send-back`),
    accept: (id: string, body?: AcceptBody) => request<CardSummary>("POST", `/cards/${encodeURIComponent(id)}/accept`, body),
    /** `also`: the ideas that wait for the card, as the question named them; the server refuses a chain that changed. */
    deleteCard: (id: string, also: string[] = []) =>
      request<DeleteCardResult>(
        "DELETE",
        `/cards/${encodeURIComponent(id)}${also.length ? `?also=${also.map(encodeURIComponent).join(",")}` : ""}`,
      ),
    bin: () => request<BinEntry[]>("GET", "/bin"),
    restoreFromBin: (id: string) => request<RestoreResult>("POST", `/bin/${encodeURIComponent(id)}/restore`),
    deleteFromBin: (id: string) => request<DeleteResult>("DELETE", `/bin/${encodeURIComponent(id)}`),
    emptyBin: () => request<DeleteResult>("DELETE", "/bin"),
    backToTryIt: (id: string) => request<CardSummary>("POST", `/cards/${encodeURIComponent(id)}/back-to-tryit`),
    leaveQueue: (id: string) => request<CardSummary>("POST", `/cards/${encodeURIComponent(id)}/leave-queue`),
    shipPlan: (id: string) => request<ShipPlan>("GET", `/cards/${encodeURIComponent(id)}/ship`),
    land: (id: string, body?: LandBody) =>
      request<{ ok: true }>("POST", `/cards/${encodeURIComponent(id)}/land`, body),
    setup: (id: string) => request<{ ok: true }>("POST", `/cards/${encodeURIComponent(id)}/setup`),
    seed: (id: string) => request<unknown>("POST", `/cards/${encodeURIComponent(id)}/seed`),
    appStart: (id: string) => request<{ ok: true }>("POST", `/cards/${encodeURIComponent(id)}/app/start`),
    appStop: (id: string) => request<{ ok: true }>("POST", `/cards/${encodeURIComponent(id)}/app/stop`),
    appRestart: (id: string) => request<{ ok: true }>("POST", `/cards/${encodeURIComponent(id)}/app/restart`),
    answer: (itemId: string, body: AnswerBody) =>
      request<unknown>("POST", `/for-you/${encodeURIComponent(itemId)}`, body),
    // Project chats (docs/specs/2026-11-28-chat-with-a-project-then-make-it-an-idea.md).
    projectChats: (projectId: string) =>
      request<ProjectChatList>("GET", `/projects/${encodeURIComponent(projectId)}/chats`),
    newProjectChat: (projectId: string, body: MessageBody) =>
      request<ProjectChatSummary>("POST", `/projects/${encodeURIComponent(projectId)}/chats`, body),
    projectChat: (id: string, signal?: AbortSignal) =>
      request<ProjectChatDetail>("GET", `/chats/${encodeURIComponent(id)}`, undefined, signal ? { signal } : undefined),
    sendChatMessage: (id: string, body: MessageBody) =>
      request<unknown>("POST", `/chats/${encodeURIComponent(id)}/messages`, body),
    answerChat: (id: string, body: ChatAnswerBody) =>
      request<unknown>("POST", `/chats/${encodeURIComponent(id)}/answer`, body),
    stopChat: (id: string) => request<unknown>("POST", `/chats/${encodeURIComponent(id)}/stop`),
    // Make it an idea: start the draft turn, or close the draft form.
    /** Make it an idea, or Make it phases with `kind` "phases". */
    draftIdea: (id: string, kind?: "idea" | "phases") =>
      request<unknown>("POST", `/chats/${encodeURIComponent(id)}/draft`, kind ? { kind } : undefined),
    /** Make it phases' Add: every phase an idea, each waiting for the one before it. */
    addPhases: (chatId: string, body: NewPhasesBody) =>
      request<PhasesResponse>("POST", `/chats/${encodeURIComponent(chatId)}/phases`, body),
    closeDraft: (id: string) => request<unknown>("DELETE", `/chats/${encodeURIComponent(id)}/draft`),
    /** A chat's scratch folder: the first files by path, and how many more there are. */
    chatFiles: (id: string, signal?: AbortSignal) =>
      request<ScratchFilesResponse>("GET", `/chats/${encodeURIComponent(id)}/files`, undefined, signal ? { signal } : undefined),
    deleteChat: (id: string) => request<unknown>("DELETE", `/chats/${encodeURIComponent(id)}`),
    /** Uploads an image, in base64, as a pending image; a send claims it by its marker. */
    uploadImage: (data: string, original?: string, shrunk?: true) =>
      request<{ id: string }>("POST", "/images", { data, ...(original !== undefined ? { original } : {}), ...(shrunk ? { shrunk: true } : {}) }),
    /** Uploads an attached file, in base64, as a pending file; answers the stored (sanitized) name. A send claims it by its marker. */
    uploadFile: (name: string, data: string) => request<{ id: string; bytes: number; name: string }>("POST", "/files", { name, data }),
  };
}

export type Api = ReturnType<typeof makeApi>;

/** The page's own backend's methods. Tests spy on it; `useBackend().api` is this object outside any other scope. */
export const api: Api = makeApi("/api", ownBackend);

const others = new Map<string, Api>();

/** A backend's methods: the exported `api` for the page's own, else one object per base, kept for the page's life. */
export function apiFor(backend: Backend): Api {
  if (backend.own) return api;
  let found = others.get(backend.base);
  if (!found) {
    found = makeApi(backend.base, () => backend);
    others.set(backend.base, found);
  }
  return found;
}
