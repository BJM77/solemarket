'use client';

import { useEffect, useState } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { getProductsForBulkEdit, bulkUpdateProducts } from '@/app/admin/bulk-editor/actions';
import { getIdTokenLazy } from '@/lib/firebase/lazy';
import type { Product } from '@/lib/types';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { Checkbox } from '@/components/ui/checkbox';
import Image from 'next/image';
import { Badge } from '@/components/ui/badge';
import { format } from 'date-fns';
import { Button } from '@/components/ui/button';
import { ArrowRightLeft, Loader2 } from 'lucide-react';
import { TransferListingsModal } from '@/components/admin/TransferListingsModal';
import { ShareStackCollageModal } from '@/components/products/ShareStackCollageModal';
import { Share2 } from 'lucide-react';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { formatPrice } from "@/lib/utils/format";
import { Input } from '@/components/ui/input';
import { getCurrentUserIdToken } from '@/lib/firebase/auth';
import { safeDate } from '@/lib/date-utils';
import { useDoc, useMemoFirebase, useFirebase } from '@/firebase';
import { doc } from 'firebase/firestore';
import { 
    DEFAULT_CATEGORIES, 
    DEFAULT_SUB_CATEGORIES, 
    DEFAULT_CONDITIONS,
    CATEGORY_SNEAKERS,
    CATEGORY_ACCESSORIES,
    CATEGORY_TRADING_CARDS,
    CATEGORY_GENERAL
} from '@/lib/constants/marketplace';
import { withoutTcgValues } from '@/lib/tcg-listings';

const STATUS_OPTIONS = ['available', 'sold', 'draft'];

interface BulkEditorProps {
    isAdmin?: boolean;
    sellerId?: string;
    title?: string;
    description?: string;
}

