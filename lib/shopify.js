function shopifyError(code,details={}){
  return Object.assign(new Error(code),{shopifyDiagnostic:{code,...details}});
}
export function logShopifyFailure(operation,error){
  // Log only our diagnostic fields, never credentials, URLs, or response bodies.
  console.error(`Storefront ${operation} request failed`,error?.shopifyDiagnostic||{code:'UNEXPECTED_RESPONSE'});
}
export function shopConfig(){
  const domain=(process.env.SHOPIFY_STORE_DOMAIN||'').trim();
  const token=(process.env.SHOPIFY_STOREFRONT_ACCESS_TOKEN||'').trim();
  if(!domain&&!token)return null;
  if(!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(domain))throw shopifyError('INVALID_STORE_DOMAIN');
  if(!token)throw shopifyError('MISSING_STOREFRONT_TOKEN');
  const version=process.env.SHOPIFY_API_VERSION||'2026-07';
  if(!/^20\d\d-(01|04|07|10)$/.test(version))throw shopifyError('INVALID_API_VERSION');
  return {domain,token,version};
}
export async function storefront(query,variables={},request){
  const config=shopConfig();if(!config)throw Error('Shop is not connected');
  const headers={'Content-Type':'application/json','X-Shopify-Storefront-Access-Token':config.token};
  const ip=request?.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim();
  if(ip)headers['Shopify-Storefront-Buyer-IP']=ip;
  let response;
  try{response=await fetch(`https://${config.domain}/api/${config.version}/graphql.json`,{method:'POST',headers,body:JSON.stringify({query,variables}),signal:AbortSignal.timeout(12000)});}
  catch(error){throw shopifyError(error?.name==='TimeoutError'?'SHOPIFY_TIMEOUT':'SHOPIFY_NETWORK_ERROR');}
  if(!response.ok)throw shopifyError('SHOPIFY_HTTP_ERROR',{status:response.status});
  let result;try{result=await response.json();}catch{throw shopifyError('SHOPIFY_INVALID_JSON');}
  if(result.errors?.length){
    const identifier=value=>typeof value==='string'&&/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(value)?value:undefined;
    const errors=result.errors.slice(0,5).map(({extensions:e={}})=>({code:identifier(e.code)||'GRAPHQL_ERROR',field:identifier(e.fieldName),type:identifier(e.typeName),cost:typeof e.cost==='number'?e.cost:undefined,maxCost:typeof e.maxCost==='number'?e.maxCost:undefined}));
    throw shopifyError('SHOPIFY_GRAPHQL_ERROR',{errors});
  }
  if(!result.data)throw shopifyError('SHOPIFY_EMPTY_RESPONSE');
  return result.data;
}
export const productsQuery=`query Collection($after:String){products(first:100,after:$after,sortKey:TITLE){pageInfo{hasNextPage endCursor}nodes{id title productType description featuredImage{url}variants(first:250){nodes{id title availableForSale price{amount currencyCode}}}}}}`;
export function normalizeProduct(p){const variants=p.variants.nodes.map(v=>({id:v.id,title:v.title,available:v.availableForSale,price:Number(v.price.amount),currency:v.price.currencyCode}));return {id:p.id,title:p.title,category:p.productType||'Apparel',description:p.description,image:p.featuredImage?.url||'/assets/logo.png',price:Math.min(...variants.map(v=>v.price)),currency:variants[0]?.currency||'USD',variants,mock:false};}
export function validLines(lines){return Array.isArray(lines)&&lines.length>0&&lines.length<=50&&lines.every(l=>l&&/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(l.merchandiseId)&&Number.isInteger(l.quantity)&&l.quantity>0&&l.quantity<=20)&&new Set(lines.map(l=>l.merchandiseId)).size===lines.length;}
export function sameOrigin(request){const origin=request.headers.get('origin');if(!origin)return true;try{return new URL(origin).host===new URL(request.url).host;}catch{return false;}}

