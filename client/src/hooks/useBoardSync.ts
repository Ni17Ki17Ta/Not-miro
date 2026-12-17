import {defaultSettings,type WorkspaceSettings} from '../workspace/settings';
import { useEffect, useCallback, useRef } from 'react';
import { useBoardStore } from '../store/board';
import { getSocket } from '../socket/client';
import type { BoardElement, Operation } from '../types';
import { useNavigate } from 'react-router-dom';
import { toast } from '../components/Toasts';

interface JoinAck {
  ok: boolean;
  isOwner?: boolean;
  error?: string;
}

export function useBoardSync(boardId: string, inviteToken?: string) {
  const queue=useRef<Operation[]>([]);
  const navigate = useNavigate();
  const applyRemoteOperation = useBoardStore((s) => s.applyRemoteOperation);
  const setElements = useBoardStore((s) => s.setElements);
  const setIsOwner = useBoardStore((s) => s.setIsOwner);
  const setParticipants = useBoardStore((s) => s.setParticipants);
  const addParticipant = useBoardStore((s) => s.addParticipant);
  const removeParticipant = useBoardStore((s) => s.removeParticipant);
  const setCursor = useBoardStore((s) => s.setCursor);
  const removeCursor = useBoardStore((s) => s.removeCursor);

  useEffect(() => {
    if (!boardId) return;
    const socket = getSocket();
    const onDeleted = (data: { boardId: string }) => {
      if (data.boardId !== boardId) return;
      toast.info('Эта доска удалена администратором');
      navigate('/', { replace: true });
    };
    socket.on('board-deleted', onDeleted);

    const doJoin = () => {
      useBoardStore.setState({ready:false});
      socket.emit('join-board', { boardId, inviteToken }, (ack: JoinAck) => {
        if (!ack?.ok) {
          toast.error('Не удалось подключиться к доске');
        }
      });
    };

    const onBoardState = (data: { elements: BoardElement[]; isOwner: boolean;settings?:WorkspaceSettings }) => {
      setElements(data.elements || []);
      setIsOwner(!!data.isOwner);
      useBoardStore.setState({settings:data.settings??defaultSettings,ready:true});
    };

    const onOperation = (op: Operation) => {
      applyRemoteOperation(op);
    };

    const onParticipants = (list: { socketId: string; userName: string; color: string }[]) => {
      setParticipants(list);
    };

    const onUserJoined = (p: { socketId: string; userName: string; color: string }) => {
      addParticipant(p);
    };

    const onUserLeft = (data: { socketId: string }) => {
      removeParticipant(data.socketId);
      removeCursor(data.socketId);
    };

    const onCursor = (c: {
      socketId: string;
      userName: string;
      color: string;
      x: number;
      y: number;
    }) => {
      setCursor(c);
    };

    const rejected=(error:{code:string;message:string})=>{if(error.code==='OP_REJECTED'){useBoardStore.getState().resetHistory();toast.error(error.message);}};
    socket.on('error-msg',rejected);
    socket.on('board-state', onBoardState);
    const onBatch=(ops:Operation[])=>useBoardStore.getState().applyOperations(ops);
    socket.on('board-operation', onOperation);
    socket.on('board-batch',onBatch);
    socket.on('participants', onParticipants);
    socket.on('user-joined', onUserJoined);
    socket.on('user-left', onUserLeft);
    socket.on('cursor-move', onCursor);

    if (socket.connected) doJoin();
    socket.on('connect', doJoin);

    // Принудительное сохранение при закрытии/обновлении страницы
    const handleBeforeUnload = () => {
      if (socket.connected) {
        socket.emit('save-now');
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      socket.off('board-deleted', onDeleted);
      socket.off('error-msg',rejected);
      socket.off('board-state', onBoardState);
      socket.off('board-operation', onOperation);
      socket.off('board-batch',onBatch);
      queue.current=[];
      socket.off('participants', onParticipants);
      socket.off('user-joined', onUserJoined);
      socket.off('user-left', onUserLeft);
      socket.off('cursor-move', onCursor);
      socket.off('connect', doJoin);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      socket.emit('leave-board');
    };
  }, [
    boardId,
    navigate,
    inviteToken,
    applyRemoteOperation,
    setElements,
    setIsOwner,
    setParticipants,
    addParticipant,
    removeParticipant,
    setCursor,
    removeCursor,
  ]);

  const sendOperation = useCallback((op:Operation)=>{
    const socket=getSocket();
    if(!socket.connected)return;
    queue.current.push(op);
    if(queue.current.length!==1)return;
    queueMicrotask(()=>{
      const pending=queue.current;queue.current=[];
      if(!socket.connected||!pending.length)return;
      let chunk:Operation[]=[], bytes=0;
      const encoder=new TextEncoder();
      const flush=()=>{
        if(chunk.length===1)socket.emit('board-operation',chunk[0]);
        else if(chunk.length)socket.emit('board-batch',chunk);
        chunk=[];bytes=0;
      };
      for(const item of pending){
        const length=encoder.encode(JSON.stringify(item)).length+1;
        if(bytes+length>2_900_000||chunk.length>=300)flush();
        chunk.push(item);bytes+=length;
      }
      flush();
    });
  },[]);
  const sendCursor = useCallback((x: number, y: number) => {
    const socket = getSocket();
    if (socket.connected) {
      socket.emit('cursor-move', { x, y });
    }
  }, []);

  return { sendOperation, sendCursor };
}
