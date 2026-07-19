<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { EditorContent, useEditor } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import Table from '@tiptap/extension-table';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TableRow from '@tiptap/extension-table-row';
import TextStyle from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import { CellSelection, moveTableColumn, moveTableRow, selectedRect, selectionCell } from '@tiptap/pm/tables';
import { AllSelection, TextSelection } from '@tiptap/pm/state';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  CheckSquare,
  ChevronDown,
  Code2,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  GripVertical,
  ImageIcon,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  MoreVertical,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  Palette,
  Plus,
  Quote,
  Search,
  Strikethrough,
  Table2,
  Trash2,
  X
} from 'lucide-vue-next';
import evenoteIcon from './assets/evenote-icon-48.svg';
import { htmlToMarkdown, markdownToHtml } from './lib/markdown';

type Tag = {
  id: string;
  name: string;
  count?: number;
};

type Note = {
  id: string;
  title: string;
  file_path: string;
  created_time: string;
  updated_time: string;
  tags: Tag[];
};

type SortMode = 'updated' | 'created' | 'title';
type ExportType = 'markdown' | 'txt';
type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;
type ToolbarMenu = 'heading' | 'format' | 'insert' | 'color' | 'more';
type TableAlignment = 'left' | 'center' | 'right';
type TableHandleKind = 'row' | 'column';
type TableInlineMenuMode = 'table' | 'row' | 'column';
type TextColorOption = {
  label: string;
  value: string;
  color: string;
};
type TableControlItem = {
  offset: number;
  size: number;
};
type TableUiState = {
  visible: boolean;
  top: number;
  left: number;
  width: number;
  height: number;
  rows: TableControlItem[];
  columns: TableControlItem[];
  selectedRow: number;
  selectedColumn: number;
  menuOpen: boolean;
  menuMode: TableInlineMenuMode;
  menuIndex: number;
  dragKind: TableHandleKind | null;
  dragIndex: number;
  dragTarget: number;
};
type TableDragState = {
  kind: TableHandleKind;
  from: number;
  target: number;
  startX: number;
  startY: number;
  moved: boolean;
};
type NoteContextMenuState = {
  note: Note;
  x: number;
  y: number;
};
type TagContextMenuState = {
  tag: Tag;
  x: number;
  y: number;
};
type NoteSwipeState = {
  id: string;
  pointerId: number;
  captureTarget: HTMLElement;
  startX: number;
  startY: number;
  startOffset: number;
  currentOffset: number;
  moved: boolean;
};

type EvenNoteApi = {
  getState: () => Promise<{ notes: Note[]; tags: Tag[]; vaultPath: string }>;
  rescanVault: () => Promise<{ notes: Note[]; tags: Tag[]; vaultPath: string }>;
  chooseVault: () => Promise<{ notes: Note[]; tags: Tag[]; vaultPath: string }>;
  createNote: (payload: { title?: string; tagIds: string[]; markdown?: string }) => Promise<{ note: Note; markdown: string }>;
  readNote: (id: string) => Promise<{ note: Note; markdown: string }>;
  saveNote: (id: string, markdown: string) => Promise<Note>;
  deleteNote: (id: string) => Promise<{ notes: Note[]; tags: Tag[]; vaultPath: string }>;
  setNoteTags: (id: string, tagIds: string[]) => Promise<Note>;
  searchNotes: (query: string) => Promise<Note[]>;
  exportNote: (id: string, type: ExportType) => Promise<string | null>;
  openNoteWindow: (id: string) => Promise<void>;
  revealNote: (id: string) => Promise<void>;
  createTag: (payload: { name: string }) => Promise<Tag[]>;
  updateTag: (payload: { id: string; name: string }) => Promise<Tag[]>;
  deleteTag: (id: string) => Promise<Tag[]>;
  importImage: (noteId: string) => Promise<{ src: string; markdownPath: string } | null>;
  importImagePath: (noteId: string, filePath: string) => Promise<{ src: string; markdownPath: string } | null>;
  onNewNoteRequested: (callback: () => void) => () => void;
  onSaveRequested: (callback: () => void) => () => void;
  onSelectAllRequested: (callback: () => void) => () => void;
  onChooseVaultRequested: (callback: () => void) => () => void;
  onVaultChanged: (callback: (state: { notes: Note[]; tags: Tag[]; vaultPath: string }) => void) => () => void;
};

declare global {
  interface Window {
    evennote: EvenNoteApi;
  }
}

const api = window.evennote;
const UNCATEGORIZED_TAG_ID = '__uncategorized__';
const EMPTY_NOTE_TITLE = '未命名笔记';
const queryParams = new URLSearchParams(window.location.search);
const singleNoteId = queryParams.get('noteId');
const isSingleWindow = queryParams.get('mode') === 'single' && Boolean(singleNoteId);

const allNotes = ref<Note[]>([]);
const searchResults = ref<Note[] | null>(null);
const tags = ref<Tag[]>([]);
const vaultPath = ref('');
const activeNoteId = ref<string | null>(singleNoteId);
const activeMarkdown = ref('');
const activeTagId = ref('all');
const query = ref('');
const sortMode = ref<SortMode>('updated');
const isLoading = ref(true);
const isSaving = ref(false);
const saveError = ref('');
const lastSavedAt = ref('');
const applyingContent = ref(false);
const pendingTimer = ref<number | null>(null);
const searchTimer = ref<number | null>(null);
const characterCount = ref(0);
const selectedTextColor = ref('');
const showMoreMenu = ref(false);
const showHeadingMenu = ref(false);
const showFormatMenu = ref(false);
const showInsertMenu = ref(false);
const showColorMenu = ref(false);
const collapsedHeadingKeys = ref<Set<string>>(new Set());
const tableUi = ref<TableUiState>(createEmptyTableUi());
const noteContextMenu = ref<NoteContextMenuState | null>(null);
const tagContextMenu = ref<TagContextMenuState | null>(null);
const notePendingDelete = ref<Note | null>(null);
const tagPendingDelete = ref<Tag | null>(null);
const swipedNoteId = ref<string | null>(null);
const noteSwipeOffset = ref(0);
const noteSwipeDraggingId = ref<string | null>(null);
const showTagDialog = ref(false);
const showNoteTagsDialog = ref(false);
const tagFormName = ref('');
const inlineEditingTagId = ref<string | null>(null);
const inlineTagName = ref('');
const noteTagDraft = ref<string[]>([]);
const searchInputRef = ref<HTMLInputElement | null>(null);
const unsubscribeNewNote = ref<(() => void) | null>(null);
const unsubscribeSave = ref<(() => void) | null>(null);
const unsubscribeSelectAll = ref<(() => void) | null>(null);
const unsubscribeChooseVault = ref<(() => void) | null>(null);
const unsubscribeVaultChanged = ref<(() => void) | null>(null);
let activeTableElement: HTMLTableElement | null = null;
let tableDragState: TableDragState | null = null;
let noteSwipeState: NoteSwipeState | null = null;
let ignoreNextNoteClick = false;
let headingCollapseFrame = 0;
let lastSelectAllHandledAt = 0;
let noteSelectionRequest = 0;

const sidebarWidth = ref(readStoredNumber('evennote.sidebarWidth', 254));
const noteListWidth = ref(readStoredNumber('evennote.noteListWidth', 292));
const sidebarCollapsed = ref(readStoredBoolean('evennote.sidebarCollapsed', false));
const noteListCollapsed = ref(readStoredBoolean('evennote.noteListCollapsed', false));
const isResizing = ref(false);
const resizeState = ref<{ pane: 'sidebar' | 'noteList'; startX: number; startWidth: number } | null>(null);

const SIDEBAR_MIN = 220;
const SIDEBAR_MAX = 360;
const SIDEBAR_COLLAPSED = 68;
const NOTE_LIST_MIN = 260;
const NOTE_LIST_MAX = 460;
const EDITOR_MIN = 430;
const RESIZER_TOTAL = 14;
const NOTE_DELETE_REVEAL_WIDTH = 72;

const headingLevels: HeadingLevel[] = [1, 2, 3, 4, 5, 6];
const headingLabels: Record<HeadingLevel, string> = {
  1: '一级标题',
  2: '二级标题',
  3: '三级标题',
  4: '四级标题',
  5: '五级标题',
  6: '六级标题'
};
const textColors: TextColorOption[] = [
  { label: '黑色', value: '', color: '#141516' },
  { label: '红色', value: '#d93025', color: '#d93025' },
  { label: '黄色', value: '#d99a00', color: '#d99a00' },
  { label: '蓝色', value: '#1a73e8', color: '#1a73e8' }
];

function tableTextAlignAttributes() {
  return {
    textAlign: {
      default: null,
      parseHTML: (element: HTMLElement) => element.style.textAlign || element.getAttribute('data-text-align') || null,
      renderHTML: (attributes: { textAlign?: string | null }) => {
        if (!attributes.textAlign) {
          return {};
        }

        return {
          style: `text-align: ${attributes.textAlign}`,
          'data-text-align': attributes.textAlign
        };
      }
    }
  };
}

const AlignedTableHeader = TableHeader.extend({
  addAttributes() {
    const inherited = this.parent?.() || {};
    return {
      ...inherited,
      ...tableTextAlignAttributes()
    };
  }
});

const AlignedTableCell = TableCell.extend({
  addAttributes() {
    const inherited = this.parent?.() || {};
    return {
      ...inherited,
      ...tableTextAlignAttributes()
    };
  }
});

const editor = useEditor({
  extensions: [
    StarterKit.configure({
      heading: { levels: headingLevels }
    }),
    TextStyle,
    Color,
    Link.configure({
      openOnClick: false,
      autolink: true,
      protocols: ['http', 'https', 'mailto']
    }),
    Image.configure({
      allowBase64: true,
      HTMLAttributes: { class: 'note-image' }
    }),
    Table.configure({ resizable: true }),
    TableRow,
    AlignedTableHeader,
    AlignedTableCell,
    TaskList,
    TaskItem.configure({ nested: true }),
    Placeholder.configure({ placeholder: '开始记录...' })
  ],
  editorProps: {
    attributes: {
      class: 'note-editor'
    },
    handleKeyDown: (_view, event) => {
      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && key === 'a' && !event.shiftKey && !event.altKey) {
        return handleTableSelectAll(event);
      }

      return false;
    }
  },
  onUpdate: ({ editor: currentEditor }) => {
    characterCount.value = currentEditor.getText().replace(/\s/g, '').length;
    if (!applyingContent.value) {
      queueSave();
    }
    queueTableUiUpdate();
    queueHeadingCollapseUpdate();
  },
  onSelectionUpdate: () => {
    queueTableUiUpdate();
  },
  onFocus: () => {
    queueTableUiUpdate();
  }
});

