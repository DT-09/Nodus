import test from "node:test";
import assert from "node:assert/strict";
import {buildOperatingPlan,deriveSalesSignals,derivePipelineSignals,summarizePipeline,decideAction,validateMerchantContext,applyMerchantPreferences,normalizeProbability,buildTaskPayload} from "../functions/_lib/agent-engine.js";

test("merchant context accepts known objectives and rejects arbitrary objective strings",()=>{
 const p=validateMerchantContext({primary_objective:"retention",secondary_objectives:["conversion","not-a-real-objective"],constraints:{discount_ceiling:10}});
 assert.equal(p.primary_objective,"retention");
 assert.deepEqual(p.secondary_objectives,["conversion"]);
 assert.equal(p.constraints.discount_ceiling,10);
});

test("stockout signal is evidence-backed and prioritised",()=>{
 const signals=deriveSalesSignals({products_observed:12,products_out_of_stock:2,orders_observed:8},{primary_objective:"inventory_health"});
 assert.equal(signals[0].kind,"inventory_stockout");
 assert.equal(signals[0].evidence[0].value,2);
 assert.ok(signals[0].priority_score>0.78);
});

test("incomplete sample produces an explicit data-quality signal",()=>{
 const signals=deriveSalesSignals({orders_observed:100,products_observed:100,orders_truncated:true,coverage_note:"Latest 100 only."},{primary_objective:"revenue_growth"});
 assert.ok(signals.some(s=>s.kind==="limited_data_coverage"));
});

test("paused policy blocks all decisions",()=>{
 assert.equal(decideAction({action:{type:"merchant_review"}},{pause_all:1}).status,"blocked");
});

test("bounded autonomy never authorises external campaign work",()=>{
 const signal={action:{type:"campaign_publish"}};
 assert.equal(decideAction(signal,{autonomy_level:"bounded_autonomy",allowed_actions:'["campaign_publish"]'}).status,"approval_required");
});

test("operating plan explains approval and data quality",()=>{
 const plan=buildOperatingPlan({orders_observed:0,products_observed:3,orders_truncated:true},{primary_objective:"profitable_sales_growth"},{autonomy_level:"recommend"});
 assert.ok(plan.summary.signals_detected>=2);
 assert.ok(plan.summary.approval_required>=1);
 assert.equal(plan.data_quality.orders_truncated,true);
});

test("explicit merchant preferences override the default objective",()=>{
 const p=applyMerchantPreferences({primary_objective:"profitable_sales_growth"},[{preference_key:"primary_objective",preference_value_json:'"retention"'},{preference_key:"excluded_signal_kinds",preference_value_json:'["discount_intensity"]'}]);
 assert.equal(p.primary_objective,"retention");
 assert.deepEqual(p.excluded_signal_kinds,["discount_intensity"]);
});

test("native CRM pipeline flags stale opportunities and missing next steps",()=>{
 const signals=derivePipelineSignals([{id:"deal-1",name:"Renewal",company:"Acme",status:"open",stage:"proposal",last_activity_at:"2020-01-01T00:00:00.000Z",next_step:"",amount_minor:120000,currency:"USD"}],{primary_objective:"revenue_growth"});
 assert.ok(signals.some(s=>s.kind==="pipeline_stalled"));
 assert.ok(signals.some(s=>s.kind==="pipeline_missing_next_step"));
 assert.ok(signals.every(s=>s.action.type==="crm_follow_up_draft"));
});
test("CRM-only operating plan does not invent Shopify inventory or order signals",()=>{
 const plan=buildOperatingPlan({crm_only:true,pipeline_deals:[{id:"deal-2",name:"New sale",status:"open",stage:"lead",last_activity_at:"2020-01-01T00:00:00.000Z"}]},{primary_objective:"revenue_growth"},{autonomy_level:"recommend"});
 assert.ok(plan.signals.some(s=>s.kind==="pipeline_stalled"));
 assert.ok(!plan.signals.some(s=>s.kind==="insufficient_sales_activity"));
 assert.ok(plan.summary.approval_required>=1);
});

