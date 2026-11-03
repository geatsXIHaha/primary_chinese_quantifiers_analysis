// Imported senses keep their v7 order (numeric legacy_use_id); manual or 串-style IDs follow by use_key.
export function sortUses(uses:any[]){
 const order=(u:any)=>u.legacy_use_id?Number(u.legacy_use_id):NaN;
 return [...uses].sort((a,b)=>{
  const x=order(a), y=order(b);
  if(!Number.isNaN(x)&&!Number.isNaN(y)) return x-y;
  if(Number.isNaN(x)!==Number.isNaN(y)) return Number.isNaN(x)?1:-1;
  return String(a.use_key||a.created_at).localeCompare(String(b.use_key||b.created_at));
 });
}
