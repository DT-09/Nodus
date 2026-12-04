import {schema,json,id,now,currentUser} from "../../_lib/db.js";
export async function onRequestPost({request,env}) {
  const user=await currentUser(request,env); if(!user)return json({error:"Sign in required."},401);
  if(!env.AI)return json({error:"AI inference is not configured for this deployment."},503);
  await schema(env.NODUS_DB);
  const {lead_id,objective="Qualify this opportunity and recommend the next best sales action."}=await request.json();
  if(!lead_id)return json({error:"lead_id is required."},400);
  const lead=await env.NODUS_DB.prepare("SELECT * FROM leads WHERE id=? AND user_id=?").bind(lead_id,user.id).first();
  if(!lead)return json({error:"Lead not found."},404);
  const runId=id(),at=now(),input={lead:{name:lead.name,company:lead.company,email:lead.email,website:lead.website,context:lead.context},objective};
  await env.NODUS_DB.prepare("INSERT INTO agent_runs(id,user_id,lead_id,status,input,created_at) VALUES(?,?,?,?,?,?)").bind(runId,user.id,lead_id,"running",JSON.stringify(input),at).run();
  try {
    const prompt = `You are Nodus, a rigorous B2B sales operations agent. Use only the supplied facts. Never invent company facts, contacts, intent, budget, or buying signals. Mark unknowns explicitly. Do not send messages or claim external research was performed. Produce actionable qualification and a draft only. Return valid JSON with keys: qualification (one of qualified, nurture, disqualify, insufficient_data), fit_score (integer 0-100 with uncertainty reflected), known_facts (array), unknowns (array), risks (array), recommended_next_action (string), follow_up_timing (string), outreach_subject (string), outreach_draft (string), reasoning (string). The outreach must be honest, specific to supplied facts, and contain no fabricated personalization.\n\nCustomer company: ${user.company}\nLead: ${JSON.stringify(input)}`;
    const result=await env.AI.run("@cf/meta/llama-3.1-8b-instruct",{messages:[{role:"system",content:"Return only valid JSON. Be precise and conservative."},{role:"user",content:prompt}],max_tokens:1100,temperature:0.2});
    const raw=result.response||result.output_text||"";
    let output; try { output=JSON.parse(raw.replace(/^\s*```json|\s*```$/g,"").trim()); } catch { throw new Error("The model returned an invalid structured response."); }
    await env.NODUS_DB.prepare("UPDATE agent_runs SET status='completed',output=?,model=? WHERE id=? AND user_id=?").bind(JSON.stringify(output),"@cf/meta/llama-3.1-8b-instruct",runId,user.id).run();
    const taskId=id();
    await env.NODUS_DB.prepare("INSERT INTO tasks(id,user_id,lead_id,title,due_at,status,source_run_id,created_at) VALUES(?,?,?,?,?,?,?,?)").bind(taskId,user.id,lead_id,output.recommended_next_action||"Review opportunity",null,"open",runId,now()).run();
    return json({run_id:runId,status:"completed",result:output,task_id:taskId});
  } catch(e) {
    await env.NODUS_DB.prepare("UPDATE agent_runs SET status='failed',error=? WHERE id=? AND user_id=?").bind(String(e.message||"Agent execution failed").slice(0,500),runId,user.id).run();
    return json({error:"Agent run failed. The failed run has been recorded.",run_id:runId},502);
  }
}