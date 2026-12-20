<!-- Modified by imyanshi for Archery Pro, based on nixing178/dbx-plugin-archery v0.1.0. -->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { archeryApi, getConnectionId, setConnectionId, setTwofaHandler } from "./api";
import { setLocale, t } from "./i18n";
import { copyLayout, defaultLayout, layoutKey, validLayout } from "./lib/result-insights";
import { columnNotes, sourceTable } from "./lib/result-sql";
import { defaults } from "./lib/desk-tools";
import type { DeskWorkspace, DeskTools as ToolConfig } from "./types";
import DeskTools from "./components/DeskTools.vue";
import DeskWorkspaces from "./components/DeskWorkspaces.vue";
import DeskSearch from "./components/DeskSearch.vue";
import DeskSnippets from "./components/DeskSnippets.vue";
import SqlTemplates from "./components/SqlTemplates.vue";
import QueryParams from "./components/QueryParams.vue";
import { shouldRefreshAnnouncement } from "./lib/announcement";
import { resolveConnectionId, resolveConnectionName } from "./lib/context";
import { describeError, errorKind } from "./lib/errors";
import {
  activeChild,
  activeNav,
  childRoute,
  isPlaceholder,
  metricRoute,
  routeKey,
  type AuditTab,
  type NavKey,
  type Route,
} from "./lib/nav";
import { parseRangeLabel } from "./lib/dashboard";
import { presetRangeWithOffset } from "./lib/date-range";
import {
  MESSAGE_PANEL_ID,
  HISTORY_PANEL_ID,
  appendPanel,
  closePanel,
  createDescribePanel,
  createResultPanel,
  createResultView,
  duplicatePanel,
  describeTitle,
  findDescribePanel,
  isClosable,
  movePanel,
  nextResultIndex,
  targetResultPanel,
} from "./lib/panels";
import {
  explainSql,
  formatSql,
  runSteps,
  sqlSummary,
  templateSlots,
  type RunStep,
} from "./lib/sql";
import {
  SESSION_CHECK_INTERVAL_MS,
  isSessionExpiredKind,
  probeDelayForInterval,
  sessionRetryDelay,
  shouldProbeSession,
} from "./lib/session";
import { listSqlTables } from "./lib/sql-completion";
import { pruneTabTargets } from "./lib/state";
import {
  createTab,
  savedTab, type SavedTab,
  type Announcement,
  type Cell,
  type ColumnLayout,
  type SqlTemplate,
  type RelationRule,
  type ResultSource,
  type DashboardPayload,
  type DashboardTrends,
  type DescribePanelTab,
  type InstanceItem,
  type Overview,
  type PanelTab,
  type QueryLogRow,
  type QueryTab,
  type ResourceItem,
  type ResultPanelTab,
  type UiState,
  rowDensities,
  type RowDensity,
} from "./types";
import AnnouncementBar from "./components/AnnouncementBar.vue";
import AppHeader from "./components/AppHeader.vue";
import ChangePasswordDialog from "./components/ChangePasswordDialog.vue";
import DescribePanel from "./components/DescribePanel.vue";
import HistoryPanel from "./components/HistoryPanel.vue";
import InstanceTree from "./components/InstanceTree.vue";
import NavIcon from "./components/NavIcon.vue";
import OtpDialog from "./components/OtpDialog.vue";
import PickerSelect from "./components/PickerSelect.vue";
import ResultActions from "./components/ResultActions.vue";
import RelatedQuery from "./components/RelatedQuery.vue";
import ResultPopover from "./components/ResultPopover.vue";
import ToolDialog from "./components/ToolDialog.vue";
import ResultGrid from "./components/ResultGrid.vue";
import SideNav from "./components/SideNav.vue";
import SqlEditor from "./components/SqlEditor.vue";
import TablePicker from "./components/TablePicker.vue";
import TwoFactorDialog from "./components/TwoFactorDialog.vue";
import AuditOnlineView from "./views/AuditOnlineView.vue";
import TodoView from "./views/TodoView.vue";
import DashboardView from "./views/DashboardView.vue";
import DescribeView from "./views/DescribeView.vue";
import DictView from "./views/DictView.vue";
import HistoryView from "./views/HistoryView.vue";
import PlaceholderView from "./views/PlaceholderView.vue";
import PrivilegesView from "./views/PrivilegesView.vue";

const plugin = window.dbxPlugin;
const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";
const connectionName = ref("Archery");
const overview = ref<Overview | null>(null);
const instances = ref<InstanceItem[]>([]);
const tabs = ref<QueryTab[]>([createTab()]);
const activeIndex = ref(0);
const booting = ref(true);
const bootError = ref("");
/** 会话续期失败且无法自动恢复时为真：顶栏转为「会话已过期」。 */
const sessionExpired = ref(false);
const queryColumn = ref<HTMLElement>();
const editorRatio = ref(0.46);
const density = ref<RowDensity>("standard");
const showNotes = ref(true);
const showTypes = ref(true);
const savedSql = shallowRef(new Map<string, string>());
const closedTabs = shallowRef<SavedTab[]>([]);
const renameTarget = shallowRef<QueryTab>();
const renameText = ref("");
let draggedTab: QueryTab | undefined;
const tabMenu = shallowRef<{ tab: QueryTab; x: number; y: number }>();
const closing = shallowRef<{ tab: QueryTab; others?: Set<QueryTab> }>();
const editorTabs = ref<HTMLElement>();
const maximized = ref<"editor" | "result" | null>(null);
const navCollapsed = ref(window.innerWidth <= 720);
const navGroups = ref<Record<string, boolean>>({ query: true, audit: false, optimize: false, tools: false });
const sidebarWidth = ref(240);
/** 上次导出 Excel 保存到的目录；「另存为」默认打开这里。 */
const exportDir = ref("");
const dbCache = ref<Record<string, ResourceItem[]>>({});
const toasts = ref<Array<{ id: number; text: string; error: boolean }>>([]);
const route = ref<Route>({ page: "query" });
const dashboardPayload = ref<DashboardPayload | null>(null);
const dashboardTrends = ref<DashboardTrends | null>(null);
const dashboardLoading = ref(false);
/**
 * 首页按日统计图的时间范围。默认就是 Archery 的默认窗口口径（最近 7 日，右端含明天），
 * 不依赖页面是否能解析出区间文案——解析不到时也不会退化成「全部」。
 */
const dashboardRange = ref({ ...presetRangeWithOffset("last7", 1) });
const otp = ref({
  open: false,
  error: "",
  submitting: false,
  user: "",
  method: "totp" as "totp" | "sms",
});
/** 顶栏账号菜单里的两个安全设置弹窗。 */
const twoFactorOpen = ref(false);
const changePasswordOpen = ref(false);

/**
 * 任何接口返回 twofa_required 时都会走到这里：弹验证码框，
 * 校验通过后 api 层自动重试原请求，避免整页卡在「需要 2FA」上。
 */
setTwofaHandler(async () => {
  otpResolver?.(false);
  otp.value.error = "";
  otp.value.open = true;
  if (!otp.value.user) otp.value.user = overview.value?.username ?? "";
  return await new Promise<boolean>((resolve) => {
    otpResolver = resolve;
  });
});
/** 当前编辑器 tab 里已打开的表结构 tab（按打开顺序）。 */
const describeTabs = computed(() =>
  active.value.panels.filter((panel): panel is DescribePanelTab => panel.kind === "describe"),
);
/** 右侧「表」下拉显示的表名：取最近打开的那张。 */
const lastDescribeTable = computed(() => {
  const panels = describeTabs.value;
  return panels.length > 0 ? panels[panels.length - 1].tableName : "";
});
/** 独立「表结构」页（只有状态恢复能到达）取最近一张表的结构。 */
const describeView = computed(() => {
  const panels = describeTabs.value;
  const panel = panels[panels.length - 1];
  return {
    loading: panel?.loading ?? false,
    error: panel?.error ?? "",
    table: panel?.table ?? "",
    data: panel?.data ?? null,
    elapsed: panel?.elapsed ?? 0,
    fetchedAt: panel?.fetchedAt ?? "",
  };
});
/** 会话中途过期时等待用户补验证码的 Promise resolver。 */
let otpResolver: ((ok: boolean) => void) | null = null;
const sqlEditor = ref<{
  command: (action: "find" | "next" | "all") => void;
  focus: () => void;
  insert: (text: string) => void;
  getCursor: () => number;
  selectedText: () => string;
} | null>(null);
const favorites = ref<QueryLogRow[]>([]);
const favoritesLoading = ref(false);
const favoriteId = ref("");
const deskTools = shallowRef<ToolConfig>(defaults);
const workspaces = shallowRef<DeskWorkspace[]>([]);
const deskDialog = ref<"task" | "diagnostics" | "settings">();
const writingTools = ref(false);
async function saveTools(change: Pick<UiState, "deskTools" | "snippets" | "workspaces">, keep = false) {
  if (writingTools.value) return;
  writingTools.value = true;
  if (saveTimer) clearTimeout(saveTimer);
  const snapshot = sqlSnapshot();
  try {
    await archeryApi.saveState({ ...currentState(), ...change });
    if (change.deskTools) deskTools.value = change.deskTools;
    if (change.snippets) snippets.value = change.snippets;
    if (change.workspaces) workspaces.value = change.workspaces;
    savedSql.value = snapshot;
    if (!keep) {
      deskDialog.value = undefined;
      snippetDialog.value = false;
    }
    toast(t("ix.saved"));
  } catch (error) {
    toast(t("ix.stateError") + describeError(error), true);
  } finally {
    writingTools.value = false;
  }
}
function updateTask(name: string, drop = false) {
  const items = workspaces.value.filter(item => item.name !== name);
  if (!drop) items.unshift({ name, activeIndex: activeIndex.value, tabs: tabs.value.map(savedTab) });
  void saveTools({ workspaces: items }, drop);
}
function openTask(item: DeskWorkspace) {
  const restored = pruneTabTargets(item.tabs.map(tab => createTab(tab)), instanceNames.value);
  const focus = restored.tabs[item.activeIndex] ?? restored.tabs[0];
  if (restored.dropped) toast(t("toast.foreignTarget", { n: restored.dropped }));
  const combined = [...tabs.value, ...restored.tabs];
  tabs.value = [...combined.filter(tab => tab.pinned), ...combined.filter(tab => !tab.pinned)];
  maximized.value = null;
  selectTab(tabs.value.findIndex(tab => tab.id === focus.id));
  deskDialog.value = undefined;
}
const snippets = shallowRef<Record<string,string>>({ sf: "SELECT * FROM ", ct: "SELECT COUNT(*) FROM " });
const snippetDialog = ref(false);
const searchDialog = ref<{ instance?: InstanceItem; db: string; table?: string }>();
const toolsMenu = ref<{ x: number; y: number }>();
function search() {
  searchDialog.value = { instance: instanceOf(active.value.instanceName), db: active.value.dbName };
}
function showTools(event: MouseEvent) {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  toolsMenu.value = { x: box.left, y: box.bottom + 4 };
}
function editorCommand(action: "find" | "next" | "all") {
  toolsMenu.value = undefined;
  maximized.value = null;
  nextTick(() => sqlEditor.value?.command(action));
}
function openGenerated(instance: InstanceItem, db: string, sql: string) {
  deskDialog.value = undefined;
  searchDialog.value = undefined;
  maximized.value = null;
  tabs.value.push(createTab({ instanceName: instance.name, dbName: db, sql }));
  selectTab(tabs.value.length - 1);
}
const tableOptions = ref<string[]>([]);
const tableLoading = ref(false);
const resourceOpen = ref(false);
// 恢复查询目标后再挂载资源树，避免先请求首个实例的库。
const showResourceTree = computed(() => resourceOpen.value && !booting.value);
/** 每次左侧菜单导航都递增，作为路由页面的 key：重复点击同一菜单也会重新挂载并重新拉取。 */
const navEntry = ref(0);