export default function BulkEditor({ isAdmin = false, sellerId, title = "Bulk Editor", description = "Manage multiple listings efficiently." }: BulkEditorProps) {
    const { toast } = useToast();
    const { firestore } = useFirebase();
    const [products, setProducts] = useState<Product[]>([]);
    const [loading, setLoading] = useState(true);
    const [showTransferModal, setShowTransferModal] = useState(false);
    const [showCollageModal, setShowCollageModal] = useState(false);
    const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(new Set());
    const [isUpdating, setIsUpdating] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);

    // Bulk action states
    const [newPrice, setNewPrice] = useState<string>('');
    const [newCondition, setNewCondition] = useState<string>('');
    const [newStatus, setNewStatus] = useState<string>('');
    const [newCategory, setNewCategory] = useState<string>('');
    const [newSubCategory, setNewSubCategory] = useState<string>('');

    // Fetch marketplace options using existing hook logic pattern
    const optionsRef = useMemoFirebase(() => firestore ? doc(firestore, 'settings', 'marketplace_options') : null, [firestore]);
    const { data: marketplaceOptions } = useDoc<any>(optionsRef);

    const CATEGORIES_OPTIONS: string[] = marketplaceOptions?.categories || DEFAULT_CATEGORIES;
    const CONDITION_OPTIONS: string[] = marketplaceOptions?.conditions || DEFAULT_CONDITIONS;
    const SUB_CATEGORIES: Record<string, string[]> = {
        [CATEGORY_TRADING_CARDS]: withoutTcgValues(marketplaceOptions?.subCategories?.collector_cards || DEFAULT_SUB_CATEGORIES[CATEGORY_TRADING_CARDS]),
        [CATEGORY_SNEAKERS]: marketplaceOptions?.subCategories?.sneakers || DEFAULT_SUB_CATEGORIES[CATEGORY_SNEAKERS],
        [CATEGORY_ACCESSORIES]: marketplaceOptions?.subCategories?.accessories || DEFAULT_SUB_CATEGORIES[CATEGORY_ACCESSORIES],
        [CATEGORY_GENERAL]: marketplaceOptions?.subCategories?.general || DEFAULT_SUB_CATEGORIES[CATEGORY_GENERAL]
    };

    useEffect(() => {
        async function fetchProducts() {
            setLoading(true);
            try {
                // If not admin and no sellerId provided (shouldn't happen in valid implementation), define behavior.
                // logic handled in action: if sellerId passed, filters by it.
                const fetchedProducts = await getProductsForBulkEdit((await getIdTokenLazy()) || '', sellerId);
                setProducts(fetchedProducts as Product[]);
            } catch (error) {
                console.error("Failed to fetch products", error);
                toast({ title: "Error", description: "Failed to load products", variant: "destructive" });
            } finally {
                setLoading(false);
            }
        }
        fetchProducts();
    }, [toast, sellerId]);

    const handleSelectProduct = (productId: string, isSelected: boolean) => {
        setSelectedProductIds(prev => {
            const newSelection = new Set(prev);
            if (isSelected) {
                newSelection.add(productId);
            } else {
                newSelection.delete(productId);
            }
            return newSelection;
        });
    };

    const handleSelectAll = (isSelected: boolean) => {
        if (isSelected) {
            const allProductIds = new Set(products.map(p => p.id));
            setSelectedProductIds(allProductIds);
        } else {
            setSelectedProductIds(new Set());
        }
    };

    const handleApplyChanges = async () => {
        if (selectedProductIds.size === 0) return;

        setIsUpdating(true);
        try {
            const idToken = await getCurrentUserIdToken();
            if (!idToken) {
                toast({ title: "Auth Error", description: "Please sign in again.", variant: "destructive" });
                return;
            }

            const updates: any = {};
            if (newPrice) updates.price = parseFloat(newPrice);
            if (newCondition) updates.condition = newCondition;
            if (newStatus) updates.status = newStatus;
            if (newCategory) updates.category = newCategory;
            if (newSubCategory) updates.subCategory = newSubCategory;

            if (Object.keys(updates).length === 0) {
                toast({ title: "No changes", description: "Select at least one field to update." });
                return;
            }

            const result = await bulkUpdateProducts(Array.from(selectedProductIds), updates, idToken);

            if (result.success) {
                toast({
                    title: "Success",
                    description: result.message,
                });
                // Refetch products
                const fetchedProducts = await getProductsForBulkEdit((await getIdTokenLazy()) || '', sellerId);
                setProducts(fetchedProducts as Product[]);
                setSelectedProductIds(new Set());
                setNewPrice('');
                setNewCondition('');
                setNewStatus('');
                setNewCategory('');
                setNewSubCategory('');
            } else {
                toast({
                    variant: "destructive",
                    title: "Error",
                    description: result.message,
                });
            }
        } catch (e) {
            console.error(e);
            toast({ title: "Error", description: "Failed to update.", variant: "destructive" });
        } finally {
            setIsUpdating(false);
        }
    };

    if (loading) {
        return <div className="p-8 flex justify-center"><Loader2 className="animate-spin h-8 w-8" /></div>;
    }

    return (
        <div className="container py-8 space-y-6">
            <PageHeader
                title={title}
                description={description}
            />

            <div className="bg-white p-4 rounded-lg border shadow-sm space-y-4">
                <div className="flex flex-wrap items-end gap-4">
                    <div className="grid gap-1.5 w-full sm:w-auto">
                        <label className="text-xs font-semibold uppercase text-muted-foreground">Category</label>
                        <Select value={newCategory} onValueChange={(val) => { setNewCategory(val); setNewSubCategory(''); }}>
                            <SelectTrigger className="w-40">
                                <SelectValue placeholder="Category" />
                            </SelectTrigger>
                            <SelectContent>
                                {CATEGORIES_OPTIONS.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="grid gap-1.5 w-full sm:w-auto">
                        <label className="text-xs font-semibold uppercase text-muted-foreground">Sub-Category</label>
                        <Select value={newSubCategory} onValueChange={setNewSubCategory} disabled={!newCategory}>
                            <SelectTrigger className="w-40">
                                <SelectValue placeholder="Sub-Cat" />
                            </SelectTrigger>
                            <SelectContent>
                                {(SUB_CATEGORIES[
                                    newCategory === "Collectables & Trading Cards" ? CATEGORY_TRADING_CARDS :
                                    newCategory === "Sneakers" ? CATEGORY_SNEAKERS :
                                    newCategory === "Accessories" ? CATEGORY_ACCESSORIES :
                                    CATEGORY_GENERAL
                                ] || []).map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>

                    <div className="grid gap-1.5 w-full sm:w-auto">
                        <label className="text-xs font-semibold uppercase text-muted-foreground">Price</label>
                        <Input
                            type="number"
                            placeholder="Price"
                            value={newPrice}
                            onChange={(e) => setNewPrice(e.target.value)}
                            className="w-32"
                        />
                    </div>
                    <div className="grid gap-1.5 w-full sm:w-auto">
                        <label className="text-xs font-semibold uppercase text-muted-foreground">Condition</label>
                        <Select value={newCondition} onValueChange={setNewCondition}>
                            <SelectTrigger className="w-32">
                                <SelectValue placeholder="Condition" />
                            </SelectTrigger>
                            <SelectContent>
                                {CONDITION_OPTIONS.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="grid gap-1.5 w-full sm:w-auto">
                        <label className="text-xs font-semibold uppercase text-muted-foreground">Status</label>
                        <Select value={newStatus} onValueChange={setNewStatus}>
                            <SelectTrigger className="w-32">
                                <SelectValue placeholder="Status" />
                            </SelectTrigger>
                            <SelectContent>
                                {STATUS_OPTIONS.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                    <Button
                        onClick={handleApplyChanges}
                        disabled={isUpdating || isDeleting || selectedProductIds.size === 0}
                        className="mb-0.5"
                    >
                        {isUpdating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Apply ({selectedProductIds.size})
                    </Button>
                    <Button
                        onClick={async () => {
                            if (selectedProductIds.size === 0) return;
                            if (!window.confirm(`Are you sure you want to delete ${selectedProductIds.size} products? This cannot be undone.`)) return;
                            
                            setIsDeleting(true);
                            try {
                                const idToken = await getCurrentUserIdToken();
                                if (!idToken) return toast({ title: "Auth Error", variant: "destructive" });
                                
                                const { bulkDeleteProducts } = await import('@/app/admin/bulk-editor/actions');
                                const result = await bulkDeleteProducts(Array.from(selectedProductIds), idToken);
                                
                                if (result.success) {
                                    toast({ title: "Success", description: result.message });
                                    const fetchedProducts = await getProductsForBulkEdit((await getIdTokenLazy()) || '', sellerId);
                                    setProducts(fetchedProducts as Product[]);
                                    setSelectedProductIds(new Set());
                                } else {
                                    toast({ variant: "destructive", title: "Error", description: result.message });
                                }
                            } catch (e) {
                                toast({ variant: "destructive", title: "Error", description: "Failed to delete products." });
                            } finally {
                                setIsDeleting(false);
                            }
                        }}
                        disabled={isUpdating || isDeleting || selectedProductIds.size === 0}
                        variant="destructive"
                        className="mb-0.5"
                    >
                        {isDeleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        Delete Selected
                    </Button>
                    <Button
                        type="button"
                        onClick={() => setShowCollageModal(true)}
                        disabled={isUpdating || isDeleting || selectedProductIds.size === 0}
                        variant="outline"
                        className="mb-0.5 gap-1.5"
                    >
                        <Share2 className="h-4 w-4 text-primary" />
                        Share Collage ({Math.min(selectedProductIds.size, 9)})
                    </Button>
                    {isAdmin && (
                        <Button
                            type="button"
                            onClick={() => setShowTransferModal(true)}
                            disabled={isUpdating || isDeleting || selectedProductIds.size === 0}
                            variant="outline"
                            className="mb-0.5 gap-1.5"
                        >
                            <ArrowRightLeft className="h-4 w-4" />
                            Transfer ({selectedProductIds.size})
                        </Button>
                    )}
                </div>
            </div>
            <ShareStackCollageModal
                open={showCollageModal}
                onClose={() => setShowCollageModal(false)}
                items={products
                    .filter((p) => selectedProductIds.has(p.id))
                    .slice(0, 9)
                    .map((p) => ({
                        id: p.id,
                        title: p.title,
                        price: Number(p.price || 0),
                        imageUrl: p.imageUrls?.[0] || '',
                    }))}
                storeLabel="Benched"
                storefrontUrl={
                    sellerId
                        ? `https://benched.au/seller/${sellerId}`
                        : 'https://benched.au/cards'
                }
            />
            {isAdmin && (
                <TransferListingsModal
                    open={showTransferModal}
                    onClose={() => setShowTransferModal(false)}
                    productIds={Array.from(selectedProductIds)}
                    label={`${selectedProductIds.size} selected listing${selectedProductIds.size === 1 ? '' : 's'}`}
                    onTransferred={async () => {
                        const fetchedProducts = await getProductsForBulkEdit((await getIdTokenLazy()) || '', sellerId);
                        setProducts(fetchedProducts as Product[]);
                        setSelectedProductIds(new Set());
                    }}
                />
            )}

            <div className="border rounded-lg overflow-hidden">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead className="w-12">
                                <Checkbox
                                    checked={products.length > 0 && selectedProductIds.size === products.length}
                                    onCheckedChange={handleSelectAll}
                                />
                            </TableHead>
                            <TableHead className="w-16">Image</TableHead>
                            <TableHead>Title</TableHead>
                            <TableHead>Category / Sub</TableHead>
                            <TableHead>Price</TableHead>
                            <TableHead>Condition</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead>Date</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {products.map((product) => (
                            <TableRow key={product.id}>
                                <TableCell>
                                    <Checkbox
                                        checked={selectedProductIds.has(product.id)}
                                        onCheckedChange={(checked) => handleSelectProduct(product.id, checked as boolean)}
                                    />
                                </TableCell>
                                <TableCell>
                                    <div className="relative w-10 h-10 rounded overflow-hidden bg-gray-100">
                                        {product.imageUrls?.[0] && (
                                            <Image
                                                src={product.imageUrls[0]}
                                                alt={product.title}
                                                fill
                                                className="object-cover"
                                            />
                                        )}
                                    </div>
                                </TableCell>
                                <TableCell className="font-medium max-w-xs truncate">{product.title}</TableCell>
                                <TableCell className="text-sm">
                                    <div className="font-medium">{product.category}</div>
                                    <div className="text-muted-foreground text-xs">{product.subCategory || '-'}</div>
                                </TableCell>
                                <TableCell>${formatPrice(product.price)}</TableCell>
                                <TableCell>
                                    <Badge variant="outline">{product.condition}</Badge>
                                </TableCell>
                                <TableCell>
                                    <Badge variant={product.status === 'available' ? 'default' : 'secondary'}>
                                        {product.status}
                                    </Badge>
                                </TableCell>
                                <TableCell className="text-muted-foreground text-sm">
                                    {product.createdAt ? format(safeDate(product.createdAt), 'PPP') : 'N/A'}
                                </TableCell>
                            </TableRow>
                        ))}
                        {products.length === 0 && (
                            <TableRow>
                                <TableCell colSpan={8} className="h-24 text-center">
                                    No products found.
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </div>
        </div>
    );
}