const layoutStyle = computed(() => ({
  '--sidebar-width': `${sidebarCollapsed.value ? SIDEBAR_COLLAPSED : sidebarWidth.value}px`,
  '--note-list-width': `${noteListCollapsed.value ? 0 : noteListWidth.value}px`
}));

const activeNote = computed(() => allNotes.value.find((note) => note.id === activeNoteId.value) || null);

const noteSource = computed(() => searchResults.value || allNotes.value);

const uncategorizedCount = computed(() => allNotes.value.filter((note) => note.tags.length === 0).length);

const visibleNotes = computed(() => {
  const selected = noteSource.value.filter((note) => {
    if (activeTagId.value === 'all') {
      return true;
    }

    if (activeTagId.value === UNCATEGORIZED_TAG_ID) {
      return note.tags.length === 0;
    }

    return note.tags.some((tag) => tag.id === activeTagId.value);
  });

  return [...selected].sort((a, b) => {
    if (sortMode.value === 'title') {
      return a.title.localeCompare(b.title);
    }

    const field = sortMode.value === 'created' ? 'created_time' : 'updated_time';
    return new Date(b[field]).getTime() - new Date(a[field]).getTime();
  });
});

const activeTagName = computed(() => {
  if (activeTagId.value === 'all') {
    return '全部笔记';
  }

  if (activeTagId.value === UNCATEGORIZED_TAG_ID) {
    return '未分类';
  }

  return tags.value.find((tag) => tag.id === activeTagId.value)?.name || '标签';
});

const activeHeadingLevel = computed(() => {
  return headingLevels.find((level) => editor.value?.isActive('heading', { level })) || null;
});

const headingButtonLabel = computed(() => {
  return activeHeadingLevel.value ? `H${activeHeadingLevel.value}` : 'H';
});

const activeTextColor = computed(() => {
  return textColors.find((option) => option.value === selectedTextColor.value) || textColors[0];
});

const saveLabel = computed(() => {
  if (saveError.value) {
    return '保存失败';
  }

  if (isSaving.value) {
    return '保存中';
  }

  return '已保存';
});

const tableInlineMenuStyle = computed(() => {
  const menuWidth = 306;
  const menuHeight = 42;
  const viewportPadding = 12;

  if (tableUi.value.menuMode === 'column' && tableUi.value.menuIndex >= 0) {
    const column = tableUi.value.columns[tableUi.value.menuIndex];
    const desiredLeft = column ? column.offset + column.size / 2 - menuWidth / 2 : 0;
    const viewportLeft = clamp(
      tableUi.value.left + desiredLeft,
      viewportPadding,
      Math.max(viewportPadding, window.innerWidth - menuWidth - viewportPadding)
    );

    return {
      left: `${viewportLeft - tableUi.value.left}px`,
      top: tableUi.value.top > menuHeight + 86 ? '-52px' : '8px'
    };
  }

  if (tableUi.value.menuMode === 'row' && tableUi.value.menuIndex >= 0) {
    const row = tableUi.value.rows[tableUi.value.menuIndex];
    const top = row ? clamp(row.offset + row.size / 2 - menuHeight / 2, 0, Math.max(0, tableUi.value.height - menuHeight)) : 0;

    return {
      left: '8px',
      top: `${top}px`
    };
  }

  return {
    right: '8px',
    top: '8px'
  };
});

const tableDeleteTitle = computed(() => {
  if (tableUi.value.menuMode === 'row') {
    return '删除行';
  }

  if (tableUi.value.menuMode === 'column') {
    return '删除列';
  }

  return '删除表格';
});

function readStoredNumber(key: string, fallback: number) {
  const value = Number(window.localStorage.getItem(key));
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function readStoredBoolean(key: string, fallback: boolean) {
  const value = window.localStorage.getItem(key);
  return value === null ? fallback : value === 'true';
}

function persistLayout() {
  window.localStorage.setItem('evennote.sidebarWidth', String(sidebarWidth.value));
  window.localStorage.setItem('evennote.noteListWidth', String(noteListWidth.value));
  window.localStorage.setItem('evennote.sidebarCollapsed', String(sidebarCollapsed.value));
  window.localStorage.setItem('evennote.noteListCollapsed', String(noteListCollapsed.value));
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function getAvailableWidthFor(pane: 'sidebar' | 'noteList') {
  const viewportWidth = window.innerWidth || 1280;
  const sidebarColumn = sidebarCollapsed.value ? SIDEBAR_COLLAPSED : sidebarWidth.value;
  const noteListColumn = noteListCollapsed.value ? 0 : noteListWidth.value;

  if (pane === 'sidebar') {
    return Math.max(SIDEBAR_MIN, viewportWidth - noteListColumn - EDITOR_MIN - RESIZER_TOTAL);
  }

  return Math.max(NOTE_LIST_MIN, viewportWidth - sidebarColumn - EDITOR_MIN - RESIZER_TOTAL);
}

function normalizeLayout() {
  sidebarWidth.value = clamp(sidebarWidth.value, SIDEBAR_MIN, Math.min(SIDEBAR_MAX, getAvailableWidthFor('sidebar')));
  noteListWidth.value = clamp(
    noteListWidth.value,
    NOTE_LIST_MIN,
    Math.min(NOTE_LIST_MAX, getAvailableWidthFor('noteList'))
  );
  persistLayout();
}

function beginColumnResize(pane: 'sidebar' | 'noteList', event: PointerEvent) {
  if (event.button !== 0) {
    return;
  }

  if (pane === 'sidebar') {
    sidebarCollapsed.value = false;
  } else {
    noteListCollapsed.value = false;
  }

  resizeState.value = {
    pane,
    startX: event.clientX,
    startWidth: pane === 'sidebar' ? sidebarWidth.value : noteListWidth.value
  };
  isResizing.value = true;
  document.body.classList.add('is-column-resizing');
  window.addEventListener('pointermove', handleColumnResize);
  window.addEventListener('pointerup', endColumnResize, { once: true });
}

function handleColumnResize(event: PointerEvent) {
  if (!resizeState.value) {
    return;
  }

  const delta = event.clientX - resizeState.value.startX;

  if (resizeState.value.pane === 'sidebar') {
    sidebarWidth.value = clamp(
      resizeState.value.startWidth + delta,
      SIDEBAR_MIN,
      Math.min(SIDEBAR_MAX, getAvailableWidthFor('sidebar'))
    );
  } else {
    noteListWidth.value = clamp(
      resizeState.value.startWidth + delta,
      NOTE_LIST_MIN,
      Math.min(NOTE_LIST_MAX, getAvailableWidthFor('noteList'))
    );
  }
}

function endColumnResize() {
  isResizing.value = false;
  resizeState.value = null;
  document.body.classList.remove('is-column-resizing');
  window.removeEventListener('pointermove', handleColumnResize);
  persistLayout();
}

function resetColumnWidth(pane: 'sidebar' | 'noteList') {
  if (pane === 'sidebar') {
    sidebarCollapsed.value = false;
    sidebarWidth.value = 254;
  } else {
    noteListCollapsed.value = false;
    noteListWidth.value = 292;
  }
  normalizeLayout();
}

function toggleSidebar() {
  sidebarCollapsed.value = !sidebarCollapsed.value;
  persistLayout();
}

function toggleNoteList() {
  noteListCollapsed.value = !noteListCollapsed.value;
  persistLayout();
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(value));
}

function updateNoteInList(note: Note) {
  const index = allNotes.value.findIndex((item) => item.id === note.id);
  if (index >= 0) {
    allNotes.value.splice(index, 1, note);
  } else {
    allNotes.value.unshift(note);
  }
}

function applyState(state: { notes: Note[]; tags: Tag[]; vaultPath: string }) {
  allNotes.value = state.notes || [];
  tags.value = state.tags || [];
  vaultPath.value = state.vaultPath || '';

  const isKnownTag =
    activeTagId.value === 'all' ||
    activeTagId.value === UNCATEGORIZED_TAG_ID ||
    tags.value.some((tag) => tag.id === activeTagId.value);

  if (!isKnownTag) {
    activeTagId.value = 'all';
  }

  if (activeNoteId.value && !allNotes.value.some((note) => note.id === activeNoteId.value)) {
    activeNoteId.value = null;
    activeMarkdown.value = '';
    setEditorContent('');
  }
}

async function refreshState() {
  const state = await api.getState();
  applyState(state);
}

async function loadState() {
  isLoading.value = true;
  await refreshState();
  isLoading.value = false;

  if (singleNoteId) {
    await selectNote(singleNoteId);
  } else if (!activeNoteId.value && visibleNotes.value[0]) {
    await selectNote(visibleNotes.value[0].id);
  }
}

async function refreshVault() {
  const state = await api.rescanVault();
  applyState(state);
}

async function openVisibleNoteAfterStateChange() {
  if (isSingleWindow) {
    return;
  }

  const nextNoteId =
    activeNoteId.value && visibleNotes.value.some((note) => note.id === activeNoteId.value)
      ? activeNoteId.value
      : visibleNotes.value[0]?.id;

  if (nextNoteId) {
    await selectNote(nextNoteId);
    return;
  }

  activeNoteId.value = null;
  activeMarkdown.value = '';
  setEditorContent('');
}

async function chooseVault() {
  await flushPendingSave();
  const state = await api.chooseVault();
  applyState(state);
  await openVisibleNoteAfterStateChange();
}

function setEditorContent(markdown: string) {
  applyingContent.value = true;
  activeTableElement = null;
  tableUi.value = createEmptyTableUi();
  collapsedHeadingKeys.value = new Set();
  editor.value?.commands.setContent(markdownToHtml(markdown), false);
  nextTick(() => {
    characterCount.value = editor.value?.getText().replace(/\s/g, '').length || 0;
    applyingContent.value = false;
    queueTableUiUpdate();
    queueHeadingCollapseUpdate();
  });
}

async function selectNote(id: string) {
  const requestId = ++noteSelectionRequest;
  await flushPendingSave();
  if (requestId !== noteSelectionRequest) {
    return;
  }

  closeNoteContextMenu();
  closeNoteSwipe();
  const result = await api.readNote(id);
  if (requestId !== noteSelectionRequest) {
    return;
  }

  activeNoteId.value = id;
  activeMarkdown.value = result.markdown || '';
  updateNoteInList(result.note);
  saveError.value = '';
  setEditorContent(activeMarkdown.value);
}

function selectedTagIdsForNewNote() {
  if (activeTagId.value === 'all' || activeTagId.value === UNCATEGORIZED_TAG_ID) {
    return [];
  }

  return tags.value.some((tag) => tag.id === activeTagId.value) ? [activeTagId.value] : [];
}

async function createQuickNote() {
  await flushPendingSave();
  const result = await api.createNote({
    title: EMPTY_NOTE_TITLE,
    tagIds: selectedTagIdsForNewNote(),
    markdown: ''
  });
  updateNoteInList(result.note);
  await refreshState();
  activeNoteId.value = result.note.id;
  activeMarkdown.value = result.markdown || '';
  setEditorContent(activeMarkdown.value);
  await nextTick();
  editor.value?.commands.focus();
}

function getNoteById(id: string) {
  return allNotes.value.find((note) => note.id === id) || null;
}

function noteSwipeStyle(noteId: string) {
  const offset = swipedNoteId.value === noteId ? noteSwipeOffset.value : 0;
  return { '--note-swipe-offset': `${offset}px` };
}

function suppressNextNoteClick() {
  ignoreNextNoteClick = true;
  window.setTimeout(() => {
    ignoreNextNoteClick = false;
  }, 160);
}

function beginNoteSwipe(noteId: string, event: PointerEvent) {
  if (event.button !== 0) {
    return;
  }

  closeNoteContextMenu();
  const currentOffset = swipedNoteId.value === noteId ? noteSwipeOffset.value : 0;
  noteSwipeState = {
    id: noteId,
    pointerId: event.pointerId,
    captureTarget: event.currentTarget as HTMLElement,
    startX: event.clientX,
    startY: event.clientY,
    startOffset: currentOffset,
    currentOffset,
    moved: false
  };
}

function handleNoteSwipe(event: PointerEvent) {
  if (!noteSwipeState) {
    return;
  }

  const deltaX = event.clientX - noteSwipeState.startX;
  const deltaY = event.clientY - noteSwipeState.startY;
  if (!noteSwipeState.moved && Math.abs(deltaX) < 6 && Math.abs(deltaY) < 6) {
    return;
  }

  if (!noteSwipeState.moved && Math.abs(deltaY) > Math.abs(deltaX)) {
    noteSwipeState = null;
    return;
  }

  noteSwipeState.moved = true;
  noteSwipeDraggingId.value = noteSwipeState.id;
  if (!noteSwipeState.captureTarget.hasPointerCapture?.(noteSwipeState.pointerId)) {
    noteSwipeState.captureTarget.setPointerCapture?.(noteSwipeState.pointerId);
  }
  event.preventDefault();
  const nextOffset = clamp(noteSwipeState.startOffset - deltaX, 0, NOTE_DELETE_REVEAL_WIDTH);
  noteSwipeState.currentOffset = nextOffset;
  swipedNoteId.value = noteSwipeState.id;
  noteSwipeOffset.value = nextOffset;
}

function finishNoteSwipe() {
  if (!noteSwipeState) {
    return;
  }

  if (noteSwipeState.moved) {
    const shouldOpen = noteSwipeState.currentOffset >= NOTE_DELETE_REVEAL_WIDTH / 2;
    swipedNoteId.value = shouldOpen ? noteSwipeState.id : null;
    noteSwipeOffset.value = shouldOpen ? NOTE_DELETE_REVEAL_WIDTH : 0;
    suppressNextNoteClick();
  }

  noteSwipeDraggingId.value = null;
  noteSwipeState = null;
}

function cancelNoteSwipe() {
  if (!noteSwipeState) {
    return;
  }

  const shouldOpen = noteSwipeState.currentOffset >= NOTE_DELETE_REVEAL_WIDTH / 2;
  swipedNoteId.value = shouldOpen ? noteSwipeState.id : null;
  noteSwipeOffset.value = shouldOpen ? NOTE_DELETE_REVEAL_WIDTH : 0;
  noteSwipeDraggingId.value = null;
  noteSwipeState = null;
}

function handleNoteWheel(noteId: string, event: WheelEvent) {
  if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) || Math.abs(event.deltaX) < 10) {
    return;
  }

  event.preventDefault();
  if (event.deltaX > 0) {
    swipedNoteId.value = noteId;
    noteSwipeOffset.value = NOTE_DELETE_REVEAL_WIDTH;
    return;
  }

  if (swipedNoteId.value === noteId) {
    closeNoteSwipe();
  }
}

