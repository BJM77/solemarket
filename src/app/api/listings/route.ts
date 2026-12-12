import { NextResponse } from 'next/server';
import { firestoreDb, authAdmin, storageAdmin } from '@/lib/firebase/admin';
import type { Product } from '@/lib/types';
import { FieldValue } from 'firebase-admin/firestore';
import { listingPriceError } from '@/lib/listings/listing-price';
import { memoryRateLimit } from '@/lib/rate-limit-guard';
import { guardRoute, reportDenied } from '@/lib/security/server';

// Only benched.au pages may call this from a browser. Native / server clients don't need CORS.
const ALLOWED_ORIGINS = ['https://benched.au', 'https://www.benched.au'];
const MAX_BODY_BYTES = 12 * 1024 * 1024; // base64 image (~9 MB raw) + fields
const MAX_IMAGE_BYTES = 9 * 1024 * 1024;

function corsFor(request: Request): Record<string, string> {
  const origin = request.headers.get('origin') || '';
  return ALLOWED_ORIGINS.includes(origin)
    ? { ...corsHeaders, 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }
    : { ...corsHeaders, Vary: 'Origin' };
}

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.slice(0, max) : typeof v === 'number' ? String(v).slice(0, max) : '';
}

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400', // Cache preflight request for 24 hours
};

export async function OPTIONS(request: Request) {
  return new Response(null, {
    status: 204,
    headers: corsFor(request),
  });
}

export async function POST(request: Request) {
  const corsHeaders = corsFor(request);
  try {
    const ip = (request.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
    if (!memoryRateLimit('api-listings:' + ip, 20, 60_000)) {
      return NextResponse.json({ error: 'Too many requests' }, { status: 429, headers: corsHeaders });
    }
    const blocked = await guardRoute(request, 'public_api');
    if (blocked) return NextResponse.json(await blocked.json(), { status: blocked.status, headers: corsHeaders });
    const declared = Number(request.headers.get('content-length') || 0);
    if (declared > MAX_BODY_BYTES) {
      return NextResponse.json({ error: 'Request too large' }, { status: 413, headers: corsHeaders });
    }

    // 1. Authenticate the Request
    const authHeader = request.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Missing or invalid Authorization header' }, { status: 401, headers: corsHeaders });
    }

    const idToken = authHeader.split('Bearer ')[1];
    let decodedToken;
    try {
      decodedToken = await authAdmin.verifyIdToken(idToken);
    } catch (error) {
      console.error('Error verifying ID token:', error);
      await reportDenied(request, 'public_api', 'Invalid ID token on /api/listings', null, 'invalid_token');
      return NextResponse.json({ error: 'Unauthorized: Invalid token' }, { status: 401, headers: corsHeaders });
    }

    const sellerId = decodedToken.uid;
    const sellerName = decodedToken.name || decodedToken.email?.split('@')[0] || 'Unknown Seller';

    if (!memoryRateLimit('api-listings:uid:' + sellerId, 30, 60 * 60_000)) {
      return NextResponse.json({ error: 'Too many requests' }, { status: 429, headers: corsHeaders });
    }

    // 2. Parse the Request Body (size-capped, every field type-checked and length-capped)
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return NextResponse.json({ error: 'Request too large' }, { status: 413, headers: corsHeaders });
    }
    let body: any;
    try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400, headers: corsHeaders }); }
    if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Invalid body' }, { status: 400, headers: corsHeaders });
    const imageDataUri = typeof body.imageDataUri === 'string' ? body.imageDataUri : '';
    const title = str(body.title, 200);
    const description = str(body.description, 5000);
    const price = body.price;
    const category = str(body.category, 60);
    const subCategory = str(body.subCategory, 80);
    const manufacturer = str(body.manufacturer, 80);
    const year = str(body.year, 8);
    const cardNumber = str(body.cardNumber, 40);
    const condition = str(body.condition, 60);
    const gc = str(body.gradingCompany, 10);
    const gradingCompany = (['PSA', 'BGS', 'CGC', 'SGC', 'Raw'] as const).find((g) => g === gc);
    const grade = str(body.grade, 20);
    const certNumber = str(body.certNumber, 40);
    if (imageDataUri && (imageDataUri.length * 0.75 > MAX_IMAGE_BYTES || !/^data:image\/(jpeg|jpg|png|webp);base64,/.test(imageDataUri))) {
      return NextResponse.json({ error: 'Image must be a JPEG/PNG/WebP under 9 MB' }, { status: 413, headers: corsHeaders });
    }

    if (!title || !price || !category) {
      return NextResponse.json({ error: 'Missing required fields: title, price, category' }, { status: 400, headers: corsHeaders });
    }
    const priceError = listingPriceError(price);
    if (priceError) {
      return NextResponse.json({ error: priceError }, { status: 400, headers: corsHeaders });
    }

    let imageUrls: string[] = [];

    // 3. Handle the Image (Base64 Upload to Firebase Storage)
    if (imageDataUri) {
      try {
        const bucket = storageAdmin.bucket();
        // Remove the data URL prefix (e.g., "data:image/jpeg;base64,")
        const base64Data = imageDataUri.replace(/^data:image\/\w+;base64,/, '');
        const buffer = Buffer.from(base64Data, 'base64');
        
        // Determine file extension (default to jpg)
        const mimeMatch = imageDataUri.match(/^data:(image\/\w+);base64,/);
        const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
        const extension = mimeType.split('/')[1] === 'png' ? 'png' : 'jpg';

        const fileName = `products/${sellerId}/${Date.now()}-${Math.random().toString(36).substring(7)}.${extension}`;
        const file = bucket.file(fileName);

        await file.save(buffer, {
          metadata: {
            contentType: mimeType,
          },
          public: true // Make file publicly readable if bucket supports it
        });

        // Construct the public URL manually or use makePublic (depends on Firebase rules, but this is the standard format)
        const publicUrl = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(fileName)}?alt=media`;
        imageUrls.push(publicUrl);
      } catch (imageError) {
        console.error('Error uploading image:', imageError);
        return NextResponse.json({ error: 'Failed to upload image' }, { status: 500, headers: corsHeaders });
      }
    }

    // 4. Construct the Product Document
    const newProduct: Partial<Product> = {
      title,
      description: description || '',
      price: Number(price),
      category,
      subCategory: subCategory || '',
      sellerId,
      sellerName,
      imageUrls,
      status: 'available', // Or 'draft' / 'pending_approval' based on your workflow
      createdAt: FieldValue.serverTimestamp() as any,
      
      // Card specific fields
      ...(manufacturer && { manufacturer }),
      ...(year && { year: Number(year) }),
      ...(cardNumber && { cardNumber }),
      ...(condition && { condition }),
      
      // Grading specifics
      ...(gradingCompany && { gradingCompany }),
      ...(grade && { grade }),
      ...(certNumber && { certNumber }),
    };

    // 5. Save to Firestore
    const docRef = await firestoreDb.collection('products').add(newProduct);

    return NextResponse.json({ 
      success: true, 
      message: 'Listing created successfully',
      productId: docRef.id,
      product: { ...newProduct, id: docRef.id }
    }, { status: 201, headers: corsHeaders });

  } catch (error) {
    console.error('Error creating listing:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500, headers: corsHeaders });
  }
}
