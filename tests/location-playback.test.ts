import { describe, expect, it } from 'vitest';
import { projectPoints, type TrackPoint } from '../src/lib/locationPlayback';

const point=(id:number,latitude:number,longitude:number,gap_before=false):TrackPoint=>({id,session_sequence:id,user_id:7,latitude,longitude,accuracy_m:12,recorded_at:`2026-12-04T${String(8+id).padStart(2,'0')}:00:00+03:00`,received_at:`2026-12-04T${String(8+id).padStart(2,'0')}:00:01+03:00`,gap_before});

describe('historical GPS route projection',()=>{
 it('draws only recorded samples and breaks the trail at a tracking gap',()=>{
  const view=projectPoints([point(1,-1.2864,36.8172),point(2,-1.287,36.82),point(3,-1.29,36.83,true)]);
  expect(view.points).toHaveLength(3);
  expect(view.segments.map(segment=>segment.length)).toEqual([2,1]);
  expect(view.gaps).toHaveLength(1);
  expect(view.points.every(({x,y})=>Number.isFinite(x)&&Number.isFinite(y))).toBe(true);
 });

 it('uses OpenStreetMap tiles for the selected recorded coordinates',()=>{
  const view=projectPoints([point(1,-1.2864,36.8172),point(2,-1.287,36.82)]);
  expect(view.tiles.length).toBeGreaterThan(0);
  expect(view.tiles.every(tile=>tile.src.startsWith('https://tile.openstreetmap.org/'))).toBe(true);
 });
});