function handleNoteRowClick(noteId: string) {
  if (ignoreNextNoteClick) {
    ignoreNextNoteClick = false;
    return;
  }

  if (swipedNoteId.value === noteId) {
    closeNoteSwipe();
    return;
  }

  selectNote(noteId);
}

function openNoteContextMenu(note: Note, event: MouseEvent) {
  closeToolbarMenus();
  closeTableInlineMenu();
  closeNoteSwipe();
  noteContextMenu.value = {
    note,
    x: clamp(event.clientX, 8, Math.max(8, window.innerWidth - 170)),
    y: clamp(event.clientY, 8, Math.max(8, window.innerHeight - 56))
  };
}

function askDeleteNote(note: Note) {
  closeNoteContextMenu();
  closeNoteSwipe();
  notePendingDelete.value = note;
}

function cancelDeleteNote() {
  notePendingDelete.value = null;
}

async function confirmDeleteNote() {
  const note = notePendingDelete.value;
  if (!note) {
    return;
  }

  if (note.id === activeNoteId.value) {
    window.clearTimeout(pendingTimer.value || undefined);
    pendingTimer.value = null;
    isSaving.value = false;
  }

  const deletedActiveNote = note.id === activeNoteId.value;
  const state = await api.deleteNote(note.id);
  searchResults.value = searchResults.value?.filter((item) => item.id !== note.id) || null;
  notePendingDelete.value = null;
  applyState(state);

  if (deletedActiveNote) {
    await openVisibleNoteAfterStateChange();
  }
}

function queueSave() {
  window.clearTimeout(pendingTimer.value || undefined);
  isSaving.value = true;
  pendingTimer.value = window.setTimeout(() => {
    saveActiveNote();
  }, 300);
}

async function flushPendingSave() {
  if (!pendingTimer.value || !activeNoteId.value) {
    return;
  }

  window.clearTimeout(pendingTimer.value);
  pendingTimer.value = null;
  await saveActiveNote();
}

async function saveActiveNote() {
  if (!activeNoteId.value || !editor.value) {
    isSaving.value = false;
    return;
  }

  try {
    isSaving.value = true;
    saveError.value = '';
    const markdown = htmlToMarkdown(editor.value.getHTML());
    const note = await api.saveNote(activeNoteId.value, markdown);
    activeMarkdown.value = markdown;
    updateNoteInList(note);
    lastSavedAt.value = new Intl.DateTimeFormat('zh-CN', {
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date());
  } catch (error) {
    saveError.value = error instanceof Error ? error.message : '保存失败';
  } finally {
    isSaving.value = false;
    pendingTimer.value = null;
  }
}

async function runSearch() {
  if (!query.value.trim()) {
    searchResults.value = null;
    return;
  }

  searchResults.value = await api.searchNotes(query.value);
}

function toggleTagSelection(list: string[], tagId: string) {
  const index = list.indexOf(tagId);
  if (index >= 0) {
    list.splice(index, 1);
  } else {
    list.push(tagId);
  }
}

function openTagEditor() {
  tagFormName.value = '';
  showTagDialog.value = true;
}

async function saveTag() {
  if (!tagFormName.value.trim()) {
    return;
  }

  tags.value = await api.createTag({
    name: tagFormName.value.trim()
  });

  await refreshState();
  showTagDialog.value = false;
}

async function beginInlineTagEdit(tag: Tag) {
  inlineEditingTagId.value = tag.id;
  inlineTagName.value = tag.name;
  await nextTick();
  const input = document.querySelector<HTMLInputElement>(`[data-inline-tag-id="${tag.id}"]`);
  input?.focus();
  input?.select();
}

function cancelInlineTagEdit() {
  inlineEditingTagId.value = null;
  inlineTagName.value = '';
}

async function commitInlineTagEdit(tag: Tag) {
  if (inlineEditingTagId.value !== tag.id) {
    return;
  }

  const nextName = inlineTagName.value.trim();
  cancelInlineTagEdit();
  if (!nextName || nextName === tag.name) {
    return;
  }

  tags.value = await api.updateTag({ id: tag.id, name: nextName });
  await refreshState();
}

function askDeleteTag(tag: Tag) {
  cancelInlineTagEdit();
  closeTagContextMenu();
  tagPendingDelete.value = tag;
}

function openTagContextMenu(tag: Tag, event: MouseEvent) {
  closeToolbarMenus();
  closeNoteContextMenu();
  closeNoteSwipe();
  tagContextMenu.value = {
    tag,
    x: clamp(event.clientX, 8, Math.max(8, window.innerWidth - 170)),
    y: clamp(event.clientY, 8, Math.max(8, window.innerHeight - 56))
  };
}

function cancelDeleteTag() {
  tagPendingDelete.value = null;
}

async function confirmDeleteTag() {
  const tag = tagPendingDelete.value;
  if (!tag) {
    return;
  }

  tagPendingDelete.value = null;
  tags.value = await api.deleteTag(tag.id);
  if (activeTagId.value === tag.id) {
    activeTagId.value = 'all';
  }
  await refreshState();
  await openVisibleNoteAfterStateChange();
}

function openNoteTagDialog() {
  if (!activeNote.value) {
    return;
  }

  noteTagDraft.value = activeNote.value.tags.map((tag) => tag.id);
  showNoteTagsDialog.value = true;
}

async function saveNoteTags() {
  if (!activeNoteId.value) {
    return;
  }

  const note = await api.setNoteTags(activeNoteId.value, noteTagDraft.value);
  updateNoteInList(note);
  await refreshState();
  showNoteTagsDialog.value = false;
}

async function insertImage() {
  if (!activeNoteId.value || !editor.value) {
    return;
  }

  const image = await api.importImage(activeNoteId.value);
  if (image?.src) {
    editor.value.chain().focus().setImage({ src: image.src }).run();
  }
}

async function importImagePath(filePath: string) {
  if (!activeNoteId.value || !editor.value) {
    return;
  }

  const image = await api.importImagePath(activeNoteId.value, filePath);
  if (image?.src) {
    editor.value.chain().focus().setImage({ src: image.src }).run();
  }
}

function insertDroppedImage(file: File) {
  const electronFile = file as File & { path?: string };
  if (electronFile.path) {
    importImagePath(electronFile.path);
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result === 'string') {
      editor.value?.chain().focus().setImage({ src: reader.result }).run();
    }
  };
  reader.readAsDataURL(file);
}

function handleEditorDrop(event: DragEvent) {
  const files = Array.from(event.dataTransfer?.files || []).filter((file) => file.type.startsWith('image/'));
  if (files.length === 0) {
    return;
  }

  event.preventDefault();
  files.forEach(insertDroppedImage);
}

function setLink() {
  if (!editor.value) {
    return;
  }

  const previous = editor.value.getAttributes('link').href || '';
  const url = window.prompt('输入链接', previous || 'https://');

  if (url === null) {
    return;
  }

  if (!url.trim()) {
    editor.value.chain().focus().extendMarkRange('link').unsetLink().run();
    return;
  }

  editor.value.chain().focus().extendMarkRange('link').setLink({ href: url.trim() }).run();
}

