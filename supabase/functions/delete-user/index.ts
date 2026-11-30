import { createClient } from 'npm:@supabase/supabase-js@2';
const allowed=(Deno.env.get('ALLOWED_ORIGINS')??'http://localhost:5173,http://127.0.0.1:5173,https://charm-sales.vercel.app,https://sales.charmkenya.com').split(',').map(s=>s.trim().replace(/\/$/,''));
function originAllowed(origin:string){if(!origin)return true;if(allowed.includes(origin))return true;try{const u=new URL(origin),host=u.hostname.toLowerCase();if(u.protocol==='http:'&&['localhost','127.0.0.1'].includes(host))return true;return u.protocol==='https:'&&(host==='charmkenya.com'||host.endsWith('.charmkenya.com'));}catch{return false;}}
Deno.serve(async req=>{
 const origin=req.headers.get('origin')??'';
 const headers={'Access-Control-Allow-Origin':origin||allowed[0],'Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin','Content-Type':'application/json'};
 const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers});
 if(!originAllowed(origin))return reply(403,{error:'originNotAllowed'});
 if(req.method==='OPTIONS')return new Response(null,{headers});
 if(req.method!=='POST')return reply(405,{error:'invalid'});
 const url=Deno.env.get('SUPABASE_URL')!,anon=Deno.env.get('SUPABASE_ANON_KEY')!,serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
 const token=req.headers.get('authorization')?.replace(/^Bearer\s+/i,'');
 if(!token)return reply(401,{error:'unauthorized'});
 const caller=createClient(url,anon,{db:{schema:'charm'},global:{headers:{Authorization:`Bearer ${token}`}},auth:{persistSession:false}});
 const {data:{user},error:authError}=await caller.auth.getUser(token);
 if(authError||!user)return reply(401,{error:'unauthorized'});
 const {data:admin,error:adminError}=await caller.rpc('is_admin');
 if(adminError||!admin)return reply(403,{error:'forbidden'});
 try{
  const body=await req.json();const userId=Number(body?.userId);
  if(!Number.isSafeInteger(userId)||userId<=0)return reply(422,{error:'invalid'});
  const {data:authId,error}=await caller.rpc('delete_system_user',{p_user_id:userId});
  if(error){
   const message=error.message??'';
   const code=error.code==='PGRST202'||error.code==='42883'?'deleteSetupMissing':['cannotDeleteSelf','lastAdmin','userHasHistory','notSystemUser','notFound','forbidden'].find(value=>message.includes(value))??'deleteFailed';
   const status=code==='forbidden'?403:code==='notFound'||code==='notSystemUser'?404:code==='userHasHistory'||code==='cannotDeleteSelf'||code==='lastAdmin'?409:500;
   return reply(status,{error:code});
  }
  const service=createClient(url,serviceKey,{auth:{persistSession:false}});
  const removed=await service.auth.admin.deleteUser(String(authId));
  if(removed.error){console.error('[delete-user] Auth cleanup failed after database account deletion',authId,removed.error);return reply(502,{error:'authCleanupFailed'});}
  return reply(200,{deleted:true});
 }catch{return reply(500,{error:'deleteFailed'});}
});
