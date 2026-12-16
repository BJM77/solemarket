
'use client';

import { useState, useEffect, useTransition } from 'react';
import { useUser } from '@/firebase';
import { db } from '@/lib/firebase/config';
import { collection, query, where, orderBy, onSnapshot, addDoc, serverTimestamp, getDocs } from 'firebase/firestore';
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
    Package,
    Truck,
    CheckCircle2,
    MessageSquare,
    ExternalLink,
    Loader2,
    MapPin,
    Clock,
    MoreHorizontal,
    Printer,
    Search
} from 'lucide-react';
import { formatPrice } from "@/lib/utils/format";
import Image from 'next/image';
import { format } from 'date-fns';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { updateOrderStatus } from '@/app/actions/marketplace/order';
import { cancelUnpaidOrder, markOrderCollected, markOrderPaid } from '@/app/actions/marketplace/order-payments';
import { getCurrentUserIdToken } from '@/lib/firebase/auth';
import { useRouter } from 'next/navigation';
import { HoldCountdown } from '@/components/checkout/HoldCountdown';
import { isActiveHoldOrder } from '@/lib/checkout/holds';
import { SELLER_REQUEST_LABEL, effectiveRequestStatus } from '@/lib/checkout/requests';
import { SellerRequestActions } from './SellerRequestActions';
import { BlockBuyerButton } from './BlockBuyerButton';
import { getBuyerHistoryAction } from '@/app/actions/marketplace/buyer-blocks';
import { formatAuMobile, smsHref, telHref } from '@/lib/checkout/blocks';
import { Phone } from 'lucide-react';
import { getMySuperSellerStatusAction } from '@/app/actions/seller/super-seller';
import { gstInclusiveBreakdown } from '@/lib/super-seller/gst';