function toggleCodeBlock() {
  editor.value?.chain().focus().toggleCodeBlock().run();
  showInsertMenu.value = false;
}

function setLinkFromMenu() {
  showInsertMenu.value = false;
  setLink();
}

async function insertImageFromMenu() {
  showInsertMenu.value = false;
  await insertImage();
}

function setTextColor(color: string) {
  selectedTextColor.value = color;

  if (!color) {
    clearTextColor();
    return;
  }

  editor.value?.chain().focus().setColor(color).run();
  showColorMenu.value = false;
}

function clearTextColor() {
  selectedTextColor.value = '';
  editor.value?.chain().focus().unsetColor().run();
  showColorMenu.value = false;
}

function closeToolbarMenus(except?: ToolbarMenu) {
  if (except !== 'heading') {
    showHeadingMenu.value = false;
  }

  if (except !== 'format') {
    showFormatMenu.value = false;
  }

  if (except !== 'insert') {
    showInsertMenu.value = false;
  }

  if (except !== 'color') {
    showColorMenu.value = false;
  }

  if (except !== 'more') {
    showMoreMenu.value = false;
  }
}

function toggleHeadingMenu() {
  closeToolbarMenus('heading');
  showHeadingMenu.value = !showHeadingMenu.value;
}

function toggleFormatMenu() {
  closeToolbarMenus('format');
  showFormatMenu.value = !showFormatMenu.value;
}

function toggleInsertMenu() {
  closeToolbarMenus('insert');
  showInsertMenu.value = !showInsertMenu.value;
}

function toggleColorMenu() {
  closeToolbarMenus('color');
  showColorMenu.value = !showColorMenu.value;
}

function toggleMoreMenu() {
  closeToolbarMenus('more');
  showMoreMenu.value = !showMoreMenu.value;
}

function toggleHeading(level: HeadingLevel) {
  editor.value?.chain().focus().toggleHeading({ level }).run();
  showHeadingMenu.value = false;
}

function toggleBulletList() {
  editor.value?.chain().focus().toggleBulletList().run();
  showFormatMenu.value = false;
}

function toggleOrderedList() {
  editor.value?.chain().focus().toggleOrderedList().run();
  showFormatMenu.value = false;
}

function toggleBlockquote() {
  editor.value?.chain().focus().toggleBlockquote().run();
  showFormatMenu.value = false;
}

function insertDivider() {
  editor.value?.chain().focus().setHorizontalRule().run();
  showFormatMenu.value = false;
}

function createEmptyTableUi(): TableUiState {
  return {
    visible: false,
    top: 0,
    left: 0,
    width: 0,
    height: 0,
    rows: [],
    columns: [],
    selectedRow: -1,
    selectedColumn: -1,
    menuOpen: false,
    menuMode: 'table',
    menuIndex: -1,
    dragKind: null,
    dragIndex: -1,
    dragTarget: -1
  };
}

function closeTableInlineMenu() {
  tableUi.value.menuOpen = false;
}

function closeNoteContextMenu() {
  noteContextMenu.value = null;
}

function closeTagContextMenu() {
  tagContextMenu.value = null;
}

function closeNoteSwipe() {
  swipedNoteId.value = null;
  noteSwipeOffset.value = 0;
}

function closeAllMenus() {
  closeToolbarMenus();
  closeTableInlineMenu();
  closeNoteContextMenu();
  closeTagContextMenu();
}

function getEditorRoot() {
  return editor.value?.view.dom as HTMLElement | undefined;
}

function getHeadingLevelFromElement(element: Element) {
  const match = element.tagName.match(/^H([1-6])$/);
  return match ? Number(match[1]) : 0;
}

function getHeadingKey(heading: HTMLElement, index: number) {
  const level = getHeadingLevelFromElement(heading);
  const text = (heading.textContent || '').trim().slice(0, 80);
  return `${index}:${level}:${text}`;
}

function queueHeadingCollapseUpdate() {
  window.cancelAnimationFrame(headingCollapseFrame);
  headingCollapseFrame = window.requestAnimationFrame(applyHeadingCollapseState);
}

function applyHeadingCollapseState() {
  const root = getEditorRoot();
  if (!root) {
    return;
  }

  const children = Array.from(root.children) as HTMLElement[];
  const collapsedStack: number[] = [];
  let headingIndex = 0;

  for (const child of children) {
    child.classList.remove('collapsed-content', 'heading-collapsed', 'heading-expanded', 'heading-has-collapse');
    delete child.dataset.collapseKey;
  }

  for (const child of children) {
    const level = getHeadingLevelFromElement(child);

    if (level > 0) {
      while (collapsedStack.length > 0 && level <= collapsedStack[collapsedStack.length - 1]) {
        collapsedStack.pop();
      }

      const isHiddenByParent = collapsedStack.length > 0;
      const key = getHeadingKey(child, headingIndex);
      const isCollapsed = collapsedHeadingKeys.value.has(key);

      child.dataset.collapseKey = key;
      child.classList.add('heading-has-collapse');
      child.classList.toggle('collapsed-content', isHiddenByParent);
      child.classList.toggle('heading-collapsed', !isHiddenByParent && isCollapsed);
      child.classList.toggle('heading-expanded', !isHiddenByParent && !isCollapsed);

      if (!isHiddenByParent && isCollapsed) {
        collapsedStack.push(level);
      }

      headingIndex += 1;
      continue;
    }

    child.classList.toggle('collapsed-content', collapsedStack.length > 0);
  }
}

function toggleHeadingCollapse(heading: HTMLElement) {
  const root = getEditorRoot();
  if (!root) {
    return;
  }

  const headings = Array.from(root.children).filter((child) => getHeadingLevelFromElement(child) > 0) as HTMLElement[];
  const index = headings.indexOf(heading);
  if (index < 0) {
    return;
  }

  const key = heading.dataset.collapseKey || getHeadingKey(heading, index);
  const next = new Set(collapsedHeadingKeys.value);
  if (next.has(key)) {
    next.delete(key);
  } else {
    next.add(key);
  }

  collapsedHeadingKeys.value = next;
  applyHeadingCollapseState();
}

function handleEditorMouseDown(event: MouseEvent) {
  if (!(event.target instanceof Element)) {
    return;
  }

  const heading = event.target.closest('h1, h2, h3, h4, h5, h6') as HTMLElement | null;
  const root = getEditorRoot();
  if (!heading || !root?.contains(heading)) {
    return;
  }

  const rect = heading.getBoundingClientRect();
  if (event.clientX - rect.left > 24) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  toggleHeadingCollapse(heading);
}

function queueTableUiUpdate() {
  window.requestAnimationFrame(() => updateTableControls());
}

function findActiveTableElement() {
  if (!editor.value || !isInTable()) {
    return null;
  }

  const rect = getCurrentTableRect();
  if (!rect) {
    return null;
  }

  const nodeDom = editor.value.view.nodeDOM(rect.tableStart - 1);
  if (nodeDom instanceof HTMLTableElement) {
    return nodeDom;
  }

  if (nodeDom instanceof HTMLElement) {
    return nodeDom.querySelector('table');
  }

  const selectionNode = document.getSelection()?.anchorNode;
  const selectionElement = selectionNode instanceof Element ? selectionNode : selectionNode?.parentElement;
  return selectionElement?.closest('.note-editor table') || null;
}

function measureTableRows(table: HTMLTableElement, tableRect: DOMRect) {
  return Array.from(table.rows).map((row) => {
    const rect = row.getBoundingClientRect();
    return {
      offset: rect.top - tableRect.top,
      size: rect.height
    };
  });
}

function measureTableColumns(table: HTMLTableElement, tableRect: DOMRect, columnCount: number) {
  const firstRow = Array.from(table.rows).find((row) => row.cells.length > 0);
  const cells = firstRow ? Array.from(firstRow.cells) : [];
  const simpleCells = cells.length === columnCount && cells.every((cell) => cell.colSpan === 1);

  if (simpleCells) {
    return cells.map((cell) => {
      const rect = cell.getBoundingClientRect();
      return {
        offset: rect.left - tableRect.left,
        size: rect.width
      };
    });
  }

  const fallbackWidth = tableRect.width / Math.max(columnCount, 1);
  return Array.from({ length: columnCount }, (_item, index) => ({
    offset: fallbackWidth * index,
    size: fallbackWidth
  }));
}

function updateTableControls() {
  const rect = getCurrentTableRect();
  const table = findActiveTableElement();

  if (!rect || !table) {
    activeTableElement = null;
    tableUi.value = createEmptyTableUi();
    return;
  }

  activeTableElement = table;
  const tableRect = table.getBoundingClientRect();
  const previous = tableUi.value;
  const selectedRow = rect.left === 0 && rect.right === rect.map.width && rect.bottom - rect.top === 1 ? rect.top : -1;
  const selectedColumn = rect.top === 0 && rect.bottom === rect.map.height && rect.right - rect.left === 1 ? rect.left : -1;

  tableUi.value = {
    ...previous,
    visible: true,
    top: tableRect.top,
    left: tableRect.left,
    width: tableRect.width,
    height: tableRect.height,
    rows: measureTableRows(table, tableRect),
    columns: measureTableColumns(table, tableRect, rect.map.width),
    selectedRow,
    selectedColumn
  };
}

function insertTable() {
  editor.value?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
  closeTableInlineMenu();
  queueTableUiUpdate();
}

function isInTable() {
  return Boolean(editor.value?.isActive('table'));
}

function getCurrentTableRect() {
  if (!editor.value || !isInTable()) {
    return null;
  }

  try {
    return selectedRect(editor.value.state);
  } catch {
    return null;
  }
}

function canMoveCurrentTableRow(direction: -1 | 1) {
  const rect = getCurrentTableRect();
  if (!rect) {
    return false;
  }

  return direction < 0 ? rect.top > 0 : rect.bottom < rect.map.height;
}

function canMoveCurrentTableColumn(direction: -1 | 1) {
  const rect = getCurrentTableRect();
  if (!rect) {
    return false;
  }

  return direction < 0 ? rect.left > 0 : rect.right < rect.map.width;
}

function runTableAction(action: () => boolean | undefined) {
  if (!editor.value) {
    return;
  }

  action();
  editor.value.view.focus();
  closeTableInlineMenu();
  queueTableUiUpdate();
}

function addTableRowBefore() {
  runTableAction(() => editor.value?.chain().focus().addRowBefore().run());
}

function addTableRowAfter() {
  runTableAction(() => editor.value?.chain().focus().addRowAfter().run());
}

function addTableColumnBefore() {
  runTableAction(() => editor.value?.chain().focus().addColumnBefore().run());
}

function addTableColumnAfter() {
  runTableAction(() => editor.value?.chain().focus().addColumnAfter().run());
}

