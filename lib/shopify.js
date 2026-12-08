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
const imageFields='id url altText';
const variantFields=`id title availableForSale price{amount currencyCode} selectedOptions{name value} image{${imageFields}}`;
const pageInfo='pageInfo{hasNextPage endCursor}';
export const productsQuery=`query Collection($after:String){products(first:10,after:$after,sortKey:TITLE){${pageInfo} nodes{id handle title productType description featuredImage{${imageFields}} images(first:100){${pageInfo} nodes{${imageFields}}} variants(first:100){${pageInfo} nodes{${variantFields}}}}}}`;
const connectionFields={images:imageFields,variants:variantFields};
// Fetch all remaining images and variants, including products with more than 100.
export async function completeProduct(p){
  for(const name of ['images','variants']){
    let connection=p[name];
    if(!connection)continue;
    const seen=new Set();
    while(connection.pageInfo?.hasNextPage){
      const after=connection.pageInfo.endCursor;
      if(!after||seen.has(after))throw shopifyError('INVALID_PAGE_CURSOR');
      seen.add(after);
      const data=await storefront(`query ProductPage($id:ID!,$after:String){node(id:$id){... on Product{${name}(first:100,after:$after){${pageInfo} nodes{${connectionFields[name]}}}}}}`,{id:p.id,after});
      connection=data.node?.[name];
      if(!connection)throw shopifyError('SHOPIFY_EMPTY_CONNECTION');
      p[name].nodes.push(...connection.nodes);
    }
  }
  return p;
}
export function normalizeProduct(p){
  const image=i=>i?.url?{id:i.id||i.url,url:i.url,altText:i.altText||''}:null;
  const variants=p.variants.nodes.map(v=>({id:v.id,title:v.title,available:v.availableForSale,price:Number(v.price.amount),currency:v.price.currencyCode,selectedOptions:v.selectedOptions||[],image:image(v.image)}));
  const images=[...new Map([p.featuredImage,...(p.images?.nodes||[]),...p.variants.nodes.map(v=>v.image)].map(image).filter(Boolean).map(i=>[i.url,i])).values()];
  return {id:p.id,handle:p.handle||p.id,title:p.title,category:p.productType||'Apparel',description:p.description,image:p.featuredImage?.url||images[0]?.url||'/assets/logo.png',images,price:Math.min(...variants.map(v=>v.price)),currency:variants[0]?.currency||'USD',variants,mock:false};
}
export function checkoutDestination(value,config){
  let url;try{url=new URL(value);}catch{throw shopifyError('INVALID_CHECKOUT_URL');}
  if(url.protocol!=='https:'||url.username||url.password||url.port||!/^\/(cart\/c\/|checkouts?\/|\d+\/checkouts?\/)/.test(url.pathname))throw shopifyError('INVALID_CHECKOUT_URL');
  // Shopify controls the cart token and query. Change only the hostname, never the cart identity.
  // A verified checkout subdomain can be configured after it is connected in Shopify.
  const override=(process.env.SHOPIFY_CHECKOUT_DOMAIN||'').trim().toLowerCase();
  if(override&&!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(override))throw shopifyError('INVALID_CHECKOUT_DOMAIN');
  if(override)url.hostname=override;
  else if(['topknotchapparel.com','www.topknotchapparel.com'].includes(url.hostname))url.hostname=config.domain;
  return url.href;
}
export function validLines(lines){return Array.isArray(lines)&&lines.length>0&&lines.length<=50&&lines.every(l=>l&&/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(l.merchandiseId)&&Number.isInteger(l.quantity)&&l.quantity>0&&l.quantity<=20)&&new Set(lines.map(l=>l.merchandiseId)).size===lines.length;}
export function sameOrigin(request){const origin=request.headers.get('origin');if(!origin)return true;try{return new URL(origin).host===new URL(request.url).host;}catch{return false;}}
