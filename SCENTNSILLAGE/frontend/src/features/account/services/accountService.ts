import { apiRequest } from "@/services/apiClient";
import type { Customer } from "@/store/slices/authSlice";
export interface CustomerOrder {
  id:string; orderNumber:string; createdAt:string; status:"pending"|"confirmed"|"processing"|"shipped"|"delivered"|"cancelled";
  paymentStatus:"pending"|"paid"|"failed"|"refunded"; total:number; items:{productName:string;size?:string;quantity:number;image?:string;productSlug?:string;unitPrice?:number}[];
  trackingNumber?:string;
  shipment?:{courierName?:string;trackingUrl?:string;shippedAt?:string;deliveredAt?:string;updatedAt?:string};
  paymentMethod?:"upi_manual"|"cod"|"razorpay";
} 
export interface CustomerOrderDetail extends CustomerOrder {
  updatedAt?:string;
  paymentMethod:"upi_manual"|"cod"|"razorpay";
  paymentDetails?:{utr?:string;verificationStatus?:"not_submitted"|"pending"|"approved"|"rejected";rejectionReason?:string};
  paymentReconciliationStatus?:"not_required"|"required"|"resolved";
  paymentReconciliationReason?:string;
  codCollection?:{collectedAt:string;amount:number};
  refund?:{reference?:string;amount?:number;processedAt?:string;note?:string};
  cancellationReason?:string;cancelledAt?:string;
  subtotal:number;shippingFee:number;currency:string;
  shippingAddress:{fullName?:string;email?:string;phone?:string;address?:string;city?:string;state?:string;pincode?:string};
  items:{productName:string;size?:string;quantity:number;image?:string;productSlug?:string;unitPrice?:number}[];
  statusHistory:{status:"pending"|"confirmed"|"processing"|"shipped"|"delivered"|"cancelled";note?:string;changedAt:string;changedBy?:string}[];
  returnRequest?:CustomerReturnRequest|null;
}
export interface CustomerReturnRequest {
  _id:string; requestType:"return"|"exchange"; reason:"changed_mind"|"damaged_defective"|"wrong_item"|"other";
  condition:"sealed_unopened"|"opened_used"|"damaged_package"; description:string; status:"submitted"|"under_review"|"approved"|"rejected"|"return_shipped"|"received"|"exchange_shipped"|"completed";
  items:{orderItemIndex:number;productName:string;size?:string;quantity:number;unitPrice:number;image?:string}[];
  evidenceImages:string[]; deliveredAt:string; requestedAt:string; createdAt:string; adminNote?:string; reviewedAt?:string;
  reviewHistory?:{status:"under_review"|"approved"|"rejected";note?:string;changedAt:string;changedBy?:string}[];
  processingHistory?:{action:"received"|"refund_processed"|"exchange_dispatched"|"exchange_delivered";note?:string;changedAt:string;changedBy?:string}[];
  settlement?: { outcome?:"refund"|"exchange"; state?:"processing"|"completed"|"failed"; refundReference?:string; refundAmount?:number; shippingRefund?:number; processedAt?:string; note?:string; courierName?:string; trackingNumber?:string; trackingUrl?:string; shippedAt?:string; deliveredAt?:string; replacementItems?:{productName:string;size?:string;quantity:number;unitPrice:number}[] };
}
export interface ReturnUploadSignature { cloudName:string; apiKey:string; timestamp:number; folder:string; signature:string; }

export interface CustomerNotification {
  _id: string; orderId?: string; orderNumber?: string;
  type: "order_received" | "order_confirmed" | "order_shipped" | "order_delivered" | "order_cancelled" | "return_request_submitted" | "return_request_under_review" | "return_request_approved" | "return_request_rejected" | "return_request_received" | "return_request_refunded" | "return_exchange_shipped" | "return_exchange_delivered" | "review_request" | "review_reminder" | "review_response";
  title: string; message: string; link: string; readAt?: string; createdAt: string;
}
export const accountService = {
  orders:()=>apiRequest<{success:boolean;data:{orders:CustomerOrder[]}}>("/users/me/orders"),
  order:(id:string)=>apiRequest<{success:boolean;data:{order:CustomerOrderDetail}}>(`/users/me/orders/${encodeURIComponent(id)}`),
  cancelOrder:(id:string,reason?:string)=>apiRequest<{success:boolean;data:{order:CustomerOrderDetail}}>(`/users/me/orders/${encodeURIComponent(id)}/cancel`,{method:"POST",body:{reason}}),
  returnUploadSignature:()=>apiRequest<{success:boolean;data:ReturnUploadSignature}>("/users/me/return-uploads/signature",{method:"POST"}),
  submitReturnRequest:(id:string,payload:{requestType:"return"|"exchange";reason:"changed_mind"|"damaged_defective"|"wrong_item"|"other";condition:"sealed_unopened"|"opened_used"|"damaged_package";description:string;items:{orderItemIndex:number;quantity:number}[];evidenceImages:string[]})=>apiRequest<{success:boolean;data:{returnRequest:CustomerReturnRequest}}>(`/users/me/orders/${encodeURIComponent(id)}/return-request`,{method:"POST",body:payload}),
  notifications:()=>apiRequest<{success:boolean;data:{notifications:CustomerNotification[];unreadCount:number}}> ("/users/me/notifications"),
  markNotificationRead:(id:string)=>apiRequest<{success:boolean}>(`/users/me/notifications/${encodeURIComponent(id)}/read`,{method:"PATCH"}),
  markAllNotificationsRead:()=>apiRequest<{success:boolean}>("/users/me/notifications/read-all",{method:"PATCH"}),
  profile:()=>apiRequest<{success:boolean;data:{user:Customer}}>("/users/me"),
  updateProfile:(payload:{fullName:string;phone?:string})=>apiRequest<{success:boolean;data:{user:Customer}}>("/users/me",{method:"PATCH",body:payload})
};
