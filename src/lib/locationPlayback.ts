export type TrackPoint={id:number;session_sequence:number;latitude:number;longitude:number;accuracy_m:number;recorded_at:string;received_at:string;gap_before:boolean};
export type TrackStop={latitude:number;longitude:number};
type XY={x:number;y:number};
type MapTile={x:number;y:number;src:string};

export function projectPoints(points:TrackPoint[],stops:TrackStop[]=[]):{points:XY[];stops:XY[];segments:XY[][];gaps:XY[];tiles:MapTile[]}{
 if(!points.length&&!stops.length)return{points:[],stops:[],segments:[],gaps:[],tiles:[]};
 const mercator=(lat:number,lng:number,zoom:number)=>{const scale=256*2**zoom;const safeLat=Math.max(-85.05112878,Math.min(85.05112878,lat));const x=(lng+180)/360*scale;const sin=Math.sin(safeLat*Math.PI/180);const y=(.5-Math.log((1+sin)/(1-sin))/(4*Math.PI))*scale;return{x,y};};
 const all=[...points,...stops];let zoom=16;let raw=all.map(p=>mercator(Number(p.latitude),Number(p.longitude),zoom));
 for(;zoom>3;zoom--){raw=all.map(p=>mercator(Number(p.latitude),Number(p.longitude),zoom));const xs=raw.map(p=>p.x),ys=raw.map(p=>p.y);if(Math.max(...xs)-Math.min(...xs)<820&&Math.max(...ys)-Math.min(...ys)<370)break;}
 const centerX=(Math.min(...raw.map(p=>p.x))+Math.max(...raw.map(p=>p.x)))/2;const centerY=(Math.min(...raw.map(p=>p.y))+Math.max(...raw.map(p=>p.y)))/2;const offsetX=500-centerX,offsetY=260-centerY;
 const projectedAll=raw.map(p=>({x:p.x+offsetX,y:p.y+offsetY}));const projected=projectedAll.slice(0,points.length);const projectedStops=projectedAll.slice(points.length);const tileMinX=Math.floor((centerX-500)/256),tileMaxX=Math.floor((centerX+500)/256),tileMinY=Math.floor((centerY-260)/256),tileMaxY=Math.floor((centerY+260)/256);const tileCount=2**zoom;const tiles:MapTile[]=[];
 for(let tx=tileMinX;tx<=tileMaxX;tx++)for(let ty=tileMinY;ty<=tileMaxY;ty++){if(ty<0||ty>=tileCount)continue;const wrappedX=((tx%tileCount)+tileCount)%tileCount;tiles.push({x:tx*256+offsetX,y:ty*256+offsetY,src:`https://tile.openstreetmap.org/${zoom}/${wrappedX}/${ty}.png`});}
 const segments:XY[][]=[];let segment:XY[]=[];const gaps:XY[]=[];
 projected.forEach((point,index)=>{if(index>0&&points[index].gap_before){if(segment.length)segments.push(segment);segment=[];gaps.push({x:(projected[index-1].x+point.x)/2,y:(projected[index-1].y+point.y)/2});}segment.push(point);});if(segment.length)segments.push(segment);
 return{points:projected,stops:projectedStops,segments,gaps,tiles};
}
