import { readPreference } from '../utils/preferences';
import { defaultPermissions, type BoardRole, type Permissions } from '../../../server/src/services/accessPolicy';
import type { FrameFormat } from '../boardTools/model';
import { defaultSettings, defaultPersonal, personalSchema, type WorkspaceSettings, type PersonalSettings } from '../workspace/settings';
import {initialOptions, switchPreset, type ToolOptions} from './presets';
import { create } from 'zustand';
import type { BoardElement, Participant, RemoteCursor, ConnectionState, Tool, LineStyle, BoardBackground, HistoryEntry, Operation } from '../types';
import { historyOperations } from '../utils/history';
import type { FlipView } from '../boardTools/flipModel';

interface Viewport { x: number; y: number; scale: number; }

export interface BoardStore {
  frameFormat: FrameFormat;
  role: BoardRole;
  permissions: Permissions;
  settings: WorkspaceSettings;
  personal: PersonalSettings;
  options: ToolOptions;
  ready: boolean;
  transforming: boolean;
  editingText: boolean;
  flipViews: Map<string, FlipView>;
  textRequest?: string;
  previewFiles?: Map<string, BoardElement>;
  setOptions:(options:Partial<ToolOptions>)=>void;
  setPersonal:(personal:Partial<PersonalSettings>)=>void;
  loadPersonal:(userId:string, boardId:string)=>void;
  applyOperations:(ops:Operation[])=>void;
  elements: Map<string, BoardElement>;
  tool: Tool;
  color: string;
  fillColor: string;
  strokeWidth: number;
  lineStyle: LineStyle;
  fontSize: number;
  fontFamily: string;
  selectedIds: string[];      // теперь массив (групповое выделение)
  selectedId: string | null;  // для совместимости (первый из selectedIds)
  background: BoardBackground;
  viewport: Viewport;
  setViewport: (v: Viewport | ((prev: Viewport) => Viewport)) => void;

  participants: Participant[];
  cursors: Map<string, RemoteCursor>;
  connection: ConnectionState;
  isOwner: boolean;

  history: HistoryEntry[];
  future: HistoryEntry[];

  setBackground: (bg: BoardBackground) => void;
  setElements: (elements: BoardElement[]) => void;
  applyRemoteOperation: (op: Operation) => void;
  addElement: (element: BoardElement) => void;
  addElements: (elements: BoardElement[]) => void;
  updateElement: (element: BoardElement) => void;
  removeElement: (id: string) => void;
  clearElements: () => void;
  setElementZIndex: (id: string, zIndex: number) => void;

  setTool: (tool: Tool) => void;
  setColor: (color: string) => void;
  setFillColor: (fill: string) => void;
  setStrokeWidth: (w: number) => void;
  setLineStyle: (style: LineStyle) => void;
  setFontSize: (size: number) => void;
  setFontFamily: (font: string) => void;
  setSelected: (id: string | null) => void;
  setSelectedIds: (ids: string[]) => void;

  setParticipants: (participants: Participant[]) => void;
  addParticipant: (p: Participant) => void;
  removeParticipant: (socketId: string) => void;
  setCursor: (cursor: RemoteCursor) => void;
  removeCursor: (socketId: string) => void;
  setConnection: (state: ConnectionState) => void;
  setIsOwner: (v: boolean) => void;

  undo: () => Operation[];
  redo: () => Operation[];
  pushHistory: (entry: HistoryEntry) => void;
  resetHistory: () => void;
  resetBoard: () => void;
}

let personalKey = 'vinee:personal';
let boardCursorKey: string | undefined;
let cursorDefault = defaultPersonal.cursors;

function apply(state:BoardStore, ops:Operation[]){
  const elements=new Map(state.elements);
  let settings=state.settings;
  for(const op of ops){
    if(op.type==='clear') elements.clear();
    else if(op.type==='settings') settings=op.settings;
    else if(op.type==='remove') elements.delete(op.elementId);
    else elements.set(op.element.id, op.element);
  }
  const selectedIds=state.selectedIds.filter(id=>elements.has(id));
  return {elements,settings,selectedIds,selectedId:selectedIds[0]??null};
}

