import type { Category, Product } from '../../types';
export function CategoryChipBar({categories,activeCategory,onSelectCategory}:{categories:Category[];products:Product[];activeCategory:string;onSelectCategory:(id:string|null)=>void}) {
 return <div className="mb-4 flex gap-2 overflow-x-auto pb-2" role="tablist" aria-label="Filter by category">{[{id:'',name:'All'},...categories].map(c=><button key={c.id} type="button" role="tab" aria-selected={activeCategory===c.id} onClick={()=>onSelectCategory(c.id||null)} className={`shrink-0 rounded-full border px-3 py-2 text-xs font-semibold ${activeCategory===c.id?'bg-primary text-on-primary':'bg-surface text-main'}`}>{c.name}</button>)}</div>;
}
