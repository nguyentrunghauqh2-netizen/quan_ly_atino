(() => {
 'use strict';
 const order=['S','M','L','XL','XXL','2XL','3XL','Một cỡ'];
 const model=p=>p.modelCode||p.code;
 const key=p=>JSON.stringify([model(p),p.labelInfo?.color||'']);
 function groups(products,byColor=true){
  const map=new Map();
  for(const p of products){const k=byColor?key(p):model(p);if(!map.has(k))map.set(k,{...p,variants:[]});map.get(k).variants.push(p);}
  return [...map.values()].map(g=>({...g,sizes:[...new Set(g.variants.flatMap(p=>p.sizes||[]))].sort((a,b)=>order.indexOf(a)-order.indexOf(b))}));
 }
 function variants(products,code,color){const p=products.find(p=>p.code===code);return p?products.filter(q=>model(p)===model(q)&&(q.labelInfo?.color||'')===(color??p.labelInfo?.color??'')):[];}
 function colors(products,code){const p=products.find(p=>p.code===code);return p?[...new Set(products.filter(q=>model(q)===model(p)).map(q=>q.labelInfo?.color||''))]:[];}
 function sizes(products,code,color){return groups(variants(products,code,color))[0]?.sizes||[];}
 function resolve(products,code,size,color){return variants(products,code,color).find(p=>p.sizes?.includes(size))?.code||code;}
 window.AtinoProductGroups={groups,variants,sizes,resolve,model,colors};
})();
