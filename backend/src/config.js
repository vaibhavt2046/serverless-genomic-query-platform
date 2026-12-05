import dotenv from 'dotenv';

dotenv.config();

export const config = {
  port: Number(process.env.PORT || 4000),
  awsEndpointUrl: process.env.AWS_ENDPOINT_URL || 'http://localhost:4566',
  awsRegion: process.env.AWS_DEFAULT_REGION || 'us-east-1',
  awsAccessKeyId: process.env.AWS_ACCESS_KEY_ID || 'test',
  awsSecretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || 'test',
  bucketName: process.env.S3_BUCKET_NAME || 'genomic-datasets-synthetic',
  storageMode: process.env.STORAGE_MODE || 'auto', // 'auto' | 'floci' | 'local-sim'
};
