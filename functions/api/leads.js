import {schema,json,id,now,currentUser} from "../_lib/db.js";
export async function onRequestGet({request,env}) {
  const user=await currentUser(request,env); if(!user)return json({error:"Sign in required."},401);
  await schema(env.NODUS_DB);
  const {results=[]}=await env.NODUS_DB.prepare("SELECT id,name,company,email,website,context,stage,created_at,updated_at FROM leads WHERE user_id=? ORDER BY updated_at DESC LIMIT 200").bind(user.id).all();
  return json({leads:results});
}
export async function onRequestPost({request,env}) {
  const user=await currentUser(request,env); if(!user)return json({error:"Sign in required."},401);
  const b=await request.json(),name=String(b.name||"").trim(),company=String(b.company||"").trim();
  if(!name||!company)return json({error:"Contact name and company are required."},400);
  await schema(env.NODUS_DB); const leadId=id(),at=now();
  await env.NODUS_DB.prepare("INSERT INTO leads(id,user_id,name,company,email,website,context,stage,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(leadId,user.id,name,company,String(b.email||""),String(b.website||""),String(b.context||""),"new",at,at).run();
  return json({lead:{id:leadId,name,company,email:b.email||"",website:b.website||"",context:b.context||"",stage:"new",created_at:at}},201);
}