function insertTableRowAfter(index: number) {
  const rect = getCurrentTableRect();
  if (!rect) {
    return;
  }

  if (setTableCellSelection(index, 0, index, rect.map.width - 1)) {
    runTableAction(() => editor.value?.chain().focus().addRowAfter().run());
  }
}

function insertTableColumnAfter(index: number) {
  const rect = getCurrentTableRect();
  if (!rect) {
    return;
  }

  if (setTableCellSelection(0, index, rect.map.height - 1, index)) {
    runTableAction(() => editor.value?.chain().focus().addColumnAfter().run());
  }
}

function deleteTableRow() {
  runTableAction(() => editor.value?.chain().focus().deleteRow().run());
}

function deleteTableColumn() {
  runTableAction(() => editor.value?.chain().focus().deleteColumn().run());
}

function deleteCurrentTable() {
  runTableAction(() => editor.value?.chain().focus().deleteTable().run());
}

function moveCurrentTableRow(direction: -1 | 1) {
  if (!editor.value) {
    return;
  }

  try {
    const rect = selectedRect(editor.value.state);
    const from = direction < 0 ? rect.top : rect.bottom - 1;
    const to = from + direction;

    if (to < 0 || to >= rect.map.height) {
      return;
    }

    moveTableRow({ from, to })(editor.value.state, editor.value.view.dispatch);
    editor.value.view.focus();
  } catch {
    // Ignore when the current selection is not inside a table.
  } finally {
    closeTableInlineMenu();
    queueTableUiUpdate();
  }
}

function moveCurrentTableColumn(direction: -1 | 1) {
  if (!editor.value) {
    return;
  }

  try {
    const rect = selectedRect(editor.value.state);
    const from = direction < 0 ? rect.left : rect.right - 1;
    const to = from + direction;

    if (to < 0 || to >= rect.map.width) {
      return;
    }

    moveTableColumn({ from, to })(editor.value.state, editor.value.view.dispatch);
    editor.value.view.focus();
  } catch {
    // Ignore when the current selection is not inside a table.
  } finally {
    closeTableInlineMenu();
    queueTableUiUpdate();
  }
}

function setTableAlignment(alignment: TableAlignment) {
  runTableAction(() => editor.value?.chain().focus().setCellAttribute('textAlign', alignment).run());
}

function isTableAligned(alignment: TableAlignment) {
  const cellAlign = editor.value?.getAttributes('tableCell').textAlign;
  const headerAlign = editor.value?.getAttributes('tableHeader').textAlign;
  return cellAlign === alignment || headerAlign === alignment;
}

function toggleTableBold() {
  editor.value?.chain().focus().toggleBold().run();
  queueTableUiUpdate();
}

function toggleTableItalic() {
  editor.value?.chain().focus().toggleItalic().run();
  queueTableUiUpdate();
}

function toggleTableStrike() {
  editor.value?.chain().focus().toggleStrike().run();
  queueTableUiUpdate();
}

function deleteTableSelection() {
  if (tableUi.value.menuMode === 'row') {
    deleteTableRow();
    return;
  }

  if (tableUi.value.menuMode === 'column') {
    deleteTableColumn();
    return;
  }

  deleteCurrentTable();
}

function setTableCellSelection(anchorRow: number, anchorColumn: number, headRow: number, headColumn: number) {
  const rect = getCurrentTableRect();
  if (!editor.value || !rect) {
    return false;
  }

  const anchorCell = rect.tableStart + rect.map.positionAt(anchorRow, anchorColumn, rect.table);
  const headCell = rect.tableStart + rect.map.positionAt(headRow, headColumn, rect.table);
  editor.value.commands.setCellSelection({ anchorCell, headCell });
  editor.value.view.focus();
  queueTableUiUpdate();
  return true;
}

function selectWholeTable() {
  const rect = getCurrentTableRect();
  if (!rect) {
    return false;
  }

  return setTableCellSelection(0, 0, rect.map.height - 1, rect.map.width - 1);
}

function getCurrentCellContentRange() {
  if (!editor.value || !isInTable()) {
    return null;
  }

  try {
    const cell = selectionCell(editor.value.state);
    const node = cell.nodeAfter;
    if (!node) {
      return null;
    }

    return {
      from: cell.pos + 1,
      to: cell.pos + node.nodeSize - 1
    };
  } catch {
    return null;
  }
}

function isCurrentCellContentSelected() {
  if (!editor.value) {
    return false;
  }

  const range = getCurrentCellContentRange();
  if (!range) {
    return false;
  }

  const { from, to } = editor.value.state.selection;
  return from <= range.from && to >= range.to;
}

function isWholeTableSelected() {
  if (!editor.value || !(editor.value.state.selection instanceof CellSelection)) {
    return false;
  }

  const rect = getCurrentTableRect();
  return Boolean(rect && rect.left === 0 && rect.top === 0 && rect.right === rect.map.width && rect.bottom === rect.map.height);
}

function selectCurrentCellContent() {
  if (!editor.value) {
    return false;
  }

  const range = getCurrentCellContentRange();
  if (!range) {
    return false;
  }

  const selection = TextSelection.create(editor.value.state.doc, range.from, range.to);
  editor.value.view.dispatch(editor.value.state.tr.setSelection(selection).scrollIntoView());
  editor.value.view.focus();
  queueTableUiUpdate();
  return true;
}

function selectWholeEditorContent() {
  if (!editor.value) {
    return;
  }

  const { doc } = editor.value.state;
  const selection = new AllSelection(doc);
  editor.value.view.dispatch(editor.value.state.tr.setSelection(selection).scrollIntoView());
  editor.value.view.focus();
  tableUi.value = createEmptyTableUi();
}

function handleTableSelectAll(event?: KeyboardEvent) {
  if (!editor.value || !isInTable() || event?.shiftKey || event?.altKey) {
    return false;
  }

  const now = Date.now();
  event?.preventDefault();
  if (now - lastSelectAllHandledAt < 80) {
    return true;
  }
  lastSelectAllHandledAt = now;

  if (isWholeTableSelected()) {
    selectWholeEditorContent();
    return true;
  }

  if (isCurrentCellContentSelected() || editor.value.state.selection instanceof CellSelection) {
    selectWholeTable();
    closeTableInlineMenu();
    return true;
  }

  return selectCurrentCellContent();
}

function handleSelectAllRequest() {
  if (Date.now() - lastSelectAllHandledAt < 80) {
    return;
  }

  const activeElement = document.activeElement;
  if (activeElement instanceof HTMLInputElement || activeElement instanceof HTMLTextAreaElement) {
    activeElement.select();
    return;
  }

  if (handleTableSelectAll()) {
    return;
  }

  editor.value?.chain().focus().selectAll().run();
}

function selectTableRow(index: number, openMenu = false) {
  const rect = getCurrentTableRect();
  if (!rect) {
    return;
  }

  if (setTableCellSelection(index, 0, index, rect.map.width - 1)) {
    tableUi.value.menuMode = 'row';
    tableUi.value.menuIndex = index;
    tableUi.value.menuOpen = openMenu;
  }
}

function selectTableColumn(index: number, openMenu = false) {
  const rect = getCurrentTableRect();
  if (!rect) {
    return;
  }

  if (setTableCellSelection(0, index, rect.map.height - 1, index)) {
    tableUi.value.menuMode = 'column';
    tableUi.value.menuIndex = index;
    tableUi.value.menuOpen = openMenu;
  }
}

function openTableInlineMenu(mode: TableInlineMenuMode, index = -1) {
  closeToolbarMenus();

  if (mode === 'row' && index >= 0) {
    selectTableRow(index, true);
    return;
  }

  if (mode === 'column' && index >= 0) {
    selectTableColumn(index, true);
    return;
  }

  selectWholeTable();
  tableUi.value.menuMode = 'table';
  tableUi.value.menuIndex = -1;
  tableUi.value.menuOpen = true;
}

function getTableDragTarget(kind: TableHandleKind, event: PointerEvent) {
  if (!activeTableElement) {
    return -1;
  }

  const tableRect = activeTableElement.getBoundingClientRect();
  const items = kind === 'row' ? tableUi.value.rows : tableUi.value.columns;
  if (items.length === 0) {
    return -1;
  }

  const pointer = kind === 'row' ? event.clientY - tableRect.top : event.clientX - tableRect.left;

  return items.reduce((bestIndex, item, index) => {
    const center = item.offset + item.size / 2;
    const best = items[bestIndex];
    const bestCenter = best.offset + best.size / 2;
    return Math.abs(pointer - center) < Math.abs(pointer - bestCenter) ? index : bestIndex;
  }, 0);
}

function startTableHandleDrag(kind: TableHandleKind, index: number, event: PointerEvent) {
  if (event.button !== 0) {
    return;
  }

  event.preventDefault();
  event.stopPropagation();
  closeToolbarMenus();
  closeTableInlineMenu();
  tableDragState = {
    kind,
    from: index,
    target: index,
    startX: event.clientX,
    startY: event.clientY,
    moved: false
  };
  tableUi.value.dragKind = kind;
  tableUi.value.dragIndex = index;
  tableUi.value.dragTarget = index;
  document.body.classList.add('is-table-handle-dragging');
  window.addEventListener('pointermove', handleTableHandleDrag);
  window.addEventListener('pointerup', finishTableHandleDrag, { once: true });
}

function handleTableHandleDrag(event: PointerEvent) {
  if (!tableDragState) {
    return;
  }

  const distance = Math.abs(event.clientX - tableDragState.startX) + Math.abs(event.clientY - tableDragState.startY);
  if (distance > 4) {
    tableDragState.moved = true;
  }

  const target = getTableDragTarget(tableDragState.kind, event);
  tableDragState.target = target >= 0 ? target : tableDragState.from;
  tableUi.value.dragTarget = tableDragState.target;
}

function moveTableRowTo(from: number, to: number) {
  if (!editor.value) {
    return;
  }

  try {
    moveTableRow({ from, to })(editor.value.state, editor.value.view.dispatch);
    editor.value.view.focus();
  } catch {
    // Ignore when the active table is no longer available.
  } finally {
    queueTableUiUpdate();
  }
}

function moveTableColumnTo(from: number, to: number) {
  if (!editor.value) {
    return;
  }

  try {
    moveTableColumn({ from, to })(editor.value.state, editor.value.view.dispatch);
    editor.value.view.focus();
  } catch {
    // Ignore when the active table is no longer available.
  } finally {
    queueTableUiUpdate();
  }
}

