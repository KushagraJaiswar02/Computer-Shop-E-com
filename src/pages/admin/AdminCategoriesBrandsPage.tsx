import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useStore } from '../../context/StoreContext';
import { api } from '../../services/api';
import { categories as fetchCategories } from '../../services/catalog';
import type { Category } from '../../types';
import { AdminList, Badge } from './AdminUi';
export const AdminCategoriesBrandsPage: React.FC = () => {
  const { brands } = useStore(), location = useLocation();
  const brandView = location.pathname.endsWith('/brands');
  return brandView ? <AdminList title="Brands and series" description="Your current brand directory. Editing will be available in a future phase." rows={brands} searchText={b => `${b.name} ${b.seriesList.map(s => s.name).join(' ')}`} columns={[
    { key: 'name', label: 'Brand', sortValue: b => b.name, render: b => <div><strong>{b.name}</strong><small className="block au-muted">{b.id}</small></div> },
    { key: 'description', label: 'About', render: b => b.description || 'No description yet' },
    { key: 'series', label: 'Series', sortValue: b => b.seriesList.length, render: b => <div className="au-actions">{b.seriesList.map(s => <Badge key={s.id}>{s.name}</Badge>)}{!b.seriesList.length && 'No series yet'}</div> },
  ]} /> : <CategoryManager />;
};

type CategoryRow = Pick<Category,'id'|'slug'|'name'|'description'> & {parentName?:string};
const empty = {name:'',slug:'',description:'',parentId:''};

function CategoryManager() {
  const [roots,setRoots] = useState<Category[]>([]);
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [reload,setReload] = useState(0);
  const [editing,setEditing] = useState<CategoryRow>();
  const [deleting,setDeleting] = useState<CategoryRow>();
  const [form,setForm] = useState(empty);
  const writing = useRef(false);
  useEffect(()=>{
    let current = true;
    fetchCategories().then(rows=>{if (current) setRoots(rows);})
      .catch((e:unknown)=>{if (current) setError(e instanceof Error ? e.message : 'Could not load categories.');})
      .finally(()=>{if (current) setLoading(false);});
    return ()=>{current=false;};
  },[reload]);

  function refresh() {
    setError('');
    setLoading(true);
    setReload(value=>value+1);
  }
  async function mutate(remove:boolean) {
    if (writing.current || (remove && !deleting)) return;
    writing.current = true;
    setSaving(true);
    setError('');
    setNotice('');
    const details = {name:form.name,description:form.description};
    try {
      if (remove && deleting) await api(`/api/admin/categories/${encodeURIComponent(deleting.slug)}`,'DELETE');
      else if (editing) await api(`/api/admin/categories/${encodeURIComponent(editing.slug)}`,'PATCH',details);
      else await api('/api/admin/categories','POST',{...details,slug:form.slug,parentId:form.parentId || null});
      setNotice(remove ? 'Category deleted.' : 'Category saved.');
      setEditing(undefined);
      setDeleting(undefined);
      setForm(empty);
      refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save the category.'); }
    finally { writing.current=false; setSaving(false); }
  }
  const rows:CategoryRow[] = roots.flatMap(root=>[root,...root.subcategories.map(child=>({
    ...child,description:child.description ?? '',parentName:root.name,
  }))]);
  return <>
    {error && <p role="alert">{error} <button type="button" onClick={refresh} disabled={loading}>Reload categories</button></p>}
    {notice && <p role="status">{notice}</p>}
    <form onSubmit={event=>{event.preventDefault();void mutate(false);}}>
      <fieldset disabled={saving || loading} className="au-actions">
        <legend>{editing ? 'Edit category' : 'Add category'}</legend>
        <label>Name <input required maxLength={180} value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>
        {!editing && <>
          <label>Slug <input required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={96} value={form.slug} onChange={e=>setForm({...form,slug:e.target.value})}/></label>
          <div><label htmlFor="category-parent">Parent</label> <select id="category-parent" value={form.parentId} onChange={e=>setForm({...form,parentId:e.target.value})}>
            <option value="">None</option>{roots.map(root=><option value={root.slug} key={root.id}>{root.name}</option>)}
          </select></div>
        </>}
        <label>Description <input maxLength={4000} value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label>
        <button type="submit">Save category</button>
        {editing && <button type="button" onClick={()=>{setEditing(undefined);setForm(empty);}}>Cancel edit</button>}
      </fieldset>
    </form>
    {deleting && <p>Delete {deleting.name}? <button disabled={saving} onClick={()=>void mutate(true)}>Confirm delete</button>{' '}
      <button disabled={saving} onClick={()=>setDeleting(undefined)}>Keep category</button></p>}
    <AdminList title="Categories" rows={rows} loading={loading} searchText={row=>`${row.name} ${row.slug} ${row.parentName ?? ''}`} columns={[
      {key:'name',label:'Category',sortValue:row=>row.name,render:row=><strong>{row.name}</strong>},
      {key:'parent',label:'Parent',render:row=>row.parentName ?? '—'},
      {key:'description',label:'Description',render:row=>row.description || '—'},
      {key:'actions',label:'Actions',render:row=><div className="au-actions">
        <button disabled={saving || loading} onClick={()=>{setEditing(row);setDeleting(undefined);setForm({...empty,...row});}}>Edit</button>
        <button disabled={saving || loading} onClick={()=>setDeleting(row)}>Delete</button>
      </div>},
    ]}/>
  </>;
}
