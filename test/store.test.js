import {test,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {GET,POST} from '../api/store.js';
import {GET as contactConfig,POST as contactPost} from '../api/contact.js';
import {cleanCart} from '../src/catalog.js';
const oldFetch=global.fetch;
afterEach(()=>{global.fetch=oldFetch;for(const name of ['SHOPIFY_STORE_DOMAIN','SHOPIFY_STOREFRONT_ACCESS_TOKEN','SHOPIFY_API_VERSION','CONTACT_WEBHOOK_URL','CONTACT_EMAIL'])delete process.env[name];});
const req=body=>new Request('https://example.com/api/store',{method:'POST',headers:{'Content-Type':'application/json',origin:'https://example.com'},body:JSON.stringify(body)});
const config=()=>{process.env.SHOPIFY_STORE_DOMAIN='test.myshopify.com';process.env.SHOPIFY_STOREFRONT_ACCESS_TOKEN='test-only';};
test('unconnected shop explicitly returns concept mode',async()=>assert.equal((await (await GET()).json()).mode,'mock'));
test('mock products can never enter checkout',async()=>assert.equal((await POST(req({lines:[{merchandiseId:'legacy-tee-S',quantity:1}]}))).status,400));
test('unconnected shop rejects real-looking checkout too',async()=>assert.equal((await POST(req({lines:[{merchandiseId:'gid://shopify/ProductVariant/1',quantity:1}]}))).status,409));
test('live catalog paginates and normalizes variant pricing',async()=>{config();let calls=0;global.fetch=async()=>{calls++;return Response.json({data:{products:{pageInfo:{hasNextPage:calls===1,endCursor:'next'},nodes:[{id:`product-${calls}`,title:'Test tee',productType:'Tees',description:'Test',featuredImage:{url:'https://cdn.shopify.com/test.png'},variants:{nodes:[{id:`gid://shopify/ProductVariant/${calls}`,title:'M',availableForSale:true,price:{amount:'42.00',currencyCode:'USD'}}]}}]}}});};const response=await GET();const data=await response.json();assert.equal(data.mode,'live');assert.equal(data.products.length,2);assert.equal(data.products[0].price,42);});
test('live API errors are not hidden behind a fake sample catalog',async()=>{config();global.fetch=async()=>new Response('',{status:500});assert.equal((await GET()).status,503);});
test('checkout sends variant quantities to Shopify and returns its URL',async()=>{config();global.fetch=async(url,options)=>{const data=JSON.parse(options.body);assert.deepEqual(data.variables.input.lines,[{merchandiseId:'gid://shopify/ProductVariant/1',quantity:2}]);return Response.json({data:{cartCreate:{cart:{checkoutUrl:'https://test.myshopify.com/checkouts/test'},userErrors:[],warnings:[]}}});};const r=await POST(req({lines:[{merchandiseId:'gid://shopify/ProductVariant/1',quantity:2}]}));assert.equal(r.status,200);assert.match((await r.json()).checkoutUrl,/checkouts/);});
test('Shopify inventory warnings stop silent checkout substitutions',async()=>{config();global.fetch=async()=>Response.json({data:{cartCreate:{cart:null,userErrors:[],warnings:[{message:'No longer available'}]}}});assert.equal((await POST(req({lines:[{merchandiseId:'gid://shopify/ProductVariant/1',quantity:1}]}))).status,422);});
test('contact never claims delivery when unconfigured',async()=>{assert.equal((await (await contactConfig()).json()).available,false);assert.equal((await contactPost(req({}))).status,503);});
test('contact reports upstream failure honestly',async()=>{process.env.CONTACT_WEBHOOK_URL='https://example.com/hook';global.fetch=async()=>new Response('',{status:500});const r=await contactPost(req({name:'Test',email:'test@example.com',topic:'Product question',message:'This is a test inquiry.'}));assert.equal(r.status,502);});
test('cart storage rejects malformed quantities',()=>assert.deepEqual(cleanCart([{variantId:'x',quantity:-1},{variantId:'y',quantity:2}]),[{variantId:'y',quantity:2}]));
test('catalog diagnostics identify configuration errors without disclosing values',async()=>{
  config();process.env.SHOPIFY_STORE_DOMAIN='https://private-store.myshopify.com/';
  const logs=[],oldError=console.error;console.error=(...args)=>logs.push(args);
  try{const response=await GET();assert.equal(response.status,503);assert.equal(logs[0][1].code,'INVALID_STORE_DOMAIN');assert.doesNotMatch(JSON.stringify(logs),/private-store|test-only/);assert.deepEqual(await response.json(),{error:'The collection is temporarily unavailable.'});}
  finally{console.error=oldError;}
});
test('Shopify GraphQL diagnostics retain codes but exclude upstream messages and tokens',async()=>{
  config();global.fetch=async()=>Response.json({errors:[{message:'secret test-only test.myshopify.com',extensions:{code:'MAX_COMPLEXITY_EXCEEDED',cost:2001,maxCost:1000,extra:'test-only'}}]});
  const logs=[],oldError=console.error;console.error=(...args)=>logs.push(args);
  try{assert.equal((await GET()).status,503);assert.equal(logs[0][1].errors[0].code,'MAX_COMPLEXITY_EXCEEDED');assert.doesNotMatch(JSON.stringify(logs),/test-only|test.myshopify.com|secret/);}
  finally{console.error=oldError;}
});

