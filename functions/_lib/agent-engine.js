const clamp=(n,min=0,max=1)=>Math.max(min,Math.min(max,n));
const round=(n,d=3)=>Number(Number(n||0).toFixed(d));
export function normalizeProbability(value) {
 if(value===null||value===undefined||String(value).trim()==="")return null;
 const n=Number(value);
 if(!Number.isFinite(n)||n<0||n>100)return null;
 return round(n>1?n/100:n,4);
}
export function buildTaskPayload(signal) {
 return {decision:signal.decision||null,evidence:Array.isArray(signal.evidence)?signal.evidence:[],priority_score:clamp(Number(signal.priority_score)||0),action:signal.action||null};
}
export function validateMerchantContext(input={}) {
 const allowed=new Set(["profitable_sales_growth","revenue_growth","retention","conversion","inventory_health","customer_experience"]);
 return {business_name:String(input.business_name||"").trim().slice(0,160),business_model:String(input.business_model||"").trim().slice(0,120),primary_objective:allowed.has(input.primary_objective)?input.primary_objective:"profitable_sales_growth",secondary_objectives:Array.isArray(input.secondary_objectives)?input.secondary_objectives.filter(x=>allowed.has(x)).slice(0,5):[],constraints:input.constraints&&typeof input.constraints==="object"&&!Array.isArray(input.constraints)?input.constraints:{},brand_guidelines:String(input.brand_guidelines||"").slice(0,4000),timezone:String(input.timezone||"UTC").slice(0,80),currency:String(input.currency||"").slice(0,8)};
}
export function applyMerchantPreferences(profile={},rows=[]) {
 const next={...profile};
 const allowed=new Set(["profitable_sales_growth","revenue_growth","retention","conversion","inventory_health","customer_experience"]);
 for(const row of rows){
  let value;
  try{value=JSON.parse(row.preference_value_json)}catch{continue;}
  if(row.preference_key==="primary_objective"&&allowed.has(value))next.primary_objective=value;
  if(row.preference_key==="excluded_signal_kinds"&&Array.isArray(value))next.excluded_signal_kinds=[...new Set(value.filter(x=>typeof x==="string"&&x.trim()).map(x=>x.trim()))].slice(0,30);
  if(row.preference_key==="discount_ceiling_percent"&&typeof value==="number"&&Number.isFinite(value))next.discount_ceiling_percent=Math.max(0,Math.min(100,value));
  if(row.preference_key==="risk_tolerance"&&["low","medium","high"].includes(value))next.risk_tolerance=value;
 }
 return next;
}
export function scoreSignal(signal,objective="profitable_sales_growth") {
 const priority={critical:1,high:.82,medium:.58,low:.3}[signal.severity]||.3;
 const confidence=clamp(Number(signal.confidence)||0),relevance=signal.objectives?.includes(objective)?1:.78,evidence=Array.isArray(signal.evidence)&&signal.evidence.length?1:.5;
 return round(priority*confidence*relevance*evidence);
}
export function deriveSalesSignals(metrics={},profile={}) {
 const signals=[],currency=String(metrics.currency||profile.currency||""),products=Number(metrics.products_observed||0),orders=Number(metrics.orders_observed||0),out=Number(metrics.products_out_of_stock||0),low=Number(metrics.products_low_inventory||0),discounts=Number(metrics.discounts_observed||0),revenue=Number(metrics.revenue_observed||0),coverage=metrics.coverage_note||"Coverage details unavailable.";
 if(out>0)signals.push({kind:"inventory_stockout",severity:"high",title:"Active products are out of stock",summary:"Review availability for active products with zero reported inventory. Lost demand is possible but not established by this snapshot.",confidence:.96,objectives:["profitable_sales_growth","revenue_growth","inventory_health"],evidence:[{metric:"products_out_of_stock",value:out},{metric:"products_observed",value:products},{metric:"coverage",value:coverage}],action:{type:"merchant_review",title:"Review out-of-stock products",description:"Inspect affected active products, replenishment timing and product availability."}});
 if(low>0)signals.push({kind:"inventory_low_stock",severity:"medium",title:"Active products have low reported inventory",summary:"Some active products have five or fewer units recorded. Check replenishment needs against recent demand.",confidence:.9,objectives:["profitable_sales_growth","revenue_growth","inventory_health"],evidence:[{metric:"products_low_inventory",value:low},{metric:"products_observed",value:products},{metric:"coverage",value:coverage}],action:{type:"merchant_review",title:"Review low-inventory products",description:"Compare available units with sales velocity and supplier lead times."}});
 if(revenue>0&&discounts>0){const ratio=discounts/(revenue+discounts);if(ratio>=.15)signals.push({kind:"discount_intensity",severity:"medium",title:"Discount value is material relative to observed sales",summary:"Discounts represent a notable share of observed order value. This is a review signal, not proof of unprofitability.",confidence:.88,objectives:["profitable_sales_growth"],evidence:[{metric:"discounts_observed",value:round(discounts,2),currency},{metric:"revenue_observed",value:round(revenue,2),currency},{metric:"discount_to_pre_discount_value",value:round(ratio)}],action:{type:"margin_review",title:"Review discount economics",description:"Compare discounts with product costs, fulfilment costs and incremental order volume before changing promotions."}});}
 if(orders===0)signals.push({kind:"insufficient_sales_activity",severity:"medium",title:"No orders appear in the current sample",summary:"The latest synchronised sample contains no orders. Confirm sales activity and data coverage before drawing conclusions.",confidence:.8,objectives:["profitable_sales_growth","revenue_growth"],evidence:[{metric:"orders_observed",value:0},{metric:"coverage",value:coverage}],action:{type:"data_review",title:"Validate order coverage",description:"Check the selected date range, store connection and recent order activity."}});
 if(metrics.orders_truncated||metrics.products_truncated)signals.push({kind:"limited_data_coverage",severity:"medium",title:"The current Shopify sample is incomplete",summary:"The sync reports more records than the retrieved sample. Do not treat these figures as complete store totals.",confidence:1,objectives:["profitable_sales_growth","revenue_growth","retention","conversion","inventory_health"],evidence:[{metric:"orders_truncated",value:!!metrics.orders_truncated},{metric:"products_truncated",value:!!metrics.products_truncated},{metric:"orders_observed",value:orders},{metric:"products_observed",value:products}],action:{type:"data_review",title:"Expand Shopify data coverage",description:"Implement cursor-based pagination and explicit date windows before relying on store-wide conclusions."}});
 return signals.filter(s=>!(profile.excluded_signal_kinds||[]).includes(s.kind)).map(s=>({...s,priority_score:scoreSignal(s,profile.primary_objective)})).sort((a,b)=>b.priority_score-a.priority_score);
}
export function decideAction(signal,policy={}) {
 const allowed=(()=>{try{return JSON.parse(policy.allowed_actions||"[]")}catch{return []}})(),blocked=(()=>{try{return JSON.parse(policy.blocked_actions||"[]")}catch{return []}})(),type=signal.action?.type||"merchant_review";
 if(Number(policy.pause_all)===1)return {status:"blocked",reason:"All agent execution is paused by merchant policy."};
 if(blocked.includes(type))return {status:"blocked",reason:"This action type is blocked by merchant policy."};
 if(policy.autonomy_level==="bounded_autonomy"&&allowed.includes(type)&&["data_review","merchant_review","margin_review"].includes(type))return {status:"permitted_internal",reason:"Internal review task is within explicit merchant policy."};
 return {status:"approval_required",reason:"External or consequential actions require explicit merchant approval."};
}
export function derivePipelineSignals(deals=[],profile={}) {
 const signals=[];
 for(const deal of deals.slice(0,200)){
  if(deal.status!=="open"||["won","lost"].includes(deal.stage))continue;
  const last=Date.parse(deal.last_activity_at||deal.updated_at||deal.created_at||"");
  const days=Number.isFinite(last)?Math.max(0,Math.floor((Date.now()-last)/86400000)):999;
  const company=deal.company||"Account",stage=deal.stage||"lead";
  const dealEvidence=[{metric:"stage",value:stage},{metric:"amount_minor",value:deal.amount_minor==null?null:Number(deal.amount_minor),currency:deal.currency||"USD"},{metric:"probability",value:deal.probability==null?null:clamp(Number(deal.probability))}];
  if(days>=14)signals.push({kind:"pipeline_stalled",severity:days>=30?"high":"medium",title:"Follow-up overdue: "+String(deal.name||"Sales opportunity").slice(0,120),summary:"This open opportunity has had no recorded activity for "+days+" days. Review the relationship and decide whether a follow-up is appropriate.",confidence:last?0.9:0.62,objectives:["profitable_sales_growth","revenue_growth"],evidence:[{metric:"days_since_activity",value:days},...dealEvidence],action:{type:"crm_follow_up_draft",title:"Prepare follow-up draft",description:"Create an unsent follow-up draft for "+company+"; inspect and send it through an authorised channel.",deal_id:deal.id}});
  if(!String(deal.next_step||"").trim())signals.push({kind:"pipeline_missing_next_step",severity:"medium",title:"No next step recorded: "+String(deal.name||"Sales opportunity").slice(0,110),summary:"This open opportunity has no recorded next action. Define a clear owner and next step before it goes stale.",confidence:0.94,objectives:["profitable_sales_growth","revenue_growth"],evidence:[...dealEvidence,{metric:"next_step",value:null},{metric:"company",value:company}],action:{type:"crm_follow_up_draft",title:"Prepare next-step follow-up",description:"Prepare an unsent follow-up draft and a suggested next step for "+company+".",deal_id:deal.id}});
  const closeAt=Date.parse(deal.expected_close_date||"");
  if(Number.isFinite(closeAt)&&closeAt<Date.now())signals.push({kind:"pipeline_close_date_overdue",severity:"high",title:"Expected close date passed: "+String(deal.name||"Sales opportunity").slice(0,110),summary:"The recorded expected close date has passed while the opportunity remains open. Confirm the deal status and update the forecast.",confidence:0.98,objectives:["profitable_sales_growth","revenue_growth"],evidence:[{metric:"expected_close_date",value:deal.expected_close_date},...dealEvidence,{metric:"company",value:company}],action:{type:"crm_follow_up_draft",title:"Review overdue opportunity",description:"Confirm whether "+company+" remains active and update the close date or next step.",deal_id:deal.id}});
 }
 return signals.filter(s=>!(profile.excluded_signal_kinds||[]).includes(s.kind)).map(s=>({...s,priority_score:scoreSignal(s,profile.primary_objective)})).sort((a,b)=>b.priority_score-a.priority_score);
}
export function summarizePipeline(deals=[]) {
 const currencies=new Map();
 let openDeals=0,staleDeals=0,missingNextStep=0,overdueDeals=0,missingAmount=0,missingProbability=0;
 const nowMs=Date.now();
 for(const deal of deals){
  if(deal.status!=="open"||["won","lost"].includes(deal.stage))continue;
  openDeals++;
  const currency=String(deal.currency||"USD").toUpperCase();
  const bucket=currencies.get(currency)||{currency,open_deals:0,pipeline_minor:0,weighted_pipeline_minor:0,known_amount_deals:0,unknown_amount_deals:0,stale_exposure_minor:0};
  bucket.open_deals++;
  const amount=Number(deal.amount_minor),hasAmount=deal.amount_minor!==null&&deal.amount_minor!==undefined&&Number.isFinite(amount)&&amount>=0;
  const probability=Number(deal.probability),hasProbability=deal.probability!==null&&deal.probability!==undefined&&Number.isFinite(probability)&&probability>=0&&probability<=1;
  if(hasAmount){bucket.pipeline_minor+=Math.round(amount);bucket.known_amount_deals++;bucket.weighted_pipeline_minor+=Math.round(amount*(hasProbability?probability:0));}
  else {bucket.unknown_amount_deals++;missingAmount++;}
  if(!hasProbability)missingProbability++;
  const last=Date.parse(deal.last_activity_at||deal.updated_at||deal.created_at||"");
  if(!Number.isFinite(last)||nowMs-last>=14*86400000){staleDeals++;if(hasAmount&&hasProbability)bucket.stale_exposure_minor+=Math.round(amount*probability);}
  if(!String(deal.next_step||"").trim())missingNextStep++;
  const closeAt=Date.parse(deal.expected_close_date||"");
  if(Number.isFinite(closeAt)&&closeAt<nowMs)overdueDeals++;
  currencies.set(currency,bucket);
 }
 return {open_deals:openDeals,stale_deals:staleDeals,missing_next_step_deals:missingNextStep,overdue_close_date_deals:overdueDeals,missing_amount_deals:missingAmount,missing_probability_deals:missingProbability,by_currency:[...currencies.values()].map(x=>({...x,pipeline_minor:Math.round(x.pipeline_minor),weighted_pipeline_minor:Math.round(x.weighted_pipeline_minor),stale_exposure_minor:Math.round(x.stale_exposure_minor)}))};
}
export function buildOperatingPlan(metrics,profile,policy={}) {
 const signals=metrics.crm_only?[]:deriveSalesSignals(metrics,profile);
 if(Array.isArray(metrics.pipeline_deals))signals.push(...derivePipelineSignals(metrics.pipeline_deals,profile));
 signals.sort((a,b)=>b.priority_score-a.priority_score);
 return {version:2,generated_at:new Date().toISOString(),objective:profile.primary_objective||"profitable_sales_growth",data_quality:{orders_truncated:!!metrics.orders_truncated,products_truncated:!!metrics.products_truncated,coverage_note:metrics.coverage_note||"Not supplied"},pipeline:summarizePipeline(metrics.pipeline_deals||[]),signals:signals.map(s=>({...s,decision:decideAction(s,policy)})),summary:{signals_detected:signals.length,approval_required:signals.filter(s=>decideAction(s,policy).status==="approval_required").length,blocked:signals.filter(s=>decideAction(s,policy).status==="blocked").length}};
}
