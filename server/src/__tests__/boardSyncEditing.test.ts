import { beforeAll, afterAll, expect, it, vi } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import { io as connect, type Socket } from 'socket.io-client';
import { setupHandlers } from '../socket/handlers.js';
import { evictBoard, getBoardElements, saveNow, getBoardSettings } from '../socket/boardStore.js';
const saved = vi.hoisted(() => ({ elements: '[]', settings: undefined as unknown }));
vi.mock('../prisma.js', () => ({
  prisma: {
    board: {
      findUnique: vi.fn(async () => ({ elements: saved.elements, settings: saved.settings })),
      update: vi.fn(async ({ data }: any) => {
        saved.elements = data.elements;
        saved.settings = data.settings;
        return {};
      }),
    },
  },
}));
vi.mock('../logger.js', () => ({ logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn() } }));
vi.mock('../services/boards.js', () => ({
  checkBoardAccess: vi.fn(async (_board: string, user: string) => ({
    isOwner: user === 'owner',
    board: { ownerId: 'owner' },
  })),
}));
let server: http.Server, io: Server, base: string;
const clients: Socket[] = [];
beforeAll(async () => {
  server = http.createServer();
  io = new Server(server);
  io.use((socket, next) => {
    Object.assign(socket, { userId: socket.handshake.auth.user, userName: 'Test' });
    next();
  });
  setupHandlers(io);
  server.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  clients.forEach((s) => s.disconnect());
  await new Promise<void>((r) => io.close(() => r()));
  evictBoard('editing');
});
function event(socket: Socket, name: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Missing ${name}`)), 3000);
    socket.once(name, (value) => {
      clearTimeout(timeout);
      resolve(value);
    });
  });
}
async function join(user: string) {
  const socket = connect(base, { auth: { user }, transports: ['websocket'], forceNew: true });
  clients.push(socket);
  await event(socket, 'connect');
  const state = event(socket, 'board-state');
  await new Promise<void>((resolve, reject) =>
    socket.emit('join-board', { boardId: 'editing' }, (ack: any) =>
      ack.ok ? resolve() : reject(new Error('Join failed'))
    )
  );
  return { socket, state: await state };
}
it('syncs duplicated objects, undo/redo and property edits between real clients and after reload', async () => {
  const owner = (await join('owner')).socket,
    guest = (await join('guest')).socket;
  const element = {
    id: 'copy-1',
    type: 'rect' as const,
    x: 10,
    y: 20,
    width: 50,
    height: 30,
    color: '#000',
    strokeWidth: 2,
    zIndex: 5,
    createdBy: 'spoofed',
    version: 1,
    updatedAt: 1,
  };
  for (const id of ['copy-1', 'copy-2']) {
    const received = event(owner, 'board-operation');
    guest.emit('board-operation', { type: 'add', element: { ...element, id } });
    expect(await received).toMatchObject({ type: 'add', element: { id, createdBy: 'guest' } });
  }
  for (const id of ['copy-1', 'copy-2']) {
    const received = event(owner, 'board-operation');
    guest.emit('board-operation', { type: 'remove', elementId: id, createdBy: 'guest' });
    expect(await received).toMatchObject({ type: 'remove', elementId: id });
  }
  expect(await getBoardElements('editing')).toHaveLength(0);
  for (const id of ['copy-1', 'copy-2']) {
    const received = event(owner, 'board-operation');
    guest.emit('board-operation', { type: 'add', element: { ...element, id } });
    await received;
  }
  for (const color of ['#f00', '#000', '#f00']) {
    const received = event(owner, 'board-operation');
    guest.emit('board-operation', { type: 'update', element: { ...element, color } });
    expect(await received).toMatchObject({
      type: 'update',
      element: { color, createdBy: 'guest' },
    });
  }
  const rejected = event(owner, 'error-msg');
  owner.emit('board-operation', { type: 'add', element });
  expect(await rejected).toMatchObject({ code: 'OP_REJECTED' });
  await saveNow('editing');
  owner.disconnect();
  guest.disconnect();
  evictBoard('editing');
  const reloaded = await join('owner');
  expect(reloaded.state.elements).toHaveLength(2);
  expect(reloaded.state.elements.find((el: any) => el.id === 'copy-1')).toMatchObject({
    color: '#f00',
    createdBy: 'guest',
  });
});

it('keeps new geometry and shared settings in one approved batch and rejects a guest batch atomically', async () => {
  evictBoard('editing');
  saved.elements = '[]';
  saved.settings = undefined;
  const owner = (await join('owner')).socket,
    guest = (await join('guest')).socket;
  const settings = {
    mode: 'document',
    paper: 'A4',
    landscape: false,
    pages: 2,
    grid: 'squares',
    cell: 24,
    gridColor: '#92897e',
    gridWidth: 1,
    gridOpacity: 0.4,
    major: 5,
    subdivisions: 1,
    adaptive: true,
    snapGrid: true,
    texture: 'warm',
    background: '#fcfbf8',
    intensity: 0.5,
  };
  const arc = {
    id: 'arc',
    type: 'compass',
    x: 200,
    y: 300,
    radius: 45,
    startAngle: 15,
    sweepAngle: 75,
    color: '#333',
    strokeWidth: 3,
    createdBy: 'owner',
    version: 1,
    updatedAt: 2,
  };
  const ops = [
    { type: 'add', element: arc },
    { type: 'settings', settings },
  ];
  const rejected = event(guest, 'error-msg');
  guest.emit('board-batch', ops);
  expect(await rejected).toMatchObject({ code: 'OP_REJECTED' });
  expect(await getBoardElements('editing')).toEqual([]);

  const synced = event(guest, 'board-batch');
  owner.emit('board-batch', ops);
  expect(await synced).toMatchObject(
    ops.map((op) =>
      op.type === 'add' ? { type: 'add', element: { ...arc, updatedAt: expect.any(Number) } } : op
    )
  );
  await saveNow('editing');
  owner.disconnect();
  guest.disconnect();
  evictBoard('editing');
  const reloaded = await join('owner');
  expect(reloaded.state.elements[0]).toMatchObject({ radius: 45, startAngle: 15, sweepAngle: 75 });
  expect(reloaded.state.settings).toEqual(settings);
  expect(getBoardSettings('editing')).toEqual(settings);
});
