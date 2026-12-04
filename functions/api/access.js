import {schema,json,id,now} from "../_lib/db.js";
export async function onRequestPost({request,env}) {
  try {
    const body=await request.json();
    const email=String(body.email||"").trim().toLowerCase(), company=String(body.company||"").trim(), description=String(body.description||"").trim();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!company||!description) return json({error:"Valid email, company and sales description are required."},400);
    await schema(env.NODUS_DB);
    await env.NODUS_DB.prepare("INSERT INTO access_requests(id,email,company,description,created_at) VALUES(?,?,?,?,?)").bind(id(),email,company,description,now()).run();
    return json({ok:true});
  } catch(e) { return json({error:"Could not save request. Please try again."},500); }
}