const active = computed<QueryTab>(() => tabs.value[activeIndex.value] ?? tabs.value[0]);
const editorTarget = computed(() => {
  const { instanceName, dbName } = active.value;
  const instance = instanceOf(instanceName);
  return instance && dbName ? { instance, dbName } : undefined;
});
/** 当前激活的内层 tab；状态里指向已关闭的 tab 时退回第一条。 */
const activePanel = computed<PanelTab>(() => {
  const tab = active.value;
  return tab.panels.find((panel) => panel.id === tab.activePanel) ?? tab.panels[0];
});
/** 表结构 tab 独占整列的滚动规则，见 style.css 的 `.query-column.is-describe`。 */
const describeMode = computed(() => activePanel.value?.kind === "describe");
/** 查询历史 tab：面板高度跟当前页行数走，溢出交给整列滚动，见 `.query-column.is-history`。 */
const historyMode = computed(() => activePanel.value?.kind === "history");
/** 结果 tab：网格内滚动，见 `.query-column.is-result-grid`。 */
const resultGridMode = computed(() => activePanel.value?.kind === "result");
/** 模板里按 kind 取具体 tab，避免在 v-if 链上做类型收窄。 */
const resultPanel = computed(() =>
  activePanel.value.kind === "result" ? activePanel.value : null,
);
const currentDescribe = computed(() =>
  activePanel.value.kind === "describe" ? activePanel.value : null,
);

/** 内层 tab 文案：系统 tab 固定，结果带序号，表结构按库名去重后取表名。 */
function panelLabel(panel: PanelTab): string {
  switch (panel.kind) {
    case "result":
      return panel.title || `${t("result.title")} ${panel.index}`;
    case "message":
      return t("message.title");
    case "history":
      return t("history.title");
    default:
      return describeTitle(active.value.panels, panel);
  }
}

const resultGrid = ref<InstanceType<typeof ResultGrid>>();
const resultActions = ref<InstanceType<typeof ResultActions>>();
const relations = shallowRef<RelationRule[]>([]);
const templates = shallowRef<SqlTemplate[]>([]);
const layouts = shallowRef<ColumnLayout[]>([]);
const editing = ref(false);
const templateBusy = ref(false);
const templateError = ref("");
const pending = shallowRef<{ tab: QueryTab; steps: RunStep[]; plan: boolean; dbType: string }>();

function openTemplate(item: SqlTemplate) {
  const { instanceName, dbName, limitNum } = active.value;
  tabs.value.push(createTab({ title: item.name, instanceName, dbName, limitNum, sql: item.sql }));
  selectTab(tabs.value.length - 1);
  editing.value = false;
}

async function saveTemplates(next: SqlTemplate[]) {
  if (saveTimer) clearTimeout(saveTimer);
  const previous = templates.value;
  templateBusy.value = true;
  templateError.value = "";
  templates.value = next;
  try {
    await saveWorkspace();
    editing.value = false;
    toast(t("ix.saved"));
  } catch (error) {
    templates.value = previous;
    templateError.value = describeError(error);
  } finally {
    templateBusy.value = false;
  }
}

function restoreSnapshot(panel: ResultPanelTab) {
  const tab = active.value;
  panel.noteStatus = panel.snapshotAt;
  tab.activePanel = pushPanel(tab, panel).id;
}

function updateLayout(reset: boolean) {
  const panel = resultPanel.value;
  if (!panel?.source || !panel.result) return;
  const key = layoutKey(panel.source, panel.result.columns);
  const other = layouts.value.filter(item => item.key !== key);
  layouts.value = reset ? other : [{ key, ...copyLayout(panel.view) }, ...other].slice(0, 30);
  persist();
}

