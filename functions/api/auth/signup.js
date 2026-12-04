import {schema,json,id,now,passwordHash,cookie} from "../../_lib/db.js";
export async function onRequestPost({request,env}) {
  try {
    const {email,company,password}=await request.json();
    const clean=String(email||"").trim().toLowerCase(), firm=String(company||"").trim();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)||firm.length<2||String(password||"").length<12) return json({error:"Use a valid email, company name and password of at least 12 characters."},400);
    await schema(env.NODUS_DB);
    const userId=id(), token=id(), at=now(), pass=await passwordHash(password);
    await env.NODUS_DB.prepare("INSERT INTO users(id,email,company,password_hash,created_at) VALUES(?,?,?,?,?)").bind(userId,clean,firm,pass,at).run();
    await env.NODUS_DB.prepare("INSERT INTO sessions(id,user_id,token_hash,expires_at,created_at) VALUES(?,?,?,?,?)").bind(id(),userId,await (await import("../../_lib/db.js")).hash(token),new Date(Date.now()+12096e5).toISOString(),at).run();
    return json({user:{id:userId,email:clean,company:firm}},201,{"set-cookie":cookie(token)});
  } catch(e) { return json({error:"Account could not be created. The email may already be registered."},409); }
}