function finishTableHandleDrag() {
  if (!tableDragState) {
    return;
  }

  const state = tableDragState;
  tableDragState = null;
  window.removeEventListener('pointermove', handleTableHandleDrag);
  document.body.classList.remove('is-table-handle-dragging');
  tableUi.value.dragKind = null;
  tableUi.value.dragIndex = -1;
  tableUi.value.dragTarget = -1;

  if (state.moved && state.target !== state.from && state.target >= 0) {
    if (state.kind === 'row') {
      moveTableRowTo(state.from, state.target);
    } else {
      moveTableColumnTo(state.from, state.target);
    }
    return;
  }

  if (state.kind === 'row') {
    selectTableRow(state.from, true);
  } else {
    selectTableColumn(state.from, true);
  }
}

async function exportActiveNote(type: ExportType) {
  if (!activeNoteId.value) {
    return;
  }

  await flushPendingSave();
  await api.exportNote(activeNoteId.value, type);
  closeToolbarMenus();
}

async function openActiveNoteWindow() {
  if (!activeNoteId.value) {
    return;
  }

  await flushPendingSave();
  await api.openNoteWindow(activeNoteId.value);
  closeToolbarMenus();
}

function revealActiveNote() {
  if (activeNoteId.value) {
    api.revealNote(activeNoteId.value);
  }
}

function handleShortcut(event: KeyboardEvent) {
  const hasMod = event.metaKey || event.ctrlKey;
  if (!hasMod) {
    return;
  }

  const key = event.key.toLowerCase();

  if (key === 'n') {
    event.preventDefault();
    createQuickNote();
  } else if (key === 'a' && handleTableSelectAll(event)) {
    return;
  } else if (isInTable() && event.metaKey && event.ctrlKey && key === 'arrowup') {
    event.preventDefault();
    addTableRowBefore();
  } else if (isInTable() && event.metaKey && event.ctrlKey && key === 'arrowdown') {
    event.preventDefault();
    addTableRowAfter();
  } else if (isInTable() && event.metaKey && event.ctrlKey && key === 'arrowleft') {
    event.preventDefault();
    addTableColumnBefore();
  } else if (isInTable() && event.metaKey && event.ctrlKey && key === 'arrowright') {
    event.preventDefault();
    addTableColumnAfter();
  } else if (isInTable() && event.metaKey && event.altKey && key === 'arrowup') {
    event.preventDefault();
    moveCurrentTableRow(-1);
  } else if (isInTable() && event.metaKey && event.altKey && key === 'arrowdown') {
    event.preventDefault();
    moveCurrentTableRow(1);
  } else if (isInTable() && event.metaKey && event.altKey && key === 'arrowleft') {
    event.preventDefault();
    moveCurrentTableColumn(-1);
  } else if (isInTable() && event.metaKey && event.altKey && key === 'arrowright') {
    event.preventDefault();
    moveCurrentTableColumn(1);
  } else if (isInTable() && event.metaKey && event.ctrlKey && (key === 'backspace' || key === 'delete')) {
    event.preventDefault();
    if (event.shiftKey) {
      deleteTableColumn();
    } else {
      deleteTableRow();
    }
  } else if (event.shiftKey && (event.key === '`' || event.code === 'Backquote')) {
    event.preventDefault();
    toggleCodeBlock();
  } else if (key === 'k') {
    event.preventDefault();
    setLink();
  } else if (event.altKey && key === 's') {
    event.preventDefault();
    insertDivider();
  } else if (event.shiftKey && key === 's') {
    event.preventDefault();
    editor.value?.chain().focus().toggleStrike().run();
  } else if (key === 's') {
    event.preventDefault();
    flushPendingSave();
  } else if (key === 'f' && !isSingleWindow) {
    event.preventDefault();
    searchInputRef.value?.focus();
  } else if (key === 'b') {
    event.preventDefault();
    editor.value?.chain().focus().toggleBold().run();
  } else if (key === 'i') {
    event.preventDefault();
    editor.value?.chain().focus().toggleItalic().run();
  } else if (key === '1') {
    event.preventDefault();
    toggleHeading(1);
  } else if (key === '2') {
    event.preventDefault();
    toggleHeading(2);
  } else if (key === '3') {
    event.preventDefault();
    toggleHeading(3);
  } else if (key === '4') {
    event.preventDefault();
    toggleHeading(4);
  } else if (key === '5') {
    event.preventDefault();
    toggleHeading(5);
  } else if (key === '6') {
    event.preventDefault();
    toggleHeading(6);
  } else if (event.shiftKey && event.key === '8') {
    event.preventDefault();
    toggleBulletList();
  } else if (event.shiftKey && event.key === '7') {
    event.preventDefault();
    toggleOrderedList();
  } else if (event.shiftKey && key === 'l') {
    event.preventDefault();
    editor.value?.chain().focus().toggleTaskList().run();
  } else if (event.shiftKey && key === 't') {
    event.preventDefault();
    toggleBlockquote();
  }
}

watch(query, () => {
  window.clearTimeout(searchTimer.value || undefined);
  searchTimer.value = window.setTimeout(runSearch, 160);
});

onMounted(async () => {
  normalizeLayout();
  window.addEventListener('resize', normalizeLayout);
  window.addEventListener('resize', queueTableUiUpdate);
  window.addEventListener('keydown', handleShortcut);
  window.addEventListener('pointerup', queueTableUiUpdate);
  await loadState();
  unsubscribeNewNote.value = api.onNewNoteRequested(createQuickNote);
  unsubscribeSave.value = api.onSaveRequested(() => flushPendingSave());
  unsubscribeSelectAll.value = api.onSelectAllRequested(handleSelectAllRequest);
  unsubscribeChooseVault.value = api.onChooseVaultRequested(chooseVault);
  unsubscribeVaultChanged.value = api.onVaultChanged(async (state) => {
    applyState(state);
    await openVisibleNoteAfterStateChange();
  });
});

onBeforeUnmount(() => {
  flushPendingSave();
  window.removeEventListener('resize', normalizeLayout);
  window.removeEventListener('resize', queueTableUiUpdate);
  window.removeEventListener('keydown', handleShortcut);
  window.removeEventListener('pointerup', queueTableUiUpdate);
  window.removeEventListener('pointermove', handleColumnResize);
  window.removeEventListener('pointermove', handleTableHandleDrag);
  window.removeEventListener('pointerup', finishTableHandleDrag);
  window.cancelAnimationFrame(headingCollapseFrame);
  document.body.classList.remove('is-column-resizing');
  document.body.classList.remove('is-table-handle-dragging');
  unsubscribeNewNote.value?.();
  unsubscribeSave.value?.();
  unsubscribeSelectAll.value?.();
  unsubscribeChooseVault.value?.();
  unsubscribeVaultChanged.value?.();
  editor.value?.destroy();
});
</script>

