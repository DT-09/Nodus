import {schema,json,id,now,hash,verifyPassword,cookie} from "../../_lib/db.js";
export async function onRequestPost({request,env}) {
  try {
    const {email,password}=await request.json();
    await schema(env.NODUS_DB);
    const user=await env.NODUS_DB.prepare("SELECT id,email,company,password_hash FROM users WHERE email=?").bind(String(email||"").trim().toLowerCase()).first();
    if(!user||!(await verifyPassword(String(password||""),user.password_hash))) return json({error:"Email or password is incorrect."},401);
    const token=id(),at=now();
    await env.NODUS_DB.prepare("INSERT INTO sessions(id,user_id,token_hash,expires_at,created_at) VALUES(?,?,?,?,?)").bind(id(),user.id,await hash(token),new Date(Date.now()+12096e5).toISOString(),at).run();
    return json({user:{id:user.id,email:user.email,company:user.company}},200,{"set-cookie":cookie(token)});
  } catch(e) { return json({error:"Sign-in failed. Please try again."},500); }
}