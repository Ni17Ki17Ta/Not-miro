import type { Server } from 'socket.io';

export async function refreshBoardSessions(io: Server | undefined, boardId: string) {
  if (!io) return;
  // Stop room broadcasts to previous members until each connection reauthorizes.
  for (const socket of await io.in(boardId).fetchSockets()) {
    await socket.leave(boardId);
    socket.emit('board-access-changed', { boardId });
  }
}
