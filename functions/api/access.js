import{schema,json,id,now}from'../_lib/db.js';
export async function onRequestPost({request,env}){
 try{
  const b=await request.json(),email=String(b.email||'').trim().toLowerCase(),company=String(b.company||'').trim(),description=String(b.description||'').trim(),honeypot=String(b.website||'').trim();
  if(honeypot)return json({ok:true});
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||company.length<2||company.length>180||description.length<20||description.length>2400)return json({error:'Provide a valid work email, company and a description of at least 20 characters.'},400);
  await schema(env.NODUS_DB);
  await env.NODUS_DB.prepare('INSERT INTO access_requests VALUES(?,?,?,?,?)').bind(id(),email,company,description,now()).run();
  return json({ok:true});
 }catch{return json({error:'Could not save request.'},500)}
}