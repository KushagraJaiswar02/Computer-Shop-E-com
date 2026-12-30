import { Router } from 'express';
import { z } from 'zod';
import type { Db, Document } from 'mongodb';
import { businessRange, businessToday, daysBefore, startOfBusinessDay } from '../dates.js';
import type { Outbox } from '../mail/outbox.js';

const n=z.string().regex(/^[1-9]\d{0,4}$/).transform(Number);
const query=z.strictObject({page:n.default(1),limit:n.pipe(z.number().max(100)).default(20),type:z.enum(['product','inventory','order','payment','customer']).optional(),actor:z.string().trim().min(1).max(100).optional(),entity:z.string().trim().min(1).max(100).optional(),from:z.iso.date().optional(),to:z.iso.date().optional()}).refine(v=>!v.from||!v.to||v.from<=v.to);
const empty=z.strictObject({});
const sum=(field:string|number,condition:Document)=>({$sum:{$cond:[condition,field,0]}});

export function adminOverview(db:Db, outbox?:Outbox) {
 const router=Router();
 router.get('/overview',async(req,res)=>{
  empty.parse(req.query);
  const today=businessToday(),weekStart=daysBefore(today,6),monthStart=daysBefore(today,29);
  const [customers,products,orders,payments,refunds,recent,external,sales,enquiries,topProducts,mail]=await Promise.all([
   db.collection('users').aggregate([{$match:{role:'customer'}},{$group:{_id:null,total:{$sum:1},active:sum(1,{$eq:['$isActive',true]}),suspended:sum(1,{$eq:['$isActive',false]})}}],{maxTimeMS:10000}).toArray(),
   db.collection('products').aggregate([{$match:{archived:false}},{$group:{_id:null,published:sum(1,{$eq:['$published',true]}),unpublished:sum(1,{$eq:['$published',false]}),available:{$sum:'$stock'},reserved:{$sum:{$ifNull:['$reserved',0]}},low:sum(1,{$and:[{$gt:['$stock',0]},{$lt:['$stock',5]}]}),out:sum(1,{$eq:['$stock',0]})}}],{maxTimeMS:10000}).toArray(),
   db.collection('orders').aggregate([{$group:{_id:null,total:{$sum:1},pending:sum(1,{$eq:['$status','awaiting_payment']}),fulfilment:sum(1,{$in:['$status',['received','confirmed','processing','dispatched']]})}}],{maxTimeMS:10000}).toArray(),
   db.collection('razorpayPayments').aggregate([
    {$match:{providerStatus:'captured'}},{$lookup:{from:'orders',localField:'shopOrderId',foreignField:'_id',as:'order'}},{$lookup:{from:'razorpayOrders',localField:'shopOrderId',foreignField:'_id',as:'binding'}},
    {$set:{order:{$first:'$order'},binding:{$first:'$binding'}}},
    {$set:{valid:{$and:[{$ne:[{$ifNull:['$order',null]},null]},{$ne:[{$ifNull:['$binding',null]},null]},{$ne:[{$ifNull:['$providerOrderId',null]},null]},{$eq:['$providerOrderId','$binding.providerOrderId']},{$eq:['$amountMinor','$binding.amountMinor']},{$eq:['$currency','INR']},{$eq:['$binding.currency','INR']},{$eq:['$amountMinor','$order.totalMinor']},{$eq:['$currency','$order.currency']},{$isNumber:'$amountMinor'},{$gte:['$amountMinor',0]}]}}},
    {$group:{_id:'$shopOrderId',count:{$sum:1},valid:{$first:'$valid'},amount:{$first:'$amountMinor'}}},
    {$group:{_id:null,amount:{$sum:{$cond:[{$and:[{$eq:['$count',1]},'$valid']},'$amount',0]}},excluded:{$sum:{$cond:[{$and:[{$eq:['$count',1]},'$valid']},0,'$count']}}}}
   ],{maxTimeMS:10000}).toArray(),
   db.collection('razorpayRefunds').aggregate([
    {$match:{status:'processed'}},{$lookup:{from:'razorpayPayments',localField:'paymentId',foreignField:'_id',as:'payment'}},{$lookup:{from:'orders',localField:'_id',foreignField:'_id',as:'order'}},{$lookup:{from:'razorpayOrders',localField:'_id',foreignField:'_id',as:'binding'}},
    {$set:{payment:{$first:'$payment'},order:{$first:'$order'},binding:{$first:'$binding'}}},
    {$set:{valid:{$and:[{$ne:[{$ifNull:['$payment',null]},null]},{$ne:[{$ifNull:['$order',null]},null]},{$ne:[{$ifNull:['$binding',null]},null]},{$ne:[{$ifNull:['$providerRefundId',null]},null]},{$ne:[{$ifNull:['$payment.providerOrderId',null]},null]},{$eq:['$payment.shopOrderId','$_id']},{$eq:['$payment.providerStatus','captured']},{$eq:['$payment.providerOrderId','$binding.providerOrderId']},{$eq:['$payment.amountMinor','$order.totalMinor']},{$eq:['$payment.amountMinor','$binding.amountMinor']},{$eq:['$payment.currency','INR']},{$eq:['$binding.currency','INR']},{$eq:['$order.currency','INR']},{$isNumber:'$amount'},{$gte:['$amount',0]},{$lte:['$amount','$payment.amountMinor']}]}}},
    {$group:{_id:null,amount:{$sum:{$cond:['$valid','$amount',0]}},excluded:{$sum:{$cond:['$valid',0,1]}}}}
   ],{maxTimeMS:10000}).toArray(),
   db.collection('orders').find({},{projection:{_id:1,status:1,paymentStatus:1,createdAt:1,totalMinor:1,'items.name':1,'items.quantity':1,'shippingAddress.fullName':1},maxTimeMS:10000}).sort({createdAt:-1,_id:-1}).limit(5).toArray(),
   db.collection('razorpayExternalRefunds').aggregate([{$match:{status:'processed'}},{$group:{_id:null,amount:{$sum:'$amount'}}}],{maxTimeMS:10000}).toArray(),
   // Paid orders by the day they were placed in India. Orders later cancelled or returned are not sales.
   db.collection('orders').aggregate([{$match:{createdAt:{$gte:startOfBusinessDay(weekStart)},paymentStatus:{$in:['paid','cash_collected']},status:{$nin:['cancelled','returned']}}},
    {$group:{_id:{$dateToString:{date:'$createdAt',format:'%Y-%m-%d',timezone:'Asia/Kolkata'}},orders:{$sum:1},amount:{$sum:'$totalMinor'}}}],{maxTimeMS:10000}).toArray(),
   db.collection('enquiries').countDocuments({status:'New'},{maxTimeMS:10000}),
   db.collection('orders').aggregate([{$match:{createdAt:{$gte:startOfBusinessDay(monthStart)},paymentStatus:{$in:['paid','cash_collected']},status:{$nin:['cancelled','returned']}}},{$unwind:'$items'},
    {$group:{_id:'$items.productId',name:{$last:'$items.name'},units:{$sum:'$items.quantity'},amount:{$sum:'$items.lineTotalMinor'}}},{$sort:{units:-1,_id:1}},{$limit:5},{$project:{_id:0,id:'$_id',name:1,units:1,amount:1}}],{maxTimeMS:10000}).toArray(),
   outbox?.health()
  ]);
  const byDay=new Map(sales.map(row=>[row._id as string,row]));
  const days=Array.from({length:7},(_,i)=>{const date=daysBefore(today,6-i),row=byDay.get(date);return {date,orders:row?.orders??0,amount:row?.amount??0};});
  res.json({customers:customers[0]??{},products:products[0]??{},orders:orders[0]??{},payments:payments[0]??{},refunds:{...refunds[0],amount:(refunds[0]?.amount??0)+(external[0]?.amount??0)},recent,sales:{today:days[6],days},enquiries:{new:enquiries},topProducts,...(mail&&{mail})});
 });
 router.get('/activity',async(req,res)=>{
  const q=query.parse(req.query);
  const catalog:Document[]=[{$match:{action:{$regex:'^(product\\.|stock\\.|order\\.)'}}},{$project:{_id:0,id:{$toString:'$_id'},at:1,actorId:1,entityId:'$target',action:1,type:{$cond:[{$regexMatch:{input:'$action',regex:'^product\\.'}},'product','inventory']}}}];
  const history:Document[]=[{$project:{_id:0,id:{$toString:'$_id'},at:1,actorId:1,entityId:'$orderId',action:1,type:{$cond:[{$regexMatch:{input:'$action',regex:'^(refund|payment|verified_payment)'}},'payment','order']}}}];
  const customers:Document[]=[{$project:{_id:0,id:{$toString:'$_id'},at:1,actorId:1,entityId:'$targetId',action:1,type:{$literal:'customer'}}}];
  const receipts:Document[]=[
   {$lookup:{from:'razorpayPayments',localField:'event.providerPaymentId',foreignField:'_id',as:'payment'}},
   {$lookup:{from:'razorpayOrders',let:{id:'$event.providerOrderId'},pipeline:[{$match:{$expr:{$and:[{$ne:[{$ifNull:['$$id',null]},null]},{$eq:['$providerOrderId','$$id']}]}}},{$project:{_id:1}}],as:'binding'}},
   {$set:{payment:{$first:'$payment'},binding:{$first:'$binding'}}},
   {$project:{_id:0,id:{$toString:'$_id'},at:'$createdAt',actorId:{$literal:'razorpay'},entityId:{$ifNull:['$payment.shopOrderId',{$ifNull:['$binding._id','$event.providerPaymentId']}]},action:{$concat:['webhook.',{$ifNull:['$event.status','unknown']},' (',{$ifNull:['$status','unknown']},')']},type:{$literal:'payment'},linkedOrder:{$ne:[{$ifNull:['$payment.shopOrderId',{$ifNull:['$binding._id',null]}]},null]}}}
  ];
  const filter:Document={}; if(q.type)filter.type=q.type;if(q.actor)filter.actorId=q.actor;if(q.entity)filter.entityId=q.entity;
  const range=businessRange(q.from,q.to);if(range)filter.at=range;
  const [result]=await db.collection('catalogAudit').aggregate([...catalog,{$unionWith:{coll:'orderHistory',pipeline:history}},{$unionWith:{coll:'customerSecurityAudit',pipeline:customers}},{$unionWith:{coll:'razorpayEvents',pipeline:receipts}},{$match:filter},{$sort:{at:-1,type:1,id:1}},{$facet:{items:[{$skip:(q.page-1)*q.limit},{$limit:q.limit}],count:[{$count:'value'}]}}],{maxTimeMS:10000}).toArray();
  res.json({events:result.items,total:result.count[0]?.value??0,page:q.page,limit:q.limit});
 });
 return router;
}

