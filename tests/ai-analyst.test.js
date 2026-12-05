import test from "node:test";
import assert from "node:assert/strict";
import {createAIAnalystBrief} from "../functions/_lib/ai-analyst.js";

test("AI brief never invents priority categories outside deterministic signals",async()=>{
 const result=await createAIAnalystBrief({AI:{run:async()=>({response:{executive_summary:"Pipeline needs review.",priority_kinds:["pipeline_stalled","invented_kind"],watchouts:["Check data freshness."],recommended_reviews:["Review the oldest open opportunities."]}})}},{primary_objective:"revenue_growth"},{signals:[{kind:"pipeline_stalled",severity:"high",summary:"Stale deal",evidence:[]}]},{pipeline_deals:[{}]});
 assert.equal(result.status,"ready");
 assert.deepEqual(result.priority_kinds,["pipeline_stalled"]);
});
test("AI failure falls back without blocking deterministic operation",async()=>{
 const result=await createAIAnalystBrief({AI:{run:async()=>{throw new Error("model unavailable")}}},{primary_objective:"revenue_growth"},{signals:[{kind:"pipeline_stalled",severity:"high",summary:"Stale deal",evidence:[]}]},{});
 assert.equal(result.status,"fallback");
});
test("empty signal set needs no model call",async()=>{
 const result=await createAIAnalystBrief({}, {primary_objective:"revenue_growth"},{signals:[]},{});
 assert.equal(result.status,"ready");
 assert.equal(result.priority_kinds.length,0);
});
