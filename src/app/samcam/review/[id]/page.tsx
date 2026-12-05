
"use client";

import { listingPriceError } from '@/lib/listings/listing-price';
import { useState, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";
import Image from "next/image";
import { 
  ArrowLeft, 
  CheckCircle2, 
  Trash2, 
  Save, 
  History, 
  BadgeCheck, 
  AlertCircle,
  Loader2,
  Gem
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/samcam/hooks/use-toast";
import { db } from "@/samcam/lib/firebase";
import { cn } from "@/samcam/lib/utils";
import { doc, getDoc, updateDoc, deleteDoc, collection, addDoc } from "firebase/firestore";
import { CardImport } from "@/samcam/lib/types";
import { useAuth } from "@/app/samcam/auth-provider";
import { searchEbaySoldListings } from "@/app/actions/system/ebay";

export default function ReviewDetailPage() {
  const { id } = useParams();
  const [item, setItem] = useState<CardImport | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaveLoading] = useState(false);
  const [scanningAi, setScanningAi] = useState(false);
  const [compsLoading, setCompsLoading] = useState(false);
  const [compsChecked, setCompsChecked] = useState(false);
  const [compsStats, setCompsStats] = useState<{
    count: number;
    avg: number;
    median: number;
    low: number;
    high: number;
  } | null>(null);
  const router = useRouter();
  const { toast } = useToast();
  const { user } = useAuth();

  const handleFetchComps = async () => {
    if (!item) return;
    const queryStr = [item.year, item.manufacturer, item.setName, item.cardName, item.cardNumber]
      .filter(Boolean)
      .join(' ')
      .trim();
    if (!queryStr) return;

    setCompsLoading(true);
    setCompsChecked(true);
    try {
      const results = await searchEbaySoldListings(queryStr);
      const prices = (results || [])
        .map((r) => Number(r.price))
        .filter((p) => Number.isFinite(p) && p > 0)
        .sort((a, b) => a - b);

      if (prices.length === 0) {
        setCompsStats(null);
      } else {
        const avg = prices.reduce((a, b) => a + b, 0) / prices.length;
        const mid = Math.floor(prices.length / 2);
        const median =
          prices.length % 2 === 0 ? (prices[mid - 1] + prices[mid]) / 2 : prices[mid];
        setCompsStats({
          count: prices.length,
          avg,
          median,
          low: prices[0],
          high: prices[prices.length - 1],
        });
      }
    } catch {
      setCompsStats(null);
    } finally {
      setCompsLoading(false);
    }
  };

  useEffect(() => {
    async function loadItem() {
      const docRef = doc(db, "card_imports", id as string);
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        setItem({ id: snap.id, ...snap.data() } as CardImport);
      }
      setLoading(false);
    }
    loadItem();
  }, [id]);

  const handleUpdate = async (e?: React.FormEvent | React.MouseEvent) => {
    if (e) e.preventDefault();
    if (!item) return;
    if (!user) {
      toast({ variant: "destructive", title: "Authentication Required", description: "You must be signed in to verify and list cards." });
      return;
    }
    setSaveLoading(true);
    try {
      // 1. Promote to Benched products database catalog
      // Never put a $0 listing live (it shows as free/InStock to search engines).
      const priceError = listingPriceError(item.price);
      if (priceError) {
        toast({ variant: "destructive", title: "Add a price", description: priceError });
        return;
      }
      await addDoc(collection(db, "products"), {
        title: item.cardName || 'Trading Card',
        price: item.price || 0,
        description: item.description || '',
        imageUrls: [item.frontImagePath, item.backImagePath].filter(Boolean),
        sellerId: user.uid,
        status: 'available',
        category: 'Collector Cards',
        brand: item.manufacturer || 'Panini',
        model: item.setName || '',
        subCategory: item.subCategory || 'Sports Cards',
        condition: item.condition || 'Near Mint',
        quantity: 1,
        createdAt: Date.now(),
        isDraft: false,
        specs: {
          gradingCompany: item.gradingCompany || '',
          grade: item.grade || '',
          certNumber: item.gradedCertNumber || '',
          cardNumber: item.cardNumber || '',
          year: item.year || '',
          setName: item.setName || '',
          pokemonCode: item.pokemonCode || '',
          isRare: item.isRare || false,
          rarity: item.rarity || '',
          brand: item.manufacturer || 'Panini',
          subCategory: item.subCategory || 'Sports Cards',
        }
      });

      // 2. Mark import queue status as VERIFIED (strip undefined fields for Firestore)
      const cleanedItem = Object.fromEntries(
        Object.entries(item).filter(([, v]) => v !== undefined)
      );
      await updateDoc(doc(db, "card_imports", item.id), {
        ...cleanedItem,
        status: 'VERIFIED',
        updatedAt: Date.now()
      });

      toast({ title: "✓ Confirmed: Added to Benched", description: "Successfully promoted to local inventory and added to products on Benched.au!" });
      router.push('/samcam/review');
      router.refresh();
    } catch (err: any) {
      console.error("Failed to promote card to products", err);
      toast({ variant: "destructive", title: "Save Failed", description: err.message || "Failed to list product." });
    } finally {
      setSaveLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!item) return;
    if (confirm("Delete this capture? Original backups will be purged.")) {
      await deleteDoc(doc(db, "card_imports", item.id));
      router.push('/samcam/review');
    }
  };

  const handleAiCheck = async () => {
    if (!item?.frontImagePath) return;
    setScanningAi(true);
    try {
      const { deepScanCardSafe } = await import('@/ai/flows/deep-scan-card');
      // Send both front AND back images for maximum data extraction
      const r = await deepScanCardSafe(item.frontImagePath, item.backImagePath || undefined);
      if (!r.ok) throw new Error(r.error);
      const aiResult = r.data;
      
      setItem(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          cardName: aiResult.cardName || prev.cardName,
          setName: aiResult.setName || prev.setName,
          cardNumber: aiResult.cardNumber || prev.cardNumber,
          sport: aiResult.sport || prev.sport,
          year: aiResult.year || prev.year,
          pokemonCode: aiResult.pokemonCode || prev.pokemonCode,
          rarity: aiResult.rarity || prev.rarity,
          isRare: aiResult.isRare !== undefined ? aiResult.isRare : prev.isRare,
          description: aiResult.description || prev.description,
          manufacturer: aiResult.manufacturer || prev.manufacturer,
          subCategory: aiResult.subCategory || prev.subCategory,
          condition: aiResult.condition || prev.condition,
          identificationSource: 'AI_DEEP_SCAN',
        };
      });
      toast({ title: "AI Check Complete", description: "Successfully extracted additional card details." });
    } catch (err: any) {
      console.error(err);
      toast({ variant: "destructive", title: "AI Check Failed", description: err.message || "Could not analyze the card image." });
    } finally {
      setScanningAi(false);
    }
  };

  if (loading) return (
    <div className="h-screen flex items-center justify-center bg-background">
      <Loader2 className="w-8 h-8 animate-spin text-primary" />
    </div>
  );

  if (!item) return <div className="h-screen flex items-center justify-center bg-background text-foreground">Capture not found.</div>;

  return (
    <div className="min-h-screen bg-background text-foreground pb-20">
      <header className="flex flex-wrap items-center justify-between p-4 bg-card border-b border-border sticky top-0 z-10 shadow-sm gap-2">
        <div className="flex items-center gap-2 md:gap-4 flex-1 min-w-0">
          <Button variant="ghost" size="icon" onClick={() => router.push('/samcam/review')} className="text-muted-foreground hover:text-foreground hover:bg-muted shrink-0">
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div className="min-w-0">
            <h1 className="text-sm md:text-lg font-black uppercase font-headline tracking-tighter text-foreground truncate">Verification</h1>
            <p className="text-[10px] text-muted-foreground font-bold uppercase tracking-widest truncate">ID: {item.id.substring(0,8)}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
           <Button variant="ghost" size="sm" className="text-red-600 hover:text-red-600 hover:bg-red-950/25 font-bold uppercase text-[10px] px-2 md:px-3" onClick={handleDelete}>
             <Trash2 className="w-4 h-4 md:mr-1" /> <span className="hidden md:inline">Remove</span>
           </Button>
           <Button className="bg-primary text-primary-foreground hover:bg-primary/90 font-black uppercase text-[10px] px-3 md:px-6" onClick={handleUpdate} disabled={saving}>
             {saving ? <Loader2 className="w-3 h-3 animate-spin md:mr-1" /> : <Save className="w-3 h-3 md:mr-1" />}
             <span className="hidden md:inline">Confirm & Verify</span>
             <span className="inline md:hidden">Submit</span>
           </Button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-4 md:p-8 grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Visual Evidence Section */}
        <div className="space-y-6">
           <h2 className="text-xs font-black uppercase tracking-widest text-muted-foreground flex items-center gap-2">
             <History className="w-3.5 h-3.5" /> High-Resolution Evidence
           </h2>
           <div className="grid grid-cols-2 gap-4">
              <Card className="overflow-hidden border-2 border-border bg-card">
                <div className="aspect-[2.5/3.5] relative bg-background">
                  <Image src={item.frontImagePath} alt="Front" fill className="object-cover" />
                  <Badge className="absolute top-2 left-2 bg-black/80 font-black text-[8px] border-none uppercase text-white">Front</Badge>
                </div>
              </Card>
              <Card className="overflow-hidden border-2 border-border bg-card">
                <div className="aspect-[2.5/3.5] relative bg-background">
                  <Image src={item.backImagePath} alt="Back" fill className="object-cover" />
                  <Badge className="absolute top-2 left-2 bg-black/80 font-black text-[8px] border-none uppercase text-white">Back</Badge>
                </div>
              </Card>
           </div>
           
           <Card className="bg-orange-950/20 border-orange-500/20 text-white">
             <CardHeader className="py-3 px-4">
               <CardTitle className="text-[10px] font-black uppercase tracking-widest text-orange-700">Capture QC Report</CardTitle>
             </CardHeader>
             <CardContent className="px-4 pb-3">
               {item.qualityReport?.front?.blurScore != null || item.qualityReport?.front?.brightnessScore != null ? (
                 <div className="flex gap-6">
                    <div>
                      <p className="text-[8px] font-bold text-orange-700 uppercase">Sharpness</p>
                      <p className="text-sm font-black text-orange-700">
                        {item.qualityReport?.front?.blurScore != null ? `${Math.round(item.qualityReport.front.blurScore)} px Edge` : 'N/A'}
                      </p>
                    </div>
                    <div>
                      <p className="text-[8px] font-bold text-orange-700 uppercase">Luminance</p>
                      <p className="text-sm font-black text-orange-700">
                        {item.qualityReport?.front?.brightnessScore != null ? `${Math.round(item.qualityReport.front.brightnessScore)} nits` : 'N/A'}
                      </p>
                    </div>
                    <div className="flex-grow flex justify-end items-center">
                      <Badge className="bg-green-600 font-black text-[8px] uppercase border-none text-white">QC RECORDED</Badge>
                    </div>
                 </div>
               ) : (
                 <p className="text-xs text-muted-foreground">No capture QC telemetry recorded for this scan.</p>
               )}
             </CardContent>
           </Card>

            <Card className="border-emerald-500/25 bg-emerald-950/10 shadow-sm text-white">
              <CardHeader className="py-3 px-4 flex flex-row items-center justify-between gap-2">
                <CardTitle className="text-[10px] font-black uppercase tracking-widest text-emerald-700">
                  eBay AU Sold Comps
                </CardTitle>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={compsLoading}
                  onClick={handleFetchComps}
                  className="h-7 text-[10px] font-bold"
                >
                  {compsLoading ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : null}
                  {compsChecked ? 'Refresh Comps' : 'Fetch AU Comps'}
                </Button>
              </CardHeader>
              <CardContent className="px-4 pb-4 space-y-3">
                {compsStats ? (
                  <>
                    <div className="flex justify-between items-end gap-2">
                      <div>
                        <span className="text-[8px] font-black text-muted-foreground uppercase tracking-wider block">
                          Median Sold ({compsStats.count} AU comps)
                        </span>
                        <span className="text-2xl font-black text-foreground">
                          ${compsStats.median.toFixed(2)}
                        </span>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        className="h-7 text-[9px] font-black uppercase bg-emerald-600 text-white hover:bg-emerald-700 border-none"
                        onClick={() => setItem({ ...item, price: Math.round(compsStats.median) })}
                      >
                        Apply Median
                      </Button>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="bg-background border border-border rounded p-1.5">
                        <span className="text-[7px] text-muted-foreground uppercase font-bold block">Average</span>
                        <span className="text-[10px] font-black text-foreground">${compsStats.avg.toFixed(2)}</span>
                      </div>
                      <div className="bg-background border border-border rounded p-1.5">
                        <span className="text-[7px] text-muted-foreground uppercase font-bold block">Low</span>
                        <span className="text-[10px] font-black text-foreground">${compsStats.low.toFixed(2)}</span>
                      </div>
                      <div className="bg-background border border-border rounded p-1.5">
                        <span className="text-[7px] text-muted-foreground uppercase font-bold block">High</span>
                        <span className="text-[10px] font-black text-emerald-700">${compsStats.high.toFixed(2)}</span>
                      </div>
                    </div>
                  </>
                ) : compsChecked && !compsLoading ? (
                  <p className="text-xs text-muted-foreground">
                    No recent eBay AU sold matches found for this card. Set your price manually below.
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Click &ldquo;Fetch AU Comps&rdquo; to pull real Australian sold prices for this card.
                  </p>
                )}
              </CardContent>
            </Card>
         </div>

        {/* Metadata Management Section */}
        <div className="space-y-6">
           <h2 className="text-xs font-black uppercase tracking-widest text-muted-foreground flex items-center justify-between w-full">
             <div className="flex items-center gap-2">
               <BadgeCheck className="w-3.5 h-3.5" /> Structured Metadata
             </div>
             <Button 
               size="sm" 
               variant="outline" 
               onClick={(e) => { e.preventDefault(); handleAiCheck(); }} 
               disabled={scanningAi}
               className="h-7 text-[10px] font-black uppercase bg-primary/10 text-primary border-primary/20 hover:bg-primary/20"
             >
               {scanningAi ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Gem className="w-3 h-3 mr-1" />}
               AI Check
             </Button>
           </h2>
           
           <Card className="bg-card border-border text-foreground shadow-none">
             <CardContent className="pt-6">
                <form className="space-y-4">
                  <div className="flex items-center justify-between p-3 bg-background rounded-lg border border-border mb-6">
                    <div>
                      <p className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">ID Source</p>
                      <p className="text-[10px] font-black uppercase text-primary flex items-center gap-1">
                        <Gem className="w-3 h-3 text-primary" /> {item.identificationSource} 
                      </p>
                    </div>
                    <div className="text-right">
                       <p className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">Confidence</p>
                       <Badge variant="outline" className={cn("text-[9px] font-black uppercase border-none", (item.identificationConfidence || 0) > 0.9 ? "text-green-700 bg-green-950/20" : "text-yellow-700 bg-yellow-950/20")}>
                         {Math.round((item.identificationConfidence || 0) * 100)}% Match
                       </Badge>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5 col-span-2">
                      <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Card / Player Name</Label>
                      <Input 
                        value={item.cardName || ''} 
                        onChange={e => setItem({...item, cardName: e.target.value})}
                        className="font-bold bg-background border-border text-foreground focus:ring-primary" 
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Set Name</Label>
                      <Input 
                        value={item.setName || ''} 
                        onChange={e => setItem({...item, setName: e.target.value})}
                        className="font-medium bg-background border-border text-foreground focus:ring-primary" 
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Card # / Number</Label>
                      <Input 
                        value={item.cardNumber || ''} 
                        onChange={e => setItem({...item, cardNumber: e.target.value})}
                        className="font-medium bg-background border-border text-foreground focus:ring-primary" 
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Category / Sport</Label>
                      <Select value={item.sport || 'Pokemon'} onValueChange={val => setItem({...item, sport: val})}>
                        <SelectTrigger className="font-bold bg-background border-border text-foreground">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="bg-card border-border text-foreground">
                          <SelectItem value="Pokemon">Pokemon</SelectItem>
                          <SelectItem value="NBA">NBA</SelectItem>
                          <SelectItem value="NFL">NFL</SelectItem>
                          <SelectItem value="MLB">MLB</SelectItem>
                          <SelectItem value="Soccer">Soccer</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Year</Label>
                      <Input 
                        type="number" 
                        value={item.year || ''} 
                        onChange={e => setItem({...item, year: parseInt(e.target.value)})}
                        className="font-medium bg-background border-border text-foreground focus:ring-primary" 
                      />
                    </div>
                    {item.sport === "Pokemon" && (
                      <>
                        <div className="space-y-1.5">
                          <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Pokemon Code</Label>
                          <Input 
                            value={item.pokemonCode || ''} 
                            onChange={e => setItem({...item, pokemonCode: e.target.value})}
                            className="font-medium bg-background border-border text-foreground focus:ring-primary" 
                            placeholder="e.g. SV4a, 150/150"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Rarity / Stars</Label>
                          <Input 
                            value={item.rarity || ''} 
                            onChange={e => setItem({...item, rarity: e.target.value})}
                            className="font-medium bg-background border-border text-foreground focus:ring-primary" 
                            placeholder="e.g. Rare, Secret Rare, **"
                          />
                        </div>
                      </>
                    )}
                    
                    <div className="flex items-center justify-between p-3 bg-background rounded-lg border border-border col-span-2">
                      <div className="space-y-0.5">
                        <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Rare Designation</Label>
                        <p className="text-[8px] text-muted-foreground uppercase">Mark if this card is considered rare or a collector item</p>
                      </div>
                      <input 
                        type="checkbox" 
                        checked={item.isRare || false}
                        onChange={e => setItem({...item, isRare: e.target.checked})}
                        className="w-4 h-4 accent-primary rounded border-border bg-background focus:ring-primary"
                      />
                    </div>

                    <div className="space-y-1.5 col-span-2">
                      <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">AI Listing Description</Label>
                      <textarea
                        value={item.description || ''}
                        onChange={e => setItem({...item, description: e.target.value})}
                        placeholder="Gemini is analyzing the card..."
                        className="w-full min-h-[70px] rounded-lg border border-border bg-background p-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary resize-none text-foreground placeholder-zinc-600"
                      />
                    </div>
                  </div>

                  <div className="pt-4 border-t border-border">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <Label className="text-[10px] font-black uppercase tracking-widest text-primary">Condition Estimate</Label>
                        <Select value={item.condition || 'Near Mint'} onValueChange={val => setItem({...item, condition: val})}>
                          <SelectTrigger className="border-primary/20 bg-background text-foreground font-black uppercase text-[10px]">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent className="bg-card border-border text-foreground">
                            <SelectItem value="Mint">Gem Mint (10)</SelectItem>
                            <SelectItem value="Near Mint">Near Mint (NM)</SelectItem>
                            <SelectItem value="Lightly Played">Lightly Played (LP)</SelectItem>
                            <SelectItem value="Moderately Played">Mod. Played (MP)</SelectItem>
                            <SelectItem value="Damaged">Damaged (DMG)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-[10px] font-black uppercase tracking-widest text-primary">Est. Market Price ($)</Label>
                        <Input 
                          type="number" 
                          value={item.price || ''} 
                          onChange={e => setItem({...item, price: parseFloat(e.target.value)})}
                          className="font-black border-primary/20 bg-background text-foreground focus:ring-primary" 
                        />
                      </div>
                    </div>
                  </div>
                  
                  <div className="pt-6">
                    <Button 
                      className="w-full bg-primary text-primary-foreground hover:bg-primary/90 font-black uppercase tracking-wider py-6"
                      onClick={(e) => { e.preventDefault(); handleUpdate(); }}
                      disabled={saving}
                    >
                      {saving ? <Loader2 className="w-5 h-5 animate-spin mr-2" /> : <Save className="w-5 h-5 mr-2" />}
                      Submit to Bench
                    </Button>
                  </div>
                </form>
             </CardContent>
           </Card>

           <div className="flex items-start gap-3 p-4 bg-yellow-950/20 border border-yellow-500/20 rounded-xl">
              <AlertCircle className="w-5 h-5 text-yellow-700 flex-shrink-0 mt-0.5" />
              <p className="text-[10px] text-yellow-200 leading-relaxed font-medium">
                Verify that the identification source is confident. If you manually override data, the identification source will be logged as <strong>MANUAL</strong> to improve future AI training.
              </p>
           </div>
        </div>
      </main>
    </div>
  );
}


