import { StackMetaData } from './stack-metadata.type';
import { ObjectMetadataEntryBase } from '../object-metadata-entry-base.type';

export type StackMetadataEntry = ObjectMetadataEntryBase & {
  type: 'Stack';
  metadata: StackMetaData;
};
