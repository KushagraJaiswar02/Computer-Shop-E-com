import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {storeBrowser} from './store-browser.mjs';
import {provisionFirstAdmin} from '../server/dist/auth/provisionAdmin.js';

test('mobile admin navigation and database overview',async t=>{
 const {origin,ctx,connection,page,go}=await storeBrowser(t),password=randomBytes(24).toString('hex');
 await provisionFirstAdmin(connection,{name:'Admin User',email:'admin@example.test',password});
 const csrf=await ctx.request.post(origin+'/api/auth/csrf',{headers:{Origin:origin,'X-CSRF-Bootstrap':'1'},data:{}}),token=(await csrf.json()).csrfToken;
 assert.equal((await ctx.request.post(origin+'/api/auth/login',{headers:{Origin:origin,'X-CSRF-Token':token},data:{email:'admin@example.test',password}})).status(),200);
 await page.setViewportSize({width:375,height:812});await go('/admin');
 await page.getByRole('heading',{name:'Your shop at a glance'}).waitFor();await page.getByText('Captured payments').waitFor();
 assert.equal(await page.getByText('Best viewed on desktop').count(),0);
 await page.getByRole('button',{name:'Open navigation'}).click();await page.getByRole('link',{name:'History',exact:true}).click();await page.getByRole('heading',{name:'History',exact:true}).waitFor();
 await page.getByRole('button',{name:'Open navigation'}).click();await page.getByRole('link',{name:'Archive',exact:true}).click();await page.getByText('No archived products.').waitFor();
 const dimensions=await page.evaluate(()=>({body:document.documentElement.scrollWidth,screen:innerWidth}));assert.ok(dimensions.body<=dimensions.screen,JSON.stringify(dimensions));
});
