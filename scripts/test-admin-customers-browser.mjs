import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {storeBrowser} from './store-browser.mjs';
import {provisionFirstAdmin} from '../server/dist/auth/provisionAdmin.js';
import {registerCustomer} from '../server/dist/auth/service.js';

test('customer admin page uses E1 account controls and audit',async t=>{
  const {origin,ctx,connection,page,go}=await storeBrowser(t),password=randomBytes(24).toString('hex');
  await provisionFirstAdmin(connection,{name:'Admin User',email:'admin@example.test',password});
  const customer=await registerCustomer({name:'Alice Buyer',email:'alice@example.test',password});
  const csrf=await ctx.request.post(origin+'/api/auth/csrf',{headers:{Origin:origin,'X-CSRF-Bootstrap':'1'},data:{}}),token=(await csrf.json()).csrfToken;
  assert.equal((await ctx.request.post(origin+'/api/auth/login',{headers:{Origin:origin,'X-CSRF-Token':token},data:{email:'admin@example.test',password}})).status(),200);
  await go('/admin/customers');await page.getByLabel('Search customers').fill('alice@example.test');
  await page.getByRole('row').filter({hasText:'Alice Buyer'}).getByRole('button',{name:'View customer'}).click();
  const dialog=page.getByRole('dialog');await dialog.getByText('Alice Buyer · alice@example.test').waitFor();
  page.on('dialog',dialog=>dialog.accept());
  await dialog.getByLabel('Account action reason').fill('Investigation');await dialog.getByRole('button',{name:'Suspend customer'}).click();
  await dialog.getByText('Customer suspended.').waitFor();
  assert.equal((await connection.db.collection('users').findOne({email:'alice@example.test'})).isActive,false);
  await dialog.getByLabel('Account action reason').fill('Resolved');await dialog.getByRole('button',{name:'Reactivate customer'}).click();
  await dialog.getByText('Customer reactivated.').waitFor();
  assert.equal((await connection.db.collection('users').findOne({email:'alice@example.test'})).isActive,true);
  assert.equal(await connection.db.collection('customerSecurityAudit').countDocuments({targetId:customer.id}),2);
});
