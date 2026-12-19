import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = file => readFile(new URL(`../${file}`, import.meta.url), "utf8");

test("Vishn homepage explains the company, actual Nodus capability and Raman research",async()=>{
 const html=await read("index.html");
 assert.match(html,/<title>Vishn — Intelligence should do more than answer<\/title>/);
 assert.match(html,/Nodus is Vishn’s first product/);
 assert.match(html,/Raman is Vishn’s AI research initiative/);
 assert.match(html,/does not measure traffic/);
 for(const route of ["/nodus","/nodus/use","/nodus/assets","/company","/raman","/trust","/updates","/contact"])assert.ok(html.includes(`href="${route}"`),`Missing homepage route ${route}`);
});

test("Nodus and Raman pages disclose current scope instead of invented results",async()=>{
 const [nodus,raman,capabilities,pricing,trust,updates]=await Promise.all(["nodus.html","raman.html","nodus/capabilities.html","nodus/pricing.html","trust.html","updates.html"].map(read));
 assert.match(nodus,/<title>NODUS/);
 assert.match(raman,/No completed benchmark, trained proprietary model or published research result is claimed/);
 assert.match(capabilities,/does not use a language model/);
 assert.match(capabilities,/independently verify business claims/);
 assert.match(pricing,/no paid Website Intelligence plan or published price yet/);
 assert.match(trust,/accessible for up to two hours/);
 assert.match(updates,/No product or research release notes have been published yet/);
});

test("guest website interface supports inspect, correct, refresh and export without registration",async()=>{
 const html=await read("nodus/use.html");const js=await read("nodus/website-intelligence.js");const css=await read("nodus/website-intelligence.css");
 assert.match(html,/id="wi-form"/);assert.match(html,/type="url"/);assert.match(html,/Clear this temporary session/);
 assert.match(js,/action:"correct"/);assert.match(js,/action:"refresh"/);assert.match(js,/Export JSON/);assert.match(js,/sessionStorage/);
 assert.match(js,/rel="noopener noreferrer"/);assert.match(css,/\.wi-page/);
 assert.doesNotMatch(html,/sign in required|password|account required/i);
});
