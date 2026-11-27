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
}
export interface CustomerNotification {
  _id: string; orderId: string; orderNumber: string;
  type: "order_received" | "order_confirmed" | "order_shipped" | "order_delivered" | "order_cancelled";
  title: string; message: string; link: string; readAt?: string; createdAt: string;
}
export const accountService = {
  orders:()=>apiRequest<{success:boolean;data:{orders:CustomerOrder[]}}>("/users/me/orders"),
  order:(id:string)=>apiRequest<{success:boolean;data:{order:CustomerOrderDetail}}>(`/users/me/orders/${encodeURIComponent(id)}`),
  cancelOrder:(id:string,reason?:string)=>apiRequest<{success:boolean;data:{order:CustomerOrderDetail}}>(`/users/me/orders/${encodeURIComponent(id)}/cancel`,{method:"POST",body:{reason}}),
  notifications:()=>apiRequest<{success:boolean;data:{notifications:CustomerNotification[];unreadCount:number}}> ("/users/me/notifications"),
  markNotificationRead:(id:string)=>apiRequest<{success:boolean}>(`/users/me/notifications/${encodeURIComponent(id)}/read`,{method:"PATCH"}),
  markAllNotificationsRead:()=>apiRequest<{success:boolean}>("/users/me/notifications/read-all",{method:"PATCH"}),
  profile:()=>apiRequest<{success:boolean;data:{user:Customer}}>("/users/me"),
  updateProfile:(payload:{fullName:string;phone?:string})=>apiRequest<{success:boolean;data:{user:Customer}}>("/users/me",{method:"PATCH",body:payload})
};
