import { createClient } from 'npm:@supabase/supabase-js@2';
const allowed=(Deno.env.get('ALLOWED_ORIGINS')??'http://localhost:5173,http://127.0.0.1:5173,https://charm-sales.vercel.app,https://sales.charmkenya.com').split(',').map(s=>s.trim().replace(/\/$/,''));
function originAllowed(origin:string){if(!origin)return true;if(allowed.includes(origin))return true;try{const u=new URL(origin),host=u.hostname.toLowerCase();if(u.protocol==='http:'&&['localhost','127.0.0.1'].includes(host))return true;return u.protocol==='https:'&&(host==='charmkenya.com'||host.endsWith('.charmkenya.com'));}catch{return false;}}
Deno.serve(async req=>{
 const origin=req.headers.get('origin')??'';
 const headers={'Access-Control-Allow-Origin':origin||allowed[0],'Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin','Content-Type':'application/json'};
 const reply=(status:number,error:unknown)=>new Response(JSON.stringify(error),{status,headers});
 if(!originAllowed(origin))return reply(403,{error:'originNotAllowed'});
 if(req.method==='OPTIONS')return new Response(null,{headers});
 if(req.method!=='POST')return reply(405,{error:'invalid'});
 const url=Deno.env.get('SUPABASE_URL')!;
 const token=req.headers.get('authorization')?.replace(/^Bearer\s+/i,'');
 if(!token)return reply(401,{error:'unauthorized'});
 const caller=createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!,{db:{schema:'charm'},global:{headers:{Authorization:`Bearer ${token}`}},auth:{persistSession:false}});
 const {data:{user},error}=await caller.auth.getUser(token);
 if(error||!user)return reply(401,{error:'unauthorized'});
 const {data:admin,error:roleError}=await caller.rpc('is_admin');
 if(roleError){const missing=['PGRST202','PGRST203','PGRST205'].includes(roleError.code??'');return reply(missing?503:403,{error:missing?'staffMigrationsMissing':'forbidden'});}
 if(!admin)return reply(403,{error:'forbidden'});
 try{
  const {name,email,role,password,staffCode,employmentType}=await req.json();
  if(typeof name!=='string'||!name.trim()||name.length>200)return reply(422,{error:'staffNameRequired'});
  if(typeof email!=='string'||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return reply(422,{error:'staffEmailInvalid'});
  if(!['admin','salesperson','finance_officer','logistics_manager','hr','cashier'].includes(role))return reply(422,{error:'invalid'});
  if(role==='salesperson'&&!['full_time','part_time'].includes(employmentType))return reply(422,{error:'invalid'});
  if(typeof password!=='string'||password.length<12||password.length>128)return reply(422,{error:'staffPasswordTooShort'});
  if(typeof staffCode!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/.test(staffCode.trim()))return reply(422,{error:'staffCodeInvalid'});
  const service=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{db:{schema:'charm'},auth:{persistSession:false}});
  // Credentials go directly to Supabase Auth. Never log or store the password in business tables.
  const created=await service.auth.admin.createUser({email:email.trim().toLowerCase(),password,email_confirm:true});
  if(created.error||!created.data.user)return reply(409,{error:['email_exists','user_already_exists'].includes(created.error?.code??'')?'staffExists':'linkFailed'});
  const linked=await service.rpc('link_staff',{p_actor:user.id,p_auth:created.data.user.id,p_name:name,p_email:email,p_role:role,p_staff_code:staffCode.trim().toUpperCase(),p_employment_type:employmentType??null});
  if(linked.error){
   // Preserve Auth on an uncertain RPC response. Deletion could race a committed staff link.
   // An unmapped account cannot access company data; Admin can reconcile the verified email.
   if(linked.error.message?.includes('staffCodeExists')){await service.auth.admin.deleteUser(created.data.user.id);return reply(409,{error:'staffCodeExists'});}
   const missing=['PGRST202','PGRST203','PGRST205','42883'].includes(linked.error.code??'');
   const code=missing?'staffMigrationsMissing':linked.error.code==='42501'?'forbidden':'linkFailed';
   return reply(missing?503:409,{error:code});
  }
  try { await service.from('users').update({ must_change_password: true }).eq('id', linked.data); } catch (flagErr) { console.error('[add-staff] Failed to set must_change_password flag for user', linked.data, flagErr); }
  return reply(200,{id:linked.data});
 }catch{return reply(503,{error:'staffServiceUnavailable'});}
});