export const useBoardStore = create<BoardStore>((set, get) => ({
  frameFormat: 'free', role: 'owner', permissions: defaultPermissions,
  elements: new Map(),
  transforming: false,
  editingText: false,
  flipViews: new Map(),
  ready:false, settings:defaultSettings, personal:defaultPersonal, options:initialOptions,
  setOptions: patch=>set(s=>switchPreset(s,s.tool,patch)),
  setPersonal: patch=>set(s=>{
    const personal={...s.personal,...patch};
    try {
      if (boardCursorKey && patch.cursors !== undefined)
        localStorage.setItem(boardCursorKey, patch.cursors ? '1' : '0');
      localStorage.setItem(personalKey, JSON.stringify({
        ...personal, cursors: boardCursorKey ? cursorDefault : personal.cursors,
      }));
    } catch {}
    return {personal};
  }),
  loadPersonal:(userId,boardId)=>{
    personalKey = 'vinee:personal:' + userId;
    boardCursorKey = personalKey + ':cursors:' + boardId;
    let personal = defaultPersonal;
    let cursors: string | null = null;
    try {
      const saved = personalSchema.safeParse(JSON.parse(readPreference(personalKey) ?? 'null'));
      if (saved.success) personal = saved.data;
      cursors = readPreference(boardCursorKey);
    } catch {}
    cursorDefault = personal.cursors;
    set({ personal: { ...personal, cursors: cursors === null ? cursorDefault : cursors === '1' } });
  },
  tool: 'select',
  color: '#1a1a1a',
  fillColor: 'transparent',
  strokeWidth: 2,
  lineStyle: 'solid',
  fontSize: 16,
  fontFamily: 'Arial',
  selectedIds: [],
  selectedId: null,
  background: 'light-grid',
  viewport: { x: 0, y: 0, scale: 1 },
  setViewport: (viewportOrFn) => set((state) => ({
    viewport: typeof viewportOrFn === 'function' ? viewportOrFn(state.viewport) : viewportOrFn,
  })),

  participants: [],
  cursors: new Map(),
  connection: 'connecting',
  isOwner: false,

  history: [],
  future: [],

  setBackground: (background) => set({ background }),

  setElements: (elements) => {
    const map = new Map<string, BoardElement>();
    for (const el of elements) map.set(el.id, el);
    set({ elements: map });
  },

  applyOperations:ops=>set(s=>apply(s,ops)),
  applyRemoteOperation:op=>set(s=>({...apply(s,[op]),...(op.type==='clear'?{history:[],future:[]}: {})})),
  addElement: (element) => set((state) => {
    const elements = new Map(state.elements);
    elements.set(element.id, element);
    return { elements };
  }),

  addElements: (incoming) => set((state) => {
    const elements = new Map(state.elements);
    incoming.forEach((element) => elements.set(element.id, element));
    return { elements };
  }),

  updateElement: (element) => set((state) => {
    const existing = state.elements.get(element.id);
    if (!existing) return state;
    const elements = new Map(state.elements);
    elements.set(element.id, { ...existing, ...element });
    return { elements };
  }),

  removeElement: (id) => set((state) => {
    const elements = new Map(state.elements);
    elements.delete(id);
    return {
      elements,
      selectedIds: state.selectedIds.filter((sid) => sid !== id),
      selectedId: state.selectedId === id ? null : state.selectedId,
    };
  }),

  clearElements: () => set({ elements: new Map(), selectedId: null, selectedIds: [] }),

  setElementZIndex: (id, zIndex) => set((state) => {
    const el = state.elements.get(id);
    if (!el) return state;
    const clamped = Math.max(1, Math.min(10, zIndex));
    const elements = new Map(state.elements);
    elements.set(id, { ...el, zIndex: clamped });
    return { elements };
  }),

  setTool: (tool) => set(s=>({...switchPreset(s,tool,{}), tool, selectedId: null, selectedIds: [] })),
  setColor: (color) => set({ color }),
  setFillColor: (fillColor) => set({ fillColor }),
  setStrokeWidth: (strokeWidth) => set({ strokeWidth }),
  setLineStyle: (lineStyle) => set({ lineStyle }),
  setFontSize: (fontSize) => set({ fontSize }),
  setFontFamily: (fontFamily) => set({ fontFamily }),
  setSelected: (id) => set({ selectedId: id, selectedIds: id ? [id] : [] }),
  setSelectedIds: (ids) => set({ selectedIds: ids, selectedId: ids[0] || null }),

  setParticipants: (participants) => set({ participants }),
  addParticipant: (p) => set((state) => {
    if (state.participants.some((x) => x.socketId === p.socketId)) return state;
    return { participants: [...state.participants, p] };
  }),
  removeParticipant: (socketId) => set((state) => ({
    participants: state.participants.filter((p) => p.socketId !== socketId),
    cursors: new Map([...state.cursors].filter(([k]) => k !== socketId)),
  })),
  setCursor: (cursor) => set((state) => {
    const cursors = new Map(state.cursors);
    cursors.set(cursor.socketId, cursor);
    return { cursors };
  }),
  removeCursor: (socketId) => set((state) => {
    const cursors = new Map(state.cursors);
    cursors.delete(socketId);
    return { cursors };
  }),
  setConnection: (connection) => set({ connection }),
  setIsOwner: (isOwner) => set({ isOwner }),

  pushHistory: (entry) => set((state) => ({
    history: [...state.history.slice(-49), entry],
    future: [],
  })),

  undo: () => {
    const { history, elements } = get();
    if (history.length === 0) return [];
    const entry = history[history.length - 1];
    const operations = historyOperations(entry, elements, true);
    set({ ...apply(get(),operations), history: history.slice(0, -1), future: [...get().future, entry] });
    return operations;
  },

  redo: () => {
    const { future, elements } = get();
    if (future.length === 0) return [];
    const entry = future[future.length - 1];
    const operations = historyOperations(entry, elements, false);
    set({ ...apply(get(),operations), history: [...get().history, entry], future: future.slice(0, -1) });
    return operations;
  },

  resetHistory: () => set({ history: [], future: [] }),

  resetBoard: () =>
    set({
      tool: 'select',
      settings: defaultSettings,
      ready: false,
      transforming: false,
      editingText: false,
      flipViews: new Map(),
      previewFiles: undefined,
      role: 'viewer',
      permissions: defaultPermissions,
      elements: new Map(),
      selectedId: null,
      selectedIds: [],
      cursors: new Map(),
      participants: [],
      history: [],
      future: [],
      isOwner: false,
      viewport: { x: 0, y: 0, scale: 1 },
    }),
}));
