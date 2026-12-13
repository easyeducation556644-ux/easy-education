// NagorikPay checkout. Contract (public docs): https://nagorikpay.com/developers/docs
// Create:  POST /api/payment/create  (API-KEY header)  -> { status, payment_url }
// Verify:  POST /api/transaction/verify (API-KEY header) -> { status:'success', data:{ status, amount, metadata, ... } }
// Webhook: form-encoded POST, signed with HMAC-SHA256(secret, timestamp + "." + rawBody).
// Orders live in the same "ekmivoOrders" collection (field gateway:'nagorikpay') so the shared
// fulfilment, coupon and Jahaji code keeps working. The gateway creates the transaction id, so it is
// only known after payment (success redirect or webhook) and is always re-checked with /verify.
import {createHash,createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
import {getAdminServices,requireAuthenticatedUser} from '../../api/utils/firebase-admin.js';
import {httpsOrigin,minorUnits,paymentError} from './ekmivo-contract.js';
import {pricedCart,fulfilOrder,confirmForUser as confirmEkmivoForUser} from './ekmivo-orders.js';

const GATEWAY_ORIGIN='https://secure-pay.nagorikpay.com';
export const nagorikpayEnabled=()=>Boolean(process.env.NAGORIKPAY_API_KEY);

async function nagorikRequest(path,payload){
 const key=process.env.NAGORIKPAY_API_KEY;if(!key)throw paymentError('Payment service is not configured.',503);
 const response=await fetch(new URL(path,GATEWAY_ORIGIN),{method:'POST',headers:{'API-KEY':key,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(15000)});
 let data;try{data=await response.json();}catch{throw paymentError('Payment service returned an invalid response.',502);}
 return {ok:response.ok,status:response.status,data};
}
function amountText(minor){return minor%100===0?String(minor/100):(minor/100).toString();}

export async function createNagorikOrder(req){
 const {db,decodedToken:user}=await requireAuthenticatedUser(req),body=req.body||{},key=String(req.headers['idempotency-key']||'');
 if(!/^[A-Za-z0-9_.:-]{16,128}$/.test(key))throw paymentError('A stable Idempotency-Key is required.');
 const app=httpsOrigin(process.env.PUBLIC_APP_URL),mobile=String(body.metadata?.mobileNumber||'');if(!/^(?:88)?01[3-9]\d{8}$/.test(mobile))throw paymentError('A valid mobile number is required.');
 const id=createHash('sha256').update('np:'+user.uid+':'+key).digest('hex'),ref=db.collection('ekmivoOrders').doc(id),fingerprint=createHash('sha256').update(JSON.stringify({fullname:body.fullname,email:body.email,amount:body.amount,metadata:body.metadata})).digest('hex');
 const saved=await ref.get();let order=saved.exists?saved.data():null;
 if(order&&order.fingerprint!==fingerprint)throw paymentError('The cart changed. Start a new payment attempt.',409);
 if(!order){
  const cart=await pricedCart(db,body.metadata,user);if(cart.amountMinor<=0||cart.amountMinor!==minorUnits(body.amount))throw paymentError('The cart price changed. Refresh checkout.');
  const payload={cus_name:String(body.fullname||'Student').slice(0,120)||'Student',cus_email:user.email||String(body.email||''),amount:amountText(cart.amountMinor),success_url:`${app}/checkout-complete?order_id=${id}`,cancel_url:`${app}/payment-cancel?order_id=${id}`,webhook_url:`${app}/api/payment-webhook`,metadata:{order_id:id,phone:mobile}};
  order={id,gateway:'nagorikpay',userId:user.uid,userName:payload.cus_name,userEmail:user.email||'',mobileNumber:mobile,...cart,currency:'BDT',fingerprint,idempotencyKey:key,payload,status:'pending',createdAt:Date.now()};
  try{await ref.create(order);}catch(e){if(e.code!==6)throw e;order=(await ref.get()).data();if(order.fingerprint!==fingerprint)throw paymentError('The cart changed. Start a new payment attempt.',409);}
 }
 if(order.paymentUrl)return {success:true,payment_url:order.paymentUrl,order_id:id};
 const lease=randomUUID();await db.runTransaction(async tx=>{const current=(await tx.get(ref)).data();if(current.createLeaseUntil>Date.now())throw paymentError('Payment creation is in progress. Retry shortly.',409);tx.update(ref,{createLease:lease,createLeaseUntil:Date.now()+60000});});
 try{
  const {ok,data}=await nagorikRequest('/api/payment/create',order.payload);let target;try{target=new URL(data.payment_url);}catch{throw paymentError('Payment service could not start the payment. Please retry.',502);}
  if(!ok||data.status===false||target.protocol!=='https:'||target.username||target.password)throw paymentError('Payment service could not start the payment. Please retry.',502);
  await ref.update({paymentUrl:data.payment_url,createLeaseUntil:0});
  return {success:true,payment_url:data.payment_url,order_id:id};
 }finally{await db.runTransaction(async tx=>{const current=(await tx.get(ref)).data();if(current.createLease===lease)tx.update(ref,{createLeaseUntil:0});});}
}

function metadataOf(data){let m=data?.metadata;if(typeof m==='string'){try{m=JSON.parse(m);}catch{m=null;}}return m&&typeof m==='object'?m:{};}

// Asks the gateway for the real state of a payment. Returns the gateway's data object.
export async function verifyTransaction(transactionId){
 if(!/^[A-Za-z0-9_-]{4,64}$/.test(transactionId||''))throw paymentError('Invalid transaction reference.');
 const {data}=await nagorikRequest('/api/transaction/verify',{transaction_id:transactionId});
 if(data?.status!=='success'||!data.data)throw paymentError('Payment could not be confirmed yet.',409);
 return data.data;
}

async function confirmNagorik(db,orderId,userId,transactionId){
 if(!/^[a-f0-9]{64}$/.test(orderId||''))throw paymentError('Invalid order.');
 const ref=db.collection('ekmivoOrders').doc(orderId),snapshot=await ref.get();if(!snapshot.exists)throw paymentError('Order not found.',404);let order=snapshot.data();
 if(userId&&order.userId!==userId)throw paymentError('This order belongs to another account.',403);
 const txn=String(transactionId||order.invoiceId||'');
 if(!txn)throw paymentError('Waiting for the payment confirmation. Retry shortly.',409);
 if(order.status!=='fulfilled'){
  const data=await verifyTransaction(txn);
  if(data.status!=='completed')throw paymentError(`Payment is ${data.status==='pending'?'PENDING':'unconfirmed'}.`,409);
  if(metadataOf(data).order_id!==order.id||Math.round(Number(data.amount)*100)!==order.amountMinor||(data.currency&&data.currency!=='BDT'))throw paymentError('Payment amount, currency or reference does not match this order.',409);
  if(!order.invoiceId){
   const other=await db.collection('ekmivoOrders').where('invoiceId','==',txn).limit(1).get();if(!other.empty&&other.docs[0].id!==order.id)throw paymentError('This payment belongs to another order.',409);
   await ref.update({invoiceId:txn,gatewayMethod:String(data.payment_method||'').slice(0,40),methodTransactionId:String(data.method_transaction_id||'').slice(0,60)});order={...order,invoiceId:txn};
  }else if(order.invoiceId!==txn)throw paymentError('Payment does not match this order.',409);
 }
 return fulfilOrder(db,ref,order,'NagorikPay');
}

// Called from /api/process-enrollment and /api/verify-payment after the customer returns.
export async function confirmPaymentForUser(req){
 const orderId=req.body?.order_id;
 if(/^[a-f0-9]{64}$/.test(orderId||'')){
  const {db,decodedToken}=await requireAuthenticatedUser(req),snap=await db.collection('ekmivoOrders').doc(orderId).get();
  if(snap.exists&&snap.data().gateway==='nagorikpay')return confirmNagorik(db,orderId,decodedToken.uid,req.body?.transaction_id);
 }
 return confirmEkmivoForUser(req);
}

export function verifyNagorikWebhook(raw,headers){
 const secret=process.env.NAGORIKPAY_WEBHOOK_SECRET||process.env.NAGORIKPAY_API_KEY;if(!secret)throw paymentError('Webhook is not configured.',503);
 const timestamp=String(headers['x-nagorikpay-timestamp']||''),given=String(headers['x-nagorikpay-signature']||'');
 if(!/^\d+$/.test(timestamp)||Math.abs(Date.now()/1000-Number(timestamp))>300||!/^sha256=[a-f0-9]{64}$/.test(given))throw paymentError('Invalid webhook signature.',401);
 const expected=Buffer.from(createHmac('sha256',secret).update(timestamp+'.').update(raw).digest('hex')),actual=Buffer.from(given.slice(7));
 if(expected.length!==actual.length||!timingSafeEqual(expected,actual))throw paymentError('Invalid webhook signature.',401);
 const fields=new URLSearchParams(raw.toString('utf8'));return {transactionId:fields.get('transactionId')||'',status:fields.get('status')||''};
}

// The payload carries no order reference, so the transaction is looked up at the gateway and its metadata names the order.
export async function confirmNagorikEvent(event){
 if(event.status!=='completed')return;
 const {db}=getAdminServices(),data=await verifyTransaction(event.transactionId),orderId=metadataOf(data).order_id;
 if(!/^[a-f0-9]{64}$/.test(orderId||''))throw paymentError('Order mapping unavailable.',409);
 await confirmNagorik(db,orderId,null,event.transactionId);
}