async function loadNotes(panel: ResultPanelTab, source: ResultSource) {
  const table = sourceTable(source);
  if (!table) {
    panel.noteStatus = t("grid.noSource");
    return;
  }
  panel.noteStatus = t("app.loading");
  const { instanceName, instanceId, dbName, dbType } = source;
  try {
    const meta = await archeryApi.tableMeta({ instanceName, instanceId, dbName, dbType, tbName: table });
    if (panel.source !== source || !panel.result) return;
    const notes = columnNotes(meta.desc);
    panel.notes = panel.result.columns.map(name => notes.get(name) ?? "");
    panel.noteStatus = panel.notes.some(Boolean) ? table : t("grid.noNotes");
  } catch {
    if (panel.source === source) panel.noteStatus = t("grid.noNotes");
  }
}
const related = ref<{ source: ResultSource; field: string; cells: Cell[] }>();
const resultTabs = ref<HTMLElement>();
watch(() => [active.value.id, active.value.activePanel], () => {
  resultTabs.value?.querySelector(".active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}, { flush: "post" });

function duplicate(panel: ResultPanelTab) {
  const tab = active.value;
  const next = duplicatePanel(panel, nextResultIndex(tab.panels), t("wb.copyName", { name: panelLabel(panel) }));
  tab.activePanel = pushPanel(tab, next).id;
}
function startRelated(field: string, cells: Cell[]) {
  const source = resultPanel.value?.source;
  relationError.value = "";
  if (source) related.value = { source, field, cells };
}
function openRelated(sql: string) {
  if (!related.value) return;
  maximized.value = null;
  const { instanceName, dbName } = related.value.source;
  tabs.value.push(createTab({ instanceName, dbName, sql }));
  selectTab(tabs.value.length - 1);
  related.value = undefined;
  nextTick(() => sqlEditor.value?.focus());
}

function activatePanel(id: string): void {
  active.value.activePanel = id;
}

function closePanelTab(id: string): void {
  const tab = active.value;
  const next = closePanel(tab.panels, tab.activePanel, id);
  tab.panels = next.panels;
  tab.activePanel = next.activeId;
}

/** 拖拽重排：只有结果 / 表结构两类动态 tab 参与，系统 tab 钉死在前。 */
let draggingPanelId = "";
function dragPanel(id: string, event: DragEvent): void {
  draggingPanelId = id;
  event.dataTransfer?.setData("text/plain", id);
}
function dropPanel(id: string): void {
  const source = draggingPanelId;
  draggingPanelId = "";
  if (!source || source === id) return;
  const tab = active.value;
  tab.panels = movePanel(tab.panels, source, id);
}

/**
 * 把新 tab 追加进数组后取回数组里的响应式代理。
 * 直接改 createXxxPanel() 返回的原始对象不会触发重渲染（它还没被 proxy 包过）。
 */
function pushPanel<T extends PanelTab>(tab: QueryTab, panel: T): T {
  tab.panels = appendPanel(tab.panels, panel);
  return tab.panels[tab.panels.length - 1] as T;
}

/**
 * 执行 / 载入历史要落到的结果 tab：当前激活的就是结果 tab 就用它（就地刷新，不再每次执行新开一条），
 * 停在系统 / 表结构页签上时退回最后一条；无结果或目标已锁定时补一条空的。
 */
function ensureResultPanel(tab: QueryTab): ResultPanelTab {
  const existing = targetResultPanel(tab.panels, tab.activePanel);
  if (existing) return existing;
  return pushPanel(tab, createResultPanel(nextResultIndex(tab.panels)));
}

/** 「+」：手动新开一条空结果 tab，并激活它。 */
function addResultTab(): void {
  const tab = active.value;
  const panel = pushPanel(tab, createResultPanel(nextResultIndex(tab.panels)));
  tab.activePanel = panel.id;
}

/** 「−」：关掉当前结果 tab；停在系统 / 表结构页签上时按钮为禁用态。 */
function closeResultTab(): void {
  if (activePanel.value.kind !== "result") return;
  closePanelTab(activePanel.value.id);
}

/** 载入历史后回到结果 tab：没有就补一条，避免停留在消息 / 查询历史页。 */
function activateLatestResult(tab: QueryTab): void {
  tab.activePanel = ensureResultPanel(tab).id;
}

/** 行数候选与 Archery 查询页保持一致；-1 表示不限制，sidecar 会映射成 limit_num=0。 */
const limitOptions = [100, 500, 1000, -1];

function limitOptionLabel(value: number): string {
  return value < 0 ? t("layout.max") : String(value);
}

/** 悬停时显示完整目标，避免长实例名被工具栏截断。 */
const targetPath = computed(() => {
  const tab = active.value;
  if (!tab?.instanceName) return t("editor.pickInstance");
  return tab.dbName ? `${tab.instanceName} / ${tab.dbName}` : tab.instanceName;
});
// 只标注实例名中明确的环境词，避免把 product、device 等误认为环境。
const environment = computed(() => {
  const name = active.value.instanceName;
  if (/生产|(?:^|[^a-z])prod(?:uction)?(?![a-z])/i.test(name)) return "PROD";
  if (/测试|(?:^|[^a-z])test(?![a-z])/i.test(name)) return "TEST";
  if (/开发|(?:^|[^a-z])dev(?:elopment)?(?![a-z])/i.test(name)) return "DEV";
  return "";
});

function togglePane(pane: "editor" | "result") {
  maximized.value = maximized.value === pane ? null : pane;
  if (queryColumn.value) queryColumn.value.scrollTop = 0;
}

function insertSql(text: string) {
  maximized.value = null;
  nextTick(() => sqlEditor.value?.insert(text));
}

/** 空串表示当前页不归属任何菜单项（待办列表）。 */
const navActive = computed<NavKey | "">(() => activeNav(route.value));
const navChild = computed(() => activeChild(route.value));
const placeholderPage = computed(() => isPlaceholder(route.value));
const auditTab = computed<AuditTab>(() =>
  route.value.page === "audit" ? route.value.tab : "online",
);

let toastSequence = 0;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function toast(text: string, isError = false): void {
  const id = ++toastSequence;
  toasts.value.push({ id, text, error: isError });
  setTimeout(() => {
    toasts.value = toasts.value.filter((item) => item.id !== id);
  }, 2800);
}

function applyTheme(): void {
  const appearance = plugin?.theme?.appearance;
  document.documentElement.dataset.theme = appearance === "light" ? "light" : "dark";
}

function tabLabel(tab: QueryTab): string {
  if (tab.title.trim()) return tab.title.trim();
  if (tab.instanceName) {
    return tab.dbName ? `${tab.instanceName}/${tab.dbName}` : tab.instanceName;
  }
  return t("nav.query");
}

const statusClass = computed<"online" | "pending" | "offline">(() => {
  if (bootError.value || sessionExpired.value) return "offline";
  if (otp.value.open) return "pending";
  return "online";
});

const statusLabel = computed(() => {
  if (bootError.value) return t("status.failed");
  if (sessionExpired.value) return t("status.sessionExpired");
  if (otp.value.open) return t("app.pending");
  return overview.value ? t("app.connected") : t("status.connecting");
});

/** 系统公告：所有页面共用一条，取自 Archery 首页的 alert 块。 */
const announcement = ref<Announcement | null>(null);
/** 上次取公告的时间戳（毫秒）；0 表示还没取过。 */
const announcementLoadedAt = ref(0);
/** 并发去重：快速切页时同一个 TTL 窗口内只发一次请求。 */
let announcementLoading = false;

/**
 * 拉取系统公告。60 秒内复用上次结果，避免每次切页都打一次 Archery 首页；
 * 取不到（只读连接 / 无 Dashboard 权限 / 旧版 sidecar）时保持不显示，不阻塞页面。
 */
async function loadAnnouncement(): Promise<void> {
  if (!shouldRefreshAnnouncement(announcementLoadedAt.value, Date.now())) return;
  if (announcementLoading) return;
  announcementLoading = true;
  try {
    const payload = await archeryApi.announcement();
    announcement.value = payload.announcement ?? null;
  } catch {
    // 公告不是关键路径：保留上一次结果，60 秒后再试。
  } finally {
    // 失败也记时间，避免接口不可用时每次切页都重试。
    announcementLoadedAt.value = Date.now();
    announcementLoading = false;
  }
}

/** 顶栏铃铛右侧的待办总数（Archery base.html 的 `{{ todo }}`）；null 表示取不到，不显示。 */
const todoCount = ref<number | null>(null);

async function loadTodoCount(): Promise<void> {
  try {
    // 只取 1 条，用 total 当计数：与待办列表同一接口，不额外加端点。
    const page = await archeryApi.workflowTodos({ limit: 1, offset: 0 });
    todoCount.value = page.total ?? 0;
  } catch {
    // 只读连接、无审核权限、旧版 sidecar 都取不到，铃铛保持无数字。
    todoCount.value = null;
  }
}

const dbOptions = computed<ResourceItem[]>(() => {
  const name = active.value?.instanceName;
  if (!name) return [];
  return dbCache.value[name] ?? [];
});
/** 实例 / 库下拉的候选：只取名字，交给 PickerSelect 过滤与窗口化渲染。 */
const instanceNames = computed(() => instances.value.map((item) => item.name));
const dbNames = computed(() => dbOptions.value.map((item) => item.name));
/** 正在拉库清单的实例：下拉里显示加载态，避免打开时是空的。 */
const dbPending = ref<Record<string, boolean>>({});
const dbLoading = computed(() => Boolean(dbPending.value[active.value?.instanceName ?? ""]));
const instancesLoading = ref(false);

function parseRouteKey(value: string): Route | null {
  switch (value) {
    case "dashboard":
      return { page: "dashboard" };
    case "todo":
      return { page: "todo" };
    case "query":
      return { page: "query" };
    case "history":
      return { page: "history" };
    case "describe":
      return { page: "describe" };
    case "dict":
      return { page: "dict" };
    case "grant":
      return { page: "grant" };
    case "audit:online":
      return { page: "audit", tab: "online" };
    case "audit:analyze":
      return { page: "audit", tab: "analyze" };
    case "optimize":
      return { page: "optimize" };
    case "tools":
      return { page: "tools" };
    case "docs":
      return { page: "docs" };
    default:
      return null;
  }
}

function go(next: Route): void {
  maximized.value = null;
  navEntry.value += 1;
  route.value = next;
  if (next.page === "query") {
    void ensureDbOptions(active.value.instanceName);
  }
  if (next.page === "query" || next.page === "history") {
    void loadFavorites();
  }
  if (next.page === "dashboard") {
    void loadDashboard();
  }
  persist();
}

/** 只有不带二级菜单的项（Dashboard / 相关文档）直接导航，父项交给面板展开。 */
function onNavSelect(key: NavKey): void {
  switch (key) {
    case "dashboard":
      go({ page: "dashboard" });
      break;
    case "docs":
      go({ page: "docs" });
      break;
    default:
      go({ page: "query" });
      break;
  }
}

function onSelectChild(parent: NavKey, child: string): void {
  go(childRoute(parent, child));
}

function onNavToggle(key: NavKey, open: boolean): void {
  navGroups.value[key] = open;
  persist();
}

function onMetricMore(key: string): void {
  const next = metricRoute(key);
  if (!next) {
    toast(t("toast.noNotifications"));
    return;
  }
  if (next.page === "audit") navGroups.value.audit = true;
  go(next);
}

async function loadDashboard(): Promise<void> {
  if (dashboardLoading.value) return;
  dashboardLoading.value = true;
  try {
    const payload = await archeryApi.dashboard();
    dashboardPayload.value = payload;
    dashboardTrends.value = payload.trends ?? null;
    // 区间以选择器为准（默认最近 7 日、右端含明天，与 Archery 首页同口径），
    // 不依赖页面能否解析出区间文案；页面的区间只用于省一次请求。
    const current = dashboardRange.value;
    const pageRange = parseRangeLabel(payload.trends?.rangeLabel ?? "");
    if (pageRange && pageRange.start === current.start && pageRange.end === current.end) {
      return;
    }
    const scoped = await archeryApi.dashboardTrends(current).catch(() => null);
    if (scoped?.trends) {
      dashboardTrends.value = scoped.trends;
    }
  } catch {
    // 旧版 sidecar / 无权限都走降级，首页仍要能看实例分布。
    dashboardPayload.value = { degraded: true, reason: "unavailable" };
  } finally {
    dashboardLoading.value = false;
  }
}

/**
 * 统计时间范围变化：只重取两张按日统计图。
 * 四张指标卡是 Archery 的全量计数，不随区间变化，因此不重新拉整页。
 */
async function changeDashboardRange(start: string, end: string): Promise<void> {
  if (dashboardRange.value.start === start && dashboardRange.value.end === end) return;
  dashboardRange.value = { start, end };
  if (!start || !end) {
    await loadDashboard();
    return;
  }
  dashboardLoading.value = true;
  try {
    const result = await archeryApi.dashboardTrends({ start, end });
    dashboardTrends.value = result.trends ?? dashboardTrends.value;
  } catch (error) {
    toast(`${t("dashboard.trendFailed")}：${describeError(error)}`, true);
  } finally {
    dashboardLoading.value = false;
  }
}

/** 会话续期定时器与探测状态：连上后启动，卸载、连接失败或确认过期时清理。 */
let sessionTimer: ReturnType<typeof setTimeout> | undefined;
let sessionKeepAliveActive = false;
let sessionProbing = false;
let sessionProbeFailures = 0;
let lastSessionProbeAt = 0;

function clearSessionTimer(): void {
  if (sessionTimer) clearTimeout(sessionTimer);
  sessionTimer = undefined;
}

function stopSessionKeepAlive(): void {
  sessionKeepAliveActive = false;
  clearSessionTimer();
}

function scheduleSessionProbe(delay: number = SESSION_CHECK_INTERVAL_MS): void {
  clearSessionTimer();
  if (!sessionKeepAliveActive) return;
  sessionTimer = setTimeout(() => {
    void probeSession();
  }, delay);
}

/**
 * 后台静默续期：Archery 按最后活动时间计算会话有效期，长时间不操作就会失效。
 * 这里定期触发 sidecar 的一个无害登录态请求；会话已失效时 sidecar 会用保存的密码自动重登。
 * 网络类失败不打扰用户，只做指数退避重试。
 */
async function probeSession(): Promise<void> {
  if (sessionProbing) return;
  sessionProbing = true;
  // 无论是定时到点还是切回页面手动触发，都先清掉待执行的定时器，保证同一时刻只有一条链。
  clearSessionTimer();
  let delay = SESSION_CHECK_INTERVAL_MS;
  let restart = true;
  try {
    const result = await archeryApi.sessionKeepAlive();
    lastSessionProbeAt = Date.now();
    if (!result.enabled) {
      // 连接配置关掉了自动续期（keep_alive_secs=0），不再排下一轮。
      restart = false;
      return;
    }
    sessionProbeFailures = 0;
    // 检查节奏跟随连接配置的 keep_alive_secs，配置改小/改大都能真正生效。
    delay = probeDelayForInterval(result.intervalSec);
    if (sessionExpired.value) {
      sessionExpired.value = false;
      toast(t("session.recovered"));
    }
  } catch (error) {
    lastSessionProbeAt = Date.now();
    const kind = errorKind(error);
    if (isSessionExpiredKind(kind)) {
      // 已确认需要人工验证（2FA 由 api 层弹框）：停掉心跳，避免反复弹框；
      // 用户完成验证后 loadWorkspace 会重新启动心跳。
      restart = false;
      sessionProbeFailures = 0;
      sessionKeepAliveActive = false;
      if (!sessionExpired.value) {
        sessionExpired.value = true;
        toast(t("session.expired"), true);
      }
    } else {
      sessionProbeFailures += 1;
      delay = sessionRetryDelay(sessionProbeFailures);
    }
  } finally {
    sessionProbing = false;
    if (restart) {
      scheduleSessionProbe(delay);
    } else {
      clearSessionTimer();
    }
  }
}

function startSessionKeepAlive(): void {
  sessionKeepAliveActive = true;
  sessionProbeFailures = 0;
  sessionExpired.value = false;
  // 立即探一次：把会话活动时间推到最新，顺便确认配置是否启用自动续期。
  scheduleSessionProbe(0);
}

/** 标签页从后台切回来时补一次：后台定时器会被浏览器节流，切回后立刻续期更稳。 */
function onVisibilityChange(): void {
  if (document.visibilityState !== "visible") return;
  if (!sessionKeepAliveActive) return;
  if (shouldProbeSession(lastSessionProbeAt, Date.now())) {
    void probeSession();
  }
}

async function loadWorkspace(): Promise<void> {
  booting.value = true;
  try {
    overview.value = await archeryApi.overview();
    otp.value.user = overview.value?.username ?? "";
    instances.value = await archeryApi.instances();
    bootError.value = "";
    await restoreState();
    await ensureDbOptions(active.value.instanceName);
    void loadAnnouncement();
    void loadDashboard();
    void loadFavorites();
    void loadTodoCount();
    startSessionKeepAlive();
  } catch (error) {
    handleFailure(error);
  } finally {
    booting.value = false;
  }
}

async function bootstrap(): Promise<void> {
  booting.value = true;
  bootError.value = "";
  try {
    const result = await archeryApi.connect();
    // 宿主 context 没有 connectionId 时，用 sidecar 回传的 id 兜底。
    if (!getConnectionId() && result.connectionId) {
      setConnectionId(result.connectionId);
    }
    if (result.pendingTwofa) {
      otp.value.method = result.twofaType ?? "totp";
      otp.value.user = result.username ?? otp.value.user;
      otp.value.open = true;
    } else {
      booting.value = false;
      await loadWorkspace();
    }
  } catch (error) {
    const kind = errorKind(error);
    if (kind === "twofa_required") {
      otp.value.open = true;
    } else {
      bootError.value = describeError(error);
    }
  } finally {
    booting.value = false;
  }
}

function handleFailure(error: unknown): void {
  const kind = errorKind(error);
  bootError.value = describeError(error);
  stopSessionKeepAlive();
  if (kind === "twofa_required" || kind === "auth_required") {
    otp.value.open = true;
    otp.value.error = "";
    return;
  }
  toast(describeError(error), true);
}

async function ensureDbOptions(instanceName: string): Promise<void> {
  if (!instanceName || dbCache.value[instanceName] || dbPending.value[instanceName]) return;
  dbPending.value[instanceName] = true;
  try {
    const instance = instances.value.find((item) => item.name === instanceName);
    dbCache.value[instanceName] = await archeryApi.resources({
      instanceName,
      instanceId: instance?.id,
      resourceType: "database",
    });
  } catch (error) {
    toast(describeError(error), true);
  } finally {
    dbPending.value[instanceName] = false;
  }
}

/** 打开「库」下拉时补一次候选：实例刚切换、启动时没拉到都能在这里补上。 */
function openDbOptions(): void {
  void ensureDbOptions(active.value.instanceName);
}

/** 打开「实例」下拉时若还没拉到实例清单，补一次（失败只提示，不影响页面）。 */
async function ensureInstances(): Promise<void> {
  if (instances.value.length > 0 || instancesLoading.value) return;
  instancesLoading.value = true;
  try {
    instances.value = await archeryApi.instances();
  } catch (error) {
    toast(describeError(error), true);
  } finally {
    instancesLoading.value = false;
  }
}

async function submitOtp(code: string): Promise<void> {
  otp.value.submitting = true;
  otp.value.error = "";
  try {
    const result = await archeryApi.connect(code);
    if (result.pendingTwofa) {
      otp.value.error = t("login.invalid");
      return;
    }
    otp.value.open = false;
    otpResolver?.(true);
    otpResolver = null;
    await loadWorkspace();
  } catch (error) {
    otp.value.error = describeError(error);
  } finally {
    otp.value.submitting = false;
  }
}

function closeOtp(): void {
  otp.value.open = false;
  otpResolver?.(false);
  otpResolver = null;
  if (!overview.value) {
    bootError.value = t("status.failed");
  }
}

function instanceOf(name: string): InstanceItem | undefined {
  return instances.value.find((item) => item.name === name);
}

/** 当前选区 + 光标：所有执行入口（按钮 / 编辑器快捷键 / 全局快捷键）都读同一份。 */
function editorSelection(): { selection: string; cursor?: number } {
  return {
    selection: sqlEditor.value?.selectedText() ?? "",
    cursor: sqlEditor.value?.getCursor(),
  };
}

/**
 * 执行一条语句；`fresh` 为真时新开一条结果页签（逐条执行的第 2 条起）。
 * 返回是否成功：批量执行时失败即停，不再往下跑。
 */
type RunTarget = Pick<QueryTab, "instanceName" | "dbName" | "limitNum">;
function captureTarget({ instanceName, dbName, limitNum }: QueryTab): RunTarget {
  return { instanceName, dbName, limitNum };
}
async function execute(tab: QueryTab, target: RunTarget, sql: string, info = "", fresh = false): Promise<boolean> {
  if (tab === active.value && maximized.value === "editor") maximized.value = null;
  // 已锁定的结果不参与复用。
  const panel = fresh
    ? pushPanel(tab, createResultPanel(nextResultIndex(tab.panels)))
    : ensureResultPanel(tab);
  panel.sql = sql;
  const instance = instanceOf(target.instanceName);
  panel.source = {
    executedAt: new Date().toISOString(),
    instanceName: target.instanceName, instanceId: instance?.id, dbName: target.dbName,
    dbType: instance?.dbType ?? "", sql,
  };
  panel.limitNum = target.limitNum;
  panel.running = true;
  panel.result = null;
  panel.notes = undefined;
  panel.noteStatus = undefined;
  panel.snapshotAt = undefined;
  Object.assign(panel.view, createResultView(target.limitNum));
  panel.error = "";
  panel.errorKind = "";
  panel.info = "";
  tab.activePanel = panel.id;
  tab.error = "";
  tab.errorKind = "";
  tab.info = "";
  try {
    const result = await archeryApi.query({
      instanceName: target.instanceName,
      dbName: target.dbName,
      sqlContent: sql,
      limitNum: target.limitNum,
    });
    panel.result = result;
    const key = layoutKey(panel.source, result.columns);
    const layout = layouts.value.find(item => item.key === key && item.visible.length === result.columns.length);
    Object.assign(panel.view, layout ? copyLayout(layout) : defaultLayout(result.columns.length));
    if (result.columns.length) void loadNotes(panel, panel.source);
    if (result.columns.length === 0) {
      panel.info = t("result.noColumns");
    } else if (info) {
      panel.info = info;
    } else if (result.warning) {
      panel.info = result.warning;
    }
    tab.info = panel.info;
    return true;
  } catch (error) {
    // 失败的那次留在自己的 tab 里（可关闭），同时回到「消息」看错误详情。
    panel.error = (tab.progress && tab.progress.total > 1 ? t("pro.failed", { index: tab.progress.index, total: tab.progress.total }) + " · " : "") + describeError(error);
    panel.errorKind = errorKind(error);
    tab.error = panel.error;
    tab.errorKind = panel.errorKind;
    tab.activePanel = MESSAGE_PANEL_ID;
    if (panel.errorKind === "twofa_required" || panel.errorKind === "auth_required") {
      otp.value.open = true;
    }
    return false;
  } finally {
    panel.running = false;
  }
}

/** 整批执行期间保持「运行中」：逐条之间不给按钮 / 快捷键重入的机会。 */
async function withRunning(tab: QueryTab, task: () => Promise<void>): Promise<void> {
  tab.running = true;
  tab.progress = { start: Date.now(), index: 1, total: 1 };
  try {
    await task();
    tab.lastRun = tab.error ? "failed" : "success";
  } finally {
    tab.running = false;
    tab.progress = undefined;
  }
}

/** 逐条顺序执行：第 1 条落当前结果页签，其余各开一条；中途失败即停。 */
async function runAllSteps(tab: QueryTab, steps: RunStep[]): Promise<void> {
  const target = captureTarget(tab);
  await withRunning(tab, async () => {
    for (const [at, step] of steps.entries()) {
      Object.assign(tab.progress!, { index: at + 1, total: steps.length });
      const info =
        step.total > 1
          ? t("editor.statementHint", { index: step.index, total: step.total })
          : "";
      const ok = await execute(tab, target, step.text, info, at > 0);
      if (!ok) return;
    }
  });
}

async function run(selection = "", cursor?: number): Promise<void> {
  const tab = active.value;
  if (tab.running) return;
  if (!tab.instanceName || !tab.dbName) {
    toast(t("editor.needInstance"), true);
    return;
  }
  const picked = editorSelection();
  const steps = runSteps(tab.sql, selection || picked.selection, cursor ?? picked.cursor);
  if (steps.length === 0) {
    toast(t("editor.needSql"), true);
    return;
  }
  if (steps.some(step => templateSlots(step.text).length)) {
    pending.value = { tab, steps, plan: false, dbType: instanceOf(tab.instanceName)?.dbType ?? "" };
    return;
  }
  await runAllSteps(tab, steps);
}

async function confirmParams(steps: RunStep[]) {
  const request = pending.value;
  if (!request || request.tab.running) return;
  pending.value = undefined;
  if (request.plan) {
    await runPlan(request.tab, steps[0].text);
  } else {
    await runAllSteps(request.tab, steps);
  }
}

async function explain(): Promise<void> {
  const tab = active.value;
  if (tab.running) return;
  if (!tab.instanceName || !tab.dbName) {
    toast(t("editor.needInstance"), true);
    return;
  }
  const picked = editorSelection();
  // 执行计划只解释一条：选区优先取第 1 条，否则取光标所在语句。
  const sql = runSteps(tab.sql, picked.selection, picked.cursor)[0]?.text ?? "";
  if (!sql.trim()) {
    toast(t("editor.needSql"), true);
    return;
  }
  if (templateSlots(sql).length) {
    pending.value = {
      tab, steps: [{ text: sql, index: 1, total: 1 }], plan: true,
      dbType: instanceOf(tab.instanceName)?.dbType ?? "",
    };
    return;
  }
  await runPlan(tab, sql);
}

async function runPlan(tab: QueryTab, sql: string) {
  const plan = explainSql(sql, instanceOf(tab.instanceName)?.dbType ?? "");
  if (!plan) {
    toast(t("editor.explainUnsupported"), true);
    return;
  }
  await withRunning(tab, async () => {
    await execute(tab, captureTarget(tab), plan, t("editor.explainDone"));
  });
}

function beautify(): void {
  const tab = active.value;
  if (!tab.sql.trim()) {
    toast(t("editor.needSql"), true);
    return;
  }
  try {
    tab.sql = formatSql(tab.sql, instanceOf(tab.instanceName)?.dbType ?? "");
    persist();
    toast(t("editor.formatted"));
  } catch {
    toast(t("editor.formatUnsupported"), true);
  }
}

async function loadFavorites(): Promise<void> {
  if (favoritesLoading.value) return;
  favoritesLoading.value = true;
  try {
    const page = await archeryApi.queryLogs({ limit: 50, star: true });
    favorites.value = page.rows ?? [];
  } catch {
    // 常用查询只是快捷入口，拉不到时不影响主流程。
  } finally {
    favoritesLoading.value = false;
  }
}

function applyFavorite(): void {
  const row = favorites.value.find((item) => item.id === Number(favoriteId.value));
  favoriteId.value = "";
  if (!row) return;
  const tab = active.value;
  tab.sql = row.sql;
  if (row.alias) tab.title = row.alias;
  if (row.instanceName) tab.instanceName = row.instanceName;
  if (row.dbName) tab.dbName = row.dbName;
  activateLatestResult(tab);
  void ensureDbOptions(tab.instanceName);
  persist();
  toast(t("toast.loadedHistory"));
}

/** 下拉和编辑器共用当前库的表清单。 */
async function loadTableOptions(): Promise<void> {
  const target = editorTarget.value;
  if (!target) return;
  tableLoading.value = true;
  try {
    const tables = await listSqlTables(target);
    if (editorTarget.value === target) tableOptions.value = tables;
  } catch (error) {
    if (editorTarget.value === target) toast(describeError(error), true);
  } finally {
    if (editorTarget.value === target) tableLoading.value = false;
  }
}

function applyTarget(instance: InstanceItem, db: string): void {
  const tab = active.value;
  tab.instanceName = instance.name;
  tab.dbName = db;
  void ensureDbOptions(instance.name);
  void loadTableOptions();
  persist();
}

function pickTable(payload: { instance: InstanceItem; db: string; table: string }): void {
  applyTarget(payload.instance, payload.db);
  void selectTable(payload.table);
}

/** 选中表后开一条表结构 tab；同一张表再点一次就原地刷新，不重复开。 */
async function selectTable(name: string): Promise<void> {
  const tab = active.value;
  const instance = instanceOf(tab.instanceName);
  if (!instance || !tab.dbName || !name) {
    toast(t("editor.needInstance"), true);
    return;
  }
  const target = { instanceName: instance.name, dbName: tab.dbName, tableName: name };
  maximized.value = null;
  const existing = findDescribePanel(tab.panels, target);
  const panel = existing ?? pushPanel(tab, createDescribePanel(target));
  tab.activePanel = panel.id;
  await fetchDescribe(instance, panel);
}

async function fetchDescribe(instance: InstanceItem, panel: DescribePanelTab): Promise<void> {
  const started = performance.now();
  panel.loading = true;
  panel.error = "";
  panel.data = null;
  panel.elapsed = 0;
  panel.fetchedAt = "";
  try {
    panel.data = await archeryApi.describe({
      instanceName: instance.name,
      instanceId: instance.id,
      dbName: panel.dbName,
      tbName: panel.tableName,
    });
  } catch (error) {
    panel.error = describeError(error);
  } finally {
    panel.loading = false;
    panel.elapsed = (performance.now() - started) / 1000;
    panel.fetchedAt = new Date().toLocaleTimeString();
  }
}

function loadHistory(row: QueryLogRow): void {
  const tab = active.value;
  tab.sql = row.sql;
  if (row.instanceName) tab.instanceName = row.instanceName;
  if (row.dbName) tab.dbName = row.dbName;
  activateLatestResult(tab);
  void ensureDbOptions(tab.instanceName);
  go({ page: "query" });
  toast(t("toast.loadedHistory"));
}

async function copy(text: string, label: string): Promise<void> {
  try {
    await archeryApi.copy(text);
    toast(`${label} · ${t("app.copied")}`);
  } catch (error) {
    toast(describeError(error), true);
  }
}

function addTab(): void {
  const tab = createTab({
    instanceName: active.value.instanceName,
    dbName: active.value.dbName,
  });
  tabs.value.push(tab);
  activeIndex.value = tabs.value.length - 1;
  persist();
}

function isDirty(tab: QueryTab) {
  return tab.sql !== (savedSql.value.get(tab.id) ?? "");
}

function openTabMenu(tab: QueryTab, event: MouseEvent | KeyboardEvent) {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  tabMenu.value = event instanceof MouseEvent
    ? { tab, x: event.clientX, y: event.clientY }
    : { tab, x: box.left, y: box.bottom };
}

function restoreTab() {
  tabMenu.value = undefined;
  const [last, ...rest] = closedTabs.value;
  if (!last) return;
  closedTabs.value = rest;
  const index = last.pinned ? 0 : tabs.value.length;
  tabs.value.splice(index, 0, createTab(last));
  selectTab(index);
}

function moveTab(tab: QueryTab, index: number) {
  const current = active.value;
  tabs.value.splice(tabs.value.indexOf(tab), 1);
  tabs.value.splice(index, 0, tab);
  activeIndex.value = tabs.value.indexOf(current);
}
function pinTab(tab: QueryTab) {
  tabMenu.value = undefined;
  tab.pinned = !tab.pinned;
  moveTab(tab, tabs.value.filter(item => item !== tab && item.pinned).length);
}
function reorderTab(target: QueryTab) {
  if (draggedTab && !!draggedTab.pinned === !!target.pinned) moveTab(draggedTab, tabs.value.indexOf(target));
  draggedTab = undefined;
}
function renameTab(tab: QueryTab) {
  tabMenu.value = undefined;
  renameTarget.value = tab;
  renameText.value = tabLabel(tab);
}
function finishRename() {
  if (renameTarget.value) renameTarget.value.title = renameText.value.trim();
  renameTarget.value = undefined;
}

function otherTabs(tab: QueryTab) {
  return tabs.value.filter(item => item !== tab && !item.running && !item.pinned);
}

function requestClose(tab: QueryTab, others = false) {
  tabMenu.value = undefined;
  if (others || isDirty(tab)) {
    // 执行中的标签即使在确认期间完成，也不应被追加到待关闭清单。
    closing.value = { tab, others: others ? new Set(otherTabs(tab)) : undefined };
  } else {
    closeTab(tab);
  }
}

function closeTab(tab: QueryTab, others?: Set<QueryTab>) {
  closing.value = undefined;
  if (!others && (tab.running || tab.pinned)) return;
  const removed = others ? [...others].filter(item => !item.running) : [tab];
  closedTabs.value = [...removed.reverse().map(savedTab), ...closedTabs.value].slice(0, 20);
  const previous = active.value;
  if (others) {
    tabs.value = tabs.value.filter(item => !others.has(item) || item.running);
    activeIndex.value = tabs.value.indexOf(tab);
  } else {
    const index = tabs.value.indexOf(tab);
    tabs.value.splice(index, 1);
    if (!tabs.value.length) tabs.value.push(createTab());
    activeIndex.value = previous === tab ? Math.min(index, tabs.value.length - 1) : tabs.value.indexOf(previous);
  }
  persist();
}

function openRecent(row: QueryLogRow) {
  const tab = createTab({ sql: row.sql, title: row.alias || "", instanceName: row.instanceName, dbName: row.dbName });
  const pruned = pruneTabTargets([tab], instanceNames.value);
  if (pruned.dropped) toast(t("toast.foreignTarget", { n: 1 }));
  maximized.value = null;
  tabs.value.push(pruned.tabs[0]);
  selectTab(tabs.value.length - 1);
}

function selectTab(index: number): void {
  activeIndex.value = index;
  void ensureDbOptions(active.value.instanceName);
  void loadTableOptions();
}

/** 换实例：库必须重选，顺带把库清单拉回来。 */
function onInstancePick(name: string): void {
  const tab = active.value;
  if (tab.instanceName === name) return;
  tab.instanceName = name;
  tab.dbName = "";
  void ensureDbOptions(name);
  persist();
}

function onDbPick(name: string): void {
  const tab = active.value;
  if (tab.dbName === name) return;
  tab.dbName = name;
  persist();
}

async function restoreState(): Promise<void> {
  try {
    const state = await archeryApi.loadState();
    if (!state) return;
    if (Array.isArray(state.tabs) && state.tabs.length > 0) {
      const restored = state.tabs.map((saved) =>
        createTab({
          ...saved,
          // 老状态里可能没有/是脏行数，退回默认值，避免下拉选不中任何一项
          limitNum: Number.isFinite(saved.limitNum) ? saved.limitNum : 100,
        }),
      );
      // 别的环境遗留 / 本环境已下线的实例：清掉目标但保留 SQL，避免页签指向不存在的实例。
      const pruned = pruneTabTargets(restored, instances.value.map((item) => item.name));
      tabs.value = pruned.tabs;
      savedSql.value = sqlSnapshot();
      activeIndex.value = Math.min(Math.max(0, state.activeIndex ?? 0), tabs.value.length - 1);
      if (pruned.dropped > 0) toast(t("toast.foreignTarget", { n: pruned.dropped }));
    }
    if (state.deskTools) deskTools.value = { ...defaults, ...state.deskTools };
    if (Array.isArray(state.workspaces)) workspaces.value = state.workspaces.filter(item => item?.tabs?.length);
    if (state.snippets) snippets.value = state.snippets;
    if (Array.isArray(state.templates)) {
      templates.value = state.templates.filter(item => item && typeof item.name === "string" && typeof item.sql === "string");
    }
    if (Array.isArray(state.layouts)) layouts.value = state.layouts.filter(validLayout).slice(0, 30);
    if (Array.isArray(state.relations)) {
      relations.value = state.relations.filter(rule => rule &&
        [rule.instanceName, rule.dbName, rule.sourceTable, rule.sourceField, rule.table, rule.field]
          .every(part => typeof part === "string"));
    }
    if (typeof state.editorRatio === "number") {
      editorRatio.value = Math.max(0.2, Math.min(0.8, state.editorRatio));
    } else if (state.editorHeight && state.editorHeight > 0) {
      // 旧版仅保存编辑区像素高度，换算为含标题栏的分栏比例。
      editorRatio.value = Math.max(0.2, Math.min(0.8, (state.editorHeight + 44) / (window.innerHeight - 78)));
    }
    if (state.sidebarWidth) sidebarWidth.value = Math.max(200, Math.min(420, state.sidebarWidth));
    if (typeof state.navCollapsed === "boolean") navCollapsed.value = state.navCollapsed;
    if (typeof state.resourceOpen === "boolean") resourceOpen.value = state.resourceOpen;
    if (state.density && rowDensities.includes(state.density)) density.value = state.density;
    if (typeof state.showNotes === "boolean") showNotes.value = state.showNotes;
    if (typeof state.showTypes === "boolean") showTypes.value = state.showTypes;
    if (typeof state.exportDir === "string") exportDir.value = state.exportDir;
    if (typeof state.auditOpen === "boolean") navGroups.value.audit = state.auditOpen;
    for (const key of Object.keys(navGroups.value)) {
      const open = state.navGroups?.[key];
      if (typeof open === "boolean") navGroups.value[key] = open;
    }
    if (typeof state.route === "string") {
      const restored = parseRouteKey(state.route);
      if (restored) route.value = restored;
    }
  } catch {
    // 状态只是锦上添花，读取失败不影响使用。
  }
}

/** 导出成功后记住目录：下次「另存为」默认打开它，并随 uiState 落盘。 */
function onExportDir(dir: string): void {
  if (!dir || dir === exportDir.value) return;
  exportDir.value = dir;
  persist();
}

function currentState(): UiState {
  return {
    deskTools: deskTools.value,
    workspaces: workspaces.value,
    snippets: snippets.value,
    tabs: savedTabs.value,
    relations: relations.value,
    templates: templates.value,
    layouts: layouts.value,
    activeIndex: activeIndex.value,
    editorRatio: editorRatio.value,
    navCollapsed: navCollapsed.value,
    resourceOpen: resourceOpen.value,
    density: density.value,
    showNotes: showNotes.value,
    showTypes: showTypes.value,
    navGroups: { ...navGroups.value },
    sidebarWidth: sidebarWidth.value,
    exportDir: exportDir.value,
    route: routeKey(route.value),
    auditOpen: navGroups.value.audit,
  };
}

function sqlSnapshot() {
  return new Map(tabs.value.map(tab => [tab.id, tab.sql]));
}

// 以实际提交的 SQL 为准。保存期间再输入的内容，仍属于未保存修改。
async function saveWorkspace() {
  const snapshot = sqlSnapshot();
  await archeryApi.saveState(currentState());
  savedSql.value = snapshot;
}

function persist(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void saveWorkspace().catch(error => toast(t("ix.stateError") + describeError(error), true));
  }, 600);
}

const relationError = ref("");
async function saveRelations(next: RelationRule[]) {
  if (saveTimer) clearTimeout(saveTimer);
  relationError.value = "";
  const previous = relations.value;
  relations.value = next;
  const pending = relations.value;
  try {
    await saveWorkspace();
  } catch (error) {
    if (relations.value !== pending) return;
    relations.value = previous;
    relationError.value = t("wb.saveFailed") + describeError(error);
    if (!related.value) toast(relationError.value, true);
  }
}

function dragEditor(event: MouseEvent): void {
  event.preventDefault();
  const startY = event.clientY;
  const splitter = event.currentTarget as HTMLElement;
  const height = queryColumn.value!.clientHeight;
  const startHeight = splitter.previousElementSibling!.getBoundingClientRect().height;
  const move = (moveEvent: MouseEvent) => {
    editorRatio.value = Math.min(0.8, Math.max(0.2, (startHeight + moveEvent.clientY - startY) / height));
  };
  const up = () => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
    persist();
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
}

function dragSidebar(event: MouseEvent): void {
  event.preventDefault();
  const startX = event.clientX;
  const startWidth = (event.currentTarget as HTMLElement).previousElementSibling!.getBoundingClientRect().width;
  const move = (moveEvent: MouseEvent) => {
    sidebarWidth.value = Math.min(
      Math.max(200, startWidth + moveEvent.clientX - startX),
      420,
    );
  };
  const up = () => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
    persist();
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.defaultPrevented || document.querySelector("dialog[open], .modal-mask")) return;
  if (route.value.page === "query" && (event.metaKey || event.ctrlKey)) {
    if (event.key.toLowerCase() === "k") {
      event.preventDefault();
      search();
      return;
    }
    if (event.shiftKey && event.key.toLowerCase() === "t" && closedTabs.value.length) {
      event.preventDefault();
      maximized.value = null;
      restoreTab();
      return;
    }
    const delta = event.key === "PageUp" ? -1 : event.key === "PageDown" ? 1 :
      event.shiftKey && event.code === "BracketLeft" ? -1 : event.shiftKey && event.code === "BracketRight" ? 1 : 0;
    if (delta) {
      event.preventDefault();
      selectTab((activeIndex.value + delta + tabs.value.length) % tabs.value.length);
      return;
    }
  }
  if (!(event.ctrlKey || event.metaKey) || event.key !== "Enter") return;
  if (route.value.page !== "query" || maximized.value === "result") return;
  const target = event.target as HTMLElement | null;
  if (target?.closest(".cm-editor")) return;
  event.preventDefault();
  void run();
}

