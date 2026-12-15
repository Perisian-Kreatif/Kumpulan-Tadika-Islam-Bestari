// Pangkalan data tempatan (IndexedDB): branches, programs, enquiries
const NAME='bestari-db', VER=1, STORES=['branches','programs','enquiries'];
let _db;
function open(){
  return _db ??= new Promise((res,rej)=>{
    const r=indexedDB.open(NAME,VER);
    r.onupgradeneeded=()=>STORES.forEach(s=>r.result.createObjectStore(s,{keyPath:'id',autoIncrement:s==='enquiries'}));
    r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error);
  });
}
const tx=async(s,mode,fn)=>{const db=await open();return new Promise((res,rej)=>{const q=fn(db.transaction(s,mode).objectStore(s));q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});};
export const all=s=>tx(s,'readonly',o=>o.getAll());
export const get=(s,id)=>tx(s,'readonly',o=>o.get(id));
export const put=(s,v)=>tx(s,'readwrite',o=>o.put(v));   // cipta / kemas kini
export const del=(s,id)=>tx(s,'readwrite',o=>o.delete(id));
export async function seed(){
  const data=await (await fetch('data/branches.json',{cache:'no-cache'})).json();
  for(const s of ['branches','programs']) for(const v of data[s]) await put(s,v); // segerak dengan fail JSON
  return data;
}
