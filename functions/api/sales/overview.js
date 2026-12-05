import {json,currentUser} from "../../_lib/db.js";
export async function onRequestGet({request,env}){
 const user=await currentUser(request,env);if(!user)return json({error:"Sign in required."},401);
 const [stats,deals,activities,currencies]=await Promise.all([
  env.NODUS_DB.prepare("SELECT COUNT(*) AS deal_count,COALESCE(SUM(CASE WHEN status='open' THEN amount_minor ELSE 0 END),0) AS pipeline_minor,COUNT(CASE WHEN status='open' AND (last_activity_at IS NULL OR julianday(last_activity_at)<julianday('now','-14 days')) THEN 1 END) AS stale_count,COUNT(CASE WHEN status='open' AND (next_step IS NULL OR next_step='') THEN 1 END) AS missing_next_step FROM sales_deals WHERE tenant_id=?").bind(user.id).first(),
  env.NODUS_DB.prepare("SELECT d.id,d.name,d.stage,d.amount_minor,d.currency,d.probability,d.last_activity_at,d.next_step,d.status,d.notes,a.name AS company,c.name AS contact_name,c.email FROM sales_deals d LEFT JOIN sales_accounts a ON a.id=d.account_id LEFT JOIN sales_contacts c ON c.id=d.contact_id WHERE d.tenant_id=? ORDER BY CASE d.status WHEN 'open' THEN 0 ELSE 1 END,d.updated_at DESC LIMIT 100").bind(user.id).all(),
  env.NODUS_DB.prepare("SELECT id,activity_type,subject,body,status,created_at FROM sales_activities WHERE tenant_id=? ORDER BY created_at DESC LIMIT 20").bind(user.id).all(),
  env.NODUS_DB.prepare("SELECT currency,COALESCE(SUM(amount_minor),0) AS total_minor FROM sales_deals WHERE tenant_id=? AND status='open' AND amount_minor IS NOT NULL GROUP BY currency ORDER BY currency").bind(user.id).all()
 ]);
 return json({stats:stats||{deal_count:0,stale_count:0,missing_next_step:0},pipeline_by_currency:currencies.results||[],deals:deals.results||[],activities:activities.results||[]});
}