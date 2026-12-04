import { json, currentUser, id, now, hash } from "../../_lib/db.js";
import { validShop } from "../../_lib/shopify.js";
export async function onRequestGet({request,env}) {
 const user=await currentUser(request,env); if(!user)return json({error:"Sign in to connect a Shopify store."},401);
 if(!env.SHOPIFY_API_KEY||!env.SHOPIFY_API_SECRET)return json({error:"Shopify app credentials are not configured in Cloudflare."},503);
 const url=new URL(request.url), shop=validShop(url.searchParams.get("shop"));
 if(!shop)return json({error:"Enter your store's *.myshopify.com domain."},400);
 const state=[...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,"0")).join("");
 const expires=Math.floor(Date.now()/1000)+600;
 await env.NODUS_DB.prepare("INSERT INTO sales_shopify_oauth_states(state_hash,user_id,shop_domain,expires_at,created_at) VALUES(?,?,?,?,?)").bind(await hash(state),user.id,shop,expires,now()).run();
 const scopes="read_orders,read_products,read_inventory";
 const redirect=new URL("/api/shopify/callback",env.APP_URL||url.origin).toString();
 const auth=new URL(`https://${shop}/admin/oauth/authorize`);
 auth.searchParams.set("client_id",env.SHOPIFY_API_KEY);auth.searchParams.set("scope",scopes);auth.searchParams.set("redirect_uri",redirect);auth.searchParams.set("state",state);
 return Response.redirect(auth.toString(),302);
}