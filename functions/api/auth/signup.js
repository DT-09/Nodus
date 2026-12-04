import{schema,json,id,now,passwordHash,cookie,hash}from'../../_lib/db.js';
export async function onRequestPost({request,env}){
 try{
  const b=await request.json(),email=String(b.email||'').trim().toLowerCase(),company=String(b.company||'').trim(),password=String(b.password||'');
  if(!email.includes("@")||email.lastIndexOf(".")<email.indexOf("@")+2||email.includes(" ")||company.length<2||password.length<12)return json({error:'Use a valid email, company and password of at least 12 characters.'},400);
  await schema(env.NODUS_DB);
  const uid=id(),token=id(),at=now(),pass=await passwordHash(password);
  await env.NODUS_DB.prepare('INSERT INTO users VALUES(?,?,?,?,?)').bind(uid,email,company,pass,at).run();
  await env.NODUS_DB.prepare("INSERT INTO tenants(id,name,email,password_hash,plan,status,created_at,updated_at) VALUES(?,?,?,?,'trial','active',?,?)").bind(uid,company,email,pass,at,at).run();
  await env.NODUS_DB.prepare("INSERT INTO memberships(id,tenant_id,email,role) VALUES(?,?,?,'owner')").bind(id(),uid,email).run();
  await env.NODUS_DB.prepare("INSERT OR IGNORE INTO agent_policies(tenant_id) VALUES(?)").bind(uid).run();
  await env.NODUS_DB.prepare('INSERT INTO sessions VALUES(?,?,?,?,?)').bind(id(),uid,await hash(token),new Date(Date.now()+12096e5).toISOString(),at).run();
  return json({user:{id:uid,email,company}},201,{'set-cookie':cookie(token)});
 }catch(e){return json({error:'Account could not be created. '+(String(e.message||'').includes('UNIQUE')?'Email may already be registered.':'Please retry.')},409)}
}