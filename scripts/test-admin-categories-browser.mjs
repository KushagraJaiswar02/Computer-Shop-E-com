import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { storeBrowser } from './store-browser.mjs';
import { provisionFirstAdmin } from '../server/dist/auth/provisionAdmin.js';

test('admin category changes persist and referenced categories cannot be deleted', async t => {
  const { origin,ctx,connection,page,go }=await storeBrowser(t);
  const password=randomUUID(), email='category-admin@example.test';
  await provisionFirstAdmin(connection,{name:'Category Admin',email,password});
  const bootstrap=await ctx.request.post(origin+'/api/auth/csrf',{headers:{Origin:origin,'X-CSRF-Bootstrap':'1'}});
  const headers={Origin:origin,'X-CSRF-Token':(await bootstrap.json()).csrfToken};
  assert.equal((await ctx.request.post(origin+'/api/auth/login',{headers,data:{email,password}})).status(),200);

  await go('/admin/categories');
  await page.getByRole('heading',{name:'Categories',exact:true}).first().waitFor();
  const create=async (name,slug,parent)=>{
    await page.getByLabel('Name',{exact:true}).fill(name);
    await page.getByLabel('Slug',{exact:true}).fill(slug);
    if (parent) await page.getByLabel('Parent category').selectOption(parent);
    await page.getByRole('button',{name:'Save category'}).click();
    await page.getByRole('row').filter({hasText:name}).waitFor();
  };
  await create('Test Root','test-root');
  await create('Test Leaf','test-leaf','test-root');
  await page.reload();
  const leaf=page.getByRole('row').filter({hasText:'Test Leaf'});
  await leaf.getByRole('button',{name:'Edit',exact:true}).click();
  await page.getByLabel('Name',{exact:true}).fill('Edited Leaf');
  await page.getByRole('button',{name:'Update category'}).click();
  const edited=page.getByRole('row').filter({hasText:'Edited Leaf'});
  await edited.waitFor();
  const collection=connection.db.collection('categories');
  assert.equal((await collection.findOne({_id:'test-leaf'})).parentId,'test-root');
  assert.equal((await collection.findOne({_id:'test-leaf'})).name,'Edited Leaf');

  await page.getByRole('row').filter({hasNotText:'Edited Leaf'}).filter({hasText:'Test Root'})
    .getByRole('button',{name:'Delete',exact:true}).click();
  await page.getByRole('button',{name:'Confirm delete'}).click();
  await page.getByRole('dialog').getByRole('alert').filter({hasText:'Category is still referenced'}).waitFor();
  await page.getByRole('button',{name:'Keep category'}).click();
  assert.ok(await collection.findOne({_id:'test-root'}));
  await edited.getByRole('button',{name:'Delete',exact:true}).click();
  await page.getByRole('button',{name:'Confirm delete'}).click();
  await edited.waitFor({state:'detached'});
  assert.equal(await collection.findOne({_id:'test-leaf'}),null);
  await go('/admin/announcement');
  await page.getByText('Shown at the top of every shop page.',{exact:false}).waitFor();
  await go('/contact');
  await page.getByText('Retailer support contact details are not configured.',{exact:false}).waitFor();
  assert.equal(await page.getByRole('textbox',{name:'Email',exact:true}).count(),0);
  const footer=page.getByRole('contentinfo');
  await footer.getByRole('link',{name:'Order history',exact:true}).waitFor();
  await footer.getByRole('link',{name:'Test Root',exact:true}).waitFor();
  await go('/enquiry');
  await page.getByRole('button',{name:/Send request|Submit|Review/}).first().waitFor();
  assert.equal(await page.getByText('Demo only',{exact:false}).count(),0);
});
