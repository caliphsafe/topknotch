// Product-specific presentation and variant selection. Shopify IDs remain authoritative.
export const productPath=p=>`/products/${encodeURIComponent(p.handle||p.id)}`;
export function productHandle(path){try{return decodeURIComponent(path.match(/^\/products\/([^/]+)\/?$/)?.[1]||'');}catch{return '';}}
export function optionsFor(p,v){
  if(v.selectedOptions?.length)return v.selectedOptions.filter(o=>!(o.name==='Title'&&o.value==='Default Title'));
  if(p.mock)return [{name:'Color',value:p.color},{name:'Size',value:v.title}].filter(o=>o.value);
  return v.title&&v.title!=='Default Title'?[{name:'Option',value:v.title}]:[];
}
const order=name=>/^(color|colour)$/i.test(name)?0:/^size$/i.test(name)?1:2;
export function optionGroups(p){
  const groups=new Map();
  for(const v of p.variants)for(const {name,value} of optionsFor(p,v)){
    if(!groups.has(name))groups.set(name,new Set());groups.get(name).add(value);
  }
  return [...groups].map(([name,values])=>({name,values:[...values]})).sort((a,b)=>order(a.name)-order(b.name));
}
export function matchingVariants(p,selection){return p.variants.filter(v=>Object.entries(selection).every(([name,value])=>optionsFor(p,v).some(o=>o.name===name&&o.value===value)));}
export function selectOption(groups,selection,name,value){const index=groups.findIndex(g=>g.name===name);const next={...selection,[name]:value};for(const g of groups.slice(index+1))delete next[g.name];return next;}
export function galleryImages(p){const images=new Map();for(const i of [...(p.images||[]),...p.variants.map(v=>v.image),...(p.image&&p.image!=='/assets/logo.png'?[{url:p.image,altText:''}]:[])])if(i?.url&&!images.has(i.url))images.set(i.url,i);return [...images.values()];}
export function mountProduct(root,p,{esc,money,art,onAdd}){
  const groups=optionGroups(p),images=galleryImages(p);let selected={},activeImage=0;
  for(const g of groups)if(g.values.length===1)selected[g.name]=g.values[0];
  const colorGroup=groups.find(g=>order(g.name)===0);
  // Use actual Shopify image thumbnails for colors, never guessed hex values.
  const colorImage=value=>p.variants.find(v=>v.image&&optionsFor(p,v).some(o=>o.name===colorGroup?.name&&o.value===value))?.image;
  root.innerHTML=`<nav class="pdp-breadcrumb" aria-label="Breadcrumb"><a href="/shop">Shop</a><span aria-hidden="true">/</span><a href="/shop?category=${encodeURIComponent(p.category)}">${esc(p.category)}</a><span aria-hidden="true">/</span><span aria-current="page">${esc(p.title)}</span></nav><div class="pdp-layout"><div class="pdp-gallery"><div id="pdp-main-image" class="pdp-main-image">${images.length?'':art(p)}</div>${images.length>1?`<div class="pdp-image-navigation"><button type="button" id="pdp-prev" aria-label="Previous image"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m15 5-7 7 7 7"/></svg></button><span id="pdp-image-count" aria-live="polite"></span><button type="button" id="pdp-next" aria-label="Next image"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m9 5 7 7-7 7"/></svg></button></div><div class="pdp-thumbnails" aria-label="Product images">${images.map((i,n)=>`<button type="button" data-image="${n}" aria-label="View image ${n+1}: ${esc(i.altText||p.title)}" aria-pressed="false"><img src="${esc(i.url)}" alt="" loading="lazy"></button>`).join('')}</div>`:''}</div><div class="pdp-copy"><p class="eyebrow red-text">${p.mock?'COLLECTION PREVIEW':esc(p.category)}</p><h1 id="product-title">${esc(p.title)}</h1><p class="pdp-price" id="pdp-price" aria-live="polite">${money(p.price,p.currency)}</p><div id="pdp-options"></div><p id="pdp-availability" class="pdp-availability" role="status"></p><button type="button" class="button pdp-add" id="pdp-add" disabled>Add to bag +</button><p class="form-note">${p.mock?'Concept mockup. Sample pricing and sizing only. Not available for purchase.':'Shipping and applicable taxes are calculated at checkout.'}</p><div class="pdp-description"><p class="eyebrow">PRODUCT DETAILS</p><p>${esc(p.description)}</p></div><details><summary>The story in the mark</summary><p>A tribute to Abdul Jaami Mahmoud, known as “Top Cat,” carried forward by his son David. Read <a href="/about">our story</a>.</p></details></div></div>`;
  const $=s=>root.querySelector(s);
  function showImage(index){if(!images.length)return;activeImage=(index+images.length)%images.length;const i=images[activeImage];$('#pdp-main-image').innerHTML=`<img src="${esc(i.url)}" alt="${esc(i.altText||`${p.title}, image ${activeImage+1}`)}" fetchpriority="high">`;if($('#pdp-image-count'))$('#pdp-image-count').textContent=`${activeImage+1} / ${images.length}`;root.querySelectorAll('[data-image]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.image)===activeImage)));}
  root.querySelectorAll('[data-image]').forEach(b=>b.onclick=()=>showImage(Number(b.dataset.image)));
  if($('#pdp-prev'))$('#pdp-prev').onclick=()=>showImage(activeImage-1);
  if($('#pdp-next'))$('#pdp-next').onclick=()=>showImage(activeImage+1);
  showImage(0);
  function renderOptions(focus){
    const options=$('#pdp-options');
    options.innerHTML=groups.map((g,index)=>{
      const previous=Object.fromEntries(groups.slice(0,index).filter(x=>selected[x.name]).map(x=>[x.name,selected[x.name]]));
      const waiting=groups.slice(0,index).some(x=>!selected[x.name]);
      return `<fieldset class="pdp-option-group"><legend>${esc(g.name)} <span>${selected[g.name]?`: ${esc(selected[g.name])}`:''}</span></legend><div class="pdp-options">${g.values.map((value,n)=>{
        const matches=matchingVariants(p,{...previous,[g.name]:value});const unavailable=!matches.some(v=>v.available);const chosen=selected[g.name]===value;const image=g===colorGroup?colorImage(value):null;
        return `<button type="button" class="pdp-option${image?' pdp-color':''}" data-group="${index}" data-value="${n}" aria-pressed="${chosen}" data-waiting="${waiting}" ${waiting||unavailable?'disabled':''} title="${esc(waiting?'Select the previous option first':unavailable?`${value} unavailable`:value)}">${image?`<img src="${esc(image.url)}" alt="" loading="lazy">`:''}<span>${esc(value)}</span>${!waiting&&unavailable?'<span class="pdp-sold-label">Unavailable</span>':''}</button>`;
      }).join('')}</div></fieldset>`;
    }).join('');
    root.querySelectorAll('[data-group]').forEach(b=>b.onclick=()=>{const index=Number(b.dataset.group),g=groups[index],value=g.values[Number(b.dataset.value)];selected=selectOption(groups,selected,g.name,value);for(const next of groups.slice(index+1)){if(next.values.length===1&&matchingVariants(p,{...selected,[next.name]:next.values[0]}).some(v=>v.available))selected[next.name]=next.values[0];else break;}const variant=matchingVariants(p,selected).find(v=>v.available);if(variant?.image){const imageIndex=images.findIndex(i=>i.url===variant.image.url);if(imageIndex>=0)showImage(imageIndex);}renderOptions([index,Number(b.dataset.value)]);});
    const matches=matchingVariants(p,selected),complete=groups.every(g=>selected[g.name]);const variant=complete?matches.find(v=>v.available):null;
    const available=matches.filter(v=>v.available),prices=(available.length?available:matches).map(v=>v.price);const low=prices.length?Math.min(...prices):p.price,high=prices.length?Math.max(...prices):p.price;
    $('#pdp-price').textContent=variant?money(variant.price,variant.currency):`${low!==high?'From ':''}${money(low,p.currency)}`;
    const missing=groups.find(g=>!selected[g.name]);const status=!p.variants.some(v=>v.available)?'Sold out':variant?'Available':missing?`Select ${missing.name.toLowerCase()}`:'This combination is unavailable';
    $('#pdp-availability').textContent=status;$('#pdp-add').disabled=!variant;$('#pdp-add').textContent=variant?(p.mock?'Add to sample bag +':'Add to bag +'):status;
    $('#pdp-add').onclick=()=>{if(variant?.available)onAdd(variant);};
    if(focus)options.querySelector(`[data-group="${focus[0]}"][data-value="${focus[1]}"]`)?.focus();
  }
  renderOptions();
}
