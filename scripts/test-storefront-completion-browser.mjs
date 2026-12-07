import {storeBrowser} from './store-browser.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {importStorefrontCategories} from '../server/dist/catalog/seed.js';

test('bounded discovery and responsive real catalogue browsing',async t=>{
 const {origin,connection,page,go}=await storeBrowser(t);await importStorefrontCategories(connection);
 const now=new Date();const make=(i)=>({_id:`device-${i}`,sku:`SKU-${i}`,name:`Device ${i}`,brandId:i===109?'rare':'common',brandName:i===109?'Rare Brand':'Common',categoryId:'laptops',subcategoryId:i===109?'gaming-laptops':null,priceMinor:10000+i,originalPriceMinor:null,discountPercent:0,stock:i===109?0:8,reserved:0,isFeatured:i===0,published:i!==108,archived:false,allowBackorder:false,images:i===109?['https://invalid.example/broken.png']:[],attributes:i===109?[{name:'Memory',value:'16 GB'}]:[],shortDescription:'',description:i===109?'Actual stored description':'',warrantyMonths:0,createdAt:now,updatedAt:now});
 await connection.db.collection('products').insertMany(Array.from({length:110},(_,i)=>make(i)));
 const requests=[];page.on('request',req=>{const u=new URL(req.url());if(u.pathname==='/api/products')requests.push(u.searchParams.toString());});
 await go('/');await page.getByRole('heading',{name:'Discover hardware'}).waitFor();await page.getByRole('link',{name:'Device 0',exact:true}).first().waitFor();
 assert.equal(requests.some(q=>new URLSearchParams(q).has('page')),false,'homepage does not download all pages');
 await go('/shop?q=SKU-109');await page.getByRole('link',{name:'Device 109',exact:true}).first().waitFor();assert.equal(await page.getByRole('link',{name:'Device 108',exact:true}).count(),0);
 await go('/product/device-109');await page.getByRole('heading',{name:'Device 109'}).waitFor();await page.getByText('Currently out of stock').waitFor();assert.equal(await page.getByRole('button',{name:'Out of stock',exact:true}).first().isDisabled(),true);await page.getByText('16 GB').first().waitFor();await page.reload();await page.getByRole('heading',{name:'Device 109'}).waitFor();
 await go('/product/device-108');await page.getByText('Product Not Found').waitFor();
 await page.setViewportSize({width:768,height:900});await go('/shop?category=laptops&subcategory=gaming-laptops');await page.getByRole('link',{name:'Device 109',exact:true}).first().waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.setViewportSize({width:390,height:844});await go('/');await page.getByRole('heading',{name:'Discover hardware'}).waitFor();await page.getByRole('link',{name:'Categories',exact:true}).first().click();await page.getByRole('link',{name:/Laptops & Portables/}).click();await page.getByRole('link',{name:/Gaming Laptops/}).click();await page.getByText('Device 109',{exact:true}).first().waitFor();await page.getByText('Device 109',{exact:true}).first().click();await page.getByRole('heading',{name:'Device 109'}).waitFor();await page.getByText(/Out of stock/).first().waitFor();assert.equal(await page.getByText(/reviews/i).count(),0);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await go('/brands/rare');await page.getByRole('link',{name:'Device 109',exact:true}).first().waitFor();
});