export function SellerOrders({ limit }: { limit?: number }) {
    const { user } = useUser();
    const { toast } = useToast();
    const router = useRouter();
    const [orders, setOrders] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [isPending, startTransition] = useTransition();
    const [gstRegistered, setGstRegistered] = useState(false);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            const idToken = await getCurrentUserIdToken();
            if (!idToken) return;
            const r = await getMySuperSellerStatusAction(idToken);
            if (!cancelled && r.success) setGstRegistered(r.status.gstRegistered);
        })();
        return () => { cancelled = true; };
    }, [user?.uid]);
    const [selectedOrder, setSelectedOrder] = useState<any>(null);
    const [trackingCarrier, setTrackingCarrier] = useState('');
    const [trackingNumber, setTrackingNumber] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    // Buyer's past outcomes across the site (counts only), for requests.
    const [buyerHistory, setBuyerHistory] = useState<Record<string, { label: string }>>({});
    const historyKey = orders.filter((o) => o.type === 'order' && o.stockMode === 'request').map((o) => o.id).slice(0, 60).join(',');
    useEffect(() => {
        if (!historyKey) return;
        let cancelled = false;
        (async () => {
            const idToken = await getCurrentUserIdToken();
            if (!idToken) return;
            const r = await getBuyerHistoryAction(idToken, historyKey.split(','));
            if (!cancelled && r.success) setBuyerHistory(r.history);
        })().catch(() => {});
        return () => { cancelled = true; };
    }, [historyKey]);

    useEffect(() => {
        if (!user?.uid) return;

        // Fetch Orders
        const ordersQ = query(
            collection(db, 'orders'),
            where('sellerId', '==', user.uid),
            orderBy('createdAt', 'desc')
        );

        // Fetch Guest Enquiries
        const enquiriesQ = query(
            collection(db, 'guest_enquiries'),
            where('sellerId', '==', user.uid),
            orderBy('createdAt', 'desc')
        );

        let ordersUnsubscribe: () => void;
        let enquiriesUnsubscribe: () => void;

        const syncData = () => {
            getDocs(ordersQ).then(ordersSnap => {
                const fetchedOrders = ordersSnap.docs.map(doc => ({
                    id: doc.id,
                    ...doc.data(),
                    type: 'order',
                    createdAt: doc.data().createdAt?.toDate() || new Date()
                }));

                getDocs(enquiriesQ).then(enquiriesSnap => {
                    const fetchedEnquiries = enquiriesSnap.docs.map(doc => ({
                        id: doc.id,
                        ...doc.data(),
                        type: 'guest_enquiry',
                        createdAt: doc.data().createdAt ? new Date(doc.data().createdAt as string) : new Date()
                    }));

                    let combined = [...fetchedOrders, ...fetchedEnquiries].sort((a, b) => 
                        b.createdAt.getTime() - a.createdAt.getTime()
                    );

                    if (limit) {
                        combined = combined.slice(0, limit);
                    }

                    setOrders(combined);
                    setLoading(false);
                });
            });
        };

        // Real-time listener for orders
        ordersUnsubscribe = onSnapshot(ordersQ, () => syncData());
        // Real-time listener for enquiries
        enquiriesUnsubscribe = onSnapshot(enquiriesQ, () => syncData());

        return () => {
            if (ordersUnsubscribe) ordersUnsubscribe();
            if (enquiriesUnsubscribe) enquiriesUnsubscribe();
        };
    }, [user?.uid, limit]);

    const handleUpdateStatus = (orderId: string, status: string, tracking?: { carrier: string, trackingNumber: string }) => {
        startTransition(async () => {
            const idToken = await getCurrentUserIdToken();
            if (!idToken) return;

            const result = await updateOrderStatus(idToken, orderId, status, tracking);
            if (result.success) {
                toast({ title: "Status Updated", description: result.message });
                setSelectedOrder(null);
                setTrackingCarrier('');
                setTrackingNumber('');
            } else {
                toast({ title: "Error", description: result.message, variant: "destructive" });
            }
        });
    };

    const handlePaymentAction = (orderId: string, action: 'paid' | 'collected' | 'cancel') => {
        if (action === 'cancel' && !confirm('Cancel this unpaid order and re-list the items?')) return;
        startTransition(async () => {
            const idToken = await getCurrentUserIdToken();
            if (!idToken) return;
            const fn = action === 'paid' ? markOrderPaid : action === 'collected' ? markOrderCollected : cancelUnpaidOrder;
            const result = await fn(idToken, orderId);
            if (result.success) {
                toast({ title: action === 'paid' ? 'Marked as paid' : action === 'collected' ? 'Marked as collected' : 'Order cancelled' });
            } else {
                toast({ title: 'Error', description: result.error, variant: 'destructive' });
            }
        });
    };

    const handleStartChat = async (order: any) => {
        if (!user) return;

        // Find if conversation already exists
        const q = query(
            collection(db, 'conversations'),
            where('participantIds', 'array-contains', user.uid),
            where('orderContext.id', '==', order.id)
        );

        const snapshot = await getDocs(q);
        if (!snapshot.empty) {
            router.push(`/messages/${snapshot.docs[0].id}`);
            return;
        }

        // Create new conversation
        try {
            const conversationData = {
                participantIds: [user.uid, order.buyerId],
                participants: {
                    [user.uid]: {
                        displayName: user.displayName || 'Seller',
                        photoURL: user.photoURL || ''
                    },
                    [order.buyerId]: {
                        displayName: order.buyerName || 'Buyer',
                        photoURL: ''
                    }
                },
                lastMessage: {
                    text: `Hello, I'm the seller for your order ${order.id}.`,
                    senderId: user.uid,
                    timestamp: serverTimestamp()
                },
                orderContext: {
                    id: order.id,
                    status: order.status,
                    total: order.totalAmount
                },
                createdAt: serverTimestamp()
            };

            const docRef = await addDoc(collection(db, 'conversations'), conversationData);

            // Add first message
            await addDoc(collection(docRef, 'messages'), {
                senderId: user.uid,
                text: conversationData.lastMessage.text,
                timestamp: serverTimestamp()
            });

            router.push(`/messages/${docRef.id}`);
        } catch (error) {
            console.error("Failed to start chat:", error);
            toast({ title: "Error", description: "Failed to start conversation.", variant: "destructive" });
        }
    };

    const isReq = (o: any) => o?.stockMode === 'request';
    const filteredOrders = orders.filter(order => {
        if (statusFilter === 'all') return true;
        // "requests" = waiting on you (pending) or on the buyer (countered), with lazy expiry.
        if (statusFilter === 'requests') return isReq(order) && ['pending', 'countered'].includes(effectiveRequestStatus(order));
        return order.status === statusFilter;
    });
    const openRequestCount = orders.filter(o => isReq(o) && effectiveRequestStatus(o) === 'pending').length;

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center py-20 bg-slate-50/50 rounded-3xl border-2 border-dashed border-slate-200">
                <Loader2 className="h-10 w-10 animate-spin text-primary/40 mb-4" />
                <p className="text-muted-foreground font-medium">Synchronizing Secure Ledger...</p>
            </div>
        );
    }

    return (
        <div className="space-y-8">
            {/* Filter Hub */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center gap-2 overflow-x-auto pb-2 md:pb-0 scrollbar-hide">
                    {['all', 'requests', 'awaiting_payment', 'paid', 'processing', 'shipped', 'delivered', 'cancelled'].map((status) => (
                        <Button
                            key={status}
                            variant={statusFilter === status ? 'default' : 'outline'}
                            size="sm"
                            onClick={() => setStatusFilter(status)}
                            className="capitalize rounded-full font-bold px-5"
                            data-testid={`seller-orders-filter-${status}`}
                        >
                            {status === 'awaiting_payment' ? 'accepted / unpaid' : status}
                            {status === 'requests' && openRequestCount > 0 ? ` (${openRequestCount})` : ''}
                        </Button>
                    ))}
                </div>
                <div className="relative group">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground group-hover:text-primary transition-colors" />
                    <Input
                        placeholder="Search orders..."
                        className="pl-10 w-full md:w-64 bg-white border-slate-200 rounded-full focus:ring-primary shadow-sm"
                    />
                </div>
            </div>

            {filteredOrders.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-24 bg-white rounded-3xl border shadow-sm text-center px-6">
                    <div className="w-20 h-20 bg-slate-50 rounded-full flex items-center justify-center mb-6">
                        <Package className="h-10 w-10 text-foreground" />
                    </div>
                    <h3 className="text-xl font-bold text-slate-900 mb-2">No Active Orders</h3>
                    <p className="text-slate-500 max-w-xs">When customers purchase your items, they will appear here for management and fulfillment.</p>
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-6">
                    {filteredOrders.map((order) => (
                        <Card key={order.id} data-testid={`seller-order-${order.id}`} className="border-none shadow-premium hover:shadow-premium-hover transition-all duration-300 rounded-2xl overflow-hidden bg-white">
                            <div className="flex flex-col lg:flex-row">
                                {/* Left Side: Order Info */}
                                <div className="flex-1 p-6">
                                    <div className="flex items-start justify-between mb-6">
                                        <div className="space-y-1">
                                            <div className="flex items-center gap-3">
                                                <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                                                    {order.type === 'guest_enquiry' ? 'Enquiry ID' : 'Order ID'}
                                                </p>
                                                <Badge variant="outline" className="font-mono text-[10px] bg-slate-50 border-slate-200 text-slate-600 rounded-md">
                                                    #{order.id.slice(-8).toUpperCase()}
                                                </Badge>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                                                <p className="text-sm font-bold text-slate-600">
                                                    {format(order.createdAt, 'MMM d, yyyy · h:mm a')}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex flex-col items-end gap-2">
                                            <Badge
                                                className={cn(
                                                    "px-4 py-1.5 rounded-full font-black text-[10px] uppercase tracking-tighter border-none",
                                                    order.type === 'guest_enquiry' ? "bg-orange-100 text-orange-700" :
                                                    order.status === 'processing' ? "bg-amber-100 text-amber-700" :
                                                    order.status === 'shipped' ? "bg-orange-100 text-orange-700" :
                                                    order.status === 'delivered' ? "bg-emerald-100 text-emerald-700" :
                                                    "bg-slate-100 text-slate-700"
                                                )}
                                            >
                                                {order.type === 'guest_enquiry' ? 'Guest Enquiry' : isReq(order) ? `${order.requestType === 'offer' ? 'Offer · ' : ''}${SELLER_REQUEST_LABEL[effectiveRequestStatus(order)]}` : order.status}
                                            </Badge>
                                            {order.type === 'guest_enquiry' && (
                                                <p className="text-[10px] font-bold text-orange-700 animate-pulse uppercase tracking-wider">New Transmission</p>
                                            )}
                                        </div>
                                    </div>

                                    <div className="space-y-4">
                                        {order.type === 'guest_enquiry' ? (
                                            <div className="bg-slate-50 p-4 rounded-xl border border-slate-100">
                                                <p className="text-[10px] font-black uppercase text-muted-foreground mb-2">Message Transmission</p>
                                                <p className="text-sm font-medium text-slate-700 italic">"{order.message}"</p>
                                            </div>
                                        ) : order.items?.map((item: any) => (
                                            <div key={item.id} className="flex items-center gap-4 group">
                                                <div className="relative shrink-0 w-14 h-14 rounded-xl overflow-hidden bg-slate-100 border border-slate-100">
                                                    <Image src={item.image} alt={item.title} fill className="object-cover" />
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <p className="font-bold text-slate-900 truncate">{item.title}</p>
                                                    <p className="text-xs text-slate-500 font-medium">Qty: {item.quantity} · ${formatPrice(item.price)} ea</p>
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    <div className="mt-8 pt-6 border-t border-slate-50 flex flex-wrap gap-6 items-center">
                                        <div className="space-y-1">
                                            <p className="text-[9px] font-black uppercase text-muted-foreground tracking-wider">
                                                {order.type === 'guest_enquiry' ? 'Enquirer Details' : 'Buyer Instance'}
                                            </p>
                                            <div className="flex items-center gap-2">
                                                <div className="w-6 h-6 rounded-full bg-card flex items-center justify-center text-[10px] text-foreground font-bold">
                                                    {order.name?.[0] || order.buyerName?.[0] || 'U'}
                                                </div>
                                                <p className="text-xs font-bold text-slate-700">{order.name || order.buyerName}</p>
                                                {order.type === 'guest_enquiry' && (
                                                    <span className="text-[10px] text-muted-foreground font-medium">({order.email})</span>
                                                )}
                                                {order.isGuest && (
                                                    <Badge variant="outline" className="text-[9px] uppercase font-black">Guest</Badge>
                                                )}
                                            </div>
                                            {order.type === 'order' && telHref(order.buyerPhone) && (
                                                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs" data-testid="guest-buyer-contact">
                                                    <a href={telHref(order.buyerPhone)!} className="font-medium text-slate-700 underline" data-testid="buyer-call">{formatAuMobile(order.buyerPhone)}</a>
                                                    <a href={smsHref(order.buyerPhone)!} className="font-medium text-slate-700 underline" data-testid="buyer-sms">Text</a>
                                                </div>
                                            )}
                                            {buyerHistory[order.id] && (
                                                <p className="text-[11px] text-slate-500" data-testid="buyer-history">Past requests on Benched: {buyerHistory[order.id].label}</p>
                                            )}
                                        </div>
                                        <div className="space-y-1">
                                            <p className="text-[9px] font-black uppercase text-muted-foreground tracking-wider">Channel</p>
                                            <div className="flex items-center gap-2">
                                                {order.type === 'guest_enquiry' ? (
                                                    <MessageSquare className="h-3.5 w-3.5 text-orange-700" />
                                                ) : order.shippingMethod === 'shipping' ? (
                                                    <Truck className="h-3.5 w-3.5 text-slate-600" />
                                                ) : (
                                                    <MapPin className="h-3.5 w-3.5 text-slate-600" />
                                                )}
                                                <p className="text-xs font-bold text-slate-700 capitalize">
                                                    {order.type === 'guest_enquiry' ? 'Guest Enquiry' : order.shippingMethod}
                                                </p>
                                            </div>
                                        </div>
                                        {order.totalAmount && (
                                            <div className="space-y-1 ml-auto text-right">
                                                <p className="text-[9px] font-black uppercase text-muted-foreground tracking-wider">Total</p>
                                                <p className="text-lg font-black text-slate-900">${formatPrice(order.totalAmount)}</p>
                                                {gstRegistered && ['paid', 'completed'].includes(order.status) && (() => {
                                                    const br = gstInclusiveBreakdown(Number(order.totalAmount) || 0);
                                                    return (
                                                        <p className="text-[10px] text-muted-foreground">
                                                            inc GST ${formatPrice(br.incGst)} · GST ${formatPrice(br.gst)} · ex GST ${formatPrice(br.exGst)}
                                                        </p>
                                                    );
                                                })()}
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Right Side: Actions Tab */}
                                <div className="w-full lg:w-72 bg-slate-50/50 border-l border-slate-100 p-6 flex flex-col gap-3">
                                    <p className="text-[10px] font-black uppercase text-muted-foreground mb-2">Operational Controls</p>

                                    {order.type === 'guest_enquiry' ? (
                                        <Button
                                            className="w-full font-bold rounded-xl gap-2 bg-primary hover:bg-primary/90 text-primary-foreground py-6"
                                            asChild
                                        >
                                            <a href={`mailto:${order.email}?subject=Re: Enquiry for ${order.productTitle}`}>
                                                <MessageSquare className="h-4 w-4" />
                                                Reply via Email
                                            </a>
                                        </Button>
                                    ) : (
                                        <>
                                            {isReq(order) && <SellerRequestActions order={order} />}
                                            {order.status === 'awaiting_payment' && !isReq(order) && (
                                                <div className="space-y-2" data-testid="seller-payment-actions">
                                                    <p className="text-xs text-slate-500">
                                                        {order.paymentMethod === 'cash' ? 'Cash on pickup (Perth).' : 'PayID transfer to you.'} Ref <span className="font-mono font-bold">{order.paymentReference || order.payIdReference}</span>
                                                    </p>
                                                    {order.stockMode === 'hold' && (
                                                        isActiveHoldOrder(order)
                                                            ? <HoldCountdown expiresAt={order.holdExpiresAt} label="Held for buyer" className="p-2" />
                                                            : <p className="text-xs font-bold text-rose-600">The 30-minute hold has ended and the item is back on sale. If the money arrived, you can still mark it paid while the item is free.</p>
                                                    )}
                                                    {order.paymentMethod !== 'cash' && (
                                                        <Button className="w-full min-h-11 font-bold rounded-xl" disabled={isPending} onClick={() => handlePaymentAction(order.id, 'paid')} data-testid="seller-mark-paid">
                                                            Mark as paid
                                                        </Button>
                                                    )}
                                                    {order.shippingMethod === 'pickup' && (
                                                        <Button variant={order.paymentMethod === 'cash' ? 'default' : 'outline'} className="w-full min-h-11 font-bold rounded-xl" disabled={isPending} onClick={() => handlePaymentAction(order.id, 'collected')}>
                                                            {order.paymentMethod === 'cash' ? 'Mark collected (cash received)' : 'Mark collected'}
                                                        </Button>
                                                    )}
                                                    <Button variant="ghost" className="w-full min-h-11 text-slate-500" disabled={isPending} onClick={() => handlePaymentAction(order.id, 'cancel')}>
                                                        Cancel &amp; re-list
                                                    </Button>
                                                </div>
                                            )}
                                            {order.status === 'cancelled' && order.stockMode === 'hold' && order.cancelReason === 'payment_timeout' && (
                                                <div className="space-y-2">
                                                    <p className="text-xs text-slate-500">Hold expired before payment was confirmed. Ref <span className="font-mono font-bold">{order.paymentReference}</span></p>
                                                    <Button variant="outline" className="w-full min-h-11 font-bold rounded-xl" disabled={isPending} onClick={() => handlePaymentAction(order.id, 'paid')}>
                                                        Payment arrived late: mark as paid
                                                    </Button>
                                                </div>
                                            )}
                                            {order.status === 'paid' && order.shippingMethod === 'pickup' && (
                                                <Button className="w-full min-h-11 font-bold rounded-xl" disabled={isPending} onClick={() => handlePaymentAction(order.id, 'collected')}>
                                                    Mark collected
                                                </Button>
                                            )}
                                            {['processing', 'paid'].includes(order.status) && order.shippingMethod !== 'pickup' && (
                                                <Dialog open={selectedOrder === order.id} onOpenChange={(o) => setSelectedOrder(o ? order.id : null)}>
                                                    <DialogTrigger asChild>
                                                        <Button className="w-full font-bold rounded-xl gap-2 bg-card hover:bg-background text-foreground py-6">
                                                            <Truck className="h-4 w-4" />
                                                            Initialize Shipment
                                                        </Button>
                                                    </DialogTrigger>
                                                    <DialogContent className="rounded-3xl border-none shadow-2xl">
                                                        <DialogHeader>
                                                            <DialogTitle className="text-2xl font-black">Shipment Deployment</DialogTitle>
                                                            <DialogDescription className="font-medium">
                                                                Enter tracking parameters for Order #{order.id.slice(-8).toUpperCase()}.
                                                            </DialogDescription>
                                                        </DialogHeader>
                                                        <div className="space-y-6 py-4">
                                                            <div className="space-y-2">
                                                                <Label className="text-xs font-bold uppercase text-muted-foreground">Carrier Authority</Label>
                                                                <Input
                                                                    placeholder="e.g. FedEx, UPS, Australia Post"
                                                                    value={trackingCarrier}
                                                                    onChange={(e) => setTrackingCarrier(e.target.value)}
                                                                    className="rounded-xl border-slate-200 h-12 font-bold"
                                                                />
                                                            </div>
                                                            <div className="space-y-2">
                                                                <Label className="text-xs font-bold uppercase text-muted-foreground">Tracking Serial</Label>
                                                                <Input
                                                                    placeholder="Enter tracking number"
                                                                    value={trackingNumber}
                                                                    onChange={(e) => setTrackingNumber(e.target.value)}
                                                                    className="rounded-xl border-slate-200 h-12 font-bold"
                                                                />
                                                            </div>
                                                        </div>
                                                        <DialogFooter className="gap-2 sm:gap-0">
                                                            <Button variant="outline" className="rounded-xl font-bold h-12" onClick={() => setSelectedOrder(null)}>Abort</Button>
                                                            <Button
                                                                className="rounded-xl font-bold h-12 flex-1"
                                                                onClick={() => handleUpdateStatus(order.id, 'shipped', { carrier: trackingCarrier, trackingNumber: trackingNumber })}
                                                                disabled={isPending || !trackingCarrier || !trackingNumber}
                                                            >
                                                                {isPending ? <Loader2 className="animate-spin" /> : "Deploy Tracking"}
                                                            </Button>
                                                        </DialogFooter>
                                                    </DialogContent>
                                                </Dialog>
                                            )}

                                            {order.status === 'shipped' && (
                                                <Button
                                                    variant="outline"
                                                    className="w-full font-bold rounded-xl gap-2 border-emerald-200 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 py-6"
                                                    onClick={() => handleUpdateStatus(order.id, 'delivered')}
                                                    disabled={isPending}
                                                >
                                                    <CheckCircle2 className="h-4 w-4" />
                                                    Confirm Delivery
                                                </Button>
                                            )}

                                            {telHref(order.buyerPhone) && (
                                                <div className="grid grid-cols-2 gap-2">
                                                    <Button variant="outline" className="w-full font-bold rounded-xl gap-2 hover:bg-white min-h-11" asChild>
                                                        <a href={telHref(order.buyerPhone)!}><Phone className="h-4 w-4" /> Call</a>
                                                    </Button>
                                                    <Button variant="outline" className="w-full font-bold rounded-xl gap-2 hover:bg-white min-h-11" asChild>
                                                        <a href={smsHref(order.buyerPhone)!}><MessageSquare className="h-4 w-4" /> Text</a>
                                                    </Button>
                                                </div>
                                            )}
                                            {order.isGuest || !order.buyerId ? null : (
                                            <Button
                                                variant="outline"
                                                className="w-full font-bold rounded-xl gap-2 hover:bg-white py-6"
                                                onClick={() => handleStartChat(order)}
                                            >
                                                <MessageSquare className="h-4 w-4" />
                                                Inquire Buyer
                                            </Button>
                                            )}

                                            {(order.buyerPhone || order.buyerId) && order.buyerId !== user?.uid && <BlockBuyerButton order={order} />}

                                            <Button variant="ghost" className="w-full font-bold rounded-xl gap-2 text-muted-foreground hover:text-slate-900">
                                                <Printer className="h-4 w-4" />
                                                Print Index Card
                                            </Button>

                                            {order.status === 'processing' && (
                                                <Button
                                                    variant="ghost"
                                                    className="w-full font-bold rounded-xl gap-2 text-muted-foreground hover:text-rose-600 mt-auto opacity-50 hover:opacity-100"
                                                    onClick={() => handleUpdateStatus(order.id, 'cancelled')}
                                                    disabled={isPending}
                                                >
                                                    Terminate Order
                                                </Button>
                                            )}
                                        </>
                                    )}
                                </div>
                            </div>
                        </Card>
                    ))}
                </div>
            )}
        </div>
    );
}

function cn(...inputs: any[]) {
    return inputs.filter(Boolean).join(' ');
}
