import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const accountId = process.env.R2_ACCOUNT_ID || '';
const accessKeyId = process.env.R2_ACCESS_KEY_ID || '';
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY || '';
export const bucketName = process.env.R2_BUCKET_NAME || 'crystal-assets';
const publicUrl = process.env.NEXT_PUBLIC_R2_PUBLIC_URL || '';
const endpoint = process.env.R2_ENDPOINT || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');

const hasValidPublicUrl = Boolean(
  publicUrl &&
  publicUrl.startsWith('http') &&
  !publicUrl.includes('pub-xxxx')
);

export const isR2Configured = Boolean(
  (accountId || endpoint) &&
  accessKeyId &&
  secretAccessKey &&
  hasValidPublicUrl &&
  accountId !== 'your_cloudflare_account_id' &&
  accessKeyId !== 'your_r2_access_key'
);

export type R2Folder = 'receipts' | 'products' | 'packing';
const VALID_R2_FOLDERS: readonly R2Folder[] = ['receipts', 'products', 'packing'];

export function isValidR2Folder(value: unknown): value is R2Folder {
  return typeof value === 'string' && VALID_R2_FOLDERS.includes(value as R2Folder);
}

export const r2Client = isR2Configured
  ? new S3Client({
      region: 'auto',
      endpoint,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
      forcePathStyle: true,
    })
  : null;

function buildR2Key(
  fileName: string,
  folder: R2Folder,
  sku?: string,
  shopId?: string
): string {
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_') || `file_${Date.now()}`;
  const today = new Date().toISOString().slice(0, 7);
  const safeShop = shopId ? shopId.replace(/[^a-zA-Z0-9_-]/g, '') : '';
  const shopPrefix = safeShop ? `shops/${safeShop}/` : '';
  if (folder === 'receipts') {
    return `${shopPrefix}receipts/${today}/${safeName}`;
  }
  const subFolder = sku ? sku.replace(/[^a-zA-Z0-9_-]/g, '_') : today;
  return `${shopPrefix}${folder}/${subFolder}/${safeName}`;
}

function getBasePublicUrl(): string {
  if (!hasValidPublicUrl) {
    throw new Error('NEXT_PUBLIC_R2_PUBLIC_URL is not configured.');
  }
  return publicUrl.endsWith('/') ? publicUrl.slice(0, -1) : publicUrl;
}

/**
 * Upload buffer to Cloudflare R2 with structured folder:
 * - receipts: receipts/2026-11/filename.webp
 * - products: products/SKU/filename.webp (or products/2026-11/filename.webp)
 */
export async function uploadToR2(
  fileBuffer: Buffer,
  fileName: string,
  folder: R2Folder = 'products',
  sku?: string,
  contentType: string = 'image/webp',
  shopId?: string
): Promise<string> {
  if (!r2Client) {
    throw new Error('Cloudflare R2 is not configured.');
  }

  const key = buildR2Key(fileName, folder, sku, shopId);
  const command = new PutObjectCommand({
    Bucket: bucketName,
    Key: key,
    Body: fileBuffer,
    ContentType: contentType,
  });

  await r2Client.send(command);

  return `${getBasePublicUrl()}/${key}`;
}

/**
 * Generate a Presigned URL for client-side direct upload to R2
 */
export async function getR2PresignedUploadUrl(
  fileName: string,
  folder: R2Folder = 'products',
  sku?: string,
  contentType: string = 'image/webp',
  expiresIn = 3600,
  shopId?: string
): Promise<{ uploadUrl: string; publicFileUrl: string; key: string }> {
  if (!r2Client) {
    throw new Error('Cloudflare R2 is not configured.');
  }

  const key = buildR2Key(fileName, folder, sku, shopId);
  const command = new PutObjectCommand({
    Bucket: bucketName,
    Key: key,
    ContentType: contentType,
  });

  const uploadUrl = await getSignedUrl(r2Client, command, { expiresIn });
  const publicFileUrl = `${getBasePublicUrl()}/${key}`;

  return { uploadUrl, publicFileUrl, key };
}

/**
 * Delete an object from Cloudflare R2 by its key or full public URL
 */
export async function deleteFromR2(keyOrUrl: string): Promise<boolean> {
  if (!r2Client || !keyOrUrl) return false;
  let key = keyOrUrl.trim();
  const baseUrl = hasValidPublicUrl ? getBasePublicUrl() : '';
  if (baseUrl && key.startsWith(baseUrl + '/')) {
    key = key.slice(baseUrl.length + 1);
  } else if (key.startsWith('http://') || key.startsWith('https://')) {
    try {
      key = new URL(key).pathname.replace(/^\/+/, '');
    } catch {
      return false;
    }
  }
  if (!key) return false;

  await r2Client.send(
    new DeleteObjectCommand({
      Bucket: bucketName,
      Key: key,
    })
  );
  return true;
}
