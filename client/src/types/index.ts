import type { RichText } from '../../../server/src/socket/richText';
import type { Widget } from '../../../server/src/socket/widgetSchema';
import type { WorkspaceSettings } from '../workspace/settings';
export interface User {
  isAdmin?: boolean;
  id: string;
  email: string;
  name: string;
  createdAt?: string;
}

export interface Board {
  id: string;
  title: string;
  inviteToken: string;
  inviteExpiresAt?: string;
  elements?: BoardElement[];
  createdAt: string;
  updatedAt: string;
}

export interface BoardListItem {
  isOwner?: boolean;
  coverFrameId?: string;
  id: string;
  title: string;
  inviteToken: string;
  createdAt: string;
  updatedAt: string;
}

// Расширяем набор фигур
export type Brush = 'pen' | 'pencil' | 'felt' | 'marker' | 'brush' | 'calligraphy';
export type ElementType =
  | 'widget'
  | 'shape'
  | 'compass'
  | 'region'
  | 'arrow'
  | 'sticky'
  | 'pen'
  | 'rect'
  | 'ellipse'
  | 'triangle'
  | 'star'
  | 'diamond'
  | 'line'
  | 'polyline'
  | 'text'
  | 'image';

export type Tool =
  | 'frame'
  | 'shape'
  | 'compass'
  | 'bucket'
  | 'select'
  | 'hand'
  | 'pen'
  | 'eraser'
  | 'rect'
  | 'ellipse'
  | 'triangle'
  | 'star'
  | 'diamond'
  | 'line'
  | 'polyline'
  | 'text'
  | 'image';

export type LineStyle = 'solid' | 'dashed' | 'dotted' | 'wavy';
export type BoardBackground = 'light-grid' | 'dark-grid' | 'dots' | 'lines' | 'plain';

export interface BoardElement {
  widget?: Widget;
  frameId?: string;
  id: string;
  type: ElementType;
  x: number;
  y: number;
  points?: number[];
  shape?: string;
  brush?: Brush;
  smoothing?: number;
  pressureSensitivity?: number;
  pressures?: number[];
  opacity?: number;
  fillOpacity?: number;
  lineCap?: 'round' | 'square' | 'butt';
  rotation?: number;
  groupId?: string;
  locked?: boolean;
  sides?: number;
  hiddenEdges?: boolean;
  startAngle?: number;
  sweepAngle?: number;
  sector?: boolean;
  showCenter?: boolean;
  showRadii?: boolean;
  regionPath?: string;
  masks?: { points: number[]; radius: number }[];
  width?: number;
  height?: number;
  radius?: number;
  text?: string;
  richText?: RichText;
  fontSize?: number;
  fontFamily?: string;
  color: string;
  fill?: string;
  strokeWidth: number;
  lineStyle?: LineStyle;
  imageUrl?: string;
  zIndex: number; // 1 — на самом верху, 10 — в самом низу
  createdBy: string;
  version: number;
  updatedAt: number;
}

export type Operation =
  | { type: 'settings'; settings: WorkspaceSettings }
  | { type: 'add'; element: BoardElement }
  | { type: 'update'; element: BoardElement; flipSide?: import('../../../server/src/socket/widgetSchema').FlipSide }
  | { type: 'remove'; elementId: string; createdBy: string }
  | { type: 'clear'; byUserId: string };

export type HistoryEntry =
  | { type: 'settings'; before: WorkspaceSettings; after: WorkspaceSettings }
  | { type: 'batch'; entries: HistoryEntry[] }
  | {
      type: 'add' | 'update' | 'remove';
      element: BoardElement;
      elements?: BoardElement[];
      previous?: BoardElement;
      changes?: { before: BoardElement; after: BoardElement; flipSide?: import('../../../server/src/socket/widgetSchema').FlipSide }[];
    };

export interface Participant {
  socketId: string;
  userName: string;
  color: string;
}

export interface RemoteCursor {
  socketId: string;
  userName: string;
  color: string;
  x: number;
  y: number;
}

export type ConnectionState = 'connected' | 'disconnected' | 'connecting' | 'reconnecting';

export interface AuthResponse {
  user: User;
  accessToken: string;
}

export interface BoardsListResponse {
  boards: BoardListItem[];
}

export interface BoardResponse {
  board: Board;
}

export interface BoardCreateResponse {
  board: {
    id: string;
    title: string;
    inviteToken: string;
    inviteExpiresAt: string;
    createdAt: string;
    updatedAt: string;
  };
}

export interface BoardUpdateResponse {
  board: {
    id: string;
    title: string;
    updatedAt: string;
  };
}

export interface InviteResponse {
  inviteToken: string;
  inviteExpiresAt: string;
}

export type ToastType = 'info' | 'success' | 'error';

export interface Toast {
  id: string;
  message: string;
  type: ToastType;
}
