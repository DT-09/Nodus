import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { onRequest } from "../functions/api/guest/website.js";

class D1 {
  constructor() {
    this.db = new DatabaseSync(":memory:");
    this.db.exec("PRAGMA foreign_keys=ON");
    for (const file of ["0001_core.sql","0002_sales_runtime.sql","0003_shopify_sales.sql","0004_user_runtime.sql","0005_adaptive_agent.sql","0006_native_sales_crm.sql","0007_website_intelligence.sql"]) {
      this.db.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8"));
    }
  }
  prepare(sql) {
    let params = [];
    return {
      bind(...values) { params = values; return this; },
      async first() { return this.dbStatement(sql).get(...params) || null; },
      async all() { return { results: this.dbStatement(sql).all(...params) }; },
      async run() { const result = this.dbStatement(sql).run(...params); return { success: true, meta: { changes: Number(result.changes) } }; },
      dbStatement: (statement) => this.db.prepare(statement)
    };
  }
  async batch(statements) {
    this.db.exec("BEGIN");
    try { for (const statement of statements) await statement.run(); this.db.exec("COMMIT"); return { success: true }; }
    catch (error) { this.db.exec("ROLLBACK"); throw error; }
  }
}

const page = (body, status=200, headers={"content-type":"text/html; charset=utf-8"}) => new Response(body,{status,headers});
function context({url="https://example.com/",method="POST",body,fetcher,ip="203.0.113.8",origin="https://nodus.example"}={}) {
  const headers = {"content-type":"application/json",origin,"cf-connecting-ip":ip};
  const payload=method==="POST"?(body??{url}):body;
  const request = new Request("https://nodus.example/api/guest/website",{method,headers,body:payload===undefined?undefined:JSON.stringify(payload)});
  return {request,env:{NODUS_DB:database,FETCH:fetcher},data:body??{url}};
}

let database;
test("a public website scan saves a source-linked guest asset and can be reloaded",async()=>{
 database=new D1();
 const response=await onRequest(context({url:"https://example.com/",fetcher:async()=>page('<html><head><title>Example offer</title><meta content="A useful offer" name="description"></head><body><h1>Make better work</h1><p>Customers can explore a practical business service.</p><a href="/contact">Contact us</a></body></html>')}));
 assert.equal(response.status,201);const created=await response.json();assert.equal(created.asset.type,"website_intelligence");assert.equal(created.asset.version,1);assert.ok(created.session_token);assert.ok(created.asset.observations.every(item=>item.source_url==="https://example.com/"));
 const read=await onRequest(context({method:"GET",body:undefined,fetcher:async()=>page(""),url:"https://example.com/"}));
 // GET is scoped to the token and asset id.
 const request=new Request(`https://nodus.example/api/guest/website?asset_id=${created.asset.id}`,{headers:{authorization:`Bearer ${created.session_token}`,origin:"https://nodus.example"}});
 const loaded=await onRequest({request,env:{NODUS_DB:database}});const saved=await loaded.json();assert.equal(loaded.status,200);assert.equal(saved.asset.id,created.asset.id);assert.equal(saved.asset.business_information.page_title,"Example offer");
 assert.equal(read.status,401);
});

test("corrections remain unverified and refreshes create an immutable version trail",async()=>{
 database=new D1();let revision=1;
 const create=await onRequest(context({url:"https://example.com/",fetcher:async()=>page(`<title>Version ${revision}</title><h1>Offer ${revision}</h1>`)}));const initial=await create.json();
 const patch=async body=>onRequest({request:new Request("https://nodus.example/api/guest/website",{method:"PATCH",headers:{"content-type":"application/json",origin:"https://nodus.example",authorization:`Bearer ${initial.session_token}`},body:JSON.stringify(body)}),env:{NODUS_DB:database,FETCH:async()=>page(`<title>Version ${revision}</title><h1>Offer ${revision}</h1>`)}});
 const corrected=await patch({action:"correct",asset_id:initial.asset.id,version:1,original_claim:initial.asset.observations[0].claim,correction:"The page title is a draft, not the final name."});assert.equal(corrected.status,200);const c=await corrected.json();assert.equal(c.asset.version,2);assert.equal(c.asset.corrections[0].status,"user_reported_unverified");assert.match(c.asset.observations[0].claim,/Version 1/);
 revision=2;const refreshed=await patch({action:"refresh",asset_id:initial.asset.id,version:2});assert.equal(refreshed.status,200);const r=await refreshed.json();assert.equal(r.asset.version,3);assert.match(r.asset.observations[0].claim,/Version 2/);assert.equal(r.asset.refreshes.length,1);assert.equal(r.asset.versions.length,3);
});