onMounted(async () => {
  window.addEventListener("keydown", onKeydown);
  document.addEventListener("visibilitychange", onVisibilityChange);
  // 宿主在 ready 之后才填充 context，必须先 await，否则 connectionId 读到空值。
  await plugin?.ready;
  const context = plugin?.context as Record<string, unknown> | undefined;
  setConnectionId(resolveConnectionId(context));
  connectionName.value = resolveConnectionName(context);
  setLocale(plugin?.locale);
  applyTheme();
  document.title = t("app.title");
  await bootstrap();
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeydown);
  document.removeEventListener("visibilitychange", onVisibilityChange);
  stopSessionKeepAlive();
  if (saveTimer) clearTimeout(saveTimer);
});

// 只监听需要落盘的编辑器信息和关联规则，不遍历查询结果、选区及筛选值。
const seconds = ref(0);
watch(() => active.value.progress, (progress, _, cleanup) => {
  if (!progress) return;
  const tick = () => seconds.value = Math.floor((Date.now() - progress.start) / 1000);
  tick();
  const timer = setInterval(tick, 500);
  cleanup(() => clearInterval(timer));
});
const savedTabs = computed(() => tabs.value.map(savedTab));
watch([savedTabs, activeIndex, resourceOpen, navCollapsed, density, showNotes, showTypes], persist);
watch(() => active.value.id, () => {
  const strip = editorTabs.value;
  const tab = strip?.querySelector<HTMLElement>(".panel-head-tab.active");
  if (!strip || !tab) return;
  const bounds = strip.getBoundingClientRect();
  const rect = tab.getBoundingClientRect();
  if (rect.left < bounds.left) strip.scrollLeft += rect.left - bounds.left;
  else if (rect.right > bounds.right) strip.scrollLeft += rect.right - bounds.right;
}, { flush: "post" });
/**
 * 切页时检查一次公告：所有页面共用同一份数据，
 * 60 秒 TTL 内直接复用，超过才重新请求 Archery 首页。
 */
