import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

test("merchant workspace inline script parses",()=>{
 const html=fs.readFileSync(new URL("../workspace.html",import.meta.url),"utf8");
 const start=html.indexOf("<script>");
 const end=html.indexOf("</script>",start);
 assert.ok(start>=0&&end>start,"workspace must contain an inline application script");
 assert.doesNotThrow(()=>new vm.Script(html.slice(start+8,end)));
});
