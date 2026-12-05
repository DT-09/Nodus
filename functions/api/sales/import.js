import {json,currentUser,id,now} from "../../_lib/db.js";
import {normalizeProbability} from "../../_lib/agent-engine.js";
const clean=(v,n=500)=>String(v??"").trim().slice(0,n);
const stageOf=v=>{const s=clean(v,40).toLowerCase();if(["won","closed won"].includes(s))return"won";if(["lost","closed lost"].includes(s))return"lost";if(["negotiation","negotiating","contract"].includes(s))return"negotiation";if(["proposal","quote","quoted"].includes(s))return"proposal";if(["qualified","discovery","meeting"].includes(s))return"qualified";return"lead"};
export async function onRequestPost({request,env}){
 const user=await currentUser(request,env);if(!user)return json({error:"Sign in required."},401);
 let body;try{body=await request.json()}catch{return json({error:"Send valid JSON."},400)}
 const rows=Array.isArray(body.rows)?body.rows:[];if(!rows.length||rows.length>500)return json({error:"Import between 1 and 500 rows per batch."},400);
 const batch=id(),at=now();let inserted=0,failed=0;const errors=[];
 for(let i=0;i<rows.length;i++){
  const r=rows[i]||{},company=clean(r.company||r.account||r.company_name,180),email=clean(r.email,254).toLowerCase(),name=clean(r.name||r.contact_name,160),dealName=clean(r.deal||r.deal_name||r.opportunity,180)||"Sales opportunity",currency=clean(r.currency||"USD",3).toUpperCase(),stage=stageOf(r.stage);
  if(!company){failed++;if(errors.length<8)errors.push({row:i+1,error:"Company is required."});continue}
  if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){failed++;if(errors.length<8)errors.push({row:i+1,error:"Invalid email."});continue}
  const accountKey=clean(r.account_id||company.toLowerCase(),220),accountId=id();
  try{
   await env.NODUS_DB.prepare("INSERT INTO sales_accounts(id,tenant_id,external_key,name,website,industry,source,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(tenant_id,external_key) DO UPDATE SET name=excluded.name,website=COALESCE(excluded.website,sales_accounts.website),industry=COALESCE(excluded.industry,sales_accounts.industry),updated_at=excluded.updated_at").bind(accountId,user.id,accountKey,company,clean(r.website,300)||null,clean(r.industry,120)||null,"csv_import",at,at).run();
   const account=await env.NODUS_DB.prepare("SELECT id FROM sales_accounts WHERE tenant_id=? AND external_key=?").bind(user.id,accountKey).first();
   let contactId=null;
   if(email){
    const contactKey=clean(r.contact_id||email,260);
    await env.NODUS_DB.prepare("INSERT INTO sales_contacts(id,tenant_id,account_id,external_key,name,email,role,source,last_activity_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(tenant_id,external_key) DO UPDATE SET account_id=excluded.account_id,name=CASE WHEN excluded.name='' THEN sales_contacts.name ELSE excluded.name END,email=excluded.email,role=COALESCE(excluded.role,sales_contacts.role),last_activity_at=COALESCE(excluded.last_activity_at,sales_contacts.last_activity_at),updated_at=excluded.updated_at").bind(id(),user.id,account.id,contactKey,name,email,clean(r.role,120)||null,"csv_import",clean(r.last_activity,50)||null,at,at).run();
    const contact=await env.NODUS_DB.prepare("SELECT id FROM sales_contacts WHERE tenant_id=? AND external_key=?").bind(user.id,contactKey).first();contactId=contact?.id||null;
   }
   const dealKey=clean(r.deal_id||[accountKey,email,dealName].join("|"),500),rawText=String(r.amount??r.value??"").trim(),rawAmount=Number(rawText),amount=rawText!==""&&Number.isFinite(rawAmount)&&rawAmount>=0?Math.round(rawAmount*100):null,prob=normalizeProbability(r.probability);
   await env.NODUS_DB.prepare("INSERT INTO sales_deals(id,tenant_id,account_id,contact_id,external_key,name,stage,amount_minor,currency,probability,expected_close_date,last_activity_at,next_step,source,notes,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, ?,?,?) ON CONFLICT(tenant_id,external_key) DO UPDATE SET account_id=excluded.account_id,contact_id=excluded.contact_id,name=excluded.name,stage=excluded.stage,amount_minor=COALESCE(excluded.amount_minor,sales_deals.amount_minor),currency=excluded.currency,probability=CASE WHEN ?=1 THEN excluded.probability ELSE sales_deals.probability END,expected_close_date=COALESCE(excluded.expected_close_date,sales_deals.expected_close_date),last_activity_at=COALESCE(excluded.last_activity_at,sales_deals.last_activity_at),next_step=COALESCE(excluded.next_step,sales_deals.next_step),notes=excluded.notes,status=CASE WHEN excluded.stage='won' THEN 'won' WHEN excluded.stage='lost' THEN 'lost' ELSE 'open' END,updated_at=excluded.updated_at").bind(id(),user.id,account.id,contactId,dealKey,dealName,stage,amount,currency,prob===null?0.1:prob,clean(r.expected_close_date,40)||null,clean(r.last_activity,50)||null,clean(r.next_step,300)||null,"csv_import",clean(r.notes,2000),stage==="won"?"won":stage==="lost"?"lost":"open",at,at,prob===null?0:1).run();
   inserted++;
  }catch(e){failed++;if(errors.length<8)errors.push({row:i+1,error:"Could not import this row."})}
 }
 await env.NODUS_DB.prepare("INSERT INTO sales_import_batches(id,tenant_id,source,row_count,inserted_count,failed_count,created_at) VALUES(?,?,'csv',?,?,?,?)").bind(batch,user.id,rows.length,inserted,failed,at).run();
 return json({ok:true,batch_id:batch,rows_received:rows.length,rows_imported:inserted,rows_failed:failed,errors});
}