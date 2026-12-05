import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

test("merchant workspace inline scripts parse",()=>{
 const html=fs.readFileSync(new URL("../workspace.html",import.meta.url),"utf8");
 const scripts=[...html.matchAll(/<script(?:\\s[^>]*)?>([\\s\\S]*?)<\\/script>/gi)].map(m=>m[1]).filter(s=>s.trim());
 assert.ok(scripts.length>0,"workspace must contain an application script");
 for(const script of scripts)assert.doesNotThrow(()=>new vm.Script(script));
});
