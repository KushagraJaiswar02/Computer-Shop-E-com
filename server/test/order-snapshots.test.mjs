import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { liveDatabase, liveOptions } from './live-database.mjs';
import { createApp } from '../dist/app.js';
import { Orders } from '../dist/orders/service.js';
import { Carts } from '../dist/cart/service.js';

const address = { fullName:'Test Buyer',street:'1 Main Road',city:'Pune',state:'MH',postalCode:'411001',phone:'9123456789' };
test('order listings show what was bought, as it was bought',liveOptions,async t => {
  const { env,connection } = await liveDatabase(t);
  await createApp(env,connection);
  const db = connection.db, products = db.collection('products'), rows = db.collection('orders');
  const carts = new Carts(db), orders = new Orders(connection);
  const customer = () => randomUUID().replaceAll('-','').slice(0,24);
  const product = async (name,images,priceMinor=10000) => {
    const id = randomUUID();
    await products.insertOne({_id:id,sku:'SKU-'+id.slice(0,8),name,categoryId:'boards',stock:20,published:true,archived:false,priceMinor,
      images,createdAt:new Date(),updatedAt:new Date()});
    return id;
  };
  const buy = async (owner,lines) => {
    for (const [id,quantity] of lines) await carts.set(owner,id,quantity,true);
    const quote = await orders.preview(owner);
    assert.equal('images' in quote,false);
    return (await orders.checkout(owner,{checkoutRequestId:randomUUID(),quoteFingerprint:quote.quoteFingerprint,
      paymentMethod:'online',shippingAddress:address})).order;
  };
  const pay = order => orders.acceptVerifiedPayment({orderId:order.id,amountMinor:order.totalMinor,reference:randomUUID(),currency:'INR'});
  const admin = async id => (await orders.adminList({page:1,limit:100,sort:'date-desc'})).orders.find(row=>row.id===id);
  const lineFor = (order,id) => order.items.find(item=>item.productId===id);

  const alice = customer(), bob = customer();
  const board = await product('Original Board',['https://cdn.example.test/board.png'],10000);
  const bare = await product('Imageless Part',[],500);

  await t.test('single and multiple product orders snapshot image, price, quantity and subtotal',async()=>{
    const single = await buy(alice,[[board,1]]);
    await pay(single);
    const paid = await orders.detail(single.id,alice);
    assert.equal(paid.paymentStatus,'paid');
    assert.equal(paid.items[0].imageUrl,'https://cdn.example.test/board.png');
    const multi = await buy(alice,[[board,2],[bare,3]]);
    await pay(multi);
    const listed = (await orders.list(1,20,alice)).orders.find(row=>row.id===multi.id);
    assert.equal(listed.items.length,2);
    assert.deepEqual([lineFor(listed,board).quantity,lineFor(listed,board).lineTotalMinor],[2,20000]);
    assert.deepEqual([lineFor(listed,bare).quantity,lineFor(listed,bare).lineTotalMinor],[3,1500]);
  });

  await t.test('later renaming, repricing, new images, archiving and deletion do not change history',async()=>{
    const id = await product('Bought Name',['https://cdn.example.test/then.png'],700);
    const order = await buy(alice,[[id,1]]);
    await pay(order);
    const imageless = await buy(alice,[[bare,1]]);
    await pay(imageless);
    await products.updateOne({_id:bare},{$set:{images:['https://cdn.example.test/added-later.png']}});
    const check = async () => {
      for (const view of [await orders.detail(order.id,alice), await admin(order.id)]) {
        assert.deepEqual([view.items[0].name,view.items[0].unitPriceMinor,view.items[0].imageUrl],
          ['Bought Name',700,'https://cdn.example.test/then.png']);
      }
      assert.equal((await orders.detail(imageless.id,alice)).items[0].imageUrl,undefined);
    };
    await products.updateOne({_id:id},{$set:{name:'New Name',priceMinor:9999,images:['https://cdn.example.test/now.png'],archived:true}});
    await check();
    await products.deleteOne({_id:id});
    await check();
  });

  await t.test('legacy lines borrow the current image without being rewritten, and survive a deleted product',async()=>{
    const owner = customer(), id = randomUUID(), now = new Date();
    const current = await product('Renamed Since',['https://cdn.example.test/current.png']);
    const line = productId => ({productId,sku:'OLD',name:'Old Name',quantity:1,unitPriceMinor:100,lineTotalMinor:100});
    await rows.insertOne({_id:id,customerId:owner,checkoutRequestId:randomUUID(),requestFingerprint:'legacy',cartRevision:1,
      status:'delivered',paymentMethod:'cod',paymentStatus:'cash_collected',shippingAddress:address,
      reservation:{state:'consumed',expiresAt:null},items:[line(current),line('long-gone')],
      currency:'INR',subtotalMinor:200,totalMinor:200,createdAt:now,updatedAt:now});
    for (const view of [await orders.detail(id,owner), (await orders.list(1,20,owner)).orders[0], await admin(id)]) {
      assert.deepEqual(view.items.map(item=>[item.name,item.unitPriceMinor,item.imageUrl]),
        [['Old Name',100,'https://cdn.example.test/current.png'],['Old Name',100,undefined]]);
    }
    assert.equal((await rows.findOne({_id:id})).items.some(item=>'imageUrl' in item),false);
  });

  await t.test('expired orders keep their products, customers see their own, admins see all',async()=>{
    const order = await buy(bob,[[board,1]]);
    await rows.updateOne({_id:order.id},{$set:{'reservation.expiresAt':new Date(0)}});
    const expired = (await orders.list(1,20,bob)).orders.find(row=>row.id===order.id);
    assert.deepEqual([expired.status,expired.paymentStatus,expired.items[0].imageUrl],
      ['expired','expired','https://cdn.example.test/board.png']);
    assert.deepEqual((await orders.list(1,100,bob)).orders.map(row=>row.id),[order.id]);
    assert.equal((await orders.list(1,100,alice)).orders.some(row=>row.id===order.id),false);
    await assert.rejects(orders.detail(order.id,alice),{status:404});
    const all = await orders.adminList({page:1,limit:100,sort:'date-desc'});
    assert.equal(all.total,await rows.countDocuments());
    assert.equal(new Set(all.orders.map(row=>row.customerId)).size,3);
  });
});
