import {json,currentUser} from "../../_lib/db.js";
export async function onRequestGet({request,env}) {
  const user=await currentUser(request,env);
  return user?json({user}):json({user:null},401);
}
export async function onRequestDelete({request,env}) {
  const token=(request.headers.get("cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith("nodus_session="))?.slice(14);
  if(token) { const {hash}=await import("../../_lib/db.js"); await env.NODUS_DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await hash(token)).run(); }
  return json({ok:true},200,{"set-cookie":"nodus_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0"});
}