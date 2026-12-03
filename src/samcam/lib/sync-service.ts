import { SyncStatus } from '@/samcam/components/sync-status-tracker';
import { db, storage, auth } from './firebase';
import { ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { PendingUpload } from './sync-storage';
import { DeviceProfile } from './device-detector';

export type SyncCallback = (status: SyncStatus) => void;

export interface SyncResult {
  success: boolean;
  aiResult?: Record<string, any>;
  frontUrl?: string;
  backUrl?: string;
  docId?: string;
  /** Set when the photos uploaded but AI auto-fill failed: a plain reason to show with Retry. */
  aiError?: string;
}

/** Longest side sent to the AI. The card text stays readable; the request stays small and fast. */
export const AI_MAX_SIDE = 1280;

/** Browser only: shrink a photo to AI_MAX_SIDE as a JPEG data URI (falls back to the original). */
export async function blobToAiDataUri(blob: Blob, maxSide = AI_MAX_SIDE): Promise<string> {
  try {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    const uri = c.toDataURL('image/jpeg', 0.85);
    c.width = c.height = 0;
    return uri;
  } catch {
    return blobToBase64(blob);
  }
}

/** Turn the identify route's reply into fields or a plain error. */
export async function readIdentifyResponse(res: Pick<Response, 'ok' | 'status' | 'json'>): Promise<{ ok: true; data: Record<string, any> } | { ok: false; error: string }> {
  let body: any = null;
  try { body = await res.json(); } catch { /* not JSON */ }
  if (!res.ok || !body || body.identificationSource === 'ERROR') {
    const msg = typeof body?.error === 'string' && body.error ? body.error
      : res.status === 401 ? 'Sign-in check failed for the AI. Reload the page and tap Retry.'
      : res.status === 413 ? 'The photo was too large for the AI. Retake it.'
      : res.status >= 500 || res.status === 0 ? `The AI service did not answer (HTTP ${res.status}). Tap Retry.`
      : 'The AI could not read this card. Tap Retry, or fill in the details yourself.';
    return { ok: false, error: msg };
  }
  return { ok: true, data: body };
}

const INTERNAL_TOKEN = "benched_studio_v4_6_secure";

const blobToBase64 = (blob: Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined') {
      reject(new Error('FileReader is only available in browser environments'));
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
};

export class SyncService {
  private activeSyncs: Map<string, { status: SyncStatus; uploadTasks: any[] }> = new Map();
  
  async processUpload(
    upload: PendingUpload,
    deviceProfile: DeviceProfile,
    onStatusUpdate: SyncCallback
  ): Promise<SyncResult> {
    const id = upload.id;
    
    // Initialize status
    const status: SyncStatus = {
      id,
      startedAt: new Date().toISOString(),
      currentStep: 0,
      steps: [
        { id: 'auth', label: 'Authenticating...', status: 'pending' },
        { id: 'upload_front', label: 'Uploading Front Image', status: 'pending' },
        { id: 'upload_back', label: 'Uploading Back Image', status: 'pending' },
        { id: 'ai_identify', label: 'AI Card Identification', status: 'pending' },
        { id: 'firestore', label: 'Saving to Database', status: 'pending' },
        { id: 'complete', label: 'Finalizing Sync', status: 'pending' },
      ]
    };
    
    this.activeSyncs.set(id, { status, uploadTasks: [] });
    onStatusUpdate(status);
    
    try {
      // Step 1: Authentication
      await this.updateStep(status, 'auth', 'processing', 'Verifying user session...', onStatusUpdate);
      
      const user = auth?.currentUser;
      if (!user) {
        await this.updateStep(status, 'auth', 'success', 'Guest Session (Proceeding unauthenticated)', onStatusUpdate);
      } else {
        await this.updateStep(status, 'auth', 'success', `Authenticated as ${user.uid}`, onStatusUpdate);
      }
      
      // Step 2: Upload Front Image
      await this.updateStep(status, 'upload_front', 'processing', 'Starting upload...', onStatusUpdate);
      
      const frontPath = `raw/${id}_front.jpg`;
      const frontRef = ref(storage, frontPath);
      
      await this.uploadWithProgress(
        frontRef,
        upload.frontBlob,
        (progress) => {
          const detail = `Uploading: ${Math.round(progress)}%`;
          const step = status.steps.find(s => s.id === 'upload_front');
          if (step) {
            step.detail = detail;
            onStatusUpdate({ ...status });
          }
        }
      );
      
      const frontUrl = await getDownloadURL(frontRef);
      await this.updateStep(status, 'upload_front', 'success', `Uploaded to Storage`, onStatusUpdate);
      
      // Step 3: Upload Back Image
      let backUrl = "";
      if (upload.backBlob) {
        await this.updateStep(status, 'upload_back', 'processing', 'Starting back image upload...', onStatusUpdate);
        
        const backPath = `raw/${id}_back.jpg`;
        const backRef = ref(storage, backPath);
        
        await this.uploadWithProgress(
          backRef,
          upload.backBlob,
          (progress) => {
            const detail = `Uploading back: ${Math.round(progress)}%`;
            const step = status.steps.find(s => s.id === 'upload_back');
            if (step) {
              step.detail = detail;
              onStatusUpdate({ ...status });
            }
          }
        );
        
        backUrl = await getDownloadURL(backRef);
        await this.updateStep(status, 'upload_back', 'success', `Uploaded to Storage`, onStatusUpdate);
      } else {
        await this.updateStep(status, 'upload_back', 'success', 'No back image provided, skipping', onStatusUpdate);
      }
      
      // Step 4: AI Identification
      await this.updateStep(status, 'ai_identify', 'processing', 'Converting image and running AI...', onStatusUpdate);
      
      let aiResult = {};
      let aiError: string | undefined;
      try {
        const frontImageBase64 = await blobToAiDataUri(upload.frontBlob);
        const backImageBase64 = upload.backBlob ? await blobToAiDataUri(upload.backBlob) : null;
        const res = await fetch('/samcam/api/identify', {
          method: 'POST',
          headers: { 'X-Benched-Token': INTERNAL_TOKEN, 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            cardId: id, 
            frontImage: frontImageBase64, 
            backImage: backImageBase64,
            deviceProfile 
          })
        });
        const parsed = await readIdentifyResponse(res);
        if (!parsed.ok) throw new Error(parsed.error);
        aiResult = parsed.data;
        await this.updateStep(status, 'ai_identify', 'success', 'Card identified successfully!', onStatusUpdate);
      } catch (aiErr: any) {
        console.error('AI Identification error:', aiErr);
        aiError = /failed to fetch|network/i.test(aiErr?.message ?? '') ? 'No connection to the AI. Check your signal and tap Retry.' : (aiErr?.message || 'AI auto-fill failed. Tap Retry.');
        await this.updateStep(status, 'ai_identify', 'error', `AI Failed: ${aiError} Photos saved.`, onStatusUpdate);
      }
      
      // Step 5: Save to Firestore
      await this.updateStep(status, 'firestore', 'processing', 'Saving metadata and image URLs to Firestore...', onStatusUpdate);
      
      if (!db) {
        throw new Error('Cloud Firestore database is not initialized');
      }

      const docRef = doc(db, 'card_imports', id);
      const resData = aiResult as any;
      const isComplete = !!(
        resData &&
        resData.cardName &&
        resData.setName &&
        resData.sport &&
        resData.year &&
        resData.cardNumber
      );
      const finalStatus = isComplete ? 'VERIFIED' : 'NEEDS_REVIEW';

      await setDoc(docRef, {
        id,
        userId: auth.currentUser?.uid || 'anonymous',
        frontImagePath: frontUrl,
        backImagePath: backUrl,
        status: finalStatus,
        createdAt: upload.createdAt,
        serverTimestamp: serverTimestamp(),
        ...aiResult
      }, { merge: true });
      
      await this.updateStep(status, 'firestore', 'success', `Created card import doc: ${id}`, onStatusUpdate);
      
      // Step 6: Complete
      await this.updateStep(status, 'complete', 'processing', 'Cleaning up queue...', onStatusUpdate);
      
      // Remove from sync queue
      const { syncStorage } = await import('./sync-storage');
      await syncStorage.remove(id);
      
      status.completedAt = new Date().toISOString();
      await this.updateStep(status, 'complete', 'success', 'Sync complete!', onStatusUpdate);
      
      this.activeSyncs.delete(id);
      return { success: true, aiResult: aiResult as Record<string, any>, frontUrl, backUrl, docId: id, aiError };
      
    } catch (error: any) {
      console.error('[SyncService] Error:', error);
      
      // Mark current step as error
      const currentStep = status.steps.find(s => s.status === 'processing');
      if (currentStep) {
        currentStep.status = 'error';
        currentStep.detail = error.message || 'Unknown error';
      }
      
      status.error = error.message || 'Sync failed';
      onStatusUpdate({ ...status });
      
      this.activeSyncs.delete(id);
      return { success: false };
    }
  }
  
  private async updateStep(
    status: SyncStatus,
    stepId: string,
    newStatus: 'idle' | 'pending' | 'processing' | 'success' | 'error',
    detail: string,
    onUpdate: SyncCallback
  ) {
    const step = status.steps.find(s => s.id === stepId);
    if (step) {
      step.status = newStatus;
      step.detail = detail;
      step.timestamp = new Date().toISOString();
      onUpdate({ ...status });
    }
  }
  
  private uploadWithProgress(
    storageRef: any,
    blob: Blob,
    onProgress: (progress: number) => void
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const uploadTask = uploadBytesResumable(storageRef, blob);
      
      uploadTask.on(
        'state_changed',
        (snapshot) => {
          const progress = (snapshot.bytesTransferred / snapshot.totalBytes) * 100;
          onProgress(progress);
        },
        (error) => {
          reject(error);
        },
        () => {
          resolve('uploaded');
        }
      );
    });
  }
  
  getActiveSyncs(): SyncStatus[] {
    return Array.from(this.activeSyncs.values()).map(s => s.status);
  }
  
  getActiveSync(id: string): SyncStatus | undefined {
    return this.activeSyncs.get(id)?.status;
  }
}

export const syncService = new SyncService();
