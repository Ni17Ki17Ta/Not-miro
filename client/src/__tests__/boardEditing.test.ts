import { beforeEach, describe, expect, it } from 'vitest';
import { useBoardStore } from '../store/board';
import type { BoardElement } from '../types';
import { cloneSelection, decodeSelection, encodeSelection, selectionCenter, CLIPBOARD_PREFIX } from '../utils/clipboard';
import { exportSizing } from '../utils/exportSizing';
import { backupBlob, readBackup } from '../workspace/backup';
import { defaultSettings } from '../workspace/settings';
const rect: BoardElement = { id: 'original', type: 'rect', x: 10, y: 20, width: 40, height: 30, color: '#000', strokeWidth: 2, zIndex: 5, createdBy: 'owner', version: 1, updatedAt: 1 };
beforeEach(() => useBoardStore.getState().resetBoard());
describe('selection clipboard', () => {
  it('round trips geometry and styles without original identity or arbitrary properties', () => {
    const encoded = encodeSelection([{ ...rect, fill: '#ff0000', points: [0,0,10,20] }]);
    const decoded = decodeSelection(encoded)!;
    expect(decoded[0]).toMatchObject({ x: 10, y: 20, fill: '#ff0000', points: [0,0,10,20] });
    expect(decoded[0]).not.toHaveProperty('id');
    expect(decoded[0]).not.toHaveProperty('createdBy');
    expect(decodeSelection('ordinary text')).toBeNull();
  });
  it('accepts a clipboard selection from the previous brand', () => {
    const encoded = encodeSelection([rect]);
    const old = 'NOT_MIRO_ELEMENTS_V1\n' + encoded.slice(CLIPBOARD_PREFIX.length);
    expect(decodeSelection(old)).toEqual(decodeSelection(encoded));
  });
  it('gives each clone a fresh ID and authenticated author while preserving relative positions', () => {
    let id = 0;
    const source = [rect, { ...rect, id: 'other', x: -30, y: 100 }];
    const clones = cloneSelection(source, 'guest', { x: 12, y: -8 }, () => `copy-${++id}`);
    expect(clones.map(el => el.id)).toEqual(['copy-1', 'copy-2']);
    expect(clones[1]).toMatchObject({ x: -18, y: 92, createdBy: 'guest', version: 1 });
    expect(clones[1].x - clones[0].x).toBe(source[1].x - source[0].x);
    expect(rect.x).toBe(10);
    expect(selectionCenter(source)).toEqual({ x: 10, y: 75 });
  });
  it('rejects malformed, nonfinite, excessive and external image payloads', () => {
    for (const value of [[{...rect, x: 'bad'}], [{...rect, points: [1,2,3]}], [{...rect, imageUrl: 'https://example.com/image.png'}], Array(101).fill(rect)]) {
      expect(() => decodeSelection(CLIPBOARD_PREFIX + JSON.stringify(value))).toThrow();
    }
    expect(() => decodeSelection(CLIPBOARD_PREFIX + '[{"type":"rect","x":1e999,"y":0}]')).toThrow();
  });
});
describe('history applied to current collaborative state', () => {
  it('undoes and redoes a duplicated group in a single action and returns every network operation', () => {
    const s = useBoardStore.getState(); s.setElements([rect]);
    const clones = cloneSelection([rect, {...rect, id: 'two', x: 80}], 'owner', {x:24,y:24}, (() => { let n=0; return () => `copy-${++n}`; })());
    s.addElements(clones); s.pushHistory({type:'add', element:clones[0], elements:clones}); s.setSelectedIds(clones.map(el=>el.id));
    expect(s.undo()).toHaveLength(2); expect(useBoardStore.getState().elements.size).toBe(1);
    expect(useBoardStore.getState().selectedIds).toEqual([]);
    expect(s.redo()).toHaveLength(2); expect(useBoardStore.getState().elements.size).toBe(3);
  });
  it('restores changed properties while preserving unrelated remote edits', () => {
    const s = useBoardStore.getState(), after = {...rect, color:'#f00', fontSize:32};
    s.setElements([{...after,x:90}]); s.pushHistory({type:'update',element:after,previous:rect});
    expect(s.undo()[0]).toMatchObject({type:'update',element:{color:'#000',x:90,fontSize:16}});
    expect(s.redo()[0]).toMatchObject({type:'update',element:{color:'#f00',x:90,fontSize:32}});
  });
  it('does not overwrite a collaborator changing the same property or resurrect a removed object', () => {
    const s=useBoardStore.getState(), after={...rect,color:'#f00'};
    s.setElements([{...after,color:'#00f'}]);s.pushHistory({type:'update',element:after,previous:rect});
    expect(s.undo()).toEqual([]);expect(s.redo()).toEqual([]);
    s.setElements([]);s.pushHistory({type:'update',element:after,previous:rect});expect(s.undo()).toEqual([]);
  });
  it('restores a removed group in one step',()=>{
    const s=useBoardStore.getState();s.pushHistory({type:'remove',element:rect,elements:[rect,{...rect,id:'two'}]});
    expect(s.undo()).toHaveLength(2);expect(s.redo()).toHaveLength(2);
  });
});
describe('whole board PNG sizing', () => {
  it('includes negative offscreen bounds with padding', () => {
    expect(exportSizing({x:-2000,y:4000,width:100,height:50})).toMatchObject({x:-2032,y:3968,width:164,height:114,pixelWidth:328,pixelHeight:228});
  });
  it('bounds canvas memory even for a huge board', () => {
    for (const bounds of [{x:0,y:0,width:1e7,height:1e7},{x:0,y:0,width:1e7,height:1}]) {
      const s=exportSizing(bounds);expect(s.pixelWidth).toBeLessThanOrEqual(8192);expect(s.pixelHeight).toBeLessThanOrEqual(8192);
      expect(s.pixelWidth*s.pixelHeight).toBeLessThanOrEqual(20_000_000);
    }
  });
});

describe('ViNee backups', () => {
  it('writes the new brand and reads previously exported boards', async () => {
    const saved = JSON.parse(await backupBlob([rect], defaultSettings).text());
    expect(saved.format).toBe('vinee');
    const old = new File([JSON.stringify({ ...saved, format: 'not-miro' })], 'board.json');
    await expect(readBackup(old)).resolves.toMatchObject({ elements: [rect] });
  });
});