test("native CRM flags open deals whose expected close date has passed",()=>{
 const signals=derivePipelineSignals([{id:"deal-overdue",name:"Renewal",company:"Acme",status:"open",stage:"proposal",expected_close_date:"2020-01-01",last_activity_at:new Date().toISOString(),next_step:"Confirm status"}],{primary_objective:"revenue_growth"});
 assert.ok(signals.some(s=>s.kind==="pipeline_close_date_overdue"));
});

test("pipeline summary separates currencies and calculates weighted exposure",()=>{
 const summary=summarizePipeline([
  {status:"open",stage:"proposal",currency:"USD",amount_minor:10000,probability:0.5,last_activity_at:"2020-01-01T00:00:00.000Z",next_step:"Call",expected_close_date:"2020-01-01"},
  {status:"open",stage:"lead",currency:"EUR",amount_minor:5000,probability:0.2,last_activity_at:new Date().toISOString(),next_step:""},
  {status:"won",stage:"won",currency:"USD",amount_minor:90000,probability:1}
 ]);
 assert.equal(summary.open_deals,2);
 assert.equal(summary.by_currency.length,2);
 assert.equal(summary.by_currency.find(x=>x.currency==="USD").weighted_pipeline_minor,5000);
 assert.equal(summary.by_currency.find(x=>x.currency==="EUR").weighted_pipeline_minor,1000);
 assert.equal(summary.stale_deals,1);
 assert.equal(summary.missing_next_step_deals,1);
 assert.equal(summary.overdue_close_date_deals,1);
});
test("operating plan exposes currency-separated pipeline forecast",()=>{
 const plan=buildOperatingPlan({crm_only:true,pipeline_deals:[{id:"d",status:"open",stage:"proposal",currency:"GBP",amount_minor:12000,probability:0.25}]},{primary_objective:"revenue_growth"});
 assert.equal(plan.pipeline.by_currency[0].currency,"GBP");
 assert.equal(plan.pipeline.by_currency[0].weighted_pipeline_minor,3000);
});

test("CRM import probabilities accept fractions and percentage values without inflating them",()=>{
 assert.equal(normalizeProbability("0.5"),0.5);
 assert.equal(normalizeProbability("50"),0.5);
 assert.equal(normalizeProbability("100"),1);
 assert.equal(normalizeProbability("0"),0);
 assert.equal(normalizeProbability(""),null);
 assert.equal(normalizeProbability("-1"),null);
 assert.equal(normalizeProbability("101"),null);
});
test("scheduled CRM task payload preserves the deal reference needed by approval",()=>{
 const payload=buildTaskPayload({decision:{status:"approval_required"},evidence:[{metric:"days_since_activity",value:20}],priority_score:0.8,action:{type:"crm_follow_up_draft",deal_id:"deal-123"}});
 assert.equal(payload.action.deal_id,"deal-123");
 assert.equal(payload.decision.status,"approval_required");
 assert.equal(payload.priority_score,0.8);
});

test("merchant discount preference ignores null and boolean values",()=>{
 const profile=applyMerchantPreferences({discount_ceiling_percent:20},[
  {preference_key:"discount_ceiling_percent",preference_value_json:"null"},
  {preference_key:"discount_ceiling_percent",preference_value_json:"true"}
 ]);
 assert.equal(profile.discount_ceiling_percent,20);
});

test("merchant discount preference clamps numeric values to the supported range",()=>{
 const profile=applyMerchantPreferences({},[
  {preference_key:"discount_ceiling_percent",preference_value_json:"125"}
 ]);
 assert.equal(profile.discount_ceiling_percent,100);
});

test("excluded signal preferences are trimmed, unique and bounded strings",()=>{
 const profile=applyMerchantPreferences({},[
  {preference_key:"excluded_signal_kinds",preference_value_json:'["stockout"," stockout ","","discount",4]'}
 ]);
 assert.deepEqual(profile.excluded_signal_kinds,["stockout","discount"]);
});

test("task payload keeps priority scores finite and within zero to one",()=>{
 const low=buildTaskPayload({priority_score:-4});
 const high=buildTaskPayload({priority_score:12});
 const invalid=buildTaskPayload({priority_score:NaN});
 assert.equal(low.priority_score,0);
 assert.equal(high.priority_score,1);
 assert.equal(invalid.priority_score,0);
});
