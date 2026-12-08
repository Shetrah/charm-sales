import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { Crosshair, MapPin, Minus, Plus } from 'lucide-react';

export type GeoPoint={latitude:number;longitude:number;recorded_at?:string;accuracy_m?:number};
export type LiveRoute={user_id:number|string;name:string;points:GeoPoint[]};
export type LiveVisit=GeoPoint&{id:number|string;client_name:string;name:string};

const COLORS=['#4817bd','#008f83','#e06c12','#d43872','#2763c5','#7450b6'];
const TILE=256;
function world(point:GeoPoint,zoom:number){
 const scale=TILE*2**zoom,lat=Math.max(-85.0511,Math.min(85.0511,point.latitude))*Math.PI/180;
 return {x:(point.longitude+180)/360*scale,y:(1-Math.log(Math.tan(lat)+1/Math.cos(lat))/Math.PI)/2*scale};
}
function position(point:GeoPoint,zoom:number,center:{x:number;y:number},width:number,height:number,pan:{x:number;y:number}={x:0,y:0}){
 const p=world(point,zoom);return {x:p.x-center.x+width/2+pan.x,y:p.y-center.y+height/2+pan.y};
}

export default function LiveLocationMap({routes,visits,focusUser,onFit}:{routes:LiveRoute[];visits:LiveVisit[];focusUser?:number|string|null;onFit?:()=>void}){
 const ref=useRef<HTMLDivElement>(null);const [size,setSize]=useState({width:960,height:520});const [zoomDelta,setZoomDelta]=useState(0);const [pan,setPan]=useState({x:0,y:0});const [drag,setDrag]=useState<{x:number;y:number;panX:number;panY:number}|null>(null);
 useEffect(()=>{const el=ref.current;if(!el)return;const observer=new ResizeObserver(entries=>{const rect=entries[0]?.contentRect;if(rect)setSize({width:Math.max(320,rect.width),height:Math.max(360,rect.height)});});observer.observe(el);return()=>observer.disconnect();},[]);
 const allPoints=useMemo(()=>[...routes.flatMap(route=>route.points),...visits], [routes,visits]);
 const view=useMemo(()=>{
  if(!allPoints.length)return null;
  let fitZoom=13,fitCenter={x:0,y:0};
  const projectedAtFit=allPoints.map(point=>world(point,17));const fitXs=projectedAtFit.map(point=>point.x),fitYs=projectedAtFit.map(point=>point.y);const minFitX=Math.min(...fitXs),maxFitX=Math.max(...fitXs),minFitY=Math.min(...fitYs),maxFitY=Math.max(...fitYs);
  for(let candidate=17;candidate>=5;candidate--){const scale=2**(candidate-17);if((maxFitX-minFitX)*scale<=size.width*.72&&(maxFitY-minFitY)*scale<=size.height*.72){fitZoom=candidate;fitCenter={x:(minFitX+maxFitX)*scale/2,y:(minFitY+maxFitY)*scale/2};break;}}
  if(fitCenter.x===0&&fitCenter.y===0)fitCenter=world(allPoints[0],fitZoom);
  const focusedRoute=focusUser==null?undefined:routes.find(route=>String(route.user_id)===String(focusUser));
  const focusedPoint=focusedRoute?.points.at(-1);
  if(focusedPoint){fitZoom=16;fitCenter=world(focusedPoint,fitZoom);}
  const zoom=Math.max(5,Math.min(19,fitZoom+zoomDelta));const center={x:fitCenter.x,y:fitCenter.y};
  const left=center.x-size.width/2-pan.x,top=center.y-size.height/2-pan.y;const firstX=Math.floor(left/TILE),firstY=Math.floor(top/TILE);const cols=Math.ceil(size.width/TILE)+2,rows=Math.ceil(size.height/TILE)+2;const tiles=[] as {key:string;src:string;left:number;top:number}[];const worldTiles=2**zoom;
  for(let y=firstY;y<firstY+rows;y++)for(let x=firstX;x<firstX+cols;x++){if(y<0||y>=worldTiles)continue;const wrapped=((x%worldTiles)+worldTiles)%worldTiles;tiles.push({key:`${zoom}/${wrapped}/${y}`,src:`https://tile.openstreetmap.org/${zoom}/${wrapped}/${y}.png`,left:x*TILE-left,top:y*TILE-top});}
  return {zoom,center,tiles};
 },[allPoints,routes,focusUser,size,zoomDelta,pan]);
 if(!view)return <div className="live-location-map-empty"><MapPin size={32}/><strong>No live GPS point yet</strong><span>Ask the salesperson to enable location sharing and allow location access in their browser. The map will update as GPS points arrive.</span></div>;
 const routeLines=routes.map((route,index)=>({route,color:COLORS[index%COLORS.length],points:route.points.map(point=>position(point,view.zoom,view.center,size.width,size.height,pan))}));
 const latest=routeLines.map(({route,color,points})=>({route,color,point:points[points.length-1]})).filter(item=>item.point);
 const visitsOnMap=visits.map(visit=>({visit,point:position(visit,view.zoom,view.center,size.width,size.height,pan)}));
 const accuracyPixels=(accuracy:number|undefined,latitude:number)=>Math.max(5,Math.min(90,(accuracy??0)/(Math.cos(latitude*Math.PI/180)*2*Math.PI*6378137/(TILE*2**view.zoom))));
 const startDrag=(event:PointerEvent<HTMLDivElement>)=>{if((event.target as HTMLElement).closest('button,a'))return;event.currentTarget.setPointerCapture(event.pointerId);setDrag({x:event.clientX,y:event.clientY,panX:pan.x,panY:pan.y});};
 const moveDrag=(event:PointerEvent<HTMLDivElement>)=>{if(drag)setPan({x:drag.panX+event.clientX-drag.x,y:drag.panY+event.clientY-drag.y});};
 const stopDrag=()=>setDrag(null);const zoomBy=(amount:number)=>setZoomDelta(value=>Math.max(-8,Math.min(8,value+amount)));
 useEffect(()=>{const el=ref.current;if(!el||!view)return;const handleWheel=(event:WheelEvent)=>{event.preventDefault();event.stopPropagation();const rect=el.getBoundingClientRect();const cursor={x:event.clientX-rect.left,y:event.clientY-rect.top};const step=event.deltaY<0?1:-1;const nextDelta=Math.max(-8,Math.min(8,zoomDelta+step));const nextZoom=Math.max(5,Math.min(19,view.zoom+step));const factor=2**(nextZoom-view.zoom);const mapX=view.center.x-size.width/2-pan.x+cursor.x;const mapY=view.center.y-size.height/2-pan.y+cursor.y;setPan({x:cursor.x-(mapX*factor-(view.center.x-size.width/2)),y:cursor.y-(mapY*factor-(view.center.y-size.height/2))});setZoomDelta(nextDelta);};el.addEventListener('wheel',handleWheel,{passive:false});return()=>el.removeEventListener('wheel',handleWheel);},[view,size,pan,zoomDelta]);
 return <div className={`live-location-map${drag?' is-dragging':''}`} ref={ref} onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={stopDrag} onPointerCancel={stopDrag}>
  <div className="live-map-tiles">{view.tiles.map(tile=><img key={tile.key} src={tile.src} alt="" draggable={false} style={{left:tile.left,top:tile.top}}/>)}</div>
  <svg className="live-map-overlay" viewBox={`0 0 ${size.width} ${size.height}`} aria-label="Live salesperson routes">
   {routeLines.filter(line=>line.points.length>1).map(({route,color,points})=><g key={String(route.user_id)}><polyline points={points.map(point=>`${point.x},${point.y}`).join(' ')} fill="none" stroke="#fff" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" opacity=".92"/><polyline points={points.map(point=>`${point.x},${point.y}`).join(' ')} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" opacity=".95"/>{points.map((point,index)=><circle key={`${route.user_id}-point-${index}`} cx={point.x} cy={point.y} r={index===0?5:3} fill={index===0?'#fff':color} stroke={color} strokeWidth="2"><title>{route.name} · {route.points[index]?.recorded_at??'GPS position'}</title></circle>)}</g>)}
   {visitsOnMap.map(({visit,point},index)=><g key={`visit-${visit.id}`} transform={`translate(${point.x} ${point.y})`}><circle r="13" fill="#fff" stroke="#df7414" strokeWidth="4"/><text y="4" textAnchor="middle" fontSize="12" fontWeight="800" fill="#7a3900">{index+1}</text><title>{visit.client_name} · {visit.name}</title></g>)}
   {latest.map(({route,color,point})=><g key={`person-${route.user_id}`} transform={`translate(${point.x} ${point.y})`}><circle r={accuracyPixels(route.points.at(-1)?.accuracy_m,route.points.at(-1)?.latitude??0)} fill={color} opacity=".11" stroke={color} strokeWidth="1.5"/><circle r="20" fill={color} opacity=".17"/><circle r="9" fill={color} stroke="#fff" strokeWidth="3"/><title>{route.name} · latest location · accuracy ±{Math.round(route.points.at(-1)?.accuracy_m??0)} m</title></g>)}
  </svg>
  <div className="live-map-controls" aria-label="Map controls"><button type="button" aria-label="Zoom in" title="Zoom in" onClick={()=>zoomBy(1)}><Plus size={17}/></button><button type="button" aria-label="Zoom out" title="Zoom out" onClick={()=>zoomBy(-1)}><Minus size={17}/></button><button type="button" aria-label="Fit routes" title="Fit all routes" onClick={()=>{setZoomDelta(0);setPan({x:0,y:0});onFit?.();}}><Crosshair size={17}/></button></div>
  <div className="live-map-legend">{latest.map(({route,color})=><span key={String(route.user_id)}><i style={{background:color}}/>{route.name}</span>)}{visits.length>0&&<span><i className="visit-dot"/>Visit stop</span>}</div>
  <a className="live-map-attribution" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
 </div>;
}