<template>
  <div v-if="isSingleWindow" class="single-note-shell" @click="closeAllMenus()">
    <header class="editor-toolbar single-toolbar">
      <div class="toolbar-group">
        <button class="tool-button" :class="{ active: editor?.isActive('bold') }" title="粗体" @click.stop="editor?.chain().focus().toggleBold().run()">
          <Bold :size="18" />
        </button>
        <button class="tool-button" :class="{ active: editor?.isActive('italic') }" title="斜体" @click.stop="editor?.chain().focus().toggleItalic().run()">
          <Italic :size="18" />
        </button>
        <button class="tool-button" :class="{ active: editor?.isActive('strike') }" title="删除线" @click.stop="editor?.chain().focus().toggleStrike().run()">
          <Strikethrough :size="18" />
        </button>
        <div class="insert-control" @click.stop>
          <button
            class="insert-trigger"
            :class="{ active: editor?.isActive('codeBlock') || editor?.isActive('link') }"
            title="代码、链接、图片"
            @click="toggleInsertMenu"
          >
            <Code2 :size="18" />
            <ChevronDown :size="14" />
          </button>
          <div v-if="showInsertMenu" class="insert-menu">
            <button :class="{ active: editor?.isActive('codeBlock') }" @click="toggleCodeBlock">
              <Code2 :size="17" />
              <strong>代码块</strong>
              <kbd>⌘⇧`</kbd>
            </button>
            <button :class="{ active: editor?.isActive('link') }" @click="setLinkFromMenu">
              <LinkIcon :size="17" />
              <strong>链接</strong>
              <kbd>⌘K</kbd>
            </button>
            <button @click="insertImageFromMenu">
              <ImageIcon :size="17" />
              <strong>图片</strong>
            </button>
          </div>
        </div>
        <div class="heading-control" @click.stop>
          <button class="heading-trigger" :class="{ active: activeHeadingLevel }" title="标题" @click="toggleHeadingMenu">
            <span>{{ headingButtonLabel }}</span>
            <ChevronDown :size="14" />
          </button>
          <div v-if="showHeadingMenu" class="heading-menu">
            <button
              v-for="level in headingLevels"
              :key="level"
              :class="{ active: activeHeadingLevel === level }"
              @click="toggleHeading(level)"
            >
              <span>{{ level }}</span>
              <strong>{{ headingLabels[level] }}</strong>
              <kbd>⌘ {{ level }}</kbd>
            </button>
          </div>
        </div>
        <div class="format-control" @click.stop>
          <button
            class="format-trigger"
            :class="{ active: editor?.isActive('bulletList') || editor?.isActive('orderedList') || editor?.isActive('blockquote') }"
            title="列表与段落"
            @click="toggleFormatMenu"
          >
            <List :size="19" />
            <ChevronDown :size="14" />
          </button>
          <div v-if="showFormatMenu" class="format-menu">
            <button :class="{ active: editor?.isActive('bulletList') }" @click="toggleBulletList">
              <List :size="17" />
              <strong>列表</strong>
              <kbd>⌘⇧8</kbd>
            </button>
            <button :class="{ active: editor?.isActive('orderedList') }" @click="toggleOrderedList">
              <ListOrdered :size="17" />
              <strong>有序列表</strong>
              <kbd>⌘⇧7</kbd>
            </button>
            <button :class="{ active: editor?.isActive('blockquote') }" @click="toggleBlockquote">
              <Quote :size="17" />
              <strong>引用</strong>
              <kbd>⌘⇧T</kbd>
            </button>
            <hr />
            <button @click="insertDivider">
              <Minus :size="17" />
              <strong>分割线</strong>
              <kbd>⌥⌘S</kbd>
            </button>
          </div>
        </div>
        <button class="tool-button" :class="{ active: editor?.isActive('taskList') }" title="待办" @click.stop="editor?.chain().focus().toggleTaskList().run()">
          <CheckSquare :size="19" />
        </button>
        <button class="tool-button" title="插入表格" @click.stop="insertTable">
          <Table2 :size="18" />
        </button>
        <div class="color-control" @click.stop>
          <button class="color-trigger" title="文字颜色" @click="toggleColorMenu">
            <Palette :size="17" />
            <span class="selected-color" :style="{ '--selected-color': activeTextColor.color }" />
            <ChevronDown :size="14" />
          </button>
          <div v-if="showColorMenu" class="color-menu">
            <button
              v-for="option in textColors"
              :key="option.label"
              :class="{ active: activeTextColor.value === option.value }"
              @click="setTextColor(option.value)"
            >
              <span class="selected-color" :style="{ '--selected-color': option.color }" />
              <strong>{{ option.label }}</strong>
              <kbd v-if="!option.value">默认</kbd>
            </button>
          </div>
        </div>
      </div>

      <div class="toolbar-status" />
    </header>

    <main class="editor-wrap" @mousedown.capture="handleEditorMouseDown" @click="queueTableUiUpdate" @scroll="queueTableUiUpdate" @dragover.prevent @drop="handleEditorDrop">
      <EditorContent v-if="activeNote" :editor="editor" />
      <div v-else class="empty-editor">
        <FileText :size="30" />
        <span>未找到笔记</span>
      </div>
    </main>
  </div>

  <div
    v-else
    class="app-shell"
    :class="{ 'sidebar-collapsed': sidebarCollapsed, 'note-list-collapsed': noteListCollapsed, resizing: isResizing }"
    :style="layoutStyle"
    @click="closeAllMenus()"
  >
    <aside class="sidebar">
      <div class="traffic-spacer" />

      <div class="brand-row">
        <img class="brand-icon" :src="evenoteIcon" alt="" />
        <h1><span class="brand-full">Evenote</span></h1>
        <button class="sidebar-toggle" type="button" :title="sidebarCollapsed ? '展开基础信息目录' : '收起基础信息目录'" @click.stop="toggleSidebar">
          <PanelLeftOpen v-if="sidebarCollapsed" :size="18" />
          <PanelLeftClose v-else :size="18" />
        </button>
      </div>

      <button class="primary-action" type="button" @click="createQuickNote">
        <Plus :size="18" />
        <span>新建笔记</span>
      </button>

      <section class="tag-nav">
        <div class="section-title">
          <span>标签</span>
          <div class="section-actions">
            <button class="section-action" type="button" title="新建标签" @click="openTagEditor()">
              <Plus :size="16" />
            </button>
          </div>
        </div>

        <button class="tag-item" :class="{ active: activeTagId === 'all' }" @click="activeTagId = 'all'">
          <span class="tag-dot all-dot" />
          <span>全部笔记</span>
          <strong>{{ allNotes.length }}</strong>
        </button>

        <div
          v-for="tag in tags"
          :key="tag.id"
          class="tag-item"
          :class="{ active: activeTagId === tag.id }"
          role="button"
          tabindex="0"
          @click="activeTagId = tag.id"
          @contextmenu.prevent.stop="openTagContextMenu(tag, $event)"
          @keydown.enter="activeTagId = tag.id"
        >
          <span class="tag-dot" />
          <input
            v-if="inlineEditingTagId === tag.id"
            v-model="inlineTagName"
            class="inline-tag-input"
            :data-inline-tag-id="tag.id"
            maxlength="40"
            @click.stop
            @dblclick.stop
            @keydown.enter.prevent.stop="commitInlineTagEdit(tag)"
            @keydown.esc.prevent.stop="cancelInlineTagEdit"
            @blur="commitInlineTagEdit(tag)"
          />
          <span v-else title="双击修改名称" @dblclick.stop="beginInlineTagEdit(tag)">{{ tag.name }}</span>
          <strong>{{ tag.count || 0 }}</strong>
        </div>

        <button class="tag-item" :class="{ active: activeTagId === UNCATEGORIZED_TAG_ID }" @click="activeTagId = UNCATEGORIZED_TAG_ID">
          <span class="tag-dot unclassified-dot" />
          <span>未分类</span>
          <strong>{{ uncategorizedCount }}</strong>
        </button>
      </section>
    </aside>

    <div class="column-resizer" role="separator" aria-label="调整标签栏宽度" @pointerdown="beginColumnResize('sidebar', $event)" @dblclick="resetColumnWidth('sidebar')">
      <GripVertical :size="15" />
    </div>

    <section class="note-list-pane">
      <header class="list-toolbar">
        <div class="search-box">
          <Search :size="17" />
          <input ref="searchInputRef" v-model="query" type="search" placeholder="搜索笔记" />
          <kbd>⌘F</kbd>
        </div>
        <button class="icon-button" :title="noteListCollapsed ? '展开笔记列表' : '收起笔记列表'" @click="toggleNoteList">
          <PanelLeftClose :size="17" />
        </button>
      </header>

      <div class="sort-row">
        <label class="sort-select">
          <span>排序方式</span>
          <select v-model="sortMode">
            <option value="updated">按更新时间</option>
            <option value="created">按创建时间</option>
            <option value="title">按标题</option>
          </select>
          <ChevronDown :size="15" />
        </label>
      </div>

      <div class="note-list">
        <div
          v-for="note in visibleNotes"
          :key="note.id"
          class="note-swipe-item"
          :class="{ open: swipedNoteId === note.id, swiping: noteSwipeDraggingId === note.id }"
          @contextmenu.prevent.stop="openNoteContextMenu(note, $event)"
          @pointerdown="beginNoteSwipe(note.id, $event)"
          @pointermove="handleNoteSwipe"
          @pointerup="finishNoteSwipe"
          @pointercancel="cancelNoteSwipe"
          @wheel="handleNoteWheel(note.id, $event)"
        >
          <button class="note-delete-action" type="button" title="删除笔记" @pointerdown.stop @click.stop="askDeleteNote(note)">
            <Trash2 :size="24" />
          </button>
          <button
            class="note-row"
            type="button"
            :class="{ active: note.id === activeNoteId }"
            :style="noteSwipeStyle(note.id)"
            @click="handleNoteRowClick(note.id)"
          >
            <span class="note-title">{{ note.title }}</span>
            <span class="note-meta">
              <span>{{ formatTime(note.updated_time) }}</span>
              <span v-if="note.id === activeNoteId" class="note-save-state" :class="{ error: saveError }">{{ saveLabel }}</span>
            </span>
          </button>
        </div>

        <div v-if="!isLoading && visibleNotes.length === 0" class="empty-list">
          <FileText :size="24" />
          <span>{{ query ? '没有搜索结果' : `${activeTagName} 暂无笔记` }}</span>
          <button v-if="!query" class="secondary-action compact" type="button" @click="createQuickNote">新建笔记</button>
        </div>
      </div>

      <footer class="list-footer">{{ visibleNotes.length }} 条笔记</footer>
    </section>

    <div
      v-if="noteContextMenu"
      class="note-context-menu"
      :style="{ left: `${noteContextMenu.x}px`, top: `${noteContextMenu.y}px` }"
      @click.stop
    >
      <button type="button" class="danger" @click="askDeleteNote(noteContextMenu.note)">
        <Trash2 :size="16" />
        <span>删除笔记</span>
      </button>
    </div>

    <div
      v-if="tagContextMenu"
      class="note-context-menu"
      :style="{ left: `${tagContextMenu.x}px`, top: `${tagContextMenu.y}px` }"
      @click.stop
    >
      <button type="button" class="danger" @click="askDeleteTag(tagContextMenu.tag)">
        <Trash2 :size="16" />
        <span>删除标签</span>
      </button>
    </div>

    <div class="column-resizer" role="separator" aria-label="调整笔记列表宽度" @pointerdown="beginColumnResize('noteList', $event)" @dblclick="resetColumnWidth('noteList')">
      <GripVertical :size="15" />
    </div>

    <main class="editor-pane">
      <header class="editor-toolbar">
        <div class="toolbar-group">
          <button v-if="noteListCollapsed" class="tool-button" title="展开笔记列表" @click.stop="toggleNoteList">
            <PanelLeftOpen :size="19" />
          </button>
          <button class="tool-button" :class="{ active: editor?.isActive('bold') }" title="粗体" @click.stop="editor?.chain().focus().toggleBold().run()">
            <Bold :size="18" />
          </button>
          <button class="tool-button" :class="{ active: editor?.isActive('italic') }" title="斜体" @click.stop="editor?.chain().focus().toggleItalic().run()">
            <Italic :size="18" />
          </button>
          <button class="tool-button" :class="{ active: editor?.isActive('strike') }" title="删除线" @click.stop="editor?.chain().focus().toggleStrike().run()">
            <Strikethrough :size="18" />
          </button>
          <div class="insert-control" @click.stop>
            <button
              class="insert-trigger"
              :class="{ active: editor?.isActive('codeBlock') || editor?.isActive('link') }"
              title="代码、链接、图片"
              @click="toggleInsertMenu"
            >
              <Code2 :size="18" />
              <ChevronDown :size="14" />
            </button>
            <div v-if="showInsertMenu" class="insert-menu">
              <button :class="{ active: editor?.isActive('codeBlock') }" @click="toggleCodeBlock">
                <Code2 :size="17" />
                <strong>代码块</strong>
                <kbd>⌘⇧`</kbd>
              </button>
              <button :class="{ active: editor?.isActive('link') }" @click="setLinkFromMenu">
                <LinkIcon :size="17" />
                <strong>链接</strong>
                <kbd>⌘K</kbd>
              </button>
              <button @click="insertImageFromMenu">
                <ImageIcon :size="17" />
                <strong>图片</strong>
              </button>
            </div>
          </div>
          <div class="heading-control" @click.stop>
            <button class="heading-trigger" :class="{ active: activeHeadingLevel }" title="标题" @click="toggleHeadingMenu">
              <span>{{ headingButtonLabel }}</span>
              <ChevronDown :size="14" />
            </button>
            <div v-if="showHeadingMenu" class="heading-menu">
              <button
                v-for="level in headingLevels"
                :key="level"
                :class="{ active: activeHeadingLevel === level }"
                @click="toggleHeading(level)"
              >
                <span>{{ level }}</span>
                <strong>{{ headingLabels[level] }}</strong>
                <kbd>⌘ {{ level }}</kbd>
              </button>
            </div>
          </div>
          <div class="format-control" @click.stop>
            <button
              class="format-trigger"
              :class="{ active: editor?.isActive('bulletList') || editor?.isActive('orderedList') || editor?.isActive('blockquote') }"
              title="列表与段落"
              @click="toggleFormatMenu"
            >
              <List :size="19" />
              <ChevronDown :size="14" />
            </button>
            <div v-if="showFormatMenu" class="format-menu">
              <button :class="{ active: editor?.isActive('bulletList') }" @click="toggleBulletList">
                <List :size="17" />
                <strong>列表</strong>
                <kbd>⌘⇧8</kbd>
              </button>
              <button :class="{ active: editor?.isActive('orderedList') }" @click="toggleOrderedList">
                <ListOrdered :size="17" />
                <strong>有序列表</strong>
                <kbd>⌘⇧7</kbd>
              </button>
              <button :class="{ active: editor?.isActive('blockquote') }" @click="toggleBlockquote">
                <Quote :size="17" />
                <strong>引用</strong>
                <kbd>⌘⇧T</kbd>
              </button>
              <hr />
              <button @click="insertDivider">
                <Minus :size="17" />
                <strong>分割线</strong>
                <kbd>⌥⌘S</kbd>
              </button>
            </div>
          </div>
          <button class="tool-button" :class="{ active: editor?.isActive('taskList') }" title="待办" @click.stop="editor?.chain().focus().toggleTaskList().run()">
            <CheckSquare :size="19" />
          </button>
          <button class="tool-button" title="插入表格" @click.stop="insertTable">
            <Table2 :size="18" />
          </button>
          <div class="color-control" @click.stop>
            <button class="color-trigger" title="文字颜色" @click="toggleColorMenu">
              <Palette :size="17" />
              <span class="selected-color" :style="{ '--selected-color': activeTextColor.color }" />
              <ChevronDown :size="14" />
            </button>
            <div v-if="showColorMenu" class="color-menu">
              <button
                v-for="option in textColors"
                :key="option.label"
                :class="{ active: activeTextColor.value === option.value }"
                @click="setTextColor(option.value)"
              >
                <span class="selected-color" :style="{ '--selected-color': option.color }" />
                <strong>{{ option.label }}</strong>
                <kbd v-if="!option.value">默认</kbd>
              </button>
            </div>
          </div>
        </div>

        <div class="toolbar-status">
          <button class="tag-chip" title="设置当前笔记标签" @click.stop="openNoteTagDialog">
            {{ activeNote?.tags?.[0]?.name || '未分类' }}
          </button>
          <button class="icon-button" title="在访达中显示" @click.stop="revealActiveNote">
            <FolderOpen :size="18" />
          </button>
          <div class="more-wrap">
            <button class="icon-button" title="更多" @click.stop="toggleMoreMenu">
              <MoreVertical :size="19" />
            </button>
            <div v-if="showMoreMenu" class="more-menu" @click.stop>
              <button @click="exportActiveNote('markdown')"><Download :size="16" />导出为 Markdown</button>
              <button @click="exportActiveNote('txt')"><Download :size="16" />导出为 TXT</button>
              <hr />
              <button @click="openActiveNoteWindow"><ExternalLink :size="16" />在新窗口中打开</button>
            </div>
          </div>
        </div>
      </header>

      <div v-if="activeNote" class="editor-wrap" @mousedown.capture="handleEditorMouseDown" @click="queueTableUiUpdate" @scroll="queueTableUiUpdate" @dragover.prevent @drop="handleEditorDrop">
        <EditorContent :editor="editor" />
      </div>

      <div v-else class="empty-editor">
        <FileText :size="32" />
        <p>{{ activeTagName }} 没有选中的笔记</p>
        <button class="primary-action compact" type="button" @click="createQuickNote">新建笔记</button>
      </div>

      <footer class="editor-footer">字数：{{ characterCount }}</footer>
    </main>
  </div>

  <div
    v-if="tableUi.visible && activeNote"
    class="table-inline-controls"
    :class="{ dragging: tableUi.dragKind }"
    :style="{
      top: `${tableUi.top}px`,
      left: `${tableUi.left}px`,
      width: `${tableUi.width}px`,
      height: `${tableUi.height}px`
    }"
    @click.stop
    @pointerdown.stop
  >
    <button class="table-block-handle" title="表格操作" @click="openTableInlineMenu('table')">
      <Table2 :size="16" />
    </button>
    <button class="table-block-more" title="表格操作" @click="openTableInlineMenu('table')">
      <MoreVertical :size="17" />
    </button>

    <template
      v-for="(column, index) in tableUi.columns"
      :key="`insert-column-${index}`"
    >
      <button
        v-if="index < tableUi.columns.length - 1 && !tableUi.menuOpen && !tableUi.dragKind"
        class="table-insert-control column-insert-control"
        :style="{ left: `${column.offset + column.size}px`, '--insert-length': `${tableUi.height}px` }"
        data-label="插入列"
        title="插入列"
        @click.stop="insertTableColumnAfter(index)"
      >
        <span><Plus :size="18" /></span>
      </button>
    </template>

    <template
      v-for="(row, index) in tableUi.rows"
      :key="`insert-row-${index}`"
    >
      <button
        v-if="index < tableUi.rows.length - 1 && !tableUi.menuOpen && !tableUi.dragKind"
        class="table-insert-control row-insert-control"
        :style="{ top: `${row.offset + row.size}px`, '--insert-length': `${tableUi.width}px` }"
        data-label="插入行"
        title="插入行"
        @click.stop="insertTableRowAfter(index)"
      >
        <span><Plus :size="18" /></span>
      </button>
    </template>

    <button
      v-for="(column, index) in tableUi.columns"
      :key="`column-${index}`"
      class="table-axis-handle column-handle"
      :class="{
        selected: tableUi.selectedColumn === index || tableUi.menuMode === 'column' && tableUi.menuIndex === index,
        dragging: tableUi.dragKind === 'column' && tableUi.dragIndex === index
      }"
      :style="{ left: `${column.offset}px`, width: `${column.size}px` }"
      :title="`第 ${index + 1} 列`"
      @pointerdown="startTableHandleDrag('column', index, $event)"
    >
      <span />
    </button>

    <button
      v-for="(row, index) in tableUi.rows"
      :key="`row-${index}`"
      class="table-axis-handle row-handle"
      :class="{
        selected: tableUi.selectedRow === index || tableUi.menuMode === 'row' && tableUi.menuIndex === index,
        dragging: tableUi.dragKind === 'row' && tableUi.dragIndex === index
      }"
      :style="{ top: `${row.offset}px`, height: `${row.size}px` }"
      :title="`第 ${index + 1} 行`"
      @pointerdown="startTableHandleDrag('row', index, $event)"
    >
      <span />
    </button>

    <div
      v-if="tableUi.dragKind === 'column' && tableUi.dragTarget >= 0"
      class="table-drop-indicator column-drop-indicator"
      :style="{ left: `${tableUi.columns[tableUi.dragTarget]?.offset || 0}px` }"
    />
    <div
      v-if="tableUi.dragKind === 'row' && tableUi.dragTarget >= 0"
      class="table-drop-indicator row-drop-indicator"
      :style="{ top: `${tableUi.rows[tableUi.dragTarget]?.offset || 0}px` }"
    />

    <div
      v-if="tableUi.menuOpen"
      class="table-inline-toolbar"
      :class="`mode-${tableUi.menuMode}`"
      :style="tableInlineMenuStyle"
      @click.stop
      @pointerdown.stop
    >
      <button class="table-inline-icon" :class="{ active: editor?.isActive('bold') }" title="加粗" @click="toggleTableBold">
        <Bold :size="17" />
      </button>
      <button class="table-inline-icon" :class="{ active: editor?.isActive('italic') }" title="斜体" @click="toggleTableItalic">
        <Italic :size="17" />
      </button>
      <button class="table-inline-icon" :class="{ active: editor?.isActive('strike') }" title="删除线" @click="toggleTableStrike">
        <Strikethrough :size="17" />
      </button>
      <span class="table-inline-divider" />
      <button class="table-inline-icon" :class="{ active: isTableAligned('left') }" title="左对齐" @click="setTableAlignment('left')">
        <AlignLeft :size="17" />
      </button>
      <button class="table-inline-icon" :class="{ active: isTableAligned('center') }" title="居中对齐" @click="setTableAlignment('center')">
        <AlignCenter :size="17" />
      </button>
      <button class="table-inline-icon" :class="{ active: isTableAligned('right') }" title="右对齐" @click="setTableAlignment('right')">
        <AlignRight :size="17" />
      </button>
      <span class="table-inline-divider" />
      <button class="table-inline-icon danger" :title="tableDeleteTitle" @click="deleteTableSelection">
        <Trash2 :size="17" />
      </button>
    </div>
  </div>

  <div v-if="showTagDialog" class="modal-backdrop" @click.self="showTagDialog = false">
    <section class="modal small-modal">
      <header>
        <h2>新建标签</h2>
        <button class="icon-button" @click="showTagDialog = false"><X :size="18" /></button>
      </header>
      <label class="form-field">
        <span>名称</span>
        <input v-model="tagFormName" autofocus placeholder="标签名称" @keydown.enter="saveTag" />
      </label>
      <footer>
        <button class="secondary-action" @click="showTagDialog = false">取消</button>
        <button class="primary-action compact" @click="saveTag">保存</button>
      </footer>
    </section>
  </div>

  <div v-if="notePendingDelete" class="modal-backdrop" @click.self="cancelDeleteNote">
    <section class="modal small-modal confirm-modal">
      <header>
        <h2>删除笔记</h2>
        <button class="icon-button" @click="cancelDeleteNote"><X :size="18" /></button>
      </header>
      <p>确定删除「{{ notePendingDelete.title }}」？这会删除本地 Markdown 文件，操作无法撤销。</p>
      <footer>
        <button class="secondary-action" @click="cancelDeleteNote">取消</button>
        <button class="danger-action" @click="confirmDeleteNote">删除</button>
      </footer>
    </section>
  </div>

  <div v-if="tagPendingDelete" class="modal-backdrop" @click.self="cancelDeleteTag">
    <section class="modal small-modal confirm-modal">
      <header>
        <h2>删除标签</h2>
        <button class="icon-button" @click="cancelDeleteTag"><X :size="18" /></button>
      </header>
      <p>删除标签后，该标签下的笔记将归入“未分类”。是否确认删除「{{ tagPendingDelete.name }}」？</p>
      <footer>
        <button class="secondary-action" @click="cancelDeleteTag">取消</button>
        <button class="danger-action" @click="confirmDeleteTag">删除</button>
      </footer>
    </section>
  </div>

  <div v-if="showNoteTagsDialog" class="modal-backdrop" @click.self="showNoteTagsDialog = false">
    <section class="modal small-modal">
      <header>
        <h2>笔记标签</h2>
        <button class="icon-button" @click="showNoteTagsDialog = false"><X :size="18" /></button>
      </header>
      <div class="check-list">
        <button
          v-for="tag in tags"
          :key="tag.id"
          class="check-item"
          :class="{ selected: noteTagDraft.includes(tag.id) }"
          @click="toggleTagSelection(noteTagDraft, tag.id)"
        >
          <span class="tag-dot" />
          <span>{{ tag.name }}</span>
          <Check v-if="noteTagDraft.includes(tag.id)" :size="15" />
        </button>
        <div v-if="tags.length === 0" class="empty-inline">暂无标签，保存后会显示在未分类</div>
      </div>
      <footer>
        <button class="secondary-action" @click="showNoteTagsDialog = false">取消</button>
        <button class="primary-action compact" @click="saveNoteTags">保存</button>
      </footer>
    </section>
  </div>
</template>
