import { ObjectId, type Db, type Document } from 'mongodb';
import { ApiError } from '../auth/service.js';
import { businessRange } from '../dates.js';

type CustomerQuery={page:number;limit:number;q?:string;status?:'active'|'suspended';from?:string;to?:string;sort:'date-desc'|'date-asc'|'name-asc'|'name-desc'};
const escape=(value:string)=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const projection={_id:1,name:1,email:1,role:1,isActive:1,emailVerified:1,createdAt:1};
const orderJoin:Document[]=[{$lookup:{from:'razorpayPayments',localField:'paymentReference',foreignField:'_id',as:'payment'}},
  {$set:{payment:{$first:'$payment'}}},{$lookup:{from:'razorpayRefunds',localField:'_id',foreignField:'_id',as:'refund'}},{$set:{refund:{$first:'$refund'}}},
  {$lookup:{from:'razorpayExternalRefunds',localField:'_id',foreignField:'orderId',as:'external'}},
  {$set:{captured:{$and:[{$eq:['$payment.providerStatus','captured']},{$eq:['$payment.shopOrderId','$_id']},{$eq:['$payment.amountMinor','$totalMinor']},{$eq:['$payment.currency','$currency']}]},
    refunded:{$and:[{$eq:['$refund.status','processed']},{$eq:['$refund.paymentId','$paymentReference']},{$lte:['$refund.amount','$totalMinor']}]}}},
  {$set:{validRefund:{$and:['$captured','$refunded']},externalMinor:{$cond:['$captured',
    {$sum:{$map:{input:{$filter:{input:'$external',as:'row',cond:{$eq:['$$row.status','processed']}}},as:'row',in:'$$row.amount'}}},0]}}},
  {$set:{returnedMinor:{$add:[{$cond:['$validRefund','$refund.amount',0]},'$externalMinor']}}}];
export class AdminCustomers {
  constructor(private readonly db:Db) {}
  private async customer(id:string) {
    const row=await this.db.collection('users').findOne({_id:new ObjectId(id),role:'customer'},{projection});
    if(!row)throw new ApiError(404,'Customer not found');
    return {id:String(row._id),name:row.name,email:row.email,role:row.role,isActive:row.isActive,emailVerified:row.emailVerified,createdAt:row.createdAt};
  }
  async list(query:CustomerQuery) {
    const match:Document={role:'customer'};
    if(query.status)match.isActive=query.status==='active';
    const created=businessRange(query.from,query.to);
    if(created)match.createdAt=created;
    if(query.q){const pattern=new RegExp(escape(query.q),'i');match.$or=[{name:pattern},{email:pattern},...(ObjectId.isValid(query.q)&&/^[a-f0-9]{24}$/i.test(query.q)?[{_id:new ObjectId(query.q)}]:[])];}
    const sort:Document=query.sort==='date-asc'?{createdAt:1,_id:1}:query.sort==='name-asc'?{name:1,_id:1}:query.sort==='name-desc'?{name:-1,_id:-1}:{createdAt:-1,_id:-1};
    const [result]=await this.db.collection('users').aggregate([{$match:match},{$sort:sort},{$facet:{items:[{$skip:(query.page-1)*query.limit},{$limit:query.limit},{$project:projection},
      {$lookup:{from:'orders',let:{owner:{$toString:'$_id'}},pipeline:[{$match:{$expr:{$eq:['$customerId','$$owner']}}},{$group:{_id:null,count:{$sum:1},last:{$max:'$createdAt'}}}],as:'stats'}},
      {$project:{_id:0,id:{$toString:'$_id'},name:1,email:1,role:1,isActive:1,emailVerified:1,createdAt:1,orderCount:{$ifNull:[{$first:'$stats.count'},0]},mostRecentOrder:{$first:'$stats.last'}}}],count:[{$count:'value'}]}}],{maxTimeMS:5000}).toArray();
    return {customers:result.items,total:result.count[0]?.value ?? 0,page:query.page,limit:query.limit};
  }
  async detail(id:string) {
    const customer=await this.customer(id);
    const [result]=await this.db.collection('orders').aggregate([{$match:{customerId:id}},...orderJoin,
      {$group:{_id:null,totalOrders:{$sum:1},deliveredCount:{$sum:{$cond:[{$and:[{$eq:['$status','delivered']},{$eq:['$paymentStatus','paid']}]},1,0]}},
        capturedMinor:{$sum:{$cond:['$captured','$payment.amountMinor',0]}},refundedMinor:{$sum:'$returnedMinor'},
        incompleteCount:{$sum:{$cond:[{$or:[{$and:[{$eq:['$paymentStatus','paid']},{$not:['$captured']}]},{$and:[{$eq:['$refund.status','processed']},{$not:['$validRefund']}]}]},1,0]}},
        mostRecentOrder:{$max:'$createdAt'}}}],{maxTimeMS:5000,allowDiskUse:true}).toArray();
    const stats=result ?? {totalOrders:0,deliveredCount:0,capturedMinor:0,refundedMinor:0,incompleteCount:0,mostRecentOrder:null};
    return {customer,summary:{totalOrders:stats.totalOrders,deliveredCount:stats.deliveredCount,capturedMinor:stats.capturedMinor,
      refundedMinor:stats.refundedMinor,netCapturedMinor:stats.capturedMinor-stats.refundedMinor,incompleteCount:stats.incompleteCount,mostRecentOrder:stats.mostRecentOrder ?? null}};
  }
  async activity(id:string,page:number,limit:number) {
    await this.customer(id);
    const filter={customerId:id};
    const [rows,total]=await Promise.all([this.db.collection('orders').aggregate([{$match:filter},{$sort:{createdAt:-1,_id:-1}},{$skip:(page-1)*limit},{$limit:limit},...orderJoin,
      {$project:{_id:0,id:'$_id',createdAt:1,status:1,paymentStatus:1,totalMinor:1,currency:1,
        capturedMinor:{$cond:['$captured','$payment.amountMinor',null]},refundStatus:'$refund.status',
        refundedMinor:{$cond:[{$or:['$validRefund',{$gt:['$externalMinor',0]}]},'$returnedMinor',null]},pendingMinor:{$cond:[{$eq:['$paymentStatus','pending']},'$totalMinor',null]}}}],{maxTimeMS:5000}).toArray(),
      this.db.collection('orders').countDocuments(filter,{maxTimeMS:5000})]);
    return {orders:rows,total,page,limit};
  }
  async audit(id:string,page:number,limit:number) {
    await this.customer(id);
    const filter={targetId:id};
    const [events,total]=await Promise.all([this.db.collection('customerSecurityAudit').find(filter,{projection:{_id:0,actorId:1,action:1,reason:1,previousActive:1,newActive:1,at:1},maxTimeMS:5000})
      .sort({at:-1,_id:-1}).skip((page-1)*limit).limit(limit).toArray(),this.db.collection('customerSecurityAudit').countDocuments(filter,{maxTimeMS:5000})]);
    return {events,total,page,limit};
  }
}
