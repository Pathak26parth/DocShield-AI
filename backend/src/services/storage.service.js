import crypto from 'crypto';
import { Readable } from 'stream';
import { v2 as cloudinary } from 'cloudinary';
import { env } from '../config/env.js';
import { UPLOAD_LIMITS } from '../config/constants.js';
import { AppError } from '../errors/AppError.js';
import { documentEncryptionService } from './security/documentEncryption.service.js';
import logger from '../utils/logger.js';

const hasValue = (value) => typeof value === 'string' && value.trim().length > 0;
const MIME_EXTENSIONS = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/tiff': 'tiff',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/msword': 'doc',
};
const cloudinaryConfigured =
  hasValue(env.CLOUDINARY_URL) ||
  (hasValue(env.CLOUDINARY_CLOUD_NAME) &&
    hasValue(env.CLOUDINARY_API_KEY) &&
    hasValue(env.CLOUDINARY_API_SECRET));

if (hasValue(env.CLOUDINARY_URL)) {
  cloudinary.config({ secure: true });
} else if (cloudinaryConfigured) {
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

export class StorageService {
  constructor() {
    this.memoryCache = new Map();
  }

  async upload(fileBuffer, originalFilename, mimeType, organizationId) {
    if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
      throw AppError.badRequest('Cannot store an empty or invalid file payload', 'INVALID_FILE');
    }

    if (!UPLOAD_LIMITS.ALLOWED_MIME_TYPES.includes(mimeType)) {
      throw AppError.badRequest('File type is not allowed', 'UNSUPPORTED_FILE_TYPE');
    }

    const encrypted = documentEncryptionService.encryptDocument(fileBuffer);
    const extension = MIME_EXTENSIONS[mimeType];
    let publicId = `${organizationId}/${crypto.randomUUID()}.${extension}`;

    let storageKey = publicId;
    if (cloudinaryConfigured) {
      try {
        const result = await new Promise((resolve, reject) => {
          const uploadStream = cloudinary.uploader.upload_stream(
            {
              public_id: publicId,
              resource_type: 'raw',
              overwrite: false,
              unique_filename: false,
            },
            (error, result) => {
              if (error) {
                reject(error);
              } else if (!result?.public_id) {
                reject(new Error('Cloudinary returned no public ID for the uploaded file'));
              } else {
                resolve(result);
              }
            }
          );
          uploadStream.end(encrypted.ciphertextBuffer);
        });
        publicId = result.public_id;
        storageKey = result.public_id;
      } catch (error) {
        logger.error('Cloudinary document upload failed', error);
        throw AppError.badGateway('Document storage upload failed', 'STORAGE_UPLOAD_FAILED');
      }
    } else {
      if (env.NODE_ENV === 'production') {
        throw AppError.internalServerError(
          'Cloudinary credentials are required for document storage in production',
          'STORAGE_NOT_CONFIGURED'
        );
      }
      this.memoryCache.set(storageKey, encrypted.ciphertextBuffer);
    }

    return {
      storageKey,
      publicId: cloudinaryConfigured ? publicId : null,
      mimeType,
      fileSize: fileBuffer.length,
      checksum: encrypted.checksum,
      iv: encrypted.iv,
      authTag: encrypted.authTag,
      encryptionAlgorithm: encrypted.algorithm,
      keyVersion: encrypted.keyVersion,
      isEncrypted: true,
    };
  }

  async getDecryptedBuffer(version) {
    const storageKey = version.storage_key || version.storageKey;
    if (!storageKey) {
      throw AppError.notFound('Stored document payload was not found', 'STORAGE_OBJECT_NOT_FOUND');
    }

    let storedBuffer = this.memoryCache.get(storageKey);
    if (!storedBuffer && cloudinaryConfigured) {
      const url = cloudinary.url(storageKey, {
        resource_type: 'raw',
        type: 'upload',
        secure: true,
      });

      let response;
      try {
        response = await fetch(url);
      } catch (error) {
        logger.error('Cloudinary document download failed', error);
        throw AppError.badGateway('Document storage download failed', 'STORAGE_DOWNLOAD_FAILED');
      }

      if (!response.ok) {
        throw AppError.notFound('Stored document payload was not found', 'STORAGE_OBJECT_NOT_FOUND');
      }
      storedBuffer = Buffer.from(await response.arrayBuffer());
    }

    if (!storedBuffer) {
      throw AppError.notFound('Stored document payload was not found', 'STORAGE_OBJECT_NOT_FOUND');
    }

    const isEncrypted = version.is_encrypted ?? version.isEncrypted ?? false;
    if (!isEncrypted) {
      return storedBuffer;
    }

    return documentEncryptionService.decryptDocument(
      storedBuffer,
      version.iv,
      version.auth_tag || version.authTag,
      version.checksum
    );
  }

  async downloadStream(version) {
    const buffer = await this.getDecryptedBuffer(version);
    return {
      stream: Readable.from([buffer]),
      size: buffer.length,
    };
  }
}

export const storageService = new StorageService();
