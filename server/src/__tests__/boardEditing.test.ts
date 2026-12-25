import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyOperation, evictBoard, getBoardElements, saveNow, setBoardOwner, type BoardElement } from '../socket/boardStore.js';
import { prisma } from '../prisma.js';
vi.mock('../prisma.js',()=>({prisma:{board:{findUnique:vi.fn(async()=>({elements:'[]'})), update:vi.fn(async()=>({}))}}}));
vi.mock('../logger.js',()=>({logger:{info:vi.fn(),error:vi.fn(),warn:vi.fn()}}));
const element:BoardElement={id:'one',type:'rect',x:1,y:2,width:30,height:40,color:'#000',strokeWidth:2,createdBy:'spoofed',version:1,updatedAt:1};
afterEach(()=>{evictBoard('board');vi.clearAllMocks();});
async function setup(){await getBoardElements('board');setBoardOwner('board','owner');}
describe('validated collaborative editing',()=>{
  it('attributes guest clones correctly, broadcasts canonical state and persists a group',async()=>{
    await setup();
    for(const id of ['one','two']){
      const result=applyOperation('board',{type:'add',element:{...element,id}},'guest');
      expect(result.operation).toMatchObject({type:'add',element:{id,createdBy:'guest',version:1,updatedAt:expect.any(Number)}});
    }
    await saveNow('board');
    const saved=JSON.parse(vi.mocked(prisma.board.update).mock.calls[0][0].data.elements as string);
    expect(saved).toHaveLength(2);expect(saved.every((el:BoardElement)=>el.createdBy==='guest')).toBe(true);
  });
  it('rejects ID collisions instead of overwriting existing objects',async()=>{
    await setup();expect(applyOperation('board',{type:'add',element},'guest').ok).toBe(true);
    expect(applyOperation('board',{type:'add',element:{...element,x:999}},'owner').ok).toBe(false);
    expect((await getBoardElements('board'))[0].x).toBe(1);
  });
  it('rejects malformed operations before mutating state',async()=>{
    await setup();
    for(const bad of [{...element,x:NaN},{...element,points:[1,2,3]},{...element,imageUrl:'https://example.com/image'}, {...element,type:'unknown'}]){
      expect(applyOperation('board',{type:'add',element:bad as BoardElement},'guest').ok).toBe(false);
    }
    expect(applyOperation('board',{type:'surprise'} as never,'guest').ok).toBe(false);
    expect(await getBoardElements('board')).toEqual([]);
  });
  it('preserves authorship and edit permissions on updates',async()=>{
    await setup();applyOperation('board',{type:'add',element},'guest');
    expect(applyOperation('board',{type:'update',element:{...element,color:'#f00'}},'stranger').ok).toBe(false);
    expect(applyOperation('board',{type:'update',element:{...element,color:'#f00'}},'guest').operation).toMatchObject({element:{createdBy:'guest',color:'#f00',version:2}});
  });

  it('merges stale snapshots of opposite card sides and restricts updates while locked', async () => {
    await setup();
    const widget = { kind: 'flip' as const, title: 'Card', front: 'Front', back: 'Back', flipped: false };
    const card: BoardElement = { ...element, type: 'widget', widget };
    expect(applyOperation('board', { type: 'add', element: card }, 'guest').ok).toBe(true);
    const update = (patch: Partial<typeof widget>, flipSide?: 'front' | 'back') => ({
      type: 'update' as const, element: { ...card, widget: { ...widget, ...patch } }, flipSide,
    });
    expect(applyOperation('board', update({ front: 'New front' }, 'front'), 'guest').ok).toBe(true);
    expect(applyOperation('board', update({ back: 'New back' }, 'back'), 'owner').ok).toBe(true);
    const [saved] = await getBoardElements('board');
    expect(saved.widget).toMatchObject({ front: 'New front', back: 'New back' });
    const locked = { ...saved, locked: true };
    expect(applyOperation('board', { type: 'update', element: locked }, 'owner').ok).toBe(true);
    expect(applyOperation('board', { type: 'update', element: { ...locked, x: 100 } }, 'owner').ok).toBe(false);
    expect(applyOperation('board', { type: 'update', element: { ...locked, locked: false, x: 100 } }, 'owner').ok).toBe(false);
    expect(applyOperation('board', { type: 'update', element: { ...locked, locked: false } }, 'owner').ok).toBe(true);
  });
});