watch(
  () => routeKey(route.value),
  () => {
    void loadAnnouncement();
  },
);
/** 离开待办页时补一次计数：审核后直接跳到别的页，铃铛数字也要跟着更新。 */
watch(
  () => route.value.page,
  (page, prev) => {
    if (prev === "todo" && page !== "todo") void loadTodoCount();
  },
);
watch(
  () => [active.value?.instanceName, active.value?.dbName] as const,
  ([name, db]) => {
    tableOptions.value = [];
    if (!db) tableLoading.value = false;
    if (name) void ensureDbOptions(name);
    if (name && db) void loadTableOptions();
  },
);
</script>

<template>
  <div class="app-shell">
    <AppHeader
      :connection-name="connectionName"
      :brand="dashboardPayload?.brand ?? ''"
      :brand-suffix="dashboardPayload?.brandSuffix ?? ''"
      :username="overview?.username ?? ''"
      :version="overview?.version ?? ''"
      :read-only="overview?.readOnly ?? false"
      :status="statusClass"
      :status-label="statusLabel"
      :todo-count="todoCount"
      @home="go({ page: 'dashboard' })"
      @notifications="go({ page: 'todo' })"
      @settings="toast(t('toast.settingsHint'))"
      @two-factor="twoFactorOpen = true"
      @change-password="changePasswordOpen = true"
      @logout="toast(t('toast.logoutHint'))"
    />

    <div v-if="booting && !instances.length && !bootError" class="boot-screen">
      <span class="spinner"></span>
      <span>{{ t("status.connecting") }}</span>
    </div>

    <div v-else-if="bootError && !instances.length" class="boot-screen">
      <strong>{{ t("status.failed") }}</strong>
      <span class="boot-detail">{{ bootError }}</span>
      <button class="btn" @click="bootstrap">{{ t("app.retry") }}</button>
    </div>

    <div v-else class="app-body">
      <SideNav
        :active="navActive"
        :active-child="navChild"
        :open="navGroups"
        :collapsed="navCollapsed"
        @collapse="navCollapsed = !navCollapsed"
        :version="overview?.version ?? ''"
        @select="onNavSelect"
        @select-child="onSelectChild"
        @toggle="onNavToggle"
      />

      <main class="app-main">
        <AnnouncementBar :announcement="announcement" />

        <DashboardView
          v-if="route.page === 'dashboard'"
          :overview="overview"
          :instances="instances"
          :payload="dashboardPayload"
          :trends="dashboardTrends"
          :loading="dashboardLoading"
          :range-start="dashboardRange.start"
          :range-end="dashboardRange.end"
          @more="onMetricMore"
          @refresh="loadWorkspace"
          @range-change="changeDashboardRange"
        />

        <section v-else-if="route.page === 'query'" class="query-page">
          <InstanceTree
            v-if="showResourceTree"
            v-show="!maximized"
            class="instance-panel"
            :instances="instances"
            :active-instance="active.instanceName"
            :active-db="active.dbName"
            :style="{ width: `${sidebarWidth}px` }"
            @pick-db="(payload) => applyTarget(payload.instance, payload.db)"
            @generate="searchDialog = $event"
            @pick-table="pickTable"
            @refresh="loadWorkspace"
          />
          <div v-if="showResourceTree && !maximized" class="splitter-v" @mousedown="dragSidebar"></div>

          <div
            ref="queryColumn"
            class="query-column"
            :style="{ '--editor-size': (editorRatio * 100) + '%' }"
            :data-focus="maximized"
            :class="{
              'is-describe': describeMode,
              'is-history': historyMode,
              'is-result-grid': resultGridMode,
            }"
          >
            <SqlTemplates v-if="editing" :templates="templates" :current="active.sql"
              :busy="templateBusy" :error="templateError" @save="saveTemplates" @close="editing = false" @load="openTemplate" />
            <QueryParams v-if="pending" :target="pending.tab.instanceName + ' / ' + pending.tab.dbName"
              :steps="pending.steps" :db-type="pending.dbType" :plan="pending.plan"
              @close="pending = undefined" @confirm="confirmParams" />
            <section v-show="maximized !== 'result'" class="panel query-panel">
              <div class="panel-heading panel-heading-tabs">
                <DeskWorkspaces v-if="deskDialog==='task'" :items="workspaces" :count="tabs.length"
                  @save="updateTask" @drop="updateTask($event,true)" @open="openTask" @close="deskDialog=undefined" />
                <DeskTools v-else-if="deskDialog" :settings="deskDialog==='settings'" :config="deskTools" :instance="instanceOf(active.instanceName)"
                  :db="active.dbName" @close="deskDialog=undefined" @save="saveTools({ deskTools: $event })" @open="openGenerated" />
                <DeskSearch v-if="searchDialog" v-bind="searchDialog" :instances="instances" @close="searchDialog = undefined"
                  @history="searchDialog = undefined; openRecent($event)" @open="openGenerated" />
                <DeskSnippets v-if="snippetDialog" :snippets="snippets" @close="snippetDialog=false"
                  @save="saveTools({ snippets: $event })" />
                <ResultPopover v-if="toolsMenu" v-bind="toolsMenu" :label="t('pro.tools')" menu @close="toolsMenu=undefined">
                  <div class="rg-context">
                    <button role="menuitem" @click="toolsMenu=undefined; deskDialog='diagnostics'">{{ t("pro.diagnostics") }}…</button>
                    <button role="menuitem" @click="toolsMenu=undefined; deskDialog='task'">{{ t("pro.task") }}…</button>
                    <hr />
                    <button role="menuitem" @click="editorCommand('find')">{{ t("pro.find") }} · {{ modifier }}F</button>
                    <button role="menuitem" @click="editorCommand('next')">{{ t("pro.next") }} · {{ modifier }}D</button>
                    <button role="menuitem" @click="editorCommand('all')">{{ t("pro.all") }} · {{ modifier }}⇧L</button>
                    <button role="menuitem" @click="toolsMenu=undefined; snippetDialog=true">{{ t("pro.snippets") }}…</button>
                  </div>
                </ResultPopover>
                <ToolDialog v-if="renameTarget" :title="t('pro.rename')" @close="renameTarget = undefined">
                  <input class="form-control" autofocus v-model="renameText" :aria-label="t('pro.rename')" maxlength="80"
                    @focus="($event.target as HTMLInputElement).select()" @keydown.enter.prevent="finishRename" />
                  <template #actions><button class="btn primary" @click="finishRename">{{ t("app.save") }}</button></template>
                </ToolDialog>
                <ResultPopover v-if="tabMenu" :x="tabMenu.x" :y="tabMenu.y" :label="t('desk.menu')" menu @close="tabMenu = undefined">
                  <div class="rg-context">
                    <div class="rg-context-label"><strong>{{ tabLabel(tabMenu.tab) }}</strong></div>
                    <button role="menuitem" @click="renameTab(tabMenu.tab)">{{ t("pro.rename") }}</button>
                    <button role="menuitem" @click="pinTab(tabMenu.tab)">{{ t(tabMenu.tab.pinned ? "pro.unpin" : "pro.pin") }}</button>
                    <button role="menuitem" :disabled="!closedTabs.length" @click="restoreTab">{{ t("pro.restore") }} · {{ modifier }}⇧T</button>
                    <hr />
                    <button role="menuitem" :disabled="tabMenu.tab.running || tabMenu.tab.pinned" @click="requestClose(tabMenu.tab)">{{ t("tabs.close") }}</button>
                    <button role="menuitem" :disabled="!otherTabs(tabMenu.tab).length" @click="requestClose(tabMenu.tab, true)">{{ t("desk.others") }}</button>
                  </div>
                </ResultPopover>
                <ToolDialog v-if="closing" :title="t(closing.others ? 'desk.others' : 'tabs.close')" @close="closing = undefined">
                  {{ closing.others ? t("desk.keep", { name: tabLabel(closing.tab), count: closing.others.size }) : t("desk.discard") }}
                  <template #actions>
                    <button class="btn btn-default" autofocus @click="closing = undefined">{{ t("app.cancel") }}</button>
                    <button class="btn btn-primary" @click="closeTab(closing.tab, closing.others)">{{ t(closing.others ? "desk.others" : "tabs.close") }}</button>
                  </template>
                </ToolDialog>
                <div ref="editorTabs" class="panel-head-tabs">
                  <div
                    v-for="(tab, index) in tabs"
                    :key="tab.id"
                    class="panel-head-tab"
                    :class="{ active: index === activeIndex }"
                    :title="tabLabel(tab)"
                    draggable="true" @dragstart="draggedTab = tab; $event.dataTransfer?.setData('text/plain', tab.id)"
                    @dragover.prevent @drop.prevent="reorderTab(tab)" @dragend="draggedTab = undefined"
                    @dblclick="renameTab(tab)" @contextmenu.prevent="openTabMenu(tab, $event)"
                    @click="selectTab(index)"
                  >
                    <NavIcon v-if="tab.pinned" name="pin" :size="13" />
                    <span v-if="tab.running" class="spinner tab-running" role="status" :aria-label="t('desk.running')" :title="t('desk.running')"></span>
                    <span v-else-if="tab.lastRun" class="tab-outcome" :class="tab.lastRun"
                      role="img" :aria-label="t('desk.' + tab.lastRun)" :title="t('desk.' + tab.lastRun)">
                      <NavIcon :name="tab.lastRun === 'success' ? 'check' : 'alert'" :size="14" />
                    </span>
                    <button class="tab-name" @keydown.shift.f10.prevent="openTabMenu(tab, $event)">{{ tabLabel(tab) }}</button>
                    <span v-if="isDirty(tab)" class="tab-dirty" role="img" :title="t('desk.dirty')" :aria-label="t('desk.dirty')"></span>
                    <button
                      v-if="!tab.pinned" class="tab-close" @dblclick.stop
                      :title="t('tabs.close')"
                      :disabled="tab.running"
                      @click.stop="requestClose(tab)"
                    >
                      ×
                    </button>
                  </div>
                </div>
                <button class="panel-head-add" :title="t('tabs.new')" @click="addTab">
                  <NavIcon name="plus" :size="12" />
                </button>

                <span class="spacer"></span>

                <button class="btn btn-default btn-xs query-tool pro-find" :title="t('pro.search') + ' · ' + modifier + 'K'"
                  :aria-label="t('pro.search')" @click="search"><NavIcon name="search" :size="14" /></button>
                <button class="btn btn-default btn-xs query-tool pro-tools" :title="t('pro.tools')" :aria-label="t('pro.tools')"
                  @click="showTools"><NavIcon name="tools" :size="14" /><span>{{ t("pro.tools") }}</span></button>
                <button class="btn btn-default btn-xs query-tool ix-template-link"
                  :title="t('ix.templates')" :aria-label="t('ix.templates')" @click="templateError = ''; editing = true">
                  <NavIcon name="file" :size="13" />
                  <span>{{ t("ix.templates") }}</span>
                </button>

                <span v-if="overview?.readOnly" class="query-flag">
                  {{ t("app.readOnly") }}
                </span>

                <button
                  class="btn btn-default btn-xs query-tool"
                  :class="{ 'is-on': resourceOpen && !maximized }"
                  :title="t('nav.resources')"
                  :aria-pressed="resourceOpen && !maximized"
                  :aria-label="t('nav.resources')"
                  @click="resourceOpen = !!maximized || !resourceOpen; maximized = null"
                >
                  <NavIcon name="database" :size="12" />
                  <span>{{ t("nav.resources") }}</span>
                </button>

                <label class="head-select select-shell" :title="t('editor.favorites')">
                  <NavIcon name="star" :size="12" class="head-select-icon" />
                  <select
                    v-model="favoriteId"
                    class="head-select-input"
                    :aria-label="t('editor.favorites')"
                    :disabled="favorites.length === 0"
                    @change="applyFavorite"
                  >
                    <option value="">
                      {{
                        favoritesLoading
                          ? t("app.loading")
                          : favorites.length
                            ? t("editor.favorites")
                            : t("editor.favoritesEmpty")
                      }}
                    </option>
                    <option v-for="row in favorites" :key="row.id" :value="String(row.id)">
                      {{ row.alias || sqlSummary(row.sql, 64) }}
                    </option>
                  </select>
                  <NavIcon name="chevron" :size="12" class="select-caret" />
                </label>

                <button
                  class="btn btn-default btn-xs query-tool"
                  :title="t('editor.clear')" :aria-label="t('editor.clear')"
                  @click="active.sql = ''"
                >
                  <NavIcon name="trash" :size="12" />
                  <span>{{ t("editor.clear") }}</span>
                </button>
              </div>

              <div class="query-config" :aria-label="t('query.sectionTarget')" role="group">
                <div class="config-section">
                  <div class="config-field config-instance" :title="targetPath">
                    <span v-if="environment" class="env-tag" :data-env="environment"
                      :title="t('layout.source', { name: active.instanceName })">{{ environment }}</span>
                    <span v-else class="config-field-label">{{ t("editor.instance") }}</span>
                    <PickerSelect
                      :model-value="active.instanceName"
                      :options="instanceNames"
                      :placeholder="t('editor.pickInstance')"
                      :loading="instancesLoading"
                      clearable
                      @update:model-value="onInstancePick"
                      @open="ensureInstances"
                    />
                  </div>

                  <div class="config-field config-db">
                    <span class="config-field-label">{{ t("editor.database") }}</span>
                    <PickerSelect
                      :model-value="active.dbName"
                      :options="dbNames"
                      :placeholder="t('editor.pickDatabase')"
                      :loading="dbLoading"
                      :disabled="!active.instanceName"
                      clearable
                      @update:model-value="onDbPick"
                      @open="openDbOptions"
                    />
                  </div>

                  <div class="config-field config-table">
                    <TablePicker
                      :value="lastDescribeTable"
                      :tables="tableOptions"
                      :loading="tableLoading"
                      :disabled="!active.instanceName || !active.dbName"
                      @open="loadTableOptions"
                      @select="selectTable"
                    />
                  </div>

                  <label class="config-field config-field-limit" :title="t('query.tipLimit')">
                    <span class="config-field-label">{{ t("editor.limit") }}</span>
                    <span class="select-shell">
                      <select
                        v-model.number="active.limitNum"
                        class="form-control form-control-sm"
                        :title="active.limitNum < 0 ? t('editor.limitMax') : t('query.tipLimit')"
                        :aria-label="t('editor.limit')"
                      >
                        <!-- 旧版本存下来的自定义行数不在候选里，单独留一项，别让它显示成空白 -->
                        <option v-if="!limitOptions.includes(active.limitNum)" :value="active.limitNum">
                          {{ active.limitNum }}
                        </option>
                        <option v-for="value in limitOptions" :key="value" :value="value">
                          {{ limitOptionLabel(value) }}
                        </option>
                      </select>
                      <NavIcon name="chevron" :size="12" class="select-caret" />
                    </span>
                  </label>
                </div>

                <div class="config-run">
                  <div class="config-actions">
                    <button class="btn btn-default" @click="beautify">
                      {{ t("editor.beautify") }}
                    </button>
                    <button class="btn btn-default" @click="explain">
                      {{ t("editor.explain") }}
                    </button>
                    <button class="btn btn-success" :disabled="active.running" :title="t('query.tipRun')" @click="run()">
                      <span v-if="active.running" class="spinner"></span>
                      <NavIcon v-else name="run" :size="13" />
                      <span>{{ t("editor.run") }}</span>
                      <span class="kbd">{{ modifier }} ↵</span>
                    </button>
                  </div>

                  <button class="pane-toggle" :title="t(maximized ? 'layout.restore' : 'layout.editor')"
                    :aria-label="t(maximized ? 'layout.restore' : 'layout.editor')" @click="togglePane('editor')">
                    <NavIcon :name="maximized ? 'restore' : 'maximize'" />
                  </button>
                </div>
              </div>
              <div class="panel-body query-body">
                <div class="editor-wrap">
                  <SqlEditor
                    ref="sqlEditor"
                    v-model="active.sql"
                    :tab-id="active.id"
                    :target="editorTarget" :snippets="snippets" @search="search"
                    @run="(payload) => run(payload.selection, payload.cursor)"
                  />
                </div>
              </div>
            </section>

            <div v-if="!maximized" class="splitter-h" @mousedown="dragEditor"></div>

            <RelatedQuery v-if="related" :source="related.source" :source-field="related.field"
              :cells="related.cells" :rules="relations" :error="relationError" @rules="saveRelations"
              @close="related = undefined" @open="openRelated" @copy="text => { related = undefined; copy(text, 'SQL') }" />
            <section v-show="maximized !== 'editor'" class="panel result-panel"
              :class="{ 'is-start': resultPanel && !resultPanel.result && !resultPanel.error && !resultPanel.running }">
              <div class="panel-heading result-heading" @dblclick.self="togglePane('result')">
                <h2 class="panel-title" :title="t('layout.double')" @dblclick="togglePane('result')">{{ t("result.panelTitle") }}</h2>

                <ul ref="resultTabs" class="nav-tabs result-tabs">
                  <li v-for="panel in active.panels" :key="panel.id">
                    <button
                      class="nav-tab"
                      :class="{
                        active: active.activePanel === panel.id,
                        'is-dynamic': isClosable(panel),
                      }"
                      :draggable="isClosable(panel)"
                      :title="panel.kind === 'result' ? panelLabel(panel) + ' · ' + t('wb.hint') : panelLabel(panel)"
                      @click="activatePanel(panel.id)"
                      @dblclick="panel.kind === 'result' && resultActions?.rename(panel)"
                      @contextmenu="panel.kind === 'result' && resultActions?.menu(panel, $event)"
                      @dragstart="dragPanel(panel.id, $event)"
                      @dragover.prevent
                      @drop="dropPanel(panel.id)"
                    >
                      <NavIcon v-if="panel.kind === 'result' && panel.locked" name="lock" :size="12" />
                      <span class="wb-label">{{ panelLabel(panel) }}</span>
                      <span v-if="panel.kind === 'message' && active.error" class="badge warn"
                        >!</span
                      >
                      <span
                        v-if="isClosable(panel)"
                        class="nav-tab-close"
                        :title="t('app.close')"
                        @click.stop="closePanelTab(panel.id)"
                      >
                        <NavIcon name="close" :size="11" />
                      </span>
                    </button>
                  </li>
                </ul>

                <span class="spacer" @dblclick="togglePane('result')"></span>
                <span v-if="resultPanel?.source" class="result-origin"
                  :title="resultPanel.source.instanceName + ' / ' + resultPanel.source.dbName + ' · ' + (resultPanel.source.executedAt ?? '')">
                  <NavIcon name="database" :size="13" />
                  <span>{{ resultPanel.source.instanceName }} / {{ resultPanel.source.dbName }}</span>
                  <time v-if="resultPanel.source.executedAt">{{ new Date(resultPanel.source.executedAt).toLocaleTimeString() }}</time>
                </span>
                <span v-if="active.running" class="result-running">
                  <span class="spinner"></span>
                  <template v-if="active.progress">{{ active.progress.index }}/{{ active.progress.total }} · {{ seconds }}s</template>
                </span>
                <div class="result-tab-actions">
                  <ResultActions ref="resultActions" v-model:density="density"
                    :can-pivot="!!resultGrid?.canPivot" @pivot="resultGrid?.showPivot()" @duplicates="resultGrid?.checkDuplicates()" :tabs="tabs" :active="resultPanel"
                    :next-index="nextResultIndex(active.panels)" @restored="restoreSnapshot"
                    @saved="path => toast(t('ix.saved') + ' · ' + path)"
                    :db-type="instanceOf(active.instanceName)?.dbType ?? ''" :tab-label="tabLabel" :panel-label="panelLabel"
                    @copy="copy" @duplicate="duplicate" @insert="insertSql" />
                  <button
                    class="tab-action"
                    type="button"
                    :title="t('result.addTab')"
                    :aria-label="t('result.addTab')"
                    @click="addResultTab"
                  >
                    +
                  </button>
                  <button
                    class="tab-action"
                    type="button"
                    :title="t('result.closeTab')"
                    :aria-label="t('result.closeTab')"
                    :disabled="activePanel.kind !== 'result'"
                    @click="closeResultTab"
                  >
                    −
                  </button>
                  <button class="pane-toggle" :title="t(maximized ? 'layout.restore' : 'layout.result')"
                    :aria-label="t(maximized ? 'layout.restore' : 'layout.result')" @click="togglePane('result')">
                    <NavIcon :name="maximized ? 'restore' : 'maximize'" />
                  </button>
                </div>
              </div>

              <div class="panel-body result-body">
                <ResultGrid
                  v-if="resultPanel"
                  ref="resultGrid"
                  :density="density"
                  :modifier="modifier"
                  v-model:show-notes="showNotes"
                  v-model:show-types="showTypes"
                  @recent="openRecent"
                  @history="activatePanel(HISTORY_PANEL_ID)"
                  :hidden="maximized === 'editor'"
                  :key="active.id + ':' + resultPanel.id"
                  :view="resultPanel.view"
                  :notes="resultPanel.notes" :note-status="resultPanel.noteStatus"
                  :snapshot-at="resultPanel.snapshotAt" @layout="updateLayout"
                  @related="startRelated"
                  :result="resultPanel.result"
                  :source="resultPanel.source" :trace-template="deskTools.trace" @configure="deskDialog='settings'"
                  :target-instance="active.instanceName" :target-db="active.dbName"
                  :loading="resultPanel.running"
                  :error="resultPanel.error"
                  :info="resultPanel.info"
                  :row-limit="resultPanel.limitNum"
                  :export-dir="exportDir"
                  @copy="copy"
                  @toast="(text, isError) => toast(text, isError)"
                  @save-dir="onExportDir"
                />

                <div v-else-if="activePanel.kind === 'message'" class="panel-body">
                  <div v-if="active.error" class="alert alert-danger">{{ active.error }}</div>
                  <div v-else-if="active.info" class="alert alert-info">{{ active.info }}</div>
                  <div v-else class="empty">{{ t("message.empty") }}</div>
                </div>

                <HistoryPanel
                  v-else-if="activePanel.kind === 'history'"
                  :instances="instances"
                  @load="loadHistory"
                  @toast="(text) => toast(text)"
                />

                <DescribePanel
                  v-else-if="currentDescribe"
                  :loading="currentDescribe.loading"
                  :error="currentDescribe.error"
                  :table="currentDescribe.table"
                  :data="currentDescribe.data"
                  :elapsed="currentDescribe.elapsed"
                  :fetched-at="currentDescribe.fetchedAt"
                  @copy="copy"
                />
              </div>
            </section>
          </div>
        </section>

        <HistoryView
          v-else-if="route.page === 'history'"
          :instances="instances"
          @load="loadHistory"
          @toast="(text) => toast(text)"
        />

        <DescribeView
          v-else-if="route.page === 'describe'"
          :loading="describeView.loading"
          :error="describeView.error"
          :table="describeView.table"
          :data="describeView.data"
          :elapsed="describeView.elapsed"
          :fetched-at="describeView.fetchedAt"
          @copy="copy"
        />

        <DictView
          v-else-if="route.page === 'dict'"
          :key="navEntry"
          :instances="instances"
          @toast="(text, isError) => toast(text, isError)"
        />

        <PrivilegesView
          v-else-if="route.page === 'grant'"
          :key="navEntry"
          @toast="(text, isError) => toast(text, isError)"
        />

        <TodoView
          v-else-if="route.page === 'todo'"
          :key="navEntry"
          @total="(count) => (todoCount = count)"
          @toast="(text, isError) => toast(text, isError)"
        />

        <AuditOnlineView
          v-else-if="route.page === 'audit' && route.tab === 'online'"
          :key="navEntry"
          @toast="(text, isError) => toast(text, isError)"
        />

        <PlaceholderView
          v-else-if="placeholderPage"
          :route="route"
          @back="go({ page: 'query' })"
        />
      </main>
    </div>

    <OtpDialog
      :open="otp.open"
      :username="otp.user"
      :method="otp.method"
      :submitting="otp.submitting"
      :error="otp.error"
      @submit="submitOtp"
      @close="closeOtp"
    />

    <TwoFactorDialog
      :open="twoFactorOpen"
      @close="twoFactorOpen = false"
      @toast="(text, isError) => toast(text, isError)"
    />

    <ChangePasswordDialog
      :open="changePasswordOpen"
      :username="overview?.username ?? ''"
      @close="changePasswordOpen = false"
      @toast="(text, isError) => toast(text, isError)"
    />

    <div class="toasts">
      <div v-for="item in toasts" :key="item.id" class="toast" :class="{ error: item.error }">
        {{ item.text }}
      </div>
    </div>
  </div>
</template>