test("public retrieval rejects unsafe URLs, cross-host redirects and non-HTML responses",async()=>{
 database=new D1();let calls=0;
 for(const url of ["http://example.com/","https://127.0.0.1/","https://127.0.0.1.nip.io/","https://example.com:8443/"]){const r=await onRequest(context({url,fetcher:async()=>{calls++;return page("ok")}}));assert.equal(r.status,400);}
 const cross=await onRequest(context({url:"https://example.com/",fetcher:async()=>new Response(null,{status:302,headers:{location:"https://other.com/"}})}));assert.equal(cross.status,502);assert.match((await cross.json()).error,/different host/);
 const nonHtml=await onRequest(context({url:"https://example.com/",fetcher:async()=>new Response("x",{headers:{"content-type":"application/pdf"}})}));assert.equal(nonHtml.status,502);assert.match((await nonHtml.json()).error,/HTML/);assert.equal(calls,0);
});

test("guest assets are isolated and inaccessible website failures are honest",async()=>{
 database=new D1();
 const created=await onRequest(context({url:"https://example.com/",fetcher:async()=>page("<title>Example</title><h1>Home</h1>")}));const result=await created.json();
 const outsider=await onRequest({request:new Request(`https://nodus.example/api/guest/website?asset_id=${result.asset.id}`,{headers:{authorization:`Bearer ${"A".repeat(43)}`,origin:"https://nodus.example"}}),env:{NODUS_DB:database}});assert.equal(outsider.status,401);
 const failed=await onRequest(context({url:"https://example.com/",fetcher:async()=>page("",503)}));assert.equal(failed.status,502);assert.match((await failed.json()).error,/HTTP 503/);
});

test("guest API rejects a cross-origin request and wrong content before retrieval",async()=>{
 database=new D1();let called=false;
 const origin=await onRequest(context({url:"https://example.com/",origin:"https://attacker.example",fetcher:async()=>{called=true;return page("<title>x</title>")}}));assert.equal(origin.status,403);
 const wrong=new Request("https://nodus.example/api/guest/website",{method:"PUT",headers:{origin:"https://nodus.example"}});const method=await onRequest({request:wrong,env:{NODUS_DB:database}});assert.equal(method.status,405);assert.equal(called,false);
});

test("clearing a guest session revokes its token and removes the persisted asset",async()=>{
 database=new D1();
 const created=await onRequest(context({url:"https://example.com/",fetcher:async()=>page("<title>Example</title><h1>Home</h1>")}));const result=await created.json();
 const deleted=await onRequest({request:new Request("https://nodus.example/api/guest/website",{method:"DELETE",headers:{authorization:`Bearer ${result.session_token}`,origin:"https://nodus.example"}}),env:{NODUS_DB:database}});assert.equal(deleted.status,200);
 const lookup=await onRequest({request:new Request(`https://nodus.example/api/guest/website?asset_id=${result.asset.id}`,{headers:{authorization:`Bearer ${result.session_token}`,origin:"https://nodus.example"}}),env:{NODUS_DB:database}});assert.equal(lookup.status,401);
 const rows=await database.prepare("SELECT COUNT(*) AS count FROM guest_website_assets").first();assert.equal(rows.count,0);
});

