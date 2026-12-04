import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { rpc, supabase } from './lib/supabase';
import { nairobiDate, type Profile, type Row } from './lib/data';

function reportLocationStatus(userId:number|string,message:string){
 const key=`charm-location-status:${userId}`;
 try{if(message)localStorage.setItem(key,message);else localStorage.removeItem(key);}catch{/* diagnostics must not block GPS */}
 window.dispatchEvent(new CustomEvent('charm-location-status',{detail:{userId,message}}));
}

/** Keeps the consented GPS watcher alive across workspace route changes. */
export default function EmployeeLocationTracker({scope,profile}:{scope:string;profile:Profile}){
 const today=nairobiDate();
 const workday=useQuery<Row|null>({queryKey:[scope,'tracking-workday',profile.id,today],enabled:profile.role==='salesperson',refetchInterval:15000,retry:false,queryFn:async()=>{const {data,error}=await supabase!.from('workdays').select('id,date,started_at,ended_at,tracking_active').eq('salesperson_id',profile.id).eq('date',today).maybeSingle();if(error)throw error;return data as Row|null;}});
 const settings=useQuery<Row>({queryKey:[scope,'employee-location-settings-public'],enabled:profile.role==='salesperson'&&!!workday.data?.tracking_active,retry:false,queryFn:()=>rpc<Row>('employee_location_settings_public')});
 useEffect(()=>{
  const day=workday.data;if(profile.role!=='salesperson'||!day?.tracking_active||day.ended_at)return;
  if(!navigator.geolocation){reportLocationStatus(profile.id,'This browser does not provide GPS. Open Daily Routes on a device with location access.');return;}
  let alive=true;let lastSent=0;let lastPosition:{latitude:number;longitude:number}|null=null;let busy=false;
  const minimumInterval=Number(settings.data?.update_interval_seconds??30)*1000;
  const minimumDistance=Number(settings.data?.minimum_distance_meters??10);
  const maximumAccuracy=Number(settings.data?.maximum_accuracy_meters??250);
  const date=String(day.date);const saturday=new Date(`${date}T00:00:00`).getDay()===6;
  const cutoff=new Date(`${date}T${saturday?'13:00:00':'17:00:00'}+03:00`).getTime();
  let watch:number|null=null;
  const stopAtCutoff=window.setTimeout(()=>{if(watch!==null)navigator.geolocation.clearWatch(watch);void workday.refetch();},Math.max(0,cutoff-Date.now()));
  const options:PositionOptions={enableHighAccuracy:true,maximumAge:0,timeout:20000};
  const recordPosition=(position:GeolocationPosition)=>{
   if(!alive||busy||Date.now()>=cutoff||Date.now()-lastSent<minimumInterval)return;
   const latitude=position.coords.latitude,longitude=position.coords.longitude,accuracy_m=position.coords.accuracy;
   if(!Number.isFinite(latitude)||!Number.isFinite(longitude))return;
   if(accuracy_m<1||accuracy_m>maximumAccuracy){reportLocationStatus(profile.id,`GPS fix accuracy is ±${Math.round(accuracy_m)} m; the accepted range is 1–${maximumAccuracy} m. Move outdoors or ask an administrator to adjust the accuracy limit.`);return;}
   if(lastPosition&&distance(lastPosition.latitude,lastPosition.longitude,latitude,longitude)<minimumDistance&&Date.now()-lastSent<5*60_000)return;
   busy=true;lastSent=Date.now();lastPosition={latitude,longitude};
   // Use browser receipt time rather than the device's GPS clock, which may be skewed.
   void rpc('location_batch',{p_workday:Number(day.id),p_points:[{latitude,longitude,accuracy_m,submission_key:crypto.randomUUID(),recorded_at:new Date().toISOString()}]})
    .then(()=>{reportLocationStatus(profile.id,'GPS location is being shared.');void workday.refetch();})
    .catch(error=>reportLocationStatus(profile.id,`GPS was captured but the server rejected the point: ${error instanceof Error?error.message:'upload failed'}.`))
    .finally(()=>{busy=false;});
  };
  const reportGpsError=(error:GeolocationPositionError)=>{if(!alive)return;const message=error.code===1?'Browser GPS permission is denied. Allow location access for this site, then capture a GPS point from Daily Routes.':error.code===3?'The device GPS timed out. Keep the page open and retry from Daily Routes.':'The device could not provide a GPS fix. Check location services and retry from Daily Routes.';reportLocationStatus(profile.id,message);if(error.code===1)void rpc('employee_location_sharing',{p_enabled:false}).finally(()=>void workday.refetch());};
  watch=navigator.geolocation.watchPosition(recordPosition,reportGpsError,options);
  // Some mobile browsers suspend watchPosition between page focus events.
  // Polling at the configured interval keeps the route sampled during movement.
  const sampleTimer=window.setInterval(()=>{if(alive&&Date.now()<cutoff)navigator.geolocation.getCurrentPosition(recordPosition,reportGpsError,options);},Math.max(30_000,minimumInterval));
  return()=>{alive=false;clearTimeout(stopAtCutoff);clearInterval(sampleTimer);navigator.geolocation.clearWatch(watch);};
 },[profile.role,workday.data?.id,workday.data?.date,workday.data?.ended_at,workday.data?.tracking_active,settings.data?.update_interval_seconds,settings.data?.minimum_distance_meters,settings.data?.maximum_accuracy_meters]);
 return null;
}
function distance(lat1:number,lon1:number,lat2:number,lon2:number){const rad=Math.PI/180;const a=Math.sin((lat2-lat1)*rad/2)**2+Math.cos(lat1*rad)*Math.cos(lat2*rad)*Math.sin((lon2-lon1)*rad/2)**2;return 6371000*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